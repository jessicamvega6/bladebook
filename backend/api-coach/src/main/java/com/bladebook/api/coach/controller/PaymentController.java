package com.bladebook.api.coach.controller;

import com.bladebook.api.coach.dto.PaymentDtos.RowDto;
import com.bladebook.api.coach.dto.PaymentDtos.SeatBody;
import com.bladebook.api.coach.dto.PaymentDtos.Seen;
import com.bladebook.api.coach.dto.PaymentDtos.ViewDto;
import com.bladebook.api.coach.security.CurrentCoach;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.service.PaymentService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;

/**
 * The coach's Payments page (ADR-MASTER section 12). BladeBook moves no money; the coach records it. A body with
 * {@code lateCancelKey} names a family's late cancellation (Batch 36) rather than a lesson.
 */
@RestController
@RequestMapping("/api/coach/payments")
public class PaymentController {

    private final PaymentService payments;

    public PaymentController(PaymentService payments) {
        this.payments = payments;
    }

    @GetMapping
    public ViewDto list(@AuthenticationPrincipal Jwt jwt, @RequestParam String from, @RequestParam String to) {
        return ViewDto.of(payments.list(CurrentCoach.of(jwt), date(from), date(to)));
    }

    /** Marks paid, or changes how a paid lesson was paid. */
    @PostMapping("/paid")
    public RowDto paid(@AuthenticationPrincipal Jwt jwt, @RequestBody SeatBody body) {
        if (body.lateCancelKey() != null) {
            return RowDto.of(payments.markLatePaid(CurrentCoach.of(jwt), body.lateCancelKey(), body.paidVia(), body.paidViaOther(), seen(body)));
        }
        return RowDto.of(payments.markPaid(CurrentCoach.of(jwt), date(body.date()), time(body.startTime()), body.studentId(),
                body.paidVia(), body.paidViaOther(), seen(body)));
    }

    /** Final (R7). */
    @PostMapping("/waive")
    public RowDto waive(@AuthenticationPrincipal Jwt jwt, @RequestBody SeatBody body) {
        if (body.lateCancelKey() != null) {
            return RowDto.of(payments.waiveLate(CurrentCoach.of(jwt), body.lateCancelKey(), seen(body)));
        }
        return RowDto.of(payments.waive(CurrentCoach.of(jwt), date(body.date()), time(body.startTime()), body.studentId(),
                seen(body)));
    }

    /** Waives the late-payment fee alone, for good; the lesson is still owed at its own price (Batch 38). */
    @PostMapping("/waive-fee")
    public RowDto waiveFee(@AuthenticationPrincipal Jwt jwt, @RequestBody SeatBody body) {
        if (body.lateCancelKey() != null) {
            return RowDto.of(payments.waiveLateFee(CurrentCoach.of(jwt), body.lateCancelKey(), seen(body)));
        }
        return RowDto.of(payments.waiveFee(CurrentCoach.of(jwt), date(body.date()), time(body.startTime()), body.studentId(),
                seen(body)));
    }

    @PostMapping("/undo")
    public RowDto undo(@AuthenticationPrincipal Jwt jwt, @RequestBody SeatBody body) {
        if (body.lateCancelKey() != null) {
            return RowDto.of(payments.undoLate(CurrentCoach.of(jwt), body.lateCancelKey(), seen(body)));
        }
        return RowDto.of(payments.undo(CurrentCoach.of(jwt), date(body.date()), time(body.startTime()), body.studentId(),
                seen(body)));
    }

    /** What the page showed: every write is made only while the lesson is still as shown. */
    private static PaymentService.Seen seen(SeatBody body) {
        try {
            Seen shown = body.seen();
            return new PaymentService.Seen(Payment.Status.valueOf(shown.status()),
                    shown.paidAt() == null ? null : Instant.parse(shown.paidAt()),
                    shown.paidVia() == null ? null : Payment.Via.valueOf(shown.paidVia()),
                    shown.lateFeeMinor() == null ? 0 : shown.lateFeeMinor());
        } catch (IllegalArgumentException | DateTimeParseException | NullPointerException error) {
            throw DomainException.invalid("status", "Reload the page and try again.");
        }
    }

    private static LocalDate date(String text) {
        try {
            return LocalDate.parse(text);
        } catch (DateTimeParseException | NullPointerException error) {
            throw DomainException.invalid("date", "Pick a date from the calendar.");
        }
    }

    private static LocalTime time(String text) {
        try {
            return LocalTime.parse(text);
        } catch (DateTimeParseException | NullPointerException error) {
            throw DomainException.invalid("startTime", "That time isn’t valid.");
        }
    }
}
