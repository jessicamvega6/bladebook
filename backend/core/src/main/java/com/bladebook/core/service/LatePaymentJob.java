package com.bladebook.core.service;

import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.data.BookingBlockRepository.Family;
import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.NotifyRepository.UnpaidLine;
import com.bladebook.core.data.local.LocalRolePolicy;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.EmailFormat;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Weeks;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalInt;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.stream.Collectors;

/**
 * {@code sched-late-payment} (ADR-MASTER section 14; Late-Payment Fee.md; Prevent Booking.md): every night at 2am Central, for
 * each coach:
 * <ul>
 *   <li>adds the late-payment fee, once ever, to every attended lesson, no-show and late cancellation still unpaid the coach's
 *       days after the lesson ended;</li>
 *   <li>blocks every family with such a line from booking, if the coach's block is on;</li>
 *   <li>lifts any block with nothing overdue left, in case marking the last line paid stopped before lifting it;</li>
 *   <li>emails the coach once about each block, to keep or cancel the family's upcoming lessons, if it has any.</li>
 * </ul>
 * It takes the time it was scheduled for, never the clock, so a retry works on the same night. Safe to run twice. Families are
 * sent nothing: they were told in advance.
 */
public final class LatePaymentJob {

    /** What a run did. {@code owed}: unpaid lines looked at that have no fee yet. */
    public record Result(int owed, int feesAdded, int blocksStarted, int blocksLifted, int emails) {

        /** A run that changed no block. */
        public Result(int owed, int feesAdded) {
            this(owed, feesAdded, 0, 0, 0);
        }
    }

    private static final Logger LOG = Logger.getLogger(LatePaymentJob.class.getName());

    private final NotifyRepository repo;
    private final BookingBlockRepository blocks;
    private final NotificationService notifications;
    private final Mailer mailer;

    public LatePaymentJob(NotifyRepository repo, BookingBlockRepository blocks, NotificationService notifications, Mailer mailer) {
        this.repo = repo;
        this.blocks = blocks;
        this.notifications = notifications;
        this.mailer = mailer;
    }

    /**
     * @throws EmailNotAccepted      once everything else is done, if an email wasn't accepted: the retry sends only that one
     * @throws IllegalStateException once everything else is done, if any line or family failed: the Scheduler retries the run,
     *                               and a fault that lasts shows as a missed night rather than passing for a finished one
     */
    public Result run(Instant scheduledTime) {
        List<UnpaidLine> lines = repo.owedLines();
        Map<String, Optional<CoachProfile>> coaches = new HashMap<>();
        int owedCount = 0;
        int added = 0;
        int failed = 0;
        for (UnpaidLine owed : lines) {
            if (owed.hasFee()) {
                continue;
            }
            owedCount++;
            try {
                Optional<CoachProfile> coach = coach(coaches, owed.coachId());
                OptionalInt fee = coach.isEmpty() ? OptionalInt.empty()
                        : coach.get().latePayments().feeDue(endsAt(coach.get(), owed), zone(coach.get(), owed), scheduledTime);
                if (fee.isPresent() && LocalRolePolicy.asLatePayment(
                        () -> repo.addLateFee(owed.coachId(), owed.key(), fee.getAsInt(), scheduledTime))) {
                    added++;
                }
            } catch (RuntimeException error) {
                failed++;
                LOG.log(Level.WARNING, "sched-late-payment: one line failed; the rest go on", error);
            }
        }

        Map<String, List<UnpaidLine>> byCoach = lines.stream().collect(Collectors.groupingBy(UnpaidLine::coachId));
        int started = 0;
        int lifted = 0;
        int emails = 0;
        Sending.Unsent unsent = new Sending.Unsent();
        // Every coach, not only those with a line owed: a block whose last line was just paid has none left to find it by.
        for (String coachId : repo.coachIds()) {
            try {
                Optional<CoachProfile> coach = coach(coaches, coachId);
                if (coach.isEmpty()) {
                    continue;
                }
                Map<String, List<UnpaidLine>> byFamily = byCoach.getOrDefault(coachId, List.of()).stream()
                        .filter(line -> line.clientId() != null).collect(Collectors.groupingBy(UnpaidLine::clientId));
                boolean anyBlocked = false;
                for (Family family : blocks.asJob(coachId).families().values()) {
                    try {
                        List<UnpaidLine> owed = byFamily.getOrDefault(family.clientId(), List.of());
                        if (family.blocked()) {
                            boolean gone = LocalRolePolicy.asLatePayment(() -> lift(coach.get(), family, owed, scheduledTime));
                            lifted += gone ? 1 : 0;
                            anyBlocked |= !gone;
                        } else if (LocalRolePolicy.asLatePayment(() -> start(coach.get(), family, owed, scheduledTime))) {
                            started++;
                            anyBlocked = true;
                        }
                    } catch (RuntimeException error) {
                        failed++;
                        LOG.log(Level.WARNING, "sched-late-payment: one family's block failed; the rest go on", error);
                    }
                }
                if (anyBlocked) {
                    emails += LocalRolePolicy.asLatePayment(() -> ask(coach.get(), scheduledTime, unsent));
                }
            } catch (RuntimeException error) {
                failed++;
                LOG.log(Level.WARNING, "sched-late-payment: one coach's blocks failed; the rest go on", error);
            }
        }
        if (failed > 0) {
            throw new IllegalStateException("sched-late-payment: " + failed + " lines or blocks failed");
        }
        unsent.throwIfAny();
        return new Result(owedCount, added, started, lifted, emails);
    }

    /** One email for each blocked family not emailed or answered about yet, read again as the blocks now stand. */
    private int ask(CoachProfile coach, Instant now, Sending.Unsent unsent) {
        BookingBlockRepository.Coach own = blocks.asJob(coach.coachId());
        List<Family> toAsk = own.families().values().stream()
                .filter(family -> family.blocked() && family.answer() == null && !family.emailed()).toList();
        if (toAsk.isEmpty()) {
            return 0;
        }
        LocalDate today = LocalDate.ofInstant(now, ZoneId.of(coach.coachTimezone()));
        Map<String, List<Seat>> upcoming = UpcomingLessons.all(own.seats(today, Weeks.storeUntil(today)), now);
        int sent = 0;
        for (Family family : toAsk) {
            Map<String, List<Seat>> lessons = UpcomingLessons.of(upcoming, family);
            if (!lessons.isEmpty()) {
                sent += unsent.of(() -> email(coach, family, lessons) ? 1 : 0);
            }
        }
        return sent;
    }

    private boolean email(CoachProfile coach, Family family, Map<String, List<Seat>> lessons) {
        List<String> names = family.skaterNames();
        int days = family.overdueDays(coach.latePayments());
        int shared = UpcomingLessons.shared(lessons, family);
        Map<String, Object> data = notifications.coachData(coach);
        data.put("skaterNames", EmailFormat.and(names));
        data.put("severalSkaters", names.size() > 1);
        data.put("days", days + (days == 1 ? " day" : " days"));
        data.put("lessons", lines(lessons.values().stream().flatMap(seats -> UpcomingLessons.own(seats, family).stream()).toList()));
        data.put("sharedCount", shared == 0 ? "" : Integer.toString(shared));
        data.put("sharedPlural", shared > 1);
        // The claim's own time, not the night the run is for: a claim's age is real time.
        Instant claimedAt = notifications.now();
        Claims claims = new Claims(repo, claimedAt, NotifyRepository.JOB_CLAIM_ABANDONED);
        boolean sent = claims.take(family.emailGuard(coach.coachId(), claimedAt))
                && claims.send(mailer, Email.toCoachBusiness("coach-booking-paused", coach, data), true);
        claims.throwIfInProgress("coach-booking-paused");
        return sent;
    }

    /** One line per lesson, or per series: its next date, how often it repeats and its last date. {@code seats}: soonest first. */
    private static List<Map<String, Object>> lines(List<Seat> seats) {
        Map<String, List<Seat>> grouped = new LinkedHashMap<>();
        for (Seat seat : seats) {
            String line = seat.recurrenceId() == null ? seat.key() : seat.recurrenceId() + "#" + seat.studentId();
            grouped.computeIfAbsent(line, ignored -> new ArrayList<>()).add(seat);
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (List<Seat> dates : grouped.values()) {
            Seat next = dates.get(0);
            out.add(Map.of("date", EmailFormat.date(next.lessonDate()), "time", EmailFormat.time(next.startTime()),
                    "skater", next.studentName(), "frequency", frequency(dates)));
        }
        return out;
    }

    /** {@code weekly until Dec 24}; blank for one date. From the dates left: the series may repeat less often than it was booked. */
    private static String frequency(List<Seat> dates) {
        long weeks = Long.MAX_VALUE;
        for (int index = 1; index < dates.size(); index++) {
            weeks = Math.min(weeks, ChronoUnit.WEEKS.between(dates.get(index - 1).lessonDate(), dates.get(index).lessonDate()));
        }
        if (dates.size() == 1) {
            return "";
        }
        return (weeks <= 1 ? "weekly" : "every " + weeks + " weeks") + " until " + EmailFormat.shortDate(dates.get(dates.size() - 1).lessonDate());
    }

    /** Blocks the family for its first line that's overdue, and still owed as the block is written. */
    private boolean start(CoachProfile coach, Family family, List<UnpaidLine> owed, Instant now) {
        return owed.stream().filter(line -> coach.latePayments().blockDue(endsAt(coach, line), zone(coach, line), now))
                .anyMatch(line -> blocks.asJob(coach.coachId()).start(family, now, coach.latePayments().blockDays(), line.key()));
    }

    private boolean lift(CoachProfile coach, Family family, List<UnpaidLine> owed, Instant now) {
        int days = family.overdueDays(coach.latePayments());
        return owed.stream().noneMatch(line -> BookingBlockRepository.overdue(endsAt(coach, line), zone(coach, line), days, now))
                && blocks.asJob(coach.coachId()).lift(family, null);
    }

    private Optional<CoachProfile> coach(Map<String, Optional<CoachProfile>> read, String coachId) {
        Optional<CoachProfile> coach = read.get(coachId);
        if (coach == null) {
            coach = repo.coach(coachId);
            read.put(coachId, coach);
        }
        return coach;
    }

    private static ZoneId zone(CoachProfile coach, UnpaidLine owed) {
        return ZoneId.of(owed.seat() != null ? owed.seat().coachTz() : coach.coachTimezone());
    }

    private static Instant endsAt(CoachProfile coach, UnpaidLine owed) {
        return owed.seat() != null ? owed.seat().endsAt() : owed.line().endsAt(zone(coach, owed));
    }
}
