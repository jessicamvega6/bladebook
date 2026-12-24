package com.bladebook.core.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;

/**
 * One cancelled seat, {@code COACH#<coachId> / CANCELLED#<isoTs>#<batchId>#<seatKey>} (ADR-MASTER sections 3 and 10).
 * A seat that ends is moved, not kept: the seat is deleted and this line put in the same transaction, so the key
 * is free for the skater to book again. {@code priceMinor} is the skater's share when it was cancelled.
 *
 * <p>A cancel by the family or the coach writes its lines {@code EXECUTED}; a schedule change plans them first. {@code recurrenceId} waits for repeating bookings (Batch 9) and the
 * notification fields for the notification batch.
 *
 * <p>{@code charge} is the line's payment status, set only on a family's late cancellation (Batch 36
 * 2026-12-06): {@code UNPAID} when written, decided once with the notice period then, so a later change to the coach's
 * notice period never changes it. Null on every other line, and on every line written before Batch 36 (owner,
 * 2026-12-21: no retroactive charges). {@code timeOffName} is the time off that cancelled it, saved with the line because
 * the time off itself goes when it's deleted or expires (owner, 2026-12-21); null otherwise.
 */
public record CancellationLine(String batchId, String batchStamp, String seatKey, LocalDate lessonDate, LocalTime startTime,
                               int durationMinutes, int priceMinor, String currency, String studentId, String studentName,
                               String clientId, ChangeBatch.By cancelledBy, Instant cancelledAt, long noticeHours,
                               ChangeBatch.Execution executionStatus, Payment.Status charge, String timeOffName) {

    /** A line that isn't charged and wasn't cancelled by a time off. */
    public CancellationLine(String batchId, String batchStamp, String seatKey, LocalDate lessonDate, LocalTime startTime,
                            int durationMinutes, int priceMinor, String currency, String studentId, String studentName,
                            String clientId, ChangeBatch.By cancelledBy, Instant cancelledAt, long noticeHours,
                            ChangeBatch.Execution executionStatus) {
        this(batchId, batchStamp, seatKey, lessonDate, startTime, durationMinutes, priceMinor, currency, studentId, studentName,
                clientId, cancelledBy, cancelledAt, noticeHours, executionStatus, null, null);
    }

    /** When the lesson would have ended, by the coach's clock: what a late cancellation's late-payment days count from. */
    public Instant endsAt(java.time.ZoneId coachZone) {
        return lessonDate.atTime(startTime).atZone(coachZone).toInstant().plusSeconds(durationMinutes * 60L);
    }

    public String key() {
        return "CANCELLED#" + batchStamp + "#" + batchId + "#" + seatKey;
    }

    public CancellationLine withStatus(ChangeBatch.Execution status) {
        return new CancellationLine(batchId, batchStamp, seatKey, lessonDate, startTime, durationMinutes, priceMinor, currency,
                studentId, studentName, clientId, cancelledBy, cancelledAt, noticeHours, status, charge, timeOffName);
    }

    /** This line owed: a family's late cancellation, unpaid until the coach marks it paid or waives it. */
    public CancellationLine owed() {
        return new CancellationLine(batchId, batchStamp, seatKey, lessonDate, startTime, durationMinutes, priceMinor, currency,
                studentId, studentName, clientId, cancelledBy, cancelledAt, noticeHours, executionStatus, Payment.Status.UNPAID,
                timeOffName);
    }

    /** This line, cancelled by the time off named {@code name}. */
    public CancellationLine byTimeOff(String name) {
        return new CancellationLine(batchId, batchStamp, seatKey, lessonDate, startTime, durationMinutes, priceMinor, currency,
                studentId, studentName, clientId, cancelledBy, cancelledAt, noticeHours, executionStatus, charge, name);
    }

    /** The line for {@code seat}, cancelled now in {@code batch}. */
    public static CancellationLine of(ChangeBatch batch, Seat seat, int shareMinor, String currency, Instant now) {
        return new CancellationLine(batch.batchId(), batch.stamp(), seat.key(), seat.lessonDate(), seat.startTime(),
                seat.durationMinutes(), shareMinor, currency, seat.studentId(), seat.studentName(), seat.clientId(),
                batch.cancelledBy(), now, Notice.hoursBefore(seat.startsAtUtc(), now), ChangeBatch.Execution.EXECUTED);
    }
}
