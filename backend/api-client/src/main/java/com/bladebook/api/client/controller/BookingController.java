package com.bladebook.api.client.controller;

import com.bladebook.api.client.dto.BookingDtos.BookBody;
import com.bladebook.api.client.dto.BookingDtos.BookResponse;
import com.bladebook.api.client.dto.BookingDtos.CancelBody;
import com.bladebook.api.client.dto.BookingDtos.CancelResponse;
import com.bladebook.api.client.dto.BookingDtos.MyBookingsResponse;
import com.bladebook.api.client.dto.BookingDtos.SeriesChangeBody;
import com.bladebook.api.client.dto.BookingDtos.SeriesChangedDto;
import com.bladebook.api.client.dto.BookingDtos.MyLessonDto;
import com.bladebook.api.client.dto.BookingDtos.PageResponse;
import com.bladebook.api.client.security.CurrentFamily;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.service.BookingService;
import com.bladebook.core.service.CancellationService;
import com.bladebook.core.service.RecurrenceService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.List;

/**
 * Booking one lesson (ADR-MASTER section 7). The coach and skater IDs come from the family's own account and
 * are checked against its links before anything is read or written; a waiting skater is refused (409) and one
 * that was never the family's is a plain 404.
 */
@RestController
public class BookingController {

    private final BookingService bookings;
    private final CancellationService cancellations;
    private final RecurrenceService series;

    public BookingController(BookingService bookings, CancellationService cancellations, RecurrenceService series) {
        this.bookings = bookings;
        this.cancellations = cancellations;
        this.series = series;
    }

    /** Changes a repeating booking: end it earlier, make it less frequent, or stop it. Only ever cancels lessons. */
    @PostMapping("/api/client/series/change")
    public SeriesChangedDto changeSeries(@AuthenticationPrincipal Jwt jwt, @RequestBody SeriesChangeBody body) {
        return SeriesChangedDto.of(series.change(CurrentFamily.of(jwt), body.coachId(), body.recurrenceId(), body.change(), body.endDate(),
                body.intervalWeeks()));
    }

    /** One coach's lesson times for one skater, across the whole booking window. */
    @GetMapping("/api/client/booking")
    public PageResponse page(@AuthenticationPrincipal Jwt jwt, @RequestParam String coachId, @RequestParam String studentId) {
        return PageResponse.of(bookings.page(CurrentFamily.of(jwt), coachId, studentId));
    }

    /** Books each pick with one coach. A taken or vanished time is reported, never retried for another. */
    @PostMapping("/api/client/bookings")
    public BookResponse book(@AuthenticationPrincipal Jwt jwt, @RequestBody BookBody body) {
        return BookResponse.of(bookings.book(CurrentFamily.of(jwt), body.toRequest(), body.shareCode()));
    }

    /** My bookings: every lesson not started yet, with its price, and the last four that have. */
    @GetMapping("/api/client/bookings")
    public MyBookingsResponse myBookings(@AuthenticationPrincipal Jwt jwt) {
        return MyBookingsResponse.of(bookings.myBookings(CurrentFamily.of(jwt)));
    }

    /** Cancels one of the family's own lessons. Asking again for one already gone answers {@code ALREADY_CANCELLED}. */
    @PostMapping("/api/client/bookings/cancel")
    public CancelResponse cancel(@AuthenticationPrincipal Jwt jwt, @RequestBody CancelBody body) {
        return CancelResponse.of(cancellations.cancel(CurrentFamily.of(jwt), body.coachId(), body.studentId(),
                date(body.date()), time(body.startTime())));
    }

    private static LocalDate date(String text) {
        try {
            return LocalDate.parse(text);
        } catch (DateTimeParseException | NullPointerException error) {
            throw DomainException.invalid("date", "That date isn’t valid.");
        }
    }

    private static LocalTime time(String text) {
        try {
            return LocalTime.parse(text);
        } catch (DateTimeParseException | NullPointerException error) {
            throw DomainException.invalid("startTime", "That time isn’t valid.");
        }
    }

    /** The family's lessons from today on, with every coach: Home's Today and Coming up. */
    @GetMapping("/api/client/lessons")
    public List<MyLessonDto> lessons(@AuthenticationPrincipal Jwt jwt) {
        return bookings.upcoming(CurrentFamily.of(jwt)).stream().map(MyLessonDto::of).toList();
    }
}
