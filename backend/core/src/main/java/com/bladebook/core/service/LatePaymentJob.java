package com.bladebook.core.service;

import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.data.BookingBlockRepository.Family;
import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.NotifyRepository.UnpaidLine;
import com.bladebook.core.data.local.LocalRolePolicy;
import com.bladebook.core.domain.CoachProfile;

import java.time.Instant;
import java.time.ZoneId;
import java.util.HashMap;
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
 *   <li>lifts any block with nothing overdue left, in case marking the last line paid stopped before lifting it.</li>
 * </ul>
 * It takes the time it was scheduled for, never the clock, so a retry works on the same night. Safe to run twice. It sends
 * nothing: families were told in advance, and the coach's booking-paused email isn't built yet (README.md, G-52).
 */
public final class LatePaymentJob {

    /** What a run did. {@code owed}: unpaid lines looked at that have no fee yet. */
    public record Result(int owed, int feesAdded, int blocksStarted, int blocksLifted) {

        /** A run that changed no block. */
        public Result(int owed, int feesAdded) {
            this(owed, feesAdded, 0, 0);
        }
    }

    private static final Logger LOG = Logger.getLogger(LatePaymentJob.class.getName());

    private final NotifyRepository repo;
    private final BookingBlockRepository blocks;

    public LatePaymentJob(NotifyRepository repo, BookingBlockRepository blocks) {
        this.repo = repo;
        this.blocks = blocks;
    }

    /**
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
        // Every coach, not only those with a line owed: a block whose last line was just paid has none left to find it by.
        for (String coachId : repo.coachIds()) {
            try {
                Optional<CoachProfile> coach = coach(coaches, coachId);
                if (coach.isEmpty()) {
                    continue;
                }
                Map<String, List<UnpaidLine>> byFamily = byCoach.getOrDefault(coachId, List.of()).stream()
                        .filter(line -> line.clientId() != null).collect(Collectors.groupingBy(UnpaidLine::clientId));
                for (Family family : blocks.asJob(coachId).families().values()) {
                    try {
                        List<UnpaidLine> owed = byFamily.getOrDefault(family.clientId(), List.of());
                        if (family.blocked()) {
                            lifted += LocalRolePolicy.asLatePayment(() -> lift(coach.get(), family, owed, scheduledTime)) ? 1 : 0;
                        } else {
                            started += LocalRolePolicy.asLatePayment(() -> start(coach.get(), family, owed, scheduledTime)) ? 1 : 0;
                        }
                    } catch (RuntimeException error) {
                        failed++;
                        LOG.log(Level.WARNING, "sched-late-payment: one family's block failed; the rest go on", error);
                    }
                }
            } catch (RuntimeException error) {
                failed++;
                LOG.log(Level.WARNING, "sched-late-payment: one coach's blocks failed; the rest go on", error);
            }
        }
        if (failed > 0) {
            throw new IllegalStateException("sched-late-payment: " + failed + " lines or blocks failed");
        }
        return new Result(owedCount, added, started, lifted);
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
