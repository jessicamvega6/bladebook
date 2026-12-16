package com.bladebook.core.domain;

import java.time.Instant;
import java.util.Objects;
import java.util.regex.Pattern;

/**
 * A BladeBook Support ticket: someone who can't log in asks for two-step sign-in to be turned off
 * ({@code FeatureDecriptions/Support.md}, Batch 28b). Sent signed out, so nothing in it is trusted: it is only what was
 * typed, checked for shape. The owner checks it against the account by hand ({@code docs/runbooks/mfa-support.md}).
 *
 * <p>{@code memberName} and {@code memberCount} are one student and how many students for a coach, or one skater and how
 * many skaters for a family.
 */
public record SupportTicket(String ticketId, Instant createdAt, Side side, String firstName, String lastName,
                            String loginEmail, String memberName, int memberCount, String phoneLast4) {

    /** Which website the form was sent from: the coach website or its rinkside page, or the family website. */
    public enum Side { COACH, FAMILY }

    /** The most students or skaters the form accepts; a typo past it is refused rather than saved. */
    static final int MAX_COUNT = 999;
    private static final Pattern LAST4 = Pattern.compile("^[0-9]{4}$");

    public SupportTicket {
        Objects.requireNonNull(ticketId, "ticketId");
        Objects.requireNonNull(createdAt, "createdAt");
        Objects.requireNonNull(side, "side");
    }

    /** What the form sends, before it's checked. */
    public record Form(String firstName, String lastName, String email, Integer count, String memberName, String phoneLast4) {
    }

    /** Checks the form's fields and makes the ticket. Messages never repeat what was typed. */
    public static SupportTicket open(Side side, Form form, String ticketId, Instant now) {
        Objects.requireNonNull(form, "form");
        String first = ProfileRules.name("firstName", form.firstName());
        String last = ProfileRules.name("lastName", form.lastName());
        String email = ProfileRules.email("email", form.email());
        String member = ProfileRules.name("memberName", form.memberName());
        Integer count = form.count();
        if (count == null || count < 1 || count > MAX_COUNT) {
            throw DomainException.invalid("count", side == Side.COACH
                    ? "Enter how many students you have." : "Enter how many skaters you have.");
        }
        String phone = form.phoneLast4() == null ? "" : form.phoneLast4().trim();
        if (!LAST4.matcher(phone).matches()) {
            throw DomainException.invalid("phoneLast4", "Enter the last 4 digits of your phone number.");
        }
        return new SupportTicket(ticketId, now, side, first, last, email, member, count, phone);
    }
}
