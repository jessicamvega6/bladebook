package com.bladebook.core.domain;

/**
 * Which of the coach's own emails are switched on (Profile → Emails you get). All on until the coach switches one off.
 * A switch stops only its email: the lessons, fees and Payments page it reports on aren't affected.
 *
 * @param morning          the morning email, about 7:00 AM on days with lessons
 * @param unpaid           the weekly unpaid-lessons email
 * @param lateCancellation "A family cancelled late"
 */
public record CoachEmails(boolean morning, boolean unpaid, boolean lateCancellation) {

    public static final CoachEmails ALL_ON = new CoachEmails(true, true, true);
}
