package com.bladebook.core.domain;

import java.time.Instant;
import java.time.ZoneId;
import java.util.Objects;
import java.util.OptionalInt;

/**
 * The coach's two late-payment settings (ADR-MASTER section 4; FeatureDecriptions/Late-Payment Fee.md and Prevent
 * Booking.md): the late-payment fee and the booking block. A setting that's off holds nothing. With both on, their days
 * are the same.
 *
 * @param feeSince       when the fee was last switched on: only a lesson that ends after it can get the fee (decision 44)
 * @param acknowledgedAt when the coach acknowledged what cancelling a shared lesson costs them (Prevent Booking.md, decision 47)
 */
public record LatePaymentSettings(Integer feeMinor, Integer feeDays, Instant feeSince, Integer blockDays, Instant acknowledgedAt) {

    /** Both off: also a coach who signed up before the settings existed. */
    public static final LatePaymentSettings OFF = new LatePaymentSettings(null, null, null, null, null);

    /** What the form sends. {@code feeOn} is null while the coach hasn't chosen, which sign-up refuses (decision 14). */
    public record Request(Boolean feeOn, Integer feeMinor, Integer feeDays, boolean blockOn, Integer blockDays, boolean acknowledged) {
    }

    /** The coaches choose their own amounts and days (decision 15); these only keep a typing slip storable. */
    static final int MAX_FEE_MINOR = 99_999_999;
    static final int MAX_DAYS = 36_500;

    static final String CHOOSE = "Choose whether to charge a late-payment fee.";
    static final String AMOUNT = "Enter an amount above $0.00.";
    static final String DAYS = "Enter at least 1 day.";
    static final String SAME_DAYS = "The late-payment fee and the booking pause use the same number of days.";
    static final String ACKNOWLEDGE = "Tick the box to turn on booking pauses, or turn them off.";

    /**
     * The settings after a save. An amount or days sent with a setting that's off are dropped (decision 26). Switching the fee
     * on starts {@code feeSince} again; switching the block on needs the acknowledgement, and leaving it on keeps the
     * earlier one.
     */
    public static LatePaymentSettings of(Request request, LatePaymentSettings current, Instant now) {
        if (request == null || request.feeOn() == null) {
            throw DomainException.invalid("latePaymentFeeOn", CHOOSE);
        }
        boolean feeOn = request.feeOn();
        if (feeOn) {
            check("latePaymentFeeMinor", request.feeMinor(), AMOUNT, MAX_FEE_MINOR, "Enter a smaller amount.");
            check("latePaymentFeeDays", request.feeDays(), DAYS, MAX_DAYS, "Enter fewer days.");
        }
        if (request.blockOn()) {
            check("bookingBlockDays", request.blockDays(), DAYS, MAX_DAYS, "Enter fewer days.");
            if (feeOn && !Objects.equals(request.feeDays(), request.blockDays())) {
                throw DomainException.invalid("latePaymentFeeDays", SAME_DAYS);
            }
            if (!current.blockOn() && !request.acknowledged()) {
                throw DomainException.invalid("bookingBlockAcknowledged", ACKNOWLEDGE);
            }
        }
        return new LatePaymentSettings(feeOn ? request.feeMinor() : null, feeOn ? request.feeDays() : null,
                !feeOn ? null : current.feeOn() ? current.feeSince() : now,
                request.blockOn() ? request.blockDays() : null,
                !request.blockOn() ? null : current.blockOn() ? current.acknowledgedAt() : now);
    }

    private static void check(String field, Integer value, String tooLow, int max, String tooHigh) {
        if (value == null || value < 1) {
            throw DomainException.invalid(field, tooLow);
        }
        if (value > max) {
            throw DomainException.invalid(field, tooHigh);
        }
    }

    public boolean feeOn() {
        return feeMinor != null;
    }

    public boolean blockOn() {
        return blockDays != null;
    }

    /**
     * Whether a line still owed at {@code now} blocks its family from booking: the block is on and its days have passed.
     * Unlike the fee, it doesn't matter whether the block was on when the lesson ended.
     */
    public boolean blockDue(Instant endsAt, ZoneId coachZone, Instant now) {
        return blockOn() && !lateAt(endsAt, coachZone, blockDays).isAfter(now);
    }

    /** When a lesson that ended at {@code endsAt} is late: {@code days} calendar days on, at the same time by the coach's clock. */
    public static Instant lateAt(Instant endsAt, ZoneId coachZone, int days) {
        return endsAt.atZone(coachZone).plusDays(days).toInstant();
    }

    /** Whether a lesson that ends at {@code endsAt} can ever get the fee: the fee is on, and was before the lesson ended. */
    public boolean feeCovers(Instant endsAt) {
        return feeOn() && endsAt.isAfter(feeSince);
    }

    /** The fee a line still owed at {@code now} gets, or empty: off, not late yet, or it ended before the fee was switched on. */
    public OptionalInt feeDue(Instant endsAt, ZoneId coachZone, Instant now) {
        return feeCovers(endsAt) && !lateAt(endsAt, coachZone, feeDays).isAfter(now) ? OptionalInt.of(feeMinor) : OptionalInt.empty();
    }
}
