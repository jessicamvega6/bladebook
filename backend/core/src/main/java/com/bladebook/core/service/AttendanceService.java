package com.bladebook.core.service;

import com.bladebook.core.accesslog.AccessLog;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.data.AttendanceRepository.SeatOutcome;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.StudentRepository;
import com.bladebook.core.domain.Attendance;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.StudentRecord;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Attendance: captured on the rinkside page, corrected on the coach website's Lessons page (ADR-MASTER section 11;
 * FeatureDecriptions/Coach App and Coach lesson list). Capture is rinkside, correction is website-only (R1).
 *
 * <p>A guardian's contact details are fetched for one tap and logged when shown (ADR-MASTER section 18). Locally the
 * access log is the application log (SC-15).
 */
public final class AttendanceService {

    /** One skater in a lesson: the seat's "Ava P.", the coach's full name for them, what's shown, and the tap time. */
    public record Skater(String studentId, String shortName, String fullName, String familyName, Attendance.Shown status, Instant outcomeAt) {
    }

    /** One lesson time on the rinkside page: booked (with its skaters) or held. */
    public record RinkLesson(LessonTime time, List<Skater> skaters) {

        public RinkLesson {
            skaters = List.copyOf(skaters);
        }
    }

    public record RinkDay(String coachFirstName, String coachTimezone, LocalDate today, LocalTime now, List<RinkLesson> lessons) {

        public RinkDay {
            lessons = List.copyOf(lessons);
        }
    }

    /** A lesson that has happened, one row per skater, for the Lessons page. */
    public record PastLesson(LocalDate date, LocalTime startTime, int durationMinutes, Skater skater, List<String> sharedWith) {
    }

    /**
     * What cancelled a lesson, as the Cancelled tab labels it (design {@code screens-cancelled}): the family, the coach (one
     * lesson, a day or the rest of a week), a time off, or another schedule change (the weekly schedule or a special one).
     */
    public enum Cause { FAMILY, COACH, TIME_OFF, SCHEDULE }

    /**
     * One cancelled lesson on the Cancelled tab (Batch 36). {@code cancelledAt} is in the coach's time zone; {@code charge}
     * is set only on a family's late cancellation (null: never charged); {@code timeOffName} only when a time off cancelled it.
     */
    public record Cancelled(LocalDate date, LocalTime startTime, int durationMinutes, String studentId, String shortName,
                            String fullName, String familyName, Cause cause, String timeOffName, LocalDateTime cancelledAt,
                            long noticeHours, Payment.Status charge) {
    }

    /** One page of the Cancelled tab: {@code total} and {@code late} count the whole range. {@code page} counts from 0. */
    public record CancelledPage(List<Cancelled> rows, int total, int late, int page, int pages) {
    }

    public record Contact(String studentName, boolean isMinor, ClientRelationship relationship, String clientName, String phone, String email) {
    }

    static final String WRONG_TIME = "The phone’s time didn’t match the lesson, so it couldn’t be recorded.";
    static final String CANCELLED = "This lesson was cancelled, so there’s nothing to record.";
    static final String NOT_YET = "That lesson hasn’t happened yet.";
    /** The Lessons page's range: at most a year. */
    static final int MAX_DAYS = 366;
    /** The Cancelled tab's page (owner, 2026-12-06). */
    static final int CANCELLED_PAGE = 50;

    /** A skater's personal fields on these pages (ADR-MASTER section 18 logs the names). */
    static final List<String> SKATER_FIELDS = List.of("shortName", "fullName", "familyName");
    static final List<String> CONTACT_FIELDS = List.of("studentName", "isMinor", "relationship", "clientName", "phone", "email");

    private final AttendanceRepository attendance;
    private final ScheduleRepository schedules;
    private final StudentRepository students;
    private final CoachRepository coaches;
    private final CancellationRepository cancels;
    private final Clock clock;

    public AttendanceService(AttendanceRepository attendance, ScheduleRepository schedules, StudentRepository students,
                             CoachRepository coaches, Clock clock) {
        this(attendance, schedules, students, coaches, null, clock);
    }

    /** {@code cancels}: to say when a family cancelled a lesson a saved check-in reaches (Batch 10). */
    public AttendanceService(AttendanceRepository attendance, ScheduleRepository schedules, StudentRepository students,
                             CoachRepository coaches, CancellationRepository cancels, Clock clock) {
        this.cancels = cancels;
        this.attendance = attendance;
        this.schedules = schedules;
        this.students = students;
        this.coaches = coaches;
        this.clock = clock;
    }

    /** Today's booked and held times, in the coach's time zone, with each skater's outcome. */
    public RinkDay today(AccessContext ctx) {
        CoachProfile coach = coach(ctx);
        Instant now = clock.instant();
        ZonedDateTime local = now.atZone(ZoneId.of(coach.coachTimezone()));
        LocalDate today = local.toLocalDate();
        Map<String, List<SeatOutcome>> byTime = byTime(attendance.seats(ctx, today, today));
        Map<String, StudentRecord> records = records(ctx);
        List<RinkLesson> out = new ArrayList<>();
        for (LessonTime t : schedules.lessonTimes(ctx, today, today)) {
            if (t.lessonStatus() == LessonTime.Status.OPEN) {
                continue;
            }
            List<Skater> in = byTime.getOrDefault(t.key(), List.of()).stream()
                    .filter(s -> s.seat().seatStatus() != Seat.Status.INVITED).map(s -> skater(s, records, now)).toList();
            out.add(new RinkLesson(t, in));
        }
        log(ctx, "rinkside-today", out.stream().flatMap(l -> l.skaters().stream()).toList(), SKATER_FIELDS);
        return new RinkDay(coach.firstName(), coach.coachTimezone(), today, local.toLocalTime().truncatedTo(ChronoUnit.MINUTES), out);
    }

    /**
     * Captures present or absent for one skater. A tap time that doesn't fit the lesson is refused; a seat already
     * recorded keeps what it has and answers as success; a seat that's gone (the family cancelled) says so.
     */
    public Skater record(AccessContext ctx, LocalDate date, LocalTime start, String studentId, String outcome, String outcomeAt) {
        Seat.Status status = Attendance.outcome(outcome);
        Instant at = instant(outcomeAt);
        Instant now = clock.instant();
        SeatOutcome seat = seat(ctx, date, start, studentId).orElseThrow(() -> DomainException.conflict(cancelled(ctx, date, start, studentId)));
        if (!Attendance.fits(seat.seat().startsAtUtc(), seat.seat().coachTz(), at, now)) {
            throw DomainException.invalid("outcomeAt", WRONG_TIME);
        }
        if (!recordedLate(ctx, seat.seat(), status, at, now)
                && attendance.capture(ctx, seat.seat().key(), status, at, now) == AttendanceRepository.Capture.GONE) {
            throw DomainException.conflict(CANCELLED);
        }
        Skater done = skater(seat(ctx, date, start, studentId).orElseThrow(() -> DomainException.conflict(CANCELLED)), records(ctx), now);
        log(ctx, "rinkside-attendance", List.of(done), SKATER_FIELDS);
        return done;
    }

    /** The family's contact details for one skater, for this tap only; every reveal is logged. */
    public Contact contact(AccessContext ctx, String studentId) {
        StudentRecord r = records(ctx).get(studentId);
        if (r == null) {
            throw DomainException.notFound("That skater couldn’t be found.");
        }
        AccessLog.coachRead(ctx, "contact-reveal", new AccessLog.Ids().add("studentId", studentId).add("clientId", r.clientId()),
                CONTACT_FIELDS);
        return new Contact(r.studentName(), r.isMinor(), r.relationship(), r.clientName(), r.clientPhone(), r.clientEmail());
    }

    /** Every skater's lesson that has started, from {@code from} to {@code to}, oldest first. */
    public List<PastLesson> lessons(AccessContext ctx, LocalDate from, LocalDate to) {
        checkRange(from, to);
        Instant now = clock.instant();
        Map<String, StudentRecord> records = records(ctx);
        Map<String, List<SeatOutcome>> byTime = byTime(attendance.seats(ctx, from, to));
        List<PastLesson> out = new ArrayList<>();
        for (List<SeatOutcome> in : byTime.values()) {
            List<SeatOutcome> booked = in.stream().filter(s -> s.seat().seatStatus() != Seat.Status.INVITED).toList();
            for (SeatOutcome s : booked) {
                if (s.seat().hasStarted(now)) {
                    List<String> others = booked.stream().filter(o -> o != s).map(o -> o.seat().studentName()).toList();
                    out.add(new PastLesson(s.seat().lessonDate(), s.seat().startTime(), s.seat().durationMinutes(), skater(s, records, now), others));
                }
            }
        }
        out.sort(Comparator.comparing(PastLesson::date).thenComparing(PastLesson::startTime).thenComparing(p -> p.skater().fullName()));
        log(ctx, "lessons", out.stream().map(PastLesson::skater).toList(),
                out.stream().anyMatch(p -> !p.sharedWith().isEmpty()) ? withShared() : SKATER_FIELDS);
        return out;
    }

    /**
     * The Cancelled tab: every lesson cancelled in the range, whatever cancelled it, in lesson-date order, {@value
     * #CANCELLED_PAGE} to a page (Batch 36). A line's key sorts by when it was cancelled, so
     * every line and header is read and the range applied here; a line still planned or skipped wasn't cancelled.
     */
    public CancelledPage cancelled(AccessContext ctx, LocalDate from, LocalDate to, int page) {
        checkRange(from, to);
        if (cancels == null) {
            throw new IllegalStateException("the Cancelled tab needs the cancellation repository");
        }
        ZoneId zone = ZoneId.of(coach(ctx).coachTimezone());
        Map<String, ChangeBatch.Source> sources = new HashMap<>();
        cancels.batches(ctx).forEach(batch -> sources.put(batch.batchId(), batch.batchSource()));
        Map<String, StudentRecord> records = records(ctx);
        List<Cancelled> all = new ArrayList<>();
        for (CancellationLine line : cancels.lines(ctx)) {
            if (line.executionStatus() != ChangeBatch.Execution.EXECUTED || line.lessonDate().isBefore(from) || line.lessonDate().isAfter(to)) {
                continue;
            }
            StudentRecord r = records.get(line.studentId());
            all.add(new Cancelled(line.lessonDate(), line.startTime(), line.durationMinutes(), line.studentId(), line.studentName(),
                    r == null ? line.studentName() : r.studentName(), r == null ? null : r.clientName(),
                    cause(line.cancelledBy(), sources.get(line.batchId()), line.timeOffName()), line.timeOffName(),
                    LocalDateTime.ofInstant(line.cancelledAt(), zone), line.noticeHours(), line.charge()));
        }
        all.sort(Comparator.comparing(Cancelled::date).thenComparing(Cancelled::startTime).thenComparing(Cancelled::fullName));
        CancelledPage shown = page(all, page);
        if (!shown.rows().isEmpty()) {
            AccessLog.coachRead(ctx, "lessons-cancelled",
                    new AccessLog.Ids().addAll("studentId", shown.rows().stream().map(Cancelled::studentId).distinct().toList()), SKATER_FIELDS);
        }
        return shown;
    }

    /** The label a cancellation gets on the Cancelled tab. {@code source} is the batch's; null if its header is gone. */
    static Cause cause(ChangeBatch.By by, ChangeBatch.Source source, String timeOffName) {
        switch (by) {
            case CLIENT:
            case NO_ANSWER:
                return Cause.FAMILY;
            case COACH:
            case UNPAID_BALANCE: // the coach chose to cancel a blocked family's lessons (Batch 39)
                return Cause.COACH;
            default:
                if (source == ChangeBatch.Source.DAY || source == ChangeBatch.Source.WEEK) {
                    return Cause.COACH; // the coach's cancel of a day or the rest of a week, saved as time off (I35)
                }
                return timeOffName != null ? Cause.TIME_OFF : Cause.SCHEDULE;
        }
    }

    /** Page {@code page} (from 0, kept within the pages there are) of {@code all}. */
    static CancelledPage page(List<Cancelled> all, int page) {
        int pages = Math.max(1, (all.size() + CANCELLED_PAGE - 1) / CANCELLED_PAGE);
        int shown = Math.min(Math.max(page, 0), pages - 1);
        List<Cancelled> rows = all.subList(Math.min(shown * CANCELLED_PAGE, all.size()), Math.min((shown + 1) * CANCELLED_PAGE, all.size()));
        int late = (int) all.stream().filter(row -> row.charge() != null).count();
        return new CancelledPage(List.copyOf(rows), all.size(), late, shown, pages);
    }

    private static void checkRange(LocalDate from, LocalDate to) {
        if (to.isBefore(from)) {
            throw DomainException.invalid("to", "The end date is before the start date.");
        }
        if (ChronoUnit.DAYS.between(from, to) >= MAX_DAYS) {
            throw DomainException.invalid("to", "Pick up to a year at a time.");
        }
    }

    /** The Lessons page: sets attended or no-show on a lesson that has started, whatever was recorded before. */
    public Skater correct(AccessContext ctx, LocalDate date, LocalTime start, String studentId, String outcome) {
        Seat.Status status = Attendance.outcome(outcome);
        Instant now = clock.instant();
        SeatOutcome seat = seat(ctx, date, start, studentId).orElseThrow(() -> DomainException.notFound("That lesson couldn’t be found."));
        if (!seat.seat().hasStarted(now)) {
            throw DomainException.conflict(NOT_YET);
        }
        if (!recordedLate(ctx, seat.seat(), status, now, now) && !attendance.correct(ctx, seat.seat().key(), status, now)) {
            throw DomainException.notFound("That lesson couldn’t be found.");
        }
        Skater done = skater(seat(ctx, date, start, studentId).orElseThrow(), records(ctx), now);
        log(ctx, "lessons-attendance", List.of(done), SKATER_FIELDS);
        return done;
    }

    private static List<String> withShared() {
        List<String> f = new ArrayList<>(SKATER_FIELDS);
        f.add("sharedWith");
        return f;
    }

    /** One access-log line for the skaters a response carries; none when it carries none. */
    private static void log(AccessContext ctx, String operation, List<Skater> skaters, List<String> fields) {
        if (!skaters.isEmpty()) {
            AccessLog.coachRead(ctx, operation,
                    new AccessLog.Ids().addAll("studentId", skaters.stream().map(Skater::studentId).toList()), fields);
        }
    }

    // ---------------------------------------------------------------------- helpers

    /**
     * Attendance recorded only after the coach's late-payment days have passed adds the fee and blocks the family from booking
     * with it, at once (Late-Payment Fee.md, decision 35; Prevent Booking.md, decision 27). False: nothing written, because
     * neither is due or the seat has changed since.
     */
    private boolean recordedLate(AccessContext ctx, Seat seat, Seat.Status outcome, Instant outcomeAt, Instant now) {
        Instant endsAt = seat.endsAt();
        // The days are at least 1, so a lesson from the last day needs no look at the settings.
        if (seat.seatStatus() != Seat.Status.BOOKED || endsAt.plus(23, ChronoUnit.HOURS).isAfter(now)) {
            return false;
        }
        LatePaymentSettings settings = coach(ctx).latePayments();
        ZoneId zone = ZoneId.of(seat.coachTz());
        java.util.OptionalInt fee = settings.feeDue(endsAt, zone, now);
        if (settings.blockDue(endsAt, zone, now)) {
            Optional<BookingBlockRepository.Family> family = attendance.blocks().of(ctx).family(seat.clientId());
            if (family.isPresent() && !family.get().blocked()
                    && attendance.recordLate(ctx, seat.key(), outcome, outcomeAt, now, fee, family.get(), settings.blockDays())) {
                return true;
            }
            // Already blocked, or blocked or changed since: the fee alone, if one is due. The nightly run starts a block still due.
        }
        return fee.isPresent() && attendance.recordLate(ctx, seat.key(), outcome, outcomeAt, now, fee, null, 0);
    }

    /**
     * Why there's no seat to record on: a family's cancel names when, in the coach's time (C_Rinkside Offline.md, "The family
     * had cancelled": "This lesson was cancelled by the family at 3:50 PM, before your check-in reached BladeBook.").
     */
    private String cancelled(AccessContext ctx, LocalDate date, LocalTime start, String studentId) {
        if (cancels == null) {
            return CANCELLED;
        }
        String key = Seat.key(date, start, studentId);
        return cancels.lines(ctx).stream().filter(l -> l.seatKey().equals(key) && l.cancelledBy() == com.bladebook.core.domain.ChangeBatch.By.CLIENT)
                .max(Comparator.comparing(com.bladebook.core.domain.CancellationLine::cancelledAt))
                .map(l -> "This lesson was cancelled by the family at " + clockOf(l.cancelledAt(), coach(ctx).coachTimezone())
                        + ", before your check-in reached BladeBook.")
                .orElse(CANCELLED);
    }

    private static String clockOf(Instant at, String zone) {
        LocalTime t = at.atZone(ZoneId.of(zone)).toLocalTime();
        int h = t.getHour() % 12 == 0 ? 12 : t.getHour() % 12;
        return h + ":" + String.format("%02d", t.getMinute()) + (t.getHour() < 12 ? " AM" : " PM");
    }

    private Optional<SeatOutcome> seat(AccessContext ctx, LocalDate date, LocalTime start, String studentId) {
        String key = Seat.key(date, start, studentId);
        return attendance.seats(ctx, date, date).stream().filter(s -> s.seat().key().equals(key)).findFirst();
    }

    private static Skater skater(SeatOutcome s, Map<String, StudentRecord> records, Instant now) {
        StudentRecord r = records.get(s.seat().studentId());
        return new Skater(s.seat().studentId(), s.seat().studentName(), r == null ? s.seat().studentName() : r.studentName(),
                r == null ? null : r.clientName(),
                Attendance.statusOf(s.seat().seatStatus(), s.seat().startsAtUtc(), s.seat().durationMinutes(), now), s.outcomeAt());
    }

    private static Map<String, List<SeatOutcome>> byTime(List<SeatOutcome> seats) {
        Map<String, List<SeatOutcome>> out = new java.util.LinkedHashMap<>();
        for (SeatOutcome s : seats) {
            out.computeIfAbsent(LessonTime.key(s.seat().lessonDate(), s.seat().startTime()), k -> new ArrayList<>()).add(s);
        }
        out.values().forEach(l -> l.sort(Comparator.comparing(s -> s.seat().joinedAt())));
        return out;
    }

    private Map<String, StudentRecord> records(AccessContext ctx) {
        Map<String, StudentRecord> out = new HashMap<>();
        students.list(ctx).forEach(r -> out.put(r.studentId(), r));
        return out;
    }

    private static Instant instant(String s) {
        try {
            return Instant.parse(s);
        } catch (DateTimeParseException | NullPointerException e) {
            throw DomainException.invalid("outcomeAt", WRONG_TIME);
        }
    }

    private CoachProfile coach(AccessContext ctx) {
        return coaches.find(ctx).orElseThrow(() -> DomainException.notFound("Finish setting up your account first."));
    }
}
