package com.bladebook.core.domain;

/**
 * Which of the family's emails are switched on (family Profile → Emails you get). Both on until the family switches one
 * off. One choice for the whole family: it covers every coach.
 *
 * @param dayOf               the day-of reminder, the morning of each lesson day
 * @param bookingConfirmation the confirmation of each booking
 */
public record FamilyEmails(boolean dayOf, boolean bookingConfirmation) {

    public static final FamilyEmails ALL_ON = new FamilyEmails(true, true);
}
