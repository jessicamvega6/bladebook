package com.bladebook.core.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Objects;

/**
 * One bookable time, {@code COACH#<coachId> / LESSON#<date>#<startTime>} (ADR-031 decision 1). The date
 * and start are the coach's local ones; {@code startsAtUtc} is the moment it starts. Batch 2 writes only
 * {@code OPEN} times; booking (Batch 4) and holding (Batch 5) come later.
 */
public record LessonTime(LocalDate lessonDate, LocalTime startTime, Instant startsAtUtc, String coachTz,
                         int durationMinutes, int priceMinor, String currency, int missedLessonFeeMinor,
                         int requiredNoticeHours, int maxSkaters, int seatsTaken, int blockSeq, IceType iceType,
                         long scheduleVersion, Status lessonStatus, int shareCount, List<String> joinOrder) {

    public enum Status { OPEN, BOOKED, HELD }

    public LessonTime {
        joinOrder = joinOrder == null ? List.of() : List.copyOf(joinOrder);
    }

    /** A lesson time nobody shares yet: {@code shareCount} 0, {@code joinOrder} empty. */
    public LessonTime(LocalDate lessonDate, LocalTime startTime, Instant startsAtUtc, String coachTz, int durationMinutes, int priceMinor,
                      String currency, int missedLessonFeeMinor, int requiredNoticeHours, int maxSkaters, int seatsTaken, int blockSeq,
                      IceType iceType, long scheduleVersion, Status lessonStatus) {
        this(lessonDate, startTime, startsAtUtc, coachTz, durationMinutes, priceMinor, currency, missedLessonFeeMinor, requiredNoticeHours,
                maxSkaters, seatsTaken, blockSeq, iceType, scheduleVersion, lessonStatus, 0, List.of());
    }

    /**
     * A skater's share of this price (ADR-031 decision 7), from the lesson time's own {@code shareCount} and {@code joinOrder},
     * as the family's pages work it out. A lesson time from before Batch 11 has no {@code shareCount}; then the booked seats,
     * in the order they joined, stand in for it.
     */
    public int shareFor(int price, String studentId, List<String> bookedInJoinOrder) {
        return shareCount > 0 ? PriceShare.of(price, shareCount, joinOrder, studentId)
                : PriceShare.of(price, bookedInJoinOrder.size(), bookedInJoinOrder, studentId);
    }

    /** The sort key: {@code LESSON#2026-11-09#06:00}. */
    public String key() {
        return key(lessonDate, startTime);
    }

    public static String key(LocalDate date, LocalTime start) {
        return "LESSON#" + date + "#" + start;
    }

    /** The same lesson as the schedule would make it: length, price, fee, currency, notice, skaters, block, ice. */
    public boolean sameStamps(LessonTime other) {
        return durationMinutes == other.durationMinutes && priceMinor == other.priceMinor
                && missedLessonFeeMinor == other.missedLessonFeeMinor && requiredNoticeHours == other.requiredNoticeHours
                && maxSkaters == other.maxSkaters && blockSeq == other.blockSeq && iceType == other.iceType
                && Objects.equals(currency, other.currency) && Objects.equals(startsAtUtc, other.startsAtUtc);
    }

    /**
     * Seat capacity (ADR-031 decisions 2 and 4): a time takes a new seat only while it's {@code OPEN}, hasn't
     * started, and has a place left. The booking transaction's condition is the same rule, and is the authority.
     */
    public boolean canTakeSeat(Instant now) {
        return lessonStatus == Status.OPEN && startsAtUtc.isAfter(now) && seatsTaken < maxSkaters;
    }

    public LessonTime withPrice(int price) {
        return new LessonTime(lessonDate, startTime, startsAtUtc, coachTz, durationMinutes, price, currency,
                missedLessonFeeMinor, requiredNoticeHours, maxSkaters, seatsTaken, blockSeq, iceType, scheduleVersion,
                lessonStatus, shareCount, joinOrder);
    }
}
