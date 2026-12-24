package com.bladebook.api.coach.dto;

import com.bladebook.core.domain.FinancialSummary;
import com.bladebook.core.service.FinancialService;

import java.util.List;
import java.util.Map;

/** The financial page (Batch 12). Amounts are minor units per currency; the page shows {@code currency}. Gross only. */
public final class FinancialDtos {

    private FinancialDtos() {
    }

    /**
     * {@code month}: yyyy-MM. {@code earlierGross}: the part of {@code gross} paid for lessons in earlier years.
     * {@code undoneGross}: earlier years' payments undone this month, already taken off {@code gross} (Batch 26).
     * {@code feeGross}: the late-payment fees already in {@code gross} (Batch 38).
     */
    public record MonthDto(String month, boolean hasLessons, int paidLessons, Map<String, Long> gross, Map<String, Long> unpaid,
                           int earlierLessons, Map<String, Long> earlierGross, int undoneLessons, Map<String, Long> undoneGross,
                           Map<String, Long> feeGross) {
        static MonthDto of(FinancialSummary.Month summaryMonth) {
            return new MonthDto(summaryMonth.month().toString(), summaryMonth.hasLessons(), summaryMonth.paidLessons(),
                    summaryMonth.gross(), summaryMonth.unpaid(), summaryMonth.earlierLessons(),
                    summaryMonth.earlierGross(), summaryMonth.undoneLessons(), summaryMonth.undoneGross(), summaryMonth.feeGross());
        }
    }

    /** {@code today}: the coach's date, so the page can say "to Nov 13". */
    public record YearDto(int year, boolean closed, String today, List<MonthDto> months, int paidLessons, Map<String, Long> gross,
                          Map<String, Long> unpaid, int earlierLessons, Map<String, Long> earlierGross, int undoneLessons,
                          Map<String, Long> undoneGross, Map<String, Long> feeGross, String currency) {
        public static YearDto of(FinancialService.Page page) {
            FinancialSummary.Summary summary = page.summary();
            return new YearDto(summary.year(), summary.closed(), summary.today().toString(),
                    summary.months().stream().map(MonthDto::of).toList(),
                    summary.paidLessons(), summary.gross(), summary.unpaid(), summary.earlierLessons(), summary.earlierGross(),
                    summary.undoneLessons(), summary.undoneGross(), summary.feeGross(), page.currency());
        }
    }

    /** The summary CSV, saved by the browser under {@code fileName}. */
    public record DownloadDto(String fileName, String csv) {
        public static DownloadDto of(FinancialService.Download download) {
            return new DownloadDto(download.fileName(), download.csv());
        }
    }
}
