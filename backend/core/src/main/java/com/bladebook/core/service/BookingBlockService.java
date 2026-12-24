package com.bladebook.core.service;

import com.bladebook.core.accesslog.AccessLog;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.data.BookingBlockRepository.Family;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.ShareRepository;
import com.bladebook.core.domain.BookingBlockAnswer;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Notice;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Sharing;
import com.bladebook.core.domain.Weeks;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * The coach's side of the booking block (ADR-MASTER section 10; FeatureDecriptions/Prevent Booking.md): the keep-or-cancel
 * question about a blocked family's upcoming lessons, and what each answer does. Starting a block is {@link LatePaymentJob}'s
 * and {@link AttendanceService}'s; lifting one is {@link PaymentService}'s.
 */
public final class BookingBlockService {

    /**
     * A blocked family the coach hasn't answered about. {@code studentId}: one of its skaters, which an answer names it by.
     * {@code skaters}: every one of its skaters the coach has approved. {@code sharedLessons}: how many of its upcoming lessons
     * another family has a booked place in.
     */
    public record Waiting(String studentId, List<SkaterLessons> skaters, Instant blockedAt, int sharedLessons) {
    }

    /** A skater's display name and how many upcoming lessons they have, which may be none. */
    public record SkaterLessons(String name, int lessons) {
    }

    static final String ANSWERED = "This has already been answered, or their balance is paid. Reload the page.";

    private final BookingBlockRepository blocks;
    private final ScheduleRepository schedules;
    private final CancellationRepository cancels;
    private final CoachRepository coaches;
    private final Clock clock;
    private final SeatEvents events;

    public BookingBlockService(BookingBlockRepository blocks, ScheduleRepository schedules, CancellationRepository cancels,
                               CoachRepository coaches, Clock clock, SeatEvents events) {
        this.blocks = blocks;
        this.schedules = schedules;
        this.cancels = cancels;
        this.coaches = coaches;
        this.clock = clock;
        this.events = events;
    }

    /**
     * Every blocked family still to answer about, longest blocked first. One with no upcoming lessons isn't asked about
     * (decision 48), so an answer can stop being needed without being given.
     */
    public List<Waiting> waiting(AccessContext ctx) {
        List<Family> unanswered = blocks.of(ctx).families().values().stream()
                .filter(family -> family.blocked() && family.answer() == null).toList();
        if (unanswered.isEmpty()) {
            return List.of();
        }
        Map<String, List<Seat>> upcoming = upcoming(ctx, clock.instant());
        List<Waiting> out = new ArrayList<>();
        for (Family family : unanswered) {
            Map<String, List<Seat>> lessons = UpcomingLessons.of(upcoming, family);
            if (!lessons.isEmpty()) {
                List<Seat> own = lessons.values().stream().flatMap(seats -> UpcomingLessons.own(seats, family).stream()).toList();
                List<SkaterLessons> skaters = family.skaters().stream().map(skater -> new SkaterLessons(skater.displayName(),
                        (int) own.stream().filter(seat -> seat.studentId().equals(skater.studentId())).count())).toList();
                out.add(new Waiting(family.members().get(0).studentId(), skaters, family.blockedAt(), UpcomingLessons.shared(lessons, family)));
            }
        }
        out.sort(Comparator.comparing(Waiting::blockedAt).thenComparing(Waiting::studentId));
        if (!out.isEmpty()) {
            AccessLog.coachRead(ctx, "booking-blocks",
                    new AccessLog.Ids().addAll("studentId", out.stream().map(Waiting::studentId).toList()), List.of("studentName"));
        }
        return out;
    }

    /** Keep: every upcoming lesson and series stays as booked. */
    public void keep(AccessContext ctx, String studentId) {
        if (!blocks.of(ctx).answer(unanswered(ctx, studentId), BookingBlockAnswer.KEEP)) {
            throw DomainException.conflict(ANSWERED);
        }
    }

    /**
     * Cancel: every lesson the family has with the coach that hasn't started, later today included, as one change batch, never
     * charged. In a lesson shared with another family only this family's place goes, as an ordinary leave. The answer is
     * recorded once the lessons are cancelled, so if this stops part-way the coach is still asked, and answering again
     * cancels the rest.
     *
     * @return lessons cancelled
     */
    public int cancel(AccessContext ctx, String studentId) {
        Family family = unanswered(ctx, studentId);
        Instant now = clock.instant();
        Map<String, List<Seat>> lessons = UpcomingLessons.of(upcoming(ctx, now), family);
        if (lessons.isEmpty()) {
            answered(ctx, family);
            return 0;
        }
        List<LocalDate> dates = lessons.values().stream().map(seats -> seats.get(0).lessonDate()).sorted().toList();
        LocalDate first = dates.get(0);
        LocalDate last = dates.get(dates.size() - 1);
        ChangeBatch batch = new ChangeBatch(UUID.randomUUID().toString(), now, ChangeBatch.Source.UNPAID_BALANCE,
                ChangeBatch.By.UNPAID_BALANCE, ctx.coachId(), first, last, lessons.size(), 1, ChangeBatch.Execution.PLANNED);
        cancels.start(ctx, batch);
        Map<String, LessonTime> times = new HashMap<>();
        schedules.lessonTimes(ctx, first, last).forEach(time -> times.put(time.key(), time));
        Set<String> withdrawn = new LinkedHashSet<>();
        int done = 0;
        try {
            for (Map.Entry<String, List<Seat>> lesson : lessons.entrySet()) {
                if (leave(ctx, batch, family, times.get(lesson.getKey()), lesson.getValue(), withdrawn, now)
                        || retry(ctx, batch, family, lesson.getValue().get(0), withdrawn, now)) {
                    done++;
                }
            }
            withdrawn.forEach(inviteId -> cancels.markWithdrawn(ctx, family.clientId(), inviteId, now));
            answered(ctx, family);
        } catch (RuntimeException failure) {
            // Finished with what was cancelled, so the family is emailed about it; answering again makes its own batch.
            try {
                cancels.finish(ctx, batch.executed(done, 1));
            } catch (RuntimeException cleanupFailure) {
                failure.addSuppressed(cleanupFailure);
            }
            throw failure;
        }
        cancels.finish(ctx, batch.executed(done, 1));
        return done;
    }

    /** The lesson changed as it was being cancelled (the other skater answered, or left): once more, as it is now. */
    private boolean retry(AccessContext ctx, ChangeBatch batch, Family family, Seat was, Set<String> withdrawn, Instant now) {
        List<Seat> seats = schedules.seats(ctx, was.lessonDate(), was.lessonDate()).stream()
                .filter(seat -> seat.startTime().equals(was.startTime())).toList();
        LessonTime time = schedules.lessonTimes(ctx, was.lessonDate(), was.lessonDate()).stream()
                .filter(candidate -> candidate.startTime().equals(was.startTime())).findFirst().orElse(null);
        return !UpcomingLessons.own(seats, family).isEmpty() && leave(ctx, batch, family, time, seats, withdrawn, now);
    }

    private boolean leave(AccessContext ctx, ChangeBatch batch, Family family, LessonTime time, List<Seat> seats, Set<String> withdrawn,
                          Instant now) {
        if (time == null) {
            return false;
        }
        List<Seat> mine = UpcomingLessons.own(seats, family);
        List<String> order = seats.stream().filter(seat -> seat.seatStatus() == Seat.Status.BOOKED)
                .sorted(Comparator.comparing(Seat::joinedAt)).map(Seat::studentId).toList();
        List<CancellationLine> lines = mine.stream()
                .map(seat -> CancellationLine.of(batch, seat, time.shareFor(time.priceMinor(), seat.studentId(), order), time.currency(), now))
                .toList();
        Seat other = seats.stream().filter(seat -> !mine.contains(seat)).findFirst().orElse(null);
        Seat invited = null;
        ShareRepository.PendingLeave pending = null;
        Sharing.Leave leave = Sharing.Leave.RELEASE;
        if (other != null) {
            boolean late = Notice.isLate(time.startsAtUtc(), time.requiredNoticeHours(), now);
            leave = other.seatStatus() == Seat.Status.INVITED ? Sharing.Leave.WITHDRAW : late ? Sharing.Leave.LATE : Sharing.Leave.IN_TIME;
            if (leave == Sharing.Leave.WITHDRAW) {
                invited = other;
            } else if (leave == Sharing.Leave.IN_TIME) {
                Seat leaving = mine.get(0);
                pending = new ShareRepository.PendingLeave(UUID.randomUUID().toString(), leaving.studentId(), leaving.studentName(), now,
                        other.studentId(), Sharing.answerBy(time.startsAtUtc(), time.requiredNoticeHours(), now));
            }
        }
        if (!cancels.cancelForBalance(ctx, mine, lines, leave, invited, pending, now)) {
            return false;
        }
        if (invited != null && invited.share().inviteId() != null) {
            withdrawn.add(invited.share().inviteId());
        }
        if (leave != Sharing.Leave.RELEASE) {
            events.seatsChanged(ctx.coachId(), time.lessonDate(), time.startTime());
        }
        return true;
    }

    /** If the block was lifted meanwhile there's no question left to answer, and what was cancelled stays cancelled. */
    private void answered(AccessContext ctx, Family family) {
        blocks.of(ctx).answer(family, BookingBlockAnswer.CANCEL);
    }

    private Family unanswered(AccessContext ctx, String studentId) {
        return blocks.of(ctx).families().values().stream()
                .filter(family -> family.members().stream().anyMatch(member -> member.studentId().equals(studentId))).findFirst()
                .filter(family -> family.blocked() && family.answer() == null)
                .orElseThrow(() -> DomainException.conflict(ANSWERED));
    }

    /** Every seat in the lessons that haven't started, by lesson time, soonest first. */
    private Map<String, List<Seat>> upcoming(AccessContext ctx, Instant now) {
        String zone = coaches.find(ctx).orElseThrow(() -> DomainException.notFound("Finish setting up your account first.")).coachTimezone();
        LocalDate today = LocalDate.ofInstant(now, ZoneId.of(zone));
        return UpcomingLessons.all(schedules.seats(ctx, today, Weeks.storeUntil(today)), now);
    }
}
