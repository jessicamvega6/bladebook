package com.bladebook.api.client.dto;

import com.bladebook.core.domain.PaymentReport;
import com.bladebook.core.domain.PaymentTypes;
import com.bladebook.core.service.FamilyPaymentService;

import java.util.Arrays;
import java.util.List;

/** The family's Payments page (Batch 34). Amounts are minor units, each with its currency; never a total across coaches. */
public final class PaymentDtos {

    private PaymentDtos() {
    }

    /** {@code via}: CASH, CASHAPP, VENMO, PAYPAL or OTHER. */
    public record ReportDto(String via, String at) {
        static ReportDto of(PaymentReport report) {
            return report == null ? null : new ReportDto(report.via().name(), report.at().toString());
        }
    }

    /**
     * {@code status}: OWED, PENDING, PAID or WAIVED. {@code why}, only while unpaid: PRESENT, NO_SHOW, CANCELLED_LATE,
     * NOT_STARTED or NOT_RECORDED. {@code key}: sent back to report it or undo that. {@code report}: only while unpaid. {@code lateFeeMinor}: the late-payment fee already in {@code amountMinor}, or 0.
     */
    public record PaymentLessonDto(String key, String studentId, String studentName, String date, String startTime, int durationMinutes,
                            Integer amountMinor, String currency, String status, String why, boolean canPay, ReportDto report, int lateFeeMinor) {
        static PaymentLessonDto of(FamilyPaymentService.Row row) {
            return new PaymentLessonDto(row.key(), row.studentId(), row.studentName(), row.date().toString(), row.startTime().toString(),
                    row.durationMinutes(), row.amountMinor(), row.currency(), row.status().name(), row.why() == null ? null : row.why().name(),
                    row.canPay(), ReportDto.of(row.report()), row.lateFeeMinor());
        }
    }

    /** A way to pay this coach. {@code handle} is null for CASH and OTHER, which open no app. */
    public record ChoiceDto(String via, String handle) {
    }

    public record PaymentCoachDto(String coachId, String firstName, String lastName, String currency, int requiredNoticeHours,
                           String paymentInstructions, List<ChoiceDto> choices, List<PaymentLessonDto> toPay, List<PaymentLessonDto> done,
                           boolean hasOlder) {
        public static PaymentCoachDto of(FamilyPaymentService.CoachSection section) {
            return new PaymentCoachDto(section.coachId(), section.coach().firstName(), section.coach().lastName(), section.coach().currency(),
                    section.coach().requiredNoticeHours(), section.coach().paymentInstructions(),
                    section.choices().stream().map(via -> new ChoiceDto(via.name(), Arrays.stream(PaymentTypes.Type.values())
                            .filter(type -> type.name().equals(via.name())).findFirst()
                            .flatMap(type -> section.coach().payments().handle(type)).orElse(null))).toList(),
                    section.toPay().stream().map(PaymentLessonDto::of).toList(), section.done().stream().map(PaymentLessonDto::of).toList(),
                    section.hasOlder());
        }
    }

    public record PaymentLessonBody(String studentId, String key) {
        public FamilyPaymentService.LessonRef ref() {
            return new FamilyPaymentService.LessonRef(studentId, key);
        }
    }

    /** {@code totalMinor}: the total the page showed; if it's different now, nothing is reported (409). */
    public record PaymentReportBody(String coachId, List<PaymentLessonBody> lessons, String via, Long totalMinor) {
    }

    public record PaymentUndoBody(String coachId, String studentId, String key) {
    }

    /** {@code totalMinor}: what the payment app opens with. */
    public record ReportedDto(long totalMinor, String currency, ReportDto report) {
        public static ReportedDto of(FamilyPaymentService.Reported reported) {
            return new ReportedDto(reported.totalMinor(), reported.currency(), ReportDto.of(reported.report()));
        }
    }
}
