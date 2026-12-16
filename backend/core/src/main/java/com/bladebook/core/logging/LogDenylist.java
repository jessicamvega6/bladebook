package com.bladebook.core.logging;

import java.util.Set;

/**
 * The "never log" denylist (Open-Pending section 9; ADR-MASTER section 19, payment handles added 2026-11-30): the fields
 * whose values must never reach a log line. Contact details, names, the coach's and skaters' codes, registration numbers,
 * payment instructions and payment handles. {@code LogDenylistTest} fails the build if any log call names one.
 */
public final class LogDenylist {

    public static final Set<String> FIELDS = Set.of(
            // contact details
            "clientEmail", "loginEmail", "businessEmail", "pendingBusinessEmail", "coachBusinessEmail", "newEmail",
            "clientPhone", "phoneLast4",
            // names
            "studentName", "leftStudentName", "clientName", "familyName", "firstName", "lastName", "fullName", "displayName",
            "coachName", "coachFirstName", "coachLastName", "memberName", "partnerName", "inviterSkater", "inviterName",
            "invitedByName", "inviteeName", "fromName",
            // codes and registration numbers
            "coachCode", "shareCode", "skaterCode", "registrationNumber",
            // payment instructions and handles
            "paymentInstructions", "venmoHandle", "paypalHandle", "cashappHandle");

    /**
     * Fields whose names are also everyday words ("email not accepted", an {@code Email} being sent): a log call is
     * refused only for reading one ({@code .email()}, {@code getPhone}, {@code "email"} as a key), not for the word.
     */
    public static final Set<String> READ_ONLY_MATCH = Set.of("email", "phone");

    private LogDenylist() {
    }
}
