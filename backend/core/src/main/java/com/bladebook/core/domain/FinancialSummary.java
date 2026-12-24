package com.bladebook.core.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Currency;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalInt;

/**
 * The coach's financial page and its summary download (ADR-MASTER section 12 "Financial page").
 * Gross is money received: seats marked paid, at their share, which in MVP includes a no-show marked paid
 * (the missed-lesson fee collected). Waived and unpaid are left out. A lesson counts in the year and month of its
 * lesson date. Rink fees are Phase 2.
 *
 * <p>A finished year is closed: it closes at midnight starting January 1 in the coach's time zone, and nothing paid
 * after that changes it. A lesson from a closed year marked paid later counts in the year and month it was marked
 * paid, flagged as for an earlier year ({@code earlierLessons}, {@code earlierGross}; owner, 2026-11-13).
 *
 * <p>Since Batch 26 a closed year's figures are saved once ({@link #saved}),
 * and a payment undone after the year it counted in has closed is a correction ({@link Correction}): it takes its
 * amount off the month it was undone, flagged as for an earlier year ({@code undoneLessons}, {@code undoneGross}).
 */
public final class FinancialSummary {

    /**
     * One skater's lesson that has happened, or a family's late cancellation ({@code lateCancel}, Batch 36): a paid one
     * counts in gross in the month of its lesson, never as a paid lesson (owner, 2026-12-21). {@code paidAt} only when paid.
     * {@code feeMinor}: the late-payment fee within {@code amountMinor}, 0 if none (Batch 38).
     */
    public record Entry(LocalDate lessonDate, int amountMinor, String currency, Payment.Status status, Instant paidAt, boolean lateCancel, int feeMinor) {

        public Entry(LocalDate lessonDate, int amountMinor, String currency, Payment.Status status, Instant paidAt, boolean lateCancel) {
            this(lessonDate, amountMinor, currency, status, paidAt, lateCancel, 0);
        }

        public Entry(LocalDate lessonDate, int amountMinor, String currency, Payment.Status status, Instant paidAt) {
            this(lessonDate, amountMinor, currency, status, paidAt, false);
        }
    }

    /**
     * A payment undone after the year it counted in had closed (Batch 26): {@code at} is when it was undone, which puts
     * it in that year and month; {@code lessonDate} is the lesson's. The amount is what the payment had counted.
     */
    public record Correction(Instant at, LocalDate lessonDate, int amountMinor, String currency, boolean lateCancel) {

        public Correction(Instant at, LocalDate lessonDate, int amountMinor, String currency) {
            this(at, lessonDate, amountMinor, currency, false);
        }
    }

    /**
     * One month. {@code hasLessons}: any of its own lessons that happened, paid or not. {@code paidLessons} and
     * {@code gross} include the earlier years' lessons paid this month, which {@code earlierLessons} and
     * {@code earlierGross} count again on their own. {@code gross} is net of {@code undoneGross}, the earlier years'
     * payments undone this month, and {@code paidLessons} is net of {@code undoneLessons} but never below zero (owner,
     * 2026-11-16): a month with an undo and nothing else paid shows 0, however it was read. {@code lateGross}: the late
     * cancellations whose lesson was this month that have been paid, already in {@code gross} (Batch 36); only the
     * download shows it on its own (owner, 2026-12-21). {@code feeGross}: the late-payment fees within {@code gross}, in the month
     * their lessons count in (Batch 38); a payment undone later shows in {@code undoneGross}, not here. Amounts per currency, never added across.
     */
    public record Month(YearMonth month, boolean hasLessons, int paidLessons, Map<String, Long> gross, Map<String, Long> unpaid,
                        int earlierLessons, Map<String, Long> earlierGross, int undoneLessons, Map<String, Long> undoneGross,
                        Map<String, Long> lateGross, Map<String, Long> feeGross) {

        public Month {
            paidLessons = Math.max(0, paidLessons);
            gross = Map.copyOf(gross);
            unpaid = Map.copyOf(unpaid);
            earlierGross = Map.copyOf(earlierGross);
            undoneGross = Map.copyOf(undoneGross);
            lateGross = Map.copyOf(lateGross);
            feeGross = Map.copyOf(feeGross);
        }

        /** A month from before Batch 36, or saved then: no late cancellations. */
        public Month(YearMonth month, boolean hasLessons, int paidLessons, Map<String, Long> gross, Map<String, Long> unpaid,
                     int earlierLessons, Map<String, Long> earlierGross, int undoneLessons, Map<String, Long> undoneGross) {
            this(month, hasLessons, paidLessons, gross, unpaid, earlierLessons, earlierGross, undoneLessons, undoneGross, Map.of(), Map.of());
        }
    }

    /** A year: January to this month (this year) or to December (a closed year). {@code paidLessons}: the months' summed. */
    public record Summary(int year, boolean closed, LocalDate today, List<Month> months, int paidLessons, Map<String, Long> gross,
                          Map<String, Long> unpaid, int earlierLessons, Map<String, Long> earlierGross, int undoneLessons,
                          Map<String, Long> undoneGross, Map<String, Long> lateGross, Map<String, Long> feeGross) {

        public Summary {
            months = List.copyOf(months);
            gross = Map.copyOf(gross);
            unpaid = Map.copyOf(unpaid);
            earlierGross = Map.copyOf(earlierGross);
            undoneGross = Map.copyOf(undoneGross);
            lateGross = Map.copyOf(lateGross);
            feeGross = Map.copyOf(feeGross);
        }
    }

    static final String WHICH_YEAR = "Pick this year or last year.";

    private FinancialSummary() {
    }

    /** MVP shows this year and downloads this year or last; past years on screen are Phase 2. */
    public static void checkYear(int year, LocalDate today) {
        if (year != today.getYear() && year != today.getYear() - 1) {
            throw DomainException.invalid("year", WHICH_YEAR);
        }
    }

    /** Midnight starting January 1 of {@code year + 1} in the coach's time zone: when {@code year} closes. */
    public static Instant closesAt(int year, ZoneId coachZone) {
        return LocalDate.of(year + 1, 1, 1).atStartOfDay(coachZone).toInstant();
    }

    /**
     * The year a payment counted in: its lesson's year when paid before that year closed (or with no {@code paidAt},
     * as written before Batch 8), the next year when paid during it; none when paid later still, since the page reads
     * only this year's and last year's lessons (G-39, Batch 27).
     */
    public static OptionalInt countedIn(LocalDate lessonDate, Instant paidAt, ZoneId coachZone) {
        int year = lessonDate.getYear();
        if (paidAt == null || paidAt.isBefore(closesAt(year, coachZone))) {
            return OptionalInt.of(year);
        }
        return paidAt.isBefore(closesAt(year + 1, coachZone)) ? OptionalInt.of(year + 1) : OptionalInt.empty();
    }

    /** {@link #of(int, List, List, ZoneId, LocalDate)} with no corrections. */
    public static Summary of(int year, List<Entry> entries, ZoneId coachZone, LocalDate today) {
        return of(year, entries, List.of(), coachZone, today);
    }

    /**
     * {@code entries}: the year's own lessons, and any earlier year's lessons that might have been paid during it
     * (they count only if marked paid between this year's start and its close). {@code corrections}: any undone
     * payments that might have been undone during it (they count only if undone between this year's start and close).
     */
    public static Summary of(int year, List<Entry> entries, List<Correction> corrections, ZoneId coachZone, LocalDate today) {
        boolean closed = year < today.getYear();
        Instant opensAt = closesAt(year - 1, coachZone);
        Instant closedAt = closesAt(year, coachZone);
        int last = closed ? 12 : today.getMonthValue();
        List<Month> months = new ArrayList<>();
        for (int monthNumber = 1; monthNumber <= last; monthNumber++) {
            YearMonth ym = YearMonth.of(year, monthNumber);
            boolean has = false;
            int paid = 0;
            int earlier = 0;
            int undone = 0;
            List<Payment.Amount> grossAmounts = new ArrayList<>();
            List<Payment.Amount> unpaidAmounts = new ArrayList<>();
            List<Payment.Amount> eg = new ArrayList<>();
            List<Payment.Amount> ug = new ArrayList<>();
            List<Payment.Amount> lateAmounts = new ArrayList<>();
            List<Payment.Amount> feeAmounts = new ArrayList<>();
            for (Entry entry : entries) {
                Payment.Amount amount = new Payment.Amount(entry.amountMinor(), entry.currency());
                List<Payment.Amount> fee = entry.feeMinor() == 0 ? List.of() : List.of(new Payment.Amount(entry.feeMinor(), entry.currency()));
                int lesson = entry.lateCancel() ? 0 : 1; // a late cancellation is never counted as a paid lesson
                if (entry.lessonDate().getYear() < year) {
                    if (entry.status() == Payment.Status.PAID && entry.paidAt() != null && !entry.paidAt().isBefore(opensAt)
                            && entry.paidAt().isBefore(closedAt) && YearMonth.from(entry.paidAt().atZone(coachZone)).equals(ym)) {
                        paid += lesson;
                        earlier += lesson;
                        grossAmounts.add(amount);
                        eg.add(amount);
                        feeAmounts.addAll(fee);
                    }
                    continue;
                }
                if (!YearMonth.from(entry.lessonDate()).equals(ym)) {
                    continue;
                }
                has = true;
                if (entry.status() == Payment.Status.PAID && (entry.paidAt() == null || entry.paidAt().isBefore(closedAt))) {
                    paid += lesson;
                    grossAmounts.add(amount);
                    feeAmounts.addAll(fee);
                    if (entry.lateCancel()) {
                        lateAmounts.add(amount);
                    }
                } else if (entry.status() == Payment.Status.UNPAID) {
                    unpaidAmounts.add(amount);
                }
            }
            for (Correction correction : corrections) {
                if (!correction.at().isBefore(opensAt) && correction.at().isBefore(closedAt)
                        && YearMonth.from(correction.at().atZone(coachZone)).equals(ym)) {
                    undone += correction.lateCancel() ? 0 : 1;
                    grossAmounts.add(new Payment.Amount(-correction.amountMinor(), correction.currency()));
                    ug.add(new Payment.Amount(correction.amountMinor(), correction.currency()));
                }
            }
            months.add(new Month(ym, has, paid - undone, Payment.totals(grossAmounts), Payment.totals(unpaidAmounts), earlier,
                    Payment.totals(eg), undone, Payment.totals(ug), Payment.totals(lateAmounts), Payment.totals(feeAmounts)));
        }
        return totals(year, closed, today, months, true);
    }

    /**
     * A closed year as saved when it closed (Batch 26): its twelve months, read back with the year's totals added up.
     * "Still unpaid" is this year's figure only, so a saved year has none.
     */
    public static Summary saved(int year, List<Month> months, LocalDate today) {
        if (year >= today.getYear()) {
            throw new IllegalArgumentException("Only a finished year is saved: " + year);
        }
        if (months.size() != 12) {
            throw new IllegalArgumentException("A saved year has twelve months, not " + months.size());
        }
        List<Month> out = new ArrayList<>();
        for (Month month : months) {
            out.add(new Month(month.month(), month.hasLessons(), month.paidLessons(), month.gross(), Map.of(),
                    month.earlierLessons(), month.earlierGross(), month.undoneLessons(), month.undoneGross(), month.lateGross(), month.feeGross()));
        }
        return totals(year, true, today, out, false);
    }

    private static Summary totals(int year, boolean closed, LocalDate today, List<Month> months, boolean withUnpaid) {
        int paidLessons = 0;
        int earlierLessons = 0;
        int undoneLessons = 0;
        Map<String, Long> gross = new HashMap<>();
        Map<String, Long> unpaid = new HashMap<>();
        Map<String, Long> earlierGross = new HashMap<>();
        Map<String, Long> undoneGross = new HashMap<>();
        Map<String, Long> lateGross = new HashMap<>();
        Map<String, Long> feeGross = new HashMap<>();
        for (Month month : months) {
            paidLessons += month.paidLessons();
            earlierLessons += month.earlierLessons();
            undoneLessons += month.undoneLessons();
            month.gross().forEach((currency, minor) -> gross.merge(currency, minor, Long::sum));
            if (withUnpaid) {
                month.unpaid().forEach((currency, minor) -> unpaid.merge(currency, minor, Long::sum));
            }
            month.earlierGross().forEach((currency, minor) -> earlierGross.merge(currency, minor, Long::sum));
            month.undoneGross().forEach((currency, minor) -> undoneGross.merge(currency, minor, Long::sum));
            month.lateGross().forEach((currency, minor) -> lateGross.merge(currency, minor, Long::sum));
            month.feeGross().forEach((currency, minor) -> feeGross.merge(currency, minor, Long::sum));
        }
        return new Summary(year, closed, today, months, paidLessons, gross, unpaid, earlierLessons, earlierGross, undoneLessons,
                undoneGross, lateGross, feeGross);
    }

    /**
     * The summary download: one row per month with the paid lessons and gross received (net of undos), then the
     * year's totals. No skater names or personal data. Amounts in {@code currency}, as decimals. The fourth column is
     * what was paid this month for lessons in earlier years (owner, 2026-11-13); the fifth, what was taken off for
     * earlier years' lessons marked unpaid this month (owner, 2026-11-16). Both are positive. Their headers name the
     * years ("Paid in 2026 for 2025 lessons"; owner, 2026-11-25): only last year's lessons can be paid late or
     * undone (Batch 27). The sixth, the late cancellations paid, in the month of the lesson, already in gross (Batch 36;
     * owner, 2026-12-21).
     */
    public static String csv(Summary summary, String currency) {
        StringBuilder out = new StringBuilder();
        int year = summary.year();
        line(out, "Month", "Paid lessons", "Gross received (" + currency + ")",
                "Paid in " + year + " for " + (year - 1) + " lessons (" + currency + ")",
                "Taken off in " + year + " for " + (year - 1) + " lessons marked unpaid (" + currency + ")",
                "Late cancellations paid (" + currency + ")", "Late Payment fee (" + currency + ")");
        for (Month month : summary.months()) {
            String label = month.month().getMonth().getDisplayName(TextStyle.FULL, Locale.US) + " " + summary.year();
            if (!summary.closed() && month.month().equals(YearMonth.from(summary.today()))) {
                label += " (to " + summary.today().getMonth().getDisplayName(TextStyle.SHORT, Locale.US) + " "
                        + summary.today().getDayOfMonth() + ")";
            }
            line(out, label, String.valueOf(month.paidLessons()), decimal(month.gross().getOrDefault(currency, 0L), currency),
                    decimal(month.earlierGross().getOrDefault(currency, 0L), currency),
                    decimal(month.undoneGross().getOrDefault(currency, 0L), currency),
                    decimal(month.lateGross().getOrDefault(currency, 0L), currency),
                    decimal(month.feeGross().getOrDefault(currency, 0L), currency));
        }
        line(out, summary.year() + (summary.closed() ? " total" : " to date"), String.valueOf(summary.paidLessons()),
                decimal(summary.gross().getOrDefault(currency, 0L), currency),
                decimal(summary.earlierGross().getOrDefault(currency, 0L), currency),
                decimal(summary.undoneGross().getOrDefault(currency, 0L), currency),
                decimal(summary.lateGross().getOrDefault(currency, 0L), currency),
                decimal(summary.feeGross().getOrDefault(currency, 0L), currency));
        return out.toString();
    }

    public static String fileName(int year) {
        return "bladebook-summary-" + year + ".csv";
    }

    private static void line(StringBuilder out, String... cells) {
        out.append(String.join(",", cells)).append("\r\n");
    }

    private static String decimal(long minor, String currency) {
        int digits = Currency.getInstance(currency).getDefaultFractionDigits();
        return java.math.BigDecimal.valueOf(minor, digits).toPlainString();
    }
}
