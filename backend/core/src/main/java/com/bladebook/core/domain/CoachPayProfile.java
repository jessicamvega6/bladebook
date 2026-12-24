package com.bladebook.core.domain;

/**
 * What the family's Payments page reads of a coach's profile, once the coach has approved one of its skaters (ADR-MASTER
 * section 16, the allowlist): who to pay, how, and {@code paymentInstructions}, the coach's own note on paying.
 */
public record CoachPayProfile(String firstName, String lastName, String coachTimezone, String currency, int requiredNoticeHours,
                              String paymentInstructions, PaymentTypes payments) {
}
