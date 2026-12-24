package com.bladebook.api.coach.dto;

import com.bladebook.core.service.PaymentService;

import java.util.List;
import java.util.Map;

/** The Payments page (Batch 8). Amounts are minor units, each with its currency; totals are per currency. */
public final class PaymentDtos {

    private PaymentDtos() {
    }

    /**
     * {@code status}: UNPAID, PAID or WAIVED; {@code paidVia}: CASH, CASHAPP, VENMO, PAYPAL, OTHER or null;
     * {@code paidViaOther}: what Other was, in the coach's words, or null.
     * {@code closedYear}: on a paid lesson whose payment counted in a closed year, that year; otherwise null.
     * {@code viewOnly}: dated before January 1 of last year; only Waive is offered, on an unpaid one (G-39, Batch 27).
     * {@code bookingPause}: only on a write's answer, when it changed the family's booking pause.
     * {@code paidAt}: when it was marked paid, only when paid; the page sends it back with a write, with the status.
     */
    public record RowDto(String date, String startTime, int durationMinutes, String studentId, String fullName, String familyName,
                         String relationship, String attendance, int amountMinor, String currency, String status, String paidVia,
                         String paidViaOther, List<String> sharedWith, Integer closedYear, boolean viewOnly, String paidAt,
                         LateCancelDto lateCancel, ReportDto report, LateFeeDto lateFee, BookingPauseDto bookingPause) {
        public static RowDto of(PaymentService.Row row) {
            return new RowDto(row.date().toString(), row.startTime().toString(), row.durationMinutes(), row.studentId(),
                    row.fullName(), row.familyName(), row.relationship() == null ? null : row.relationship().name(),
                    row.attendance() == null ? null : row.attendance().name(), row.amountMinor(), row.currency(), row.status().name(),
                    row.paidVia() == null ? null : row.paidVia().name(), row.paidViaOther(), row.sharedWith(), row.closedYear(),
                    row.viewOnly(), row.paidAt() == null ? null : row.paidAt().toString(),
                    row.lateCancel() == null ? null : new LateCancelDto(row.lateCancel().key(), row.lateCancel().cancelledAt().toString(),
                            row.lateCancel().noticeHours()),
                    row.report() == null ? null : new ReportDto(row.report().via().name(), row.report().at().toString()),
                    row.fee() == null ? null : new LateFeeDto(row.fee().minor(), row.fee().waived()),
                    row.block() == null ? null : new BookingPauseDto(row.block().paused(), row.block().skaters(), row.block().lessonsCancelled()));
        }
    }

    /** The lesson's late-payment fee (Batch 38): in {@code amountMinor} already, unless the coach waived it alone. */
    public record LateFeeDto(int minor, boolean waived) {
    }

    /**
     * What marking paid, waiving or undoing did to the family's booking pause: {@code paused} true when Undo brought it back,
     * false when it was lifted. {@code skaters}: the family's, by display name. {@code lessonsCancelled}: the coach had
     * cancelled their lessons, which don't come back.
     */
    public record BookingPauseDto(boolean paused, List<String> skaters, boolean lessonsCancelled) {
    }

    /** On an unpaid lesson the family says it has paid for (Batch 34): with what, and when it said so. */
    public record ReportDto(String via, String at) {
    }

    /**
     * On a family's late cancellation only (Batch 36; its {@code attendance} is then null): the key to send back as
     * {@code lateCancelKey}, when it was cancelled in the coach's time zone, and the notice given in whole hours.
     */
    public record LateCancelDto(String key, String cancelledAt, long noticeHours) {
    }

    public record TotalsDto(Map<String, Long> unpaid, int unpaidCount, Map<String, Long> paid, int paidCount, int noShows,
                            Map<String, Long> noShowsUnpaid, int notRecorded) {
    }

    /** {@code thisYear}: the year it is now in the coach's time zone. */
    public record ViewDto(List<RowDto> rows, TotalsDto totals, List<String> choices, String currency, int thisYear) {
        public static ViewDto of(PaymentService.View view) {
            PaymentService.Totals totals = view.totals();
            return new ViewDto(view.rows().stream().map(RowDto::of).toList(),
                    new TotalsDto(totals.unpaid(), totals.unpaidCount(), totals.paid(), totals.paidCount(), totals.noShows(),
                            totals.noShowsUnpaid(), totals.notRecorded()),
                    view.choices().stream().map(Enum::name).toList(), view.currency(), view.thisYear());
        }
    }

    /**
     * One skater's lesson; {@code paidVia} and {@code paidViaOther} only when marking paid. {@code seen}: the lesson as the page showed it; if it
     * has changed since, the write is refused (409) and the page reloads.
     */
    public record SeatBody(String date, String startTime, String studentId, String paidVia, String paidViaOther, Seen seen,
                           String lateCancelKey) {
    }

    /**
     * {@code status} as shown; {@code paidAt} and {@code paidVia} as shown on a paid lesson, otherwise null.
     * {@code lateFeeMinor}: the late-payment fee in the amount shown; null or 0 if none.
     */
    public record Seen(String status, String paidAt, String paidVia, Integer lateFeeMinor) {
    }
}
