package com.bladebook.core.service;

import com.bladebook.core.domain.LateFee;
import com.bladebook.core.accesslog.AccessLog;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.FinancialRepository;
import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.data.PaymentRepository;
import com.bladebook.core.data.PaymentRepository.OwedLine;
import com.bladebook.core.data.PaymentRepository.PaidSeat;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.StudentRepository;
import com.bladebook.core.domain.Attendance;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.BookingBlockAnswer;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.FinancialSummary;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.PaymentReport;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.StudentRecord;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.OptionalInt;

/**
 * The coach's Payments page (ADR-MASTER section 12; FeatureDecriptions/Coach Payment Section on Dashboard.md): every
 * skater's lesson that has happened in a date range, at its share of the price, with mark paid (and how they paid),
 * waive (final, R7) and undo paid. Amounts are summed per currency, never across.
 */
public final class PaymentService {

    /**
     * One skater's lesson. {@code amountMinor}: what the lesson owes, or was settled at: the skater's share of the lesson time's
     * price, plus {@code fee}, its late-payment fee (null if none), unless that was waived alone. {@code paidAt} only when
     * paid. {@code closedYear}: on a paid lesson whose payment counted in a year that has closed, that year, so the page
     * can warn before an undo (owner, 2026-11-16); otherwise null. {@code viewOnly}: dated before January 1 of last year in
     * the coach's time zone, so it can't be marked paid, have how they paid changed or be undone; an unpaid one can still
     * be waived (G-39, Batch 27). {@code lateCancel}: set only on a family's late cancellation (Batch 36), whose
     * {@code attendance} is then null, since the lesson never took place. {@code report}: on an unpaid lesson the family says
     * it has paid for (Batch 34), when and with what; otherwise null. {@code block}: only on a write's answer, when it lifted
     * the family's booking block or brought it back; otherwise null.
     */
    public record Row(LocalDate date, LocalTime startTime, int durationMinutes, String studentId, String fullName, String familyName,
                      ClientRelationship relationship, Attendance.Shown attendance, int amountMinor, String currency,
                      Payment.Status status, Payment.Via paidVia, String paidViaOther, List<String> sharedWith, Instant paidAt, Integer closedYear,
                      boolean viewOnly, LateCancel lateCancel, PaymentReport report, LateFee fee, BlockChange block) {

        Row(LocalDate date, LocalTime startTime, int durationMinutes, String studentId, String fullName, String familyName,
            ClientRelationship relationship, Attendance.Shown attendance, int amountMinor, String currency,
            Payment.Status status, Payment.Via paidVia, String paidViaOther, List<String> sharedWith, Instant paidAt, Integer closedYear,
            boolean viewOnly, LateCancel lateCancel, PaymentReport report, LateFee fee) {
            this(date, startTime, durationMinutes, studentId, fullName, familyName, relationship, attendance, amountMinor, currency, status,
                    paidVia, paidViaOther, sharedWith, paidAt, closedYear, viewOnly, lateCancel, report, fee, null);
        }

        Row withBlock(BlockChange change) {
            return new Row(date, startTime, durationMinutes, studentId, fullName, familyName, relationship, attendance, amountMinor, currency,
                    status, paidVia, paidViaOther, sharedWith, paidAt, closedYear, viewOnly, lateCancel, report, fee, change);
        }
    }

    /**
     * What a write did to the family's booking block, for the note the page shows. {@code paused}: the block is back (Undo);
     * otherwise it was lifted. {@code lessonsCancelled}: the coach had cancelled their lessons, which neither brings back
     * (Prevent Booking.md, decisions 41 and 42).
     */
    public record BlockChange(boolean paused, List<String> skaters, boolean lessonsCancelled) {
    }

    /**
     * What makes a row a late cancellation: its line's key, which Mark paid, Waive and Undo name it by, when it was
     * cancelled in the coach's time zone, and the notice the family gave, in whole hours.
     */
    public record LateCancel(String key, java.time.LocalDateTime cancelledAt, long noticeHours) {
    }

    /** Totals per currency: unpaid, paid, and unpaid no-shows; with the counts the page's figures show. */
    public record Totals(Map<String, Long> unpaid, int unpaidCount, Map<String, Long> paid, int paidCount,
                         int noShows, Map<String, Long> noShowsUnpaid, int notRecorded) {
    }

    /** {@code thisYear}: the year it is now in the coach's time zone, which an undo of a closed year's payment counts in. */
    public record View(List<Row> rows, Totals totals, List<Payment.Via> choices, String currency, int thisYear) {

        public View {
            rows = List.copyOf(rows);
            choices = List.copyOf(choices);
        }
    }

    /**
     * What the coach's page showed for the lesson: its status, and on a paid one when it was marked paid and how. {@code lateFeeMinor}:
     * the late-payment fee shown in its amount, 0 if none, so a coach never settles an amount they weren't shown. A
     * write is made only while the lesson is still as shown, so a stale window can't overwrite, or undo, a newer payment.
     */
    public record Seen(Payment.Status status, Instant paidAt, Payment.Via paidVia, int lateFeeMinor) {

        /** For tests: a lesson with no late-payment fee. */
        Seen(Payment.Status status, Instant paidAt, Payment.Via paidVia) {
            this(status, paidAt, paidVia, 0);
        }

        boolean matches(PaidSeat s) {
            return matches(s.status(), s.paidAt(), s.paidVia(), s.fee());
        }

        boolean matches(Payment.Status nowStatus, Instant nowPaidAt, Payment.Via nowVia, LateFee fee) {
            return status == nowStatus && java.util.Objects.equals(paidAt, nowPaidAt) && paidVia == nowVia
                    && lateFeeMinor == LateFee.counted(fee);
        }
    }

    static final String CHANGED = "This lesson changed in another window. Reload the page and try again.";
    static final String NO_FEE = "There’s no late-payment fee to waive on this lesson.";
    static final String NOT_YET = "That lesson hasn’t happened yet.";
    static final int MAX_DAYS = 366;

    private final PaymentRepository payments;
    private final ScheduleRepository schedules;
    private final StudentRepository students;
    private final CoachRepository coaches;
    private final Clock clock;
    private volatile ClosedYears closedYears;

    public PaymentService(PaymentRepository payments, ScheduleRepository schedules, StudentRepository students, CoachRepository coaches,
                          Clock clock) {
        this.payments = payments;
        this.schedules = schedules;
        this.students = students;
        this.coaches = coaches;
        this.clock = clock;
    }

    public View list(AccessContext ctx, LocalDate from, LocalDate to) {
        View out = buildList(ctx, from, to);
        log(ctx, "payments", out.rows());
        return out;
    }

    /** The rows without an access-log line: for FinancialService, which returns only figures (ADR-MASTER section 18). */
    View buildList(AccessContext ctx, LocalDate from, LocalDate to) {
        if (to.isBefore(from)) {
            throw DomainException.invalid("to", "The end date is before the start date.");
        }
        if (ChronoUnit.DAYS.between(from, to) >= MAX_DAYS) {
            throw DomainException.invalid("to", "Pick up to a year at a time.");
        }
        CoachProfile coach = coach(ctx);
        Instant now = clock.instant();
        ZoneId zone = ZoneId.of(coach.coachTimezone());
        LocalDate today = LocalDate.ofInstant(now, zone);
        int thisYear = today.getYear();
        Map<String, LessonTime> times = new HashMap<>();
        schedules.lessonTimes(ctx, from, to).forEach(t -> times.put(t.key(), t));
        Map<String, StudentRecord> records = records(ctx);
        Map<String, List<PaidSeat>> byTime = new LinkedHashMap<>();
        for (PaidSeat s : payments.seats(ctx, from, to)) {
            if (s.seat().seatStatus() != Seat.Status.INVITED && s.seat().hasStarted(now)) {
                byTime.computeIfAbsent(LessonTime.key(s.seat().lessonDate(), s.seat().startTime()), k -> new ArrayList<>()).add(s);
            }
        }
        List<Row> rows = new ArrayList<>();
        byTime.forEach((key, in) -> {
            in.sort(Comparator.comparing(s -> s.seat().joinedAt()));
            List<String> order = in.stream().map(s -> s.seat().studentId()).toList();
            for (PaidSeat s : in) {
                rows.add(row(s, times.get(key), in, order, records, now, coach, closedYear(s, zone, thisYear),
                        Payment.viewOnly(s.seat().lessonDate(), today)));
            }
        });
        for (OwedLine owed : payments.lines(ctx, from, to)) {
            rows.add(lateRow(owed, records, zone, thisYear, today));
        }
        rows.sort(Comparator.comparing(Row::date).thenComparing(Row::startTime).thenComparing(Row::fullName));
        return new View(rows, totals(rows), Payment.choices(coach.payments()), coach.currency().name(), thisYear);
    }

    /**
     * Marks paid, or on a paid lesson changes how they paid. {@code paidVia} blank for none; {@code paidViaOther}, what
     * "Other" was, is kept only with {@code OTHER} (owner, 2026-11-12).
     */
    public Row markPaid(AccessContext ctx, LocalDate date, LocalTime start, String studentId, String paidVia, String paidViaOther,
                        Seen seen) {
        Row out = markPaidRow(ctx, date, start, studentId, paidVia, paidViaOther, seen);
        log(ctx, "payments-markpaid", List.of(out));
        return out;
    }

    /** For tests: with no note for Other. */
    Row markPaid(AccessContext ctx, LocalDate date, LocalTime start, String studentId, String paidVia, Seen seen) {
        return markPaid(ctx, date, start, studentId, paidVia, null, seen);
    }

    /** For tests: as a page loaded just now would. */
    Row markPaid(AccessContext ctx, LocalDate date, LocalTime start, String studentId, String paidVia, String paidViaOther) {
        return markPaid(ctx, date, start, studentId, paidVia, paidViaOther, shown(ctx, date, start, studentId));
    }

    /** For tests: as a page loaded just now would, with no note for Other. */
    Row markPaid(AccessContext ctx, LocalDate date, LocalTime start, String studentId, String paidVia) {
        return markPaid(ctx, date, start, studentId, paidVia, (String) null);
    }

    private Row markPaidRow(AccessContext ctx, LocalDate date, LocalTime start, String studentId, String paidVia, String paidViaOther,
                            Seen seen) {
        CoachProfile coach = coach(ctx);
        PaidSeat s = happened(ctx, date, start, studentId, seen);
        Payment.checkMarkPaid(s.status());
        Payment.checkChangeable(date, LocalDate.ofInstant(clock.instant(), ZoneId.of(coach.coachTimezone())));
        Payment.Via via = Payment.via(paidVia, coach.payments(), s.paidVia());
        String other = Payment.other(paidViaOther, via);
        if (!payments.markPaid(ctx, s.seat().key(), s.status(), s.paidAt(), s.paidVia(), via, other, clock.instant(), s.fee())) {
            throw DomainException.conflict(CHANGED);
        }
        return reread(ctx, date, start, studentId).withBlock(settled(ctx, coach, s.status(), s.seat().key(), s.seat().clientId()));
    }

    /**
     * Waives an unpaid lesson. It can't be undone (R7); the website always asks first. Allowed on a view-only lesson too
     * (owner, 2026-11-16), so an old unpaid lesson can still be settled; a waive never touches the figures.
     */
    public Row waive(AccessContext ctx, LocalDate date, LocalTime start, String studentId, Seen seen) {
        Row out = waiveRow(ctx, date, start, studentId, seen);
        log(ctx, "payments-waive", List.of(out));
        return out;
    }

    /** For tests: as a page loaded just now would. */
    Row waive(AccessContext ctx, LocalDate date, LocalTime start, String studentId) {
        return waive(ctx, date, start, studentId, shown(ctx, date, start, studentId));
    }

    private Row waiveRow(AccessContext ctx, LocalDate date, LocalTime start, String studentId, Seen seen) {
        PaidSeat s = happened(ctx, date, start, studentId, seen);
        Payment.checkWaive(s.status());
        if (!payments.waive(ctx, s.seat().key(), clock.instant(), s.fee())) {
            throw DomainException.conflict(CHANGED);
        }
        return reread(ctx, date, start, studentId).withBlock(settled(ctx, coach(ctx), s.status(), s.seat().key(), s.seat().clientId()));
    }

    /**
     * A paid lesson back to unpaid. When the year its payment counted in has closed, that year's figures are saved first
     * (if nothing has saved them yet), and the undo is written with a correction that counts in this year, flagged as
     * for an earlier year, so the closed year doesn't change (Batch 26).
     */
    public Row undo(AccessContext ctx, LocalDate date, LocalTime start, String studentId, Seen seen) {
        Row out = undoRow(ctx, date, start, studentId, seen);
        log(ctx, "payments-undo", List.of(out));
        return out;
    }

    /** For tests: as a page loaded just now would. */
    Row undo(AccessContext ctx, LocalDate date, LocalTime start, String studentId) {
        return undo(ctx, date, start, studentId, shown(ctx, date, start, studentId));
    }

    private Row undoRow(AccessContext ctx, LocalDate date, LocalTime start, String studentId, Seen seen) {
        PaidSeat s = happened(ctx, date, start, studentId, seen);
        Payment.checkUndo(s.status());
        Instant now = clock.instant();
        ZoneId zone = ZoneId.of(coach(ctx).coachTimezone());
        Payment.checkChangeable(date, LocalDate.ofInstant(now, zone));
        OptionalInt counted = FinancialSummary.countedIn(date, s.paidAt(), zone);
        BookingBlockRepository.Family again = liftedBy(ctx, s.seat().key(), s.seat().clientId());
        boolean done;
        if (closedYear(s, zone, LocalDate.ofInstant(now, zone).getYear()) != null) {
            if (closedYears == null) {
                throw new IllegalStateException("A closed year's payment can't be undone before its figures can be saved.");
            }
            closedYears.saveBeforeUndo(ctx, counted.getAsInt());
            Row was = reread(ctx, date, start, studentId);
            done = payments.undo(ctx, s.seat().key(), s.paidAt(), s.paidVia(), new FinancialRepository.Undone(now, s.seat().key(), date, start, studentId,
                    was.amountMinor(), was.currency(), counted.getAsInt()), again, now);
        } else {
            done = payments.undo(ctx, s.seat().key(), s.paidAt(), s.paidVia(), null, again, now);
        }
        if (!done) {
            throw DomainException.conflict(CHANGED);
        }
        return reread(ctx, date, start, studentId).withBlock(again == null ? null : change(true, again));
    }

    /**
     * Waives the late-payment fee alone (Late-Payment Fee.md, decision 28): the lesson stays unpaid at its own price. It can't
     * be undone, and the fee is never added again; the website always asks first.
     */
    public Row waiveFee(AccessContext ctx, LocalDate date, LocalTime start, String studentId, Seen seen) {
        PaidSeat s = happened(ctx, date, start, studentId, seen);
        waiveFee(ctx, s.seat().key(), date, s.status(), s.fee());
        return logged(ctx, "payments-waivefee", reread(ctx, date, start, studentId));
    }

    /** Waives the late-payment fee alone on a family's late cancellation, as {@link #waiveFee} does a lesson's. */
    public Row waiveLateFee(AccessContext ctx, String key, Seen seen) {
        OwedLine owed = owedAsSeen(ctx, key, seen);
        waiveFee(ctx, key, owed.line().lessonDate(), owed.status(), owed.fee());
        return logged(ctx, "payments-waivefee", rereadLine(ctx, key));
    }

    private void waiveFee(AccessContext ctx, String key, LocalDate date, Payment.Status status, LateFee fee) {
        Payment.checkWaive(status);
        Payment.checkChangeable(date, LocalDate.ofInstant(clock.instant(), ZoneId.of(coach(ctx).coachTimezone())));
        if (fee == null || fee.waived()) {
            throw DomainException.conflict(NO_FEE);
        }
        if (!payments.waiveFee(ctx, key, fee, clock.instant())) {
            throw DomainException.conflict(CHANGED);
        }
    }

    // ---------------------------------------------------------------------- late cancellations (Batch 36)

    /**
     * Marks a family's late cancellation paid, or changes how they paid, as {@link #markPaid} does a lesson. Owed from the
     * moment it was cancelled, so it can be paid before the lesson's time. Named by its line's key.
     */
    public Row markLatePaid(AccessContext ctx, String key, String paidVia, String paidViaOther, Seen seen) {
        CoachProfile coach = coach(ctx);
        OwedLine owed = owedAsSeen(ctx, key, seen);
        Payment.checkMarkPaid(owed.status());
        Payment.checkChangeable(owed.line().lessonDate(), LocalDate.ofInstant(clock.instant(), ZoneId.of(coach.coachTimezone())));
        Payment.Via via = Payment.via(paidVia, coach.payments(), owed.paidVia());
        String other = Payment.other(paidViaOther, via);
        if (!payments.markPaid(ctx, key, owed.status(), owed.paidAt(), owed.paidVia(), via, other, clock.instant(), owed.fee())) {
            throw DomainException.conflict(CHANGED);
        }
        return logged(ctx, "payments-markpaid", rereadLine(ctx, key).withBlock(settled(ctx, coach, owed.status(), key, owed.line().clientId())));
    }

    /** Waives a family's late cancellation: final, as a lesson's waive is (R7). */
    public Row waiveLate(AccessContext ctx, String key, Seen seen) {
        OwedLine owed = owedAsSeen(ctx, key, seen);
        Payment.checkWaive(owed.status());
        if (!payments.waive(ctx, key, clock.instant(), owed.fee())) {
            throw DomainException.conflict(CHANGED);
        }
        return logged(ctx, "payments-waive", rereadLine(ctx, key).withBlock(settled(ctx, coach(ctx), owed.status(), key, owed.line().clientId())));
    }

    /** A paid late cancellation back to unpaid, with a closed year's correction as {@link #undo} writes for a lesson. */
    public Row undoLate(AccessContext ctx, String key, Seen seen) {
        OwedLine owed = owedAsSeen(ctx, key, seen);
        Payment.checkUndo(owed.status());
        Instant now = clock.instant();
        ZoneId zone = ZoneId.of(coach(ctx).coachTimezone());
        CancellationLine line = owed.line();
        Payment.checkChangeable(line.lessonDate(), LocalDate.ofInstant(now, zone));
        OptionalInt counted = FinancialSummary.countedIn(line.lessonDate(), owed.paidAt(), zone);
        BookingBlockRepository.Family again = liftedBy(ctx, key, line.clientId());
        boolean done;
        if (counted.isPresent() && counted.getAsInt() < LocalDate.ofInstant(now, zone).getYear()) {
            if (closedYears == null) {
                throw new IllegalStateException("A closed year's payment can't be undone before its figures can be saved.");
            }
            closedYears.saveBeforeUndo(ctx, counted.getAsInt());
            done = payments.undo(ctx, key, owed.paidAt(), owed.paidVia(), new FinancialRepository.Undone(now, key, line.lessonDate(),
                    line.startTime(), line.studentId(), LateFee.owed(line.priceMinor(), owed.fee()), line.currency(), counted.getAsInt()), again, now);
        } else {
            done = payments.undo(ctx, key, owed.paidAt(), owed.paidVia(), null, again, now);
        }
        if (!done) {
            throw DomainException.conflict(CHANGED);
        }
        return logged(ctx, "payments-undo", rereadLine(ctx, key).withBlock(again == null ? null : change(true, again)));
    }

    // ---------------------------------------------------------------------- the booking block (Batch 39)

    /**
     * After a line is marked paid or waived: lifts the family's booking block if nothing overdue is left, and says so. If this
     * stops part-way the payment stands and the nightly run lifts the block.
     *
     * @param was the line's status before: only settling an unpaid line can lift a block, not changing how it was paid
     */
    private BlockChange settled(AccessContext ctx, CoachProfile coach, Payment.Status was, String key, String clientId) {
        if (was != Payment.Status.UNPAID) {
            return null;
        }
        BookingBlockRepository.Coach blocks = payments.blocks().of(ctx);
        BookingBlockRepository.Family family = blocks.family(clientId).filter(BookingBlockRepository.Family::blocked).orElse(null);
        if (family == null || blocks.hasOverdue(clientId, family.overdueDays(coach.latePayments()), ZoneId.of(coach.coachTimezone()), clock.instant())
                || !blocks.lift(family, key)) {
            return null;
        }
        return change(false, family);
    }

    /** The family whose block marking this line lifted, for its Undo to bring back; null if it lifted none, or another line did. */
    private BookingBlockRepository.Family liftedBy(AccessContext ctx, String key, String clientId) {
        return payments.blocks().of(ctx).family(clientId).filter(family -> !family.blocked() && key.equals(family.liftedBy())).orElse(null);
    }

    private static BlockChange change(boolean paused, BookingBlockRepository.Family family) {
        return new BlockChange(paused, family.skaterNames(), family.answer() == BookingBlockAnswer.CANCEL);
    }

    private OwedLine owedAsSeen(AccessContext ctx, String key, Seen seen) {
        OwedLine owed = payments.line(ctx, key).orElseThrow(() -> DomainException.notFound("That lesson couldn’t be found."));
        if (!seen.matches(owed.status(), owed.paidAt(), owed.paidVia(), owed.fee())) {
            throw DomainException.conflict(CHANGED);
        }
        return owed;
    }

    private Row rereadLine(AccessContext ctx, String key) {
        OwedLine owed = payments.line(ctx, key).orElseThrow();
        CoachProfile coach = coach(ctx);
        ZoneId zone = ZoneId.of(coach.coachTimezone());
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);
        return lateRow(owed, records(ctx), zone, today.getYear(), today);
    }

    private Row logged(AccessContext ctx, String event, Row row) {
        log(ctx, event, List.of(row));
        return row;
    }

    /** A late cancellation's row: at the share its line saved when it was cancelled, which is what's owed. */
    private static Row lateRow(OwedLine owed, Map<String, StudentRecord> records, ZoneId zone, int thisYear, LocalDate today) {
        CancellationLine line = owed.line();
        StudentRecord r = records.get(line.studentId());
        Integer closedYear = null;
        if (owed.status() == Payment.Status.PAID) {
            OptionalInt counted = FinancialSummary.countedIn(line.lessonDate(), owed.paidAt(), zone);
            closedYear = counted.isPresent() && counted.getAsInt() < thisYear ? counted.getAsInt() : null;
        }
        return new Row(line.lessonDate(), line.startTime(), line.durationMinutes(), line.studentId(),
                r == null ? line.studentName() : r.studentName(), r == null ? null : r.clientName(), r == null ? null : r.relationship(),
                null, LateFee.owed(line.priceMinor(), owed.fee()), line.currency(), owed.status(), owed.paidVia(), owed.paidViaOther(), List.of(), owed.paidAt(),
                closedYear, Payment.viewOnly(line.lessonDate(), today),
                new LateCancel(line.key(), java.time.LocalDateTime.ofInstant(line.cancelledAt(), zone), line.noticeHours()),
                reported(owed.status(), owed.report()), owed.fee());
    }

    /** A family's report shows only while the lesson is unpaid; under a payment it waits, in case the coach undoes it. */
    private static PaymentReport reported(Payment.Status status, PaymentReport report) {
        return status == Payment.Status.UNPAID ? report : null;
    }

    /** Saves a closed year's figures, if nothing has yet, before one of its payments is undone (Batch 26). */
    public interface ClosedYears {
        void saveBeforeUndo(AccessContext ctx, int year);
    }

    /** Set by {@link FinancialService}, which reads this service to add a year up. */
    void closedYears(ClosedYears closedYears) {
        this.closedYears = closedYears;
    }

    // ---------------------------------------------------------------------- helpers

    /** The closed year a paid lesson's payment counted in, or null: unpaid, counted in this year, or in no year (G-39). */
    private static Integer closedYear(PaidSeat s, ZoneId zone, int thisYear) {
        if (s.status() != Payment.Status.PAID) {
            return null;
        }
        OptionalInt counted = FinancialSummary.countedIn(s.seat().lessonDate(), s.paidAt(), zone);
        return counted.isPresent() && counted.getAsInt() < thisYear ? counted.getAsInt() : null;
    }

    /**
     * The lesson, if it has happened and is still as the coach's page showed it. The write that follows is conditional
     * on the same status and payment, so a change made in between is caught too.
     */
    private PaidSeat happened(AccessContext ctx, LocalDate date, LocalTime start, String studentId, Seen seen) {
        PaidSeat s = seat(ctx, date, start, studentId);
        if (!s.seat().hasStarted(clock.instant())) {
            throw DomainException.conflict(NOT_YET);
        }
        if (!seen.matches(s)) {
            throw DomainException.conflict(CHANGED);
        }
        return s;
    }

    private PaidSeat seat(AccessContext ctx, LocalDate date, LocalTime start, String studentId) {
        String key = Seat.key(date, start, studentId);
        return payments.seats(ctx, date, date).stream().filter(x -> x.seat().key().equals(key)).findFirst()
                .orElseThrow(() -> DomainException.notFound("That lesson couldn’t be found."));
    }

    private Seen shown(AccessContext ctx, LocalDate date, LocalTime start, String studentId) {
        PaidSeat s = seat(ctx, date, start, studentId);
        return new Seen(s.status(), s.paidAt(), s.paidVia(), LateFee.counted(s.fee()));
    }

    private Row reread(AccessContext ctx, LocalDate date, LocalTime start, String studentId) {
        return list(ctx, date, date).rows().stream()
                .filter(r -> r.lateCancel() == null && r.studentId().equals(studentId) && r.startTime().equals(start)).findFirst().orElseThrow();
    }

    private static Row row(PaidSeat s, LessonTime t, List<PaidSeat> in, List<String> order, Map<String, StudentRecord> records,
                           Instant now, CoachProfile coach, Integer closedYear, boolean viewOnly) {
        StudentRecord r = records.get(s.seat().studentId());
        int amount = t == null ? 0 : t.shareFor(t.priceMinor(), s.seat().studentId(), order);
        List<String> others = in.stream().filter(o -> o != s).map(o -> o.seat().studentName()).toList();
        return new Row(s.seat().lessonDate(), s.seat().startTime(), s.seat().durationMinutes(), s.seat().studentId(),
                r == null ? s.seat().studentName() : r.studentName(), r == null ? null : r.clientName(),
                r == null ? null : r.relationship(),
                Attendance.statusOf(s.seat().seatStatus(), s.seat().startsAtUtc(), s.seat().durationMinutes(), now),
                LateFee.owed(amount, s.fee()), t == null ? coach.currency().name() : t.currency(), s.status(), s.paidVia(), s.paidViaOther(), others, s.paidAt(), closedYear, viewOnly, null,
                reported(s.status(), s.report()), s.fee());
    }

    private static Totals totals(List<Row> rows) {
        List<Row> unpaid = rows.stream().filter(r -> r.status() == Payment.Status.UNPAID).toList();
        List<Row> paid = rows.stream().filter(r -> r.status() == Payment.Status.PAID).toList();
        List<Row> noShows = rows.stream().filter(r -> r.attendance() == Attendance.Shown.NO_SHOW).toList();
        return new Totals(sum(unpaid), unpaid.size(), sum(paid), paid.size(), noShows.size(),
                sum(noShows.stream().filter(r -> r.status() == Payment.Status.UNPAID).toList()),
                (int) rows.stream().filter(r -> r.attendance() == Attendance.Shown.NOT_RECORDED).count());
    }

    private static Map<String, Long> sum(List<Row> rows) {
        return Payment.totals(rows.stream().map(r -> new Payment.Amount(r.amountMinor(), r.currency())).toList());
    }

    private Map<String, StudentRecord> records(AccessContext ctx) {
        Map<String, StudentRecord> out = new HashMap<>();
        students.list(ctx).forEach(r -> out.put(r.studentId(), r));
        return out;
    }

    private CoachProfile coach(AccessContext ctx) {
        return coaches.find(ctx).orElseThrow(() -> DomainException.notFound("Finish setting up your account first."));
    }

    /** One access-log line for the payment rows a response carries (ADR-MASTER section 18). */
    private static void log(AccessContext ctx, String operation, List<Row> rows) {
        if (rows.isEmpty()) {
            return;
        }
        List<String> fields = new java.util.ArrayList<>(List.of("fullName", "familyName", "relationship"));
        if (rows.stream().anyMatch(r -> !r.sharedWith().isEmpty())) {
            fields.add("sharedWith");
        }
        AccessLog.coachRead(ctx, operation, new AccessLog.Ids().addAll("studentId", rows.stream().map(Row::studentId).toList()), fields);
    }
}
