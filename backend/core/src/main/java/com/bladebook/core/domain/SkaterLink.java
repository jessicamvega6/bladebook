package com.bladebook.core.domain;

/**
 * A family's link item, {@code CLIENT#<sub> / STUDENT#<coachId>#<studentId>} (ADR-MASTER section 3):
 * one skater with one coach, the skater's status with that coach, and the coach's name copied at sign-up.
 *
 * @param bookingPaused the family is blocked from booking with this coach, as last copied from the coach's record: for showing
 *                      only, since the booking checks the record itself
 */
public record SkaterLink(String coachId, String studentId, String studentName, StudentStatus status,
                         String coachFirstName, String coachLastName, boolean bookingPaused) {

    /** A link that isn't blocked. */
    public SkaterLink(String coachId, String studentId, String studentName, StudentStatus status, String coachFirstName,
                      String coachLastName) {
        this(coachId, studentId, studentName, status, coachFirstName, coachLastName, false);
    }
}
