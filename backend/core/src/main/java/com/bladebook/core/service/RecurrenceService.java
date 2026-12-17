package com.bladebook.core.service;

import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.LinkedSkater;
import com.bladebook.core.domain.AvailableTime;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Recurrence;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Weeks;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Changing a repeating booking (ADR-MASTER section 10, "By the family"; FeatureDecriptions/cancelation.md, Client
 * recurrence management): end it earlier, make it less frequent, or cancel all future lessons. Each only takes lessons
 * away, as one batch of cancellations; "future" excludes today's lesson. Nothing is charged in MVP; a lesson inside the
 * notice period makes it a late cancellation, and the coach is told (when emails exist).
 *
 * <p>A change claims the series header first (as read, with no other change in progress), so a second window is refused
 * before it cancels anything; the new end or {@code ENDED} is saved, releasing the claim, only once every date it takes
 * away is cancelled.
 */
public final class RecurrenceService {

    /** What the change did. {@code late}: a cancelled lesson was inside its notice period. */
    public record Changed(int cancelled, boolean late, String coachFirstName, String studentName, Recurrence after) {
    }

    /** B4 (owner, 2026-11-09): the change page offers only "Cancel all future lessons" while the series is shared. */
    static final String SHARED = "This series is shared, so you can only cancel it here. Ending it earlier and making it less"
            + " frequent come back once no lesson still to come is shared.";

    /**
     * How long a change's claim on the series holds: past this, the request that made it is taken to have died, so a
     * series is never locked for good. Five minutes: far longer than any API request can run (API Gateway stops at 29
     * seconds), short enough that a family trying again soon after a failure isn't held up for long.
     */
    static final Duration ABANDONED = Duration.ofMinutes(5);

    private final ClientLinks links;
    private final BookingRepository bookings;
    private final CancellationRepository cancels;
    private final FamilyCancels one;
    private final Clock clock;

    public RecurrenceService(ClientLinks links, BookingRepository bookings, CancellationRepository cancels, Clock clock) {
        this(links, bookings, cancels, clock, SeatEvents.NONE);
    }

    public RecurrenceService(ClientLinks links, BookingRepository bookings, CancellationRepository cancels, Clock clock, SeatEvents events) {
        this.links = links;
        this.bookings = bookings;
        this.cancels = cancels;
        this.one = new FamilyCancels(cancels, events);
        this.clock = clock;
    }

    public Changed change(ClientContext ctx, String coachId, String recurrenceId, String change, String newEnd, Integer newInterval) {
        Recurrence.Change kind;
        try {
            kind = Recurrence.Change.valueOf(change == null ? "" : change);
        } catch (IllegalArgumentException error) {
            throw DomainException.invalid("change", "Choose how to change it.");
        }
        Recurrence recurrence = bookings.recurrences().list(ctx).stream()
                .filter(candidate -> candidate.coachId().equals(coachId) && candidate.recurrenceId().equals(recurrenceId))
                .findFirst()
                .orElseThrow(() -> DomainException.noSuchItem("That repeating lesson couldn’t be found."));
        if (recurrence.status() == Recurrence.Status.ENDED) {
            throw DomainException.conflict("That repeating lesson has ended.");
        }
        LinkedSkater skater = links.requireActive(ctx, coachId, recurrence.studentId(), "cancel");
        String zone = bookings.coach(ctx, skater.coach()).orElseThrow(() -> DomainException.noSuchItem("That coach couldn’t be found.")).coachTimezone();
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, ZoneId.of(zone));
        List<Seat> future = bookings.familySeats(ctx, today.plusDays(1), Weeks.storeUntil(today)).stream()
                .filter(seat -> recurrenceId.equals(seat.recurrenceId()) && seat.coachId().equals(coachId) && seat.seatStatus() == Seat.Status.BOOKED
                        && seat.startsAtUtc().isAfter(now))
                .sorted(Comparator.comparing(Seat::lessonDate)).toList();
        Map<String, AvailableTime> times = bookings.timesAt(ctx, skater.coach(),
                future.stream().map(seat -> LessonTime.key(seat.lessonDate(), seat.startTime())).toList());
        // A series is shared while any lesson still to come has another skater, joined or invited (B4; ADR-031 d9).
        boolean shared = future.stream().map(seat -> times.get(LessonTime.key(seat.lessonDate(), seat.startTime())))
                .anyMatch(time -> time != null && time.seatsTaken() >= 2);
        if (shared && kind != Recurrence.Change.STOP) {
            throw DomainException.conflict(SHARED);
        }
        LocalDate end = date(newEnd);
        List<LocalDate> cut = recurrence.cancels(kind, end, newInterval, future.stream().map(Seat::lessonDate).toList(), today);
        List<Seat> going = future.stream().filter(seat -> cut.contains(seat.lessonDate())).toList();

        Recurrence after = recurrence.after(kind, end, newInterval);

        // Claimed before anything is cancelled, so a change from another window is refused before it cancels too.
        String changeId = UUID.randomUUID().toString();
        if (!bookings.recurrences().claim(ctx, recurrence, changeId, now, now.minus(ABANDONED))) {
            throw DomainException.conflict(CancellationService.CHANGED);
        }
        int done = 0;
        boolean late = false;
        List<Seat> stillBooked = new ArrayList<>();
        List<String> withdrawn = new ArrayList<>();
        ChangeBatch batch = null;
        boolean finished = false;
        try {
            if (!going.isEmpty()) {
                batch = new ChangeBatch(UUID.randomUUID().toString(), now, ChangeBatch.Source.RECURRENCE, ChangeBatch.By.CLIENT,
                        ctx.clientId(), going.get(0).lessonDate(), going.get(going.size() - 1).lessonDate(), going.size(), 1,
                        ChangeBatch.Execution.PLANNED);
                cancels.startForFamily(ctx, skater, batch);
                for (Seat seat : going) {
                    // Each date follows the shared-lesson rules on its own: a withdrawn invitation, or a leave in time or late.
                    // One retry, read again, as for one lesson: a booking or cancel by someone else on a shared time can change it.
                    FamilyCancels.Done outcome = cancelOne(ctx, skater, seat, times.get(LessonTime.key(seat.lessonDate(), seat.startTime())), batch, now);
                    if (outcome == null) {
                        Optional<Seat> fresh = cancels.ownSeat(ctx, skater, seat.lessonDate(), seat.startTime());
                        if (fresh.isEmpty() || fresh.get().seatStatus() != Seat.Status.BOOKED || fresh.get().hasStarted(now)) {
                            continue; // cancelled, checked in or started meanwhile: no longer a booked lesson to come
                        }
                        String key = LessonTime.key(seat.lessonDate(), seat.startTime());
                        outcome = cancelOne(ctx, skater, fresh.get(), bookings.timesAt(ctx, skater.coach(), List.of(key)).get(key), batch, now);
                        if (outcome == null) {
                            stillBooked.add(seat);
                            continue;
                        }
                    }
                    done++;
                    late |= outcome.late();
                    if (outcome.withdrawn() != null) {
                        withdrawn.add(outcome.withdrawn());
                    }
                }
                cancels.finishForFamily(ctx, skater, batch.executed(done, done > 0 ? 1 : 0));
                finished = true;
                one.markWithdrawn(ctx, skater, withdrawn, now);
            }
        } catch (RuntimeException failure) {
            // A failure part-way (a throttled read or write, say): the dates already cancelled are reported and emailed as
            // usual, and the series is let go at once rather than staying claimed for ABANDONED, so trying again works.
            if (batch != null && !finished) {
                try {
                    cancels.finishForFamily(ctx, skater, batch.executed(done, done > 0 ? 1 : 0));
                } catch (RuntimeException cleanupFailure) {
                    failure.addSuppressed(cleanupFailure);
                }
            }
            try {
                one.markWithdrawn(ctx, skater, withdrawn, now); // the dates already withdrawn are emailed as usual
            } catch (RuntimeException cleanupFailure) {
                failure.addSuppressed(cleanupFailure);
            }
            try {
                bookings.recurrences().release(ctx, recurrence, changeId);
            } catch (RuntimeException cleanupFailure) {
                failure.addSuppressed(cleanupFailure);
            }
            throw failure;
        }
        // The new end or ENDED is saved only once no lesson it takes away is still booked; otherwise the series stays as
        // it was, and the family is told to try again.
        if (!stillBooked.isEmpty()) {
            bookings.recurrences().release(ctx, recurrence, changeId);
            throw DomainException.conflict(CancellationService.CHANGED);
        }
        if (!bookings.recurrences().save(ctx, after, changeId)) {
            throw DomainException.conflict(CancellationService.CHANGED);
        }
        return new Changed(done, late, skater.coachFirstName(), skater.studentName(), after);
    }

    /** One date's cancel; null if its lesson time is gone or changed since it was read. */
    private FamilyCancels.Done cancelOne(ClientContext ctx, LinkedSkater skater, Seat seat, AvailableTime time, ChangeBatch batch, Instant now) {
        if (time == null) {
            return null;
        }
        FamilyCancels.Done outcome = one.cancel(ctx, skater, seat, time, batch, null, now);
        return outcome.done() ? outcome : null;
    }

    private static LocalDate date(String text) {
        try {
            return text == null || text.isBlank() ? null : LocalDate.parse(text);
        } catch (DateTimeParseException error) {
            throw DomainException.invalid("endDate", "Pick a new last date.");
        }
    }
}
