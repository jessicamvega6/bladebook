package com.bladebook.core.domain;

/**
 * A rule the request broke. The API layer turns {@link Reason} into an HTTP status. Messages are
 * written for the coach to read, and never echo back what was typed.
 */
public final class DomainException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    /** Why the request was refused. */
    public enum Reason {
        INVALID, NOT_FOUND, CONFLICT,
        /** An item that was never the caller's: a plain "not found" that doesn't confirm it exists (ADR-MASTER section 16). */
        NO_SUCH_ITEM,
        /** The family is blocked from booking with this coach (Prevent Booking.md): the website adds Go to Payments. */
        BOOKING_PAUSED
    }

    private final Reason reason;
    private final String field;

    private DomainException(Reason reason, String field, String message) {
        super(message);
        this.reason = reason;
        this.field = field;
    }

    /** A field broke a rule. {@code field} is the attribute name, so the website can mark that field. */
    public static DomainException invalid(String field, String message) {
        return new DomainException(Reason.INVALID, field, message);
    }

    public static DomainException notFound(String message) {
        return new DomainException(Reason.NOT_FOUND, null, message);
    }

    public static DomainException conflict(String message) {
        return new DomainException(Reason.CONFLICT, null, message);
    }

    /** Prevent Booking.md, decision 21's wording: no amount. */
    public static DomainException bookingPaused(String coachFirstName) {
        return new DomainException(Reason.BOOKING_PAUSED, null, BookingOutcome.pausedMessage(coachFirstName));
    }

    /** Not the caller's account missing ({@link #notFound}), but an item asked for that was never theirs. */
    public static DomainException noSuchItem(String message) {
        return new DomainException(Reason.NO_SUCH_ITEM, null, message);
    }

    public Reason reason() {
        return reason;
    }

    /** The field at fault, or {@code null}. */
    public String field() {
        return field;
    }
}
