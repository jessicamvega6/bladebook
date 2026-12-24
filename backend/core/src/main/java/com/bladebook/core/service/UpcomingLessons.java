package com.bladebook.core.service;

import com.bladebook.core.data.BookingBlockRepository.Family;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Seat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A blocked family's lessons still to come with the coach: what the keep-or-cancel question is about. */
final class UpcomingLessons {

    private UpcomingLessons() {
    }

    /** Every seat in the lessons that haven't started, by lesson time, in the order given. */
    static Map<String, List<Seat>> all(List<Seat> seats, Instant now) {
        Map<String, List<Seat>> out = new LinkedHashMap<>();
        for (Seat seat : seats) {
            if (!seat.hasStarted(now)) {
                out.computeIfAbsent(LessonTime.key(seat.lessonDate(), seat.startTime()), ignored -> new ArrayList<>()).add(seat);
            }
        }
        return out;
    }

    /** Only the lessons the family has a booked place in. */
    static Map<String, List<Seat>> of(Map<String, List<Seat>> upcoming, Family family) {
        Map<String, List<Seat>> out = new LinkedHashMap<>(upcoming);
        out.values().removeIf(seats -> own(seats, family).isEmpty());
        return out;
    }

    /** The family's own booked seats: an invitation it hasn't answered isn't a lesson, and it can still decline it. */
    static List<Seat> own(List<Seat> seats, Family family) {
        return seats.stream().filter(seat -> seat.seatStatus() == Seat.Status.BOOKED && family.clientId().equals(seat.clientId())).toList();
    }

    /** How many of the family's lessons another family has a booked place in. */
    static int shared(Map<String, List<Seat>> lessons, Family family) {
        return (int) lessons.values().stream().filter(seats -> seats.stream()
                .anyMatch(seat -> seat.seatStatus() == Seat.Status.BOOKED && !family.clientId().equals(seat.clientId()))).count();
    }
}
