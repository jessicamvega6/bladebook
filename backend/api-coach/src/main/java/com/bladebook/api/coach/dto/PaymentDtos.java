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
     * {@code paidAt}: when it was marked paid, only when paid; the page sends it back with a write, with the status.
     */
    public record RowDto(String date, String startTime, int durationMinutes, String studentId, String fullName, String familyName,
                         String relationship, String attendance, int amountMinor, String currency, String status, String paidVia,
                         String paidViaOther, List<String> sharedWith, Integer closedYear, boolean viewOnly, String paidAt) {
        public static RowDto of(PaymentService.Row r) {
            return new RowDto(r.date().toString(), r.startTime().toString(), r.durationMinutes(), r.studentId(), r.fullName(), r.familyName(),
                    r.relationship() == null ? null : r.relationship().name(), r.attendance().name(), r.amountMinor(), r.currency(),
                    r.status().name(), r.paidVia() == null ? null : r.paidVia().name(), r.paidViaOther(), r.sharedWith(), r.closedYear(), r.viewOnly(),
                    r.paidAt() == null ? null : r.paidAt().toString());
        }
    }

    public record TotalsDto(Map<String, Long> unpaid, int unpaidCount, Map<String, Long> paid, int paidCount, int noShows,
                            Map<String, Long> noShowsUnpaid, int notRecorded) {
    }

    /** {@code thisYear}: the year it is now in the coach's time zone. */
    public record ViewDto(List<RowDto> rows, TotalsDto totals, List<String> choices, String currency, int thisYear) {
        public static ViewDto of(PaymentService.View v) {
            PaymentService.Totals t = v.totals();
            return new ViewDto(v.rows().stream().map(RowDto::of).toList(),
                    new TotalsDto(t.unpaid(), t.unpaidCount(), t.paid(), t.paidCount(), t.noShows(), t.noShowsUnpaid(), t.notRecorded()),
                    v.choices().stream().map(Enum::name).toList(), v.currency(), v.thisYear());
        }
    }

    /**
     * One skater's lesson; {@code paidVia} and {@code paidViaOther} only when marking paid. {@code seen}: the lesson as the page showed it; if it
     * has changed since, the write is refused (409) and the page reloads.
     */
    public record SeatBody(String date, String startTime, String studentId, String paidVia, String paidViaOther, Seen seen) {
    }

    /** {@code status} as shown; {@code paidAt} and {@code paidVia} as shown on a paid lesson, otherwise null. */
    public record Seen(String status, String paidAt, String paidVia) {
    }
}
