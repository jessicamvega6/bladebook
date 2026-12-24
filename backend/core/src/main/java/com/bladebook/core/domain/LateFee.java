package com.bladebook.core.domain;

import java.time.Instant;

/**
 * The late-payment fee added to one owed line, a seat or a late cancellation (ADR-MASTER section 12): the one amount
 * stored on it, copied from the coach's setting when added, so a later change to the setting never reaches it.
 * {@code waivedAt}: when the coach waived the fee alone, which is final; otherwise null.
 */
public record LateFee(int minor, Instant addedAt, Instant waivedAt) {

    public boolean waived() {
        return waivedAt != null;
    }

    /** The fee still owed (or paid) with the line; 0 if there is none or it was waived alone. */
    public static int counted(LateFee fee) {
        return fee == null || fee.waived() ? 0 : fee.minor();
    }

    /** What a line owes: the skater's share plus its fee. Every page, email and figure works it out here. */
    public static int owed(int shareMinor, LateFee fee) {
        return Math.addExact(shareMinor, counted(fee));
    }
}
