package com.bladebook.core.service;

import com.bladebook.core.accesslog.AccessLog;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.ChangeBatchRepository;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.BlockTemplate;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.LessonTimes;
import com.bladebook.core.domain.PriceChange;
import com.bladebook.core.domain.RepriceLine;
import com.bladebook.core.domain.ScheduleBlock;
import com.bladebook.core.domain.ScheduleChange;
import com.bladebook.core.domain.ScheduleRules;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.TempSchedule;
import com.bladebook.core.domain.WeeklySchedule;
import com.bladebook.core.domain.Weeks;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * What a schedule change does to lesson times (ADR-MASTER section 9), from the one evaluator, {@link ScheduleChange}.
 *
 * <p>{@link #preview} answers the review page before anything is written. {@link #apply} is what
 * {@code consumer-schedule-change} does after the save (locally an api-coach dispatcher calls it straight after, SC-5):
 * open times are added, removed and updated; then, read again so a booking made since is included, each booked lesson
 * the change cancels or re-prices goes through a change batch, its lines planned first and carried out one lesson at a
 * time. Running it twice has one effect: the second run finds nothing left to change.
 */
public final class ScheduleChangeService {

    public record Result(int added, int removed, int replaced, int skipped, int cancelled, int repriced, int families) {
    }

    /** A skater in an affected lesson, by the seat's display name ("Ava P."). */
    public record Who(String studentId, String name, String familyId) {
    }

    /** One booked lesson the change affects: its price now, and the new one for a re-price. */
    public record Impact(LocalDate date, LocalTime startTime, int durationMinutes, int priceMinor, Integer newPriceMinor, List<Who> skaters) {
    }

    /** The review page (ADR-MASTER section 9, "The preview"). It is advisory: the save decides. */
    public record Preview(List<Impact> cancel, List<Impact> reprice, List<Impact> kept, List<Impact> checkedIn, int families,
                          List<PriceChange> big) {
    }

    /** The newest schedule-change batch: {@code stuck} once it's over an hour old and not {@code EXECUTED}. */
    public record Status(ChangeBatch batch, boolean stuck, List<CancellationLine> passed, List<CancellationLine> checkedIn) {
    }

    /** The drift check's threshold, which the save status shares (C_Coach Schedule Save Status.md). */
    static final Duration STUCK = Duration.ofHours(1);

    private final ScheduleRepository schedules;
    private final CoachRepository coaches;
    private final ChangeBatchRepository batches;
    private final Clock clock;

    public ScheduleChangeService(ScheduleRepository schedules, CoachRepository coaches, Clock clock) {
        this.schedules = schedules;
        this.coaches = coaches;
        this.batches = schedules.changeBatches();
        this.clock = clock;
    }

    /** After a weekly schedule save. */
    public Result apply(AccessContext ctx) {
        return apply(ctx, ChangeBatch.Source.DEFAULT);
    }

    public Result apply(AccessContext ctx, ChangeBatch.Source source) {
        return apply(ctx, source, ChangeBatch.By.SCHEDULE_CHANGE);
    }

    /**
     * {@code by}: who the batch's cancellations are for. {@code COACH} when the coach cancelled a day or the rest of the
     * week, which is time off (owner, 2026-11-18, I24): families get the "cancelled by the coach" email.
     */
    public Result apply(AccessContext ctx, ChangeBatch.Source source, ChangeBatch.By by) {
        return apply(ctx, source, by, UUID.randomUUID().toString());
    }

    /**
     * The change, one run at a time for each coach (owner, 2026-11-23; {@code docs/tla/ScheduleApply.tla}). One save sets
     * off a run per date it writes; the first to take the coach's lease applies the whole save, so each family's lessons
     * go in one batch and one email. A run that finds the lease held asks the holder to run again and does nothing
     * itself: the holder's next pass reads the schedule afresh, which covers a save made meanwhile. {@code runId} is the
     * event's id, so a retry of a run that stopped takes its own lease back; a lease left longer than
     * {@link ScheduleRepository#LEASE_ABANDONED} is taken by anyone.
     */
    public Result apply(AccessContext ctx, ChangeBatch.Source source, ChangeBatch.By by, String runId) {
        if (!schedules.takeLease(ctx, runId, clock.instant())) {
            return new Result(0, 0, 0, 0, 0, 0, 0);
        }
        Result total = new Result(0, 0, 0, 0, 0, 0, 0);
        try {
            do {
                Result r = pass(ctx, source, by);
                total = new Result(total.added() + r.added(), total.removed() + r.removed(), total.replaced() + r.replaced(),
                        total.skipped() + r.skipped(), total.cancelled() + r.cancelled(), total.repriced() + r.repriced(),
                        total.families() + r.families());
            } while (schedules.releaseOrRerun(ctx, runId, clock.instant()));
        } catch (RuntimeException e) {
            schedules.releaseLease(ctx, runId);
            throw e;
        }
        return total;
    }

    /** One pass of the change, from a fresh read, under the lease. */
    private Result pass(AccessContext ctx, ChangeBatch.Source source, ChangeBatch.By by) {
        CoachProfile coach = coach(ctx);
        ZoneId zone = ZoneId.of(coach.coachTimezone());
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, zone);
        LocalDate until = Weeks.storeUntil(today);
        WeeklySchedule weekly = schedules.findDefault(ctx).orElse(null);
        List<LessonTime> desired = LessonTimes.make(weekly, schedules.overrides(ctx, today, until), today, until, zone,
                coach.currency().name(), coach.requiredNoticeHours(), now);

        ScheduleRepository.Applied done = schedules.apply(ctx, ScheduleChange.plan(schedules.lessonTimes(ctx, today, until), desired, now));
        int cancelled = 0, repriced = 0, told = 0;
        // Read again: a time booked since the first read is cancelled or re-priced in this batch (ADR-MASTER section 9).
        // A cancel or re-price refused because the lesson changed under it (a family left, another booked or joined) is
        // planned again from a fresh read, as its own batch, so whoever is booked now gets the change on a line of their
        // own and is emailed; the family who left is skipped (owner, 2026-11-21). A few rounds at most: anything still
        // changing after that is the drift check's.
        for (int round = 0; round < ROUNDS; round++) {
            Instant at = clock.instant();
            ScheduleChange booked = ScheduleChange.plan(schedules.lessonTimes(ctx, today, until), desired, at);
            // A time a family cancelled since the last read, now open, is removed or replaced like any open time.
            done = plus(done, openTimes(ctx, booked));
            if (!booked.touchesBookings()) {
                break;
            }
            int[] counts = runBatch(ctx, source, by, booked, seatsByTime(schedules.seats(ctx, today, until)), at);
            cancelled += counts[0];
            repriced += counts[1];
            told += counts[2];
            if (counts[3] == 0) {
                break;
            }
        }
        return new Result(done.added(), done.removed(), done.replaced(), done.skipped(), cancelled, repriced, told);
    }

    /** How many batches one apply runs at most: the first, and fresh ones for lessons that changed under it. */
    static final int ROUNDS = 3;

    /** The plan's open-time writes only (adds, removes, replaces), each under its condition; nothing booked is touched. */
    private ScheduleRepository.Applied openTimes(AccessContext ctx, ScheduleChange plan) {
        if (plan.isEmpty()) {
            return new ScheduleRepository.Applied(0, 0, 0, 0);
        }
        return schedules.apply(ctx, new ScheduleChange(plan.add(), plan.remove(), plan.replace()));
    }

    private static ScheduleRepository.Applied plus(ScheduleRepository.Applied a, ScheduleRepository.Applied b) {
        return new ScheduleRepository.Applied(a.added() + b.added(), a.removed() + b.removed(), a.replaced() + b.replaced(),
                a.skipped() + b.skipped());
    }

    /** What a reconcile did: stuck batches settled, and the new batch's result. */
    public record Reconciled(int settled, Result result) {
    }

    /**
     * {@code reconcile-schedule} and {@code sched-drift-check}'s finish (ADR-MASTER section 19; ADR-010, 2026-11-17):
     * first settles every batch stuck for over an hour (its remaining lines skipped, its header {@code EXECUTED} with what
     * was done), then compares the lesson times the schedule makes with the stored ones and writes any difference as a new
     * {@code RECONCILE} batch. Safe to run any time: a batch still running (under an hour) is left alone.
     */
    public Reconciled reconcile(AccessContext ctx) {
        int settled = 0;
        for (ChangeBatch b : batches.unfinished(ctx, clock.instant().minus(STUCK))) {
            batches.settle(ctx, b);
            settled++;
        }
        return new Reconciled(settled, apply(ctx, ChangeBatch.Source.RECONCILE));
    }

    /** What a check finds for one coach, reading only (ADR-MASTER section 19, "Drift check"). */
    public record Drift(int stuckBatches, int missedCancellations, int outstandingReprices) {
        public boolean clean() {
            return stuckBatches == 0 && missedCancellations == 0 && outstandingReprices == 0;
        }
    }

    /**
     * {@code sched-drift-check} for one coach, writing nothing: batches stuck for over an hour, and the evaluator's verdict
     * on the stored lesson times and seats from today on: booked lessons the schedule no longer makes (should have been
     * cancelled) and booked lessons at the wrong price.
     */
    public Drift drift(AccessContext ctx) {
        CoachProfile coach = coach(ctx);
        ZoneId zone = ZoneId.of(coach.coachTimezone());
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, zone);
        LocalDate until = Weeks.storeUntil(today);
        WeeklySchedule weekly = schedules.findDefault(ctx).orElse(null);
        List<LessonTime> desired = LessonTimes.make(weekly, schedules.overrides(ctx, today, until), today, until, zone,
                coach.currency().name(), coach.requiredNoticeHours(), now);
        ScheduleChange verdict = ScheduleChange.plan(schedules.lessonTimes(ctx, today, until), desired, now);
        // A lesson someone is checked in to is kept on purpose (CHECKED_IN), so it isn't a missed cancellation.
        Map<String, List<Seat>> seats = verdict.cancel().isEmpty() ? Map.of() : seatsByTime(schedules.seats(ctx, today, until));
        long missed = verdict.cancel().stream()
                .filter(c -> seats.getOrDefault(c.time().key(), List.of()).stream().noneMatch(ScheduleChangeService::started)).count();
        return new Drift(batches.unfinished(ctx, now.minus(STUCK)).size(), (int) missed, verdict.reprice().size());
    }

    /**
     * {@code sched-lesson-roller} for one coach: the lesson times the schedule makes from {@code date} to the end of what's
     * stored ({@link Weeks#storeUntil}) that don't exist yet. Only adds; a time that exists is left as it is, booked or not.
     * Takes the date it's for, as the Scheduler gives it (ADR-MASTER section 14), and works from the start of that day in
     * the coach's zone.
     *
     * <p>Each date's adds are written only while its schedule is still the one read ({@link ScheduleRepository#roll}), so
     * a time a schedule change has just removed is never put back. If a date changed meanwhile, it's planned again once
     * from a fresh read; anything still left is the next night's run.
     *
     * @return lesson times added
     */
    public int roll(AccessContext ctx, LocalDate date) {
        CoachProfile coach = coach(ctx);
        ZoneId zone = ZoneId.of(coach.coachTimezone());
        Instant from = date.atStartOfDay(zone).toInstant();
        LocalDate until = Weeks.storeUntil(date);
        int added = 0;
        for (int attempt = 0; attempt < 2; attempt++) {
            WeeklySchedule weekly = schedules.findDefault(ctx).orElse(null);
            Map<LocalDate, List<ScheduleBlock>> overrides = schedules.overrides(ctx, date, until);
            List<LessonTime> desired = LessonTimes.make(weekly, overrides, date, until, zone,
                    coach.currency().name(), coach.requiredNoticeHours(), from);
            ScheduleChange plan = ScheduleChange.plan(schedules.lessonTimes(ctx, date, until), desired, from);
            if (plan.add().isEmpty()) {
                break;
            }
            ScheduleRepository.Rolled r = schedules.roll(ctx, plan.add(), weekly == null ? null : weekly.scheduleVersion(), overrides);
            added += r.added();
            if (!r.stale()) {
                break;
            }
        }
        return added;
    }

    /** Header, planned lines, then each lesson in its own transaction, then the header {@code EXECUTED}. */
    /**
     * The name of the time off covering {@code date}, if one does (Batch 36): kept on the line, since the time off itself
     * goes when the coach deletes it or 30 days after its last day (owner, 2026-12-21).
     */
    private static String timeOffOn(List<TempSchedule> timeOff, LocalDate date) {
        return timeOff.stream().filter(temp -> !date.isBefore(temp.startDate()) && !date.isAfter(temp.endDate()))
                .map(TempSchedule::displayName).findFirst().orElse(null);
    }

    private int[] runBatch(AccessContext ctx, ChangeBatch.Source source, ChangeBatch.By by, ScheduleChange plan, Map<String, List<Seat>> seats, Instant now) {
        List<LocalDate> dates = new ArrayList<>();
        plan.cancel().forEach(c -> dates.add(c.time().lessonDate()));
        plan.reprice().forEach(r -> dates.add(r.time().lessonDate()));
        Set<String> families = new LinkedHashSet<>();
        plan.cancel().forEach(c -> bookedIn(seats, c.time()).forEach(s -> families.add(s.clientId())));
        plan.reprice().forEach(r -> bookedIn(seats, r.time()).forEach(s -> families.add(s.clientId())));
        ChangeBatch batch = new ChangeBatch(UUID.randomUUID().toString(), now, source, by, ctx.coachId(),
                dates.stream().min(Comparator.naturalOrder()).orElse(null), dates.stream().max(Comparator.naturalOrder()).orElse(null),
                plan.cancel().size() + plan.reprice().size(), families.size(), ChangeBatch.Execution.PLANNED);
        batches.begin(ctx, batch);

        Map<String, List<CancellationLine>> cancelLines = new HashMap<>();
        Map<String, List<RepriceLine>> repriceLines = new HashMap<>();
        List<TempSchedule> timeOff = plan.cancel().isEmpty() ? List.of()
                : schedules.temps(ctx).stream().filter(temp -> temp.kind() == TempSchedule.Kind.TIME_OFF).toList();
        for (ScheduleChange.Cancel c : plan.cancel()) {
            List<Seat> in = joinedIn(seats, c.time());
            List<String> order = in.stream().map(Seat::studentId).toList();
            String timeOffName = timeOffOn(timeOff, c.time().lessonDate());
            cancelLines.put(c.time().key(), in.stream().map(s -> {
                CancellationLine line = CancellationLine.of(batch, s,
                        c.time().shareFor(c.time().priceMinor(), s.studentId(), order), c.time().currency(), now)
                        .withStatus(ChangeBatch.Execution.PLANNED);
                return timeOffName == null ? line : line.byTimeOff(timeOffName);
            }).toList());
        }
        for (ScheduleChange.Reprice r : plan.reprice()) {
            List<Seat> in = bookedIn(seats, r.time());
            List<String> order = in.stream().map(Seat::studentId).toList();
            repriceLines.put(r.time().key(), in.stream().map(s -> RepriceLine.planned(batch, s,
                    r.time().shareFor(r.time().priceMinor(), s.studentId(), order),
                    r.time().shareFor(r.newPriceMinor(), s.studentId(), order), r.time().currency())).toList());
        }
        batches.plan(ctx, batch, cancelLines.values().stream().flatMap(List::stream).toList(),
                repriceLines.values().stream().flatMap(List::stream).toList());

        int cancelled = 0, repriced = 0, failed = 0;
        Set<String> told = new LinkedHashSet<>();
        for (ScheduleChange.Cancel c : plan.cancel()) {
            List<String> keys = cancelLines.get(c.time().key()).stream().map(CancellationLine::key).toList();
            List<Seat> all = seats.getOrDefault(c.time().key(), List.of());
            if (all.stream().anyMatch(ScheduleChangeService::started)) {
                // Someone is checked in or marked a no-show: the lesson has started for them, and a bulk action never
                // cancels it (ADR-MASTER section 10, "General"). The save status lists it as kept (owner, 2026-11-21).
                batches.skip(ctx, keys, ChangeBatchRepository.CHECKED_IN);
            } else if (batches.cancel(ctx, c.time(), all, c.replacement(), keys, clock.instant())) {
                cancelled++;
                bookedIn(seats, c.time()).forEach(s -> told.add(s.clientId()));
            } else {
                failed++;
                batches.skip(ctx, keys, whyNotCancelled(ctx, c.time()));
            }
        }
        for (ScheduleChange.Reprice r : plan.reprice()) {
            List<String> keys = repriceLines.get(r.time().key()).stream().map(RepriceLine::key).toList();
            if (batches.reprice(ctx, r.time(), bookedIn(seats, r.time()), r.newPriceMinor(), keys, clock.instant())) {
                repriced++;
                bookedIn(seats, r.time()).forEach(s -> told.add(s.clientId()));
            } else {
                failed++;
                batches.skip(ctx, keys, r.time().startsAtUtc().isAfter(clock.instant())
                        ? ChangeBatchRepository.BOOKING_GONE : ChangeBatchRepository.LESSON_PASSED);
            }
        }
        batches.finish(ctx, batch.executed(cancelled + repriced, told.size()));
        return new int[] {cancelled, repriced, told.size(), failed};
    }

    // ---------------------------------------------------------------------- preview

    /**
     * What saving would do to booked lessons, with the proposed weekly schedule and date items in place of the
     * stored ones. Only dates for which {@code onlyDates} is true are reported (a dated change reports its own dates).
     */
    public Preview preview(AccessContext ctx, WeeklySchedule weekly, Map<LocalDate, List<ScheduleBlock>> overrides,
                           Predicate<LocalDate> onlyDates, List<PriceChange> big) {
        CoachProfile coach = coach(ctx);
        ZoneId zone = ZoneId.of(coach.coachTimezone());
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, zone);
        LocalDate until = Weeks.storeUntil(today);
        List<LessonTime> desired = LessonTimes.make(weekly, overrides, today, until, zone, coach.currency().name(),
                coach.requiredNoticeHours(), now);
        ScheduleChange plan = ScheduleChange.plan(schedules.lessonTimes(ctx, today, until), desired, now);
        Map<String, List<Seat>> seats = seatsByTime(schedules.seats(ctx, today, until));
        List<Impact> cancel = new ArrayList<>(), reprice = new ArrayList<>(), kept = new ArrayList<>();
        Set<String> families = new LinkedHashSet<>();
        List<Impact> checkedIn = new ArrayList<>();
        for (ScheduleChange.Cancel c : plan.cancel()) {
            if (!onlyDates.test(c.time().lessonDate())) {
                continue;
            }
            // A lesson someone is checked in to won't be cancelled (the save keeps it), so it isn't shown as cancelled.
            if (seats.getOrDefault(c.time().key(), List.of()).stream().anyMatch(ScheduleChangeService::started)) {
                checkedIn.add(impact(c.time(), null, seats, null));
            } else {
                cancel.add(impact(c.time(), null, seats, families));
            }
        }
        for (ScheduleChange.Reprice r : plan.reprice()) {
            if (onlyDates.test(r.time().lessonDate())) {
                reprice.add(impact(r.time(), r.newPriceMinor(), seats, families));
            }
        }
        for (ScheduleChange.Reprice r : plan.kept()) {
            if (onlyDates.test(r.time().lessonDate())) {
                kept.add(impact(r.time(), r.newPriceMinor(), seats, null));
            }
        }
        return new Preview(cancel, reprice, kept, checkedIn, families.size(), big);
    }

    /**
     * The review of a weekly schedule change: every problem refuses it, as the save would; a block whose price moves
     * by half or more is listed to acknowledge. Dates under time off or a special schedule aren't reported: a weekly
     * change doesn't reach them.
     */
    public Preview previewWeekly(AccessContext ctx, List<BlockTemplate> templates) {
        Preview out = buildPreviewWeekly(ctx, templates);
        log(ctx, "schedule-preview", out);
        return out;
    }

    private Preview buildPreviewWeekly(AccessContext ctx, List<BlockTemplate> templates) {
        List<String> problems = ScheduleRules.problems(templates);
        if (!problems.isEmpty()) {
            throw DomainException.invalid("blocks", String.join("\n", problems));
        }
        Optional<WeeklySchedule> saved = schedules.findDefault(ctx);
        WeeklySchedule proposed = new WeeklySchedule(ScheduleRules.blocks(templates), saved.map(WeeklySchedule::scheduleVersion).orElse(0L) + 1);
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneId.of(coach(ctx).coachTimezone()));
        Map<LocalDate, List<ScheduleBlock>> overrides = schedules.overrides(ctx, today, Weeks.storeUntil(today));
        return preview(ctx, proposed, overrides, d -> !overrides.containsKey(d),
                PriceChange.big(saved.map(ScheduleRules::fromWeekly).orElse(List.of()), templates));
    }

    /**
     * The review of time off or a special schedule: only its dates, old and new, are reported. {@code proposed} null:
     * deleting {@code previous}, so the weekly schedule applies to its dates again.
     */
    public Preview previewTemp(AccessContext ctx, TempSchedule proposed, TempSchedule previous) {
        Preview out = buildPreviewTemp(ctx, proposed, previous);
        log(ctx, "temp-preview", out);
        return out;
    }

    private Preview buildPreviewTemp(AccessContext ctx, TempSchedule proposed, TempSchedule previous) {
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneId.of(coach(ctx).coachTimezone()));
        Map<LocalDate, List<ScheduleBlock>> overrides = new HashMap<>(schedules.overrides(ctx, today, Weeks.storeUntil(today)));
        if (previous != null) {
            previous.dates().forEach(overrides::remove);
        }
        if (proposed != null) {
            overrides.putAll(proposed.dateBlocks());
        }
        List<PriceChange> big = previous == null || proposed == null ? List.of() : PriceChange.big(previous.templates(), proposed.templates());
        return preview(ctx, schedules.findDefault(ctx).orElse(null), overrides,
                d -> (proposed != null && proposed.covers(d)) || (previous != null && previous.covers(d)), big);
    }

    /** The newest schedule-change batch, for the save status. */
    public Optional<Status> status(AccessContext ctx) {
        Optional<Status> out = buildStatus(ctx);
        out.map(st -> java.util.stream.Stream.concat(st.passed().stream(), st.checkedIn().stream()).toList())
                .filter(shown -> !shown.isEmpty()).ifPresent(shown -> AccessLog.coachRead(ctx, "schedule-status", new AccessLog.Ids()
                .addAll("studentId", shown.stream().map(CancellationLine::studentId).toList())
                .addAll("clientId", shown.stream().map(CancellationLine::clientId).toList()), List.of("studentName")));
        return out;
    }

    private Optional<Status> buildStatus(AccessContext ctx) {
        Instant now = clock.instant();
        return batches.latest(ctx).map(l -> new Status(l.batch(),
                l.batch().executionStatus() != ChangeBatch.Execution.EXECUTED && l.batch().createdAt().plus(STUCK).isBefore(now), l.passed(),
                l.checkedIn()));
    }

    // ---------------------------------------------------------------------- helpers

    private static Impact impact(LessonTime t, Integer newPrice, Map<String, List<Seat>> seats, Set<String> families) {
        List<Who> who = bookedIn(seats, t).stream().map(s -> new Who(s.studentId(), s.studentName(), s.clientId())).toList();
        if (families != null) {
            who.forEach(w -> families.add(w.familyId()));
        }
        return new Impact(t.lessonDate(), t.startTime(), t.durationMinutes(), t.priceMinor(), newPrice, who);
    }

    private static Map<String, List<Seat>> seatsByTime(List<Seat> seats) {
        Map<String, List<Seat>> out = new HashMap<>();
        for (Seat s : seats) {
            out.computeIfAbsent(LessonTime.key(s.lessonDate(), s.startTime()), k -> new ArrayList<>()).add(s);
        }
        out.values().forEach(l -> l.sort(Comparator.comparing(Seat::joinedAt)));
        return out;
    }

    private static List<Seat> bookedIn(Map<String, List<Seat>> seats, LessonTime t) {
        return seats.getOrDefault(t.key(), List.of()).stream().filter(s -> s.seatStatus() == Seat.Status.BOOKED).toList();
    }

    /** Every skater in the lesson, booked, checked in or a no-show; not an invited one. */
    private static List<Seat> joinedIn(Map<String, List<Seat>> seats, LessonTime t) {
        return seats.getOrDefault(t.key(), List.of()).stream().filter(s -> s.seatStatus() != Seat.Status.INVITED).toList();
    }

    /**
     * Why a planned cancel was refused: the lesson started, someone was checked in (or marked a no-show) after the plan
     * read it, or its booking changed.
     */
    private String whyNotCancelled(AccessContext ctx, LessonTime t) {
        if (!t.startsAtUtc().isAfter(clock.instant())) {
            return ChangeBatchRepository.LESSON_PASSED;
        }
        boolean checkedIn = schedules.seats(ctx, t.lessonDate(), t.lessonDate()).stream()
                .anyMatch(s -> s.startTime().equals(t.startTime()) && started(s));
        return checkedIn ? ChangeBatchRepository.CHECKED_IN : ChangeBatchRepository.BOOKING_GONE;
    }

    /** Checked in or marked a no-show: check-in opens an hour before the start ({@code Attendance.EARLY}). */
    private static boolean started(Seat s) {
        return s.seatStatus() == Seat.Status.CHECKED_IN || s.seatStatus() == Seat.Status.NO_SHOW;
    }

    private CoachProfile coach(AccessContext ctx) {
        return coaches.find(ctx).orElseThrow(() -> DomainException.notFound("Finish setting up your account first."));
    }

    /** One access-log line for the skaters a preview names (ADR-MASTER section 18). */
    private static void log(AccessContext ctx, String operation, Preview p) {
        List<Who> who = java.util.stream.Stream.of(p.cancel(), p.reprice(), p.kept())
                .flatMap(List::stream).flatMap(i -> i.skaters().stream()).toList();
        if (!who.isEmpty()) {
            AccessLog.coachRead(ctx, operation, new AccessLog.Ids()
                    .addAll("studentId", who.stream().map(Who::studentId).toList())
                    .addAll("clientId", who.stream().map(Who::familyId).toList()), List.of("name"));
        }
    }
}
