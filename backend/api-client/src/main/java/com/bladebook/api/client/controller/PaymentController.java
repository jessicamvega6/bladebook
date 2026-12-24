package com.bladebook.api.client.controller;

import com.bladebook.api.client.dto.PaymentDtos.PaymentCoachDto;
import com.bladebook.api.client.dto.PaymentDtos.PaymentLessonBody;
import com.bladebook.api.client.dto.PaymentDtos.PaymentReportBody;
import com.bladebook.api.client.dto.PaymentDtos.ReportedDto;
import com.bladebook.api.client.dto.PaymentDtos.PaymentUndoBody;
import com.bladebook.api.client.security.CurrentFamily;
import com.bladebook.core.service.FamilyPaymentService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * The family's Payments page (Batch 34): what it owes each coach, and its own reports of having paid. Nothing here marks
 * a lesson paid; the coach does that.
 */
@RestController
public class PaymentController {

    private final FamilyPaymentService payments;

    public PaymentController(FamilyPaymentService payments) {
        this.payments = payments;
    }

    /** One section per approved coach. {@code older}: paid and waived lessons from before the last 90 days too. */
    @GetMapping("/api/client/payments")
    public List<PaymentCoachDto> payments(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "false") boolean older) {
        return payments.view(CurrentFamily.of(jwt), older).stream().map(PaymentCoachDto::of).toList();
    }

    /** Reports lessons with one coach paid, all or none. */
    @PostMapping("/api/client/payments/report")
    public ReportedDto report(@AuthenticationPrincipal Jwt jwt, @RequestBody PaymentReportBody body) {
        return ReportedDto.of(payments.report(CurrentFamily.of(jwt), body.coachId(),
                body.lessons() == null ? null : body.lessons().stream().map(PaymentLessonBody::ref).toList(), body.via(), body.totalMinor()));
    }

    /** Takes one report back, until the coach marks the lesson paid or waives it. */
    @PostMapping("/api/client/payments/report/undo")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void undo(@AuthenticationPrincipal Jwt jwt, @RequestBody PaymentUndoBody body) {
        payments.undoReport(CurrentFamily.of(jwt), body.coachId(), new FamilyPaymentService.LessonRef(body.studentId(), body.key()));
    }
}
