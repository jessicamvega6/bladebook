package com.bladebook.core.domain;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Payment, per seat (ADR-MASTER section 12; ADR-003). BladeBook never moves money: the coach records that it arrived.
 * {@code UNPAID} → {@code PAID} (mark paid, optionally with how they paid) or {@code WAIVED} (mark waived). Waived is
 * final (R7, owner 2026-11-09); only a paid lesson goes back to unpaid. Only the coach sets any of it.
 */
public final class Payment {

    public enum Status { UNPAID, PAID, WAIVED }

    /** {@code paidVia}: one of the payment types the coach takes, or {@code OTHER}. */
    public enum Via { CASH, CASHAPP, VENMO, PAYPAL, OTHER }

    /**
     * The lesson-record window (ADR-017, 2026-11-17): a settled payment record is kept this many months after it was
     * settled, then the table deletes it and the archive keeps it. Used for a settled late cancellation (Batch 36).
     */
    public static final int LESSON_RECORD_MONTHS = 16;

    /** When a record settled at {@code settledAt} expires, in the table's {@code expiresAt} form: epoch seconds. */
    public static long expiresAt(java.time.Instant settledAt) {
        return settledAt.atZone(java.time.ZoneOffset.UTC).plusMonths(LESSON_RECORD_MONTHS).toEpochSecond();
    }

        /** The most a coach can type for what "Other" was (owner, 2026-11-12). */
    public static final int MAX_OTHER = 40;

    static final String WAIVED_FINAL = "A waived lesson can’t be changed.";
    static final String ALREADY = "This lesson is already %s.";

    private Payment() {
    }

    /** A seat written before Batch 8 has no {@code paymentStatus}: it is unpaid. */
    public static Status of(String stored) {
        return stored == null ? Status.UNPAID : Status.valueOf(stored);
    }

    /**
     * A lesson dated before January 1 of last year is view only (G-39; owner, 2026-11-15): it can't be marked paid, have
     * how they paid changed or be undone, because the financial page reads only this year's and last year's lessons, so
     * a payment for it would count in no year. {@code today} is the date in the coach's time zone. Waiving it is still
     * allowed (owner, 2026-11-16), so an old unpaid lesson can be settled; a waive never touches the figures.
     */
    public static boolean viewOnly(LocalDate lessonDate, LocalDate today) {
        return lessonDate.isBefore(firstEditable(today));
    }

    /** Refuses a change to a {@linkplain #viewOnly view-only} lesson. */
    public static void checkChangeable(LocalDate lessonDate, LocalDate today) {
        if (viewOnly(lessonDate, today)) {
            throw DomainException.conflict("Lessons from before "
                    + firstEditable(today).format(DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.US))
                    + " can be viewed but not changed.");
        }
    }

    private static LocalDate firstEditable(LocalDate today) {
        return LocalDate.of(today.getYear() - 1, 1, 1);
    }

    /** Mark paid: from unpaid, or on a paid lesson to change how they paid. */
    public static void checkMarkPaid(Status now) {
        if (now == Status.WAIVED) {
            throw DomainException.conflict(WAIVED_FINAL);
        }
    }

    /** Waive: only an unpaid lesson. It can't be undone. */
    public static void checkWaive(Status now) {
        if (now == Status.WAIVED) {
            throw DomainException.conflict(String.format(ALREADY, "waived"));
        }
        if (now == Status.PAID) {
            throw DomainException.conflict("This lesson is marked paid. Undo that first if it wasn’t paid.");
        }
    }

    /** Undo: only a paid lesson goes back to unpaid. */
    public static void checkUndo(Status now) {
        if (now == Status.WAIVED) {
            throw DomainException.conflict(WAIVED_FINAL);
        }
        if (now == Status.UNPAID) {
            throw DomainException.conflict(String.format(ALREADY, "unpaid"));
        }
    }

    /**
     * How they paid: blank for none; otherwise a type the coach takes, or {@code OTHER}. A stored value whose type was
     * switched off since stays valid, so editing never loses it.
     */
    public static Via via(String value, PaymentTypes coachTakes, Via stored) {
        if (value == null || value.isBlank()) {
            return null;
        }
        Via picked;
        try {
            picked = Via.valueOf(value);
        } catch (IllegalArgumentException error) {
            throw DomainException.invalid("paidVia", "Pick how they paid from the list.");
        }
        if (picked == Via.OTHER || picked == stored || coachTakes.isOn(PaymentTypes.Type.valueOf(picked.name()))) {
            return picked;
        }
        throw DomainException.invalid("paidVia", "Pick how they paid from the list.");
    }

    /**
     * What "Other" was, in the coach's words ("Zelle", "check"): optional, and kept only when {@code via} is
     * {@code OTHER}. Blank for none; refused over {@link #MAX_OTHER} characters or with a control character.
     */
    public static String other(String value, Via via) {
        String trimmed = value == null ? "" : value.trim();
        if (via != Via.OTHER || trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.length() > MAX_OTHER) {
            throw DomainException.invalid("paidViaOther", "Keep this to " + MAX_OTHER + " characters.");
        }
        if (trimmed.chars().anyMatch(Character::isISOControl)) {
            throw DomainException.invalid("paidViaOther", "This has a character it can't hold.");
        }
        return trimmed;
    }

    /** Amounts in minor units, summed per currency: never a total across currencies. */
    public static Map<String, Long> totals(List<Amount> amounts) {
        Map<String, Long> out = new LinkedHashMap<>();
        for (Amount amount : amounts) {
            out.merge(amount.currency(), (long) amount.minor(), Long::sum);
        }
        return out;
    }

    public record Amount(int minor, String currency) {
    }

    /** The choices on the Mark paid dialog: the types the coach takes, in profile order, then Other. */
    public static List<Via> choices(PaymentTypes coachTakes) {
        List<Via> out = new ArrayList<>();
        for (PaymentTypes.Type type : PaymentTypes.Type.values()) {
            if (coachTakes.isOn(type)) {
                out.add(Via.valueOf(type.name()));
            }
        }
        out.add(Via.OTHER);
        return out;
    }
}
