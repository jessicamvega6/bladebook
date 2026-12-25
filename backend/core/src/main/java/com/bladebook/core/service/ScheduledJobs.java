package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.NotifyRepository.SeatRow;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.EmailFormat;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Seat;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.stream.Collectors;

/**
 * The scheduled jobs that send email, and the nightly roller (ADR-MASTER section 14). Each takes the date it is for, as the
 * Scheduler's trigger carries it, and never reads the clock for it, so a re-run works on that date. On AWS each is its own
 * function on an EventBridge Scheduler rule; locally a timer and a local-only route call them (a listed shortcut, SC-22).
 */
public final class ScheduledJobs {

    /** What {@code sched-day-reminder} did. */
    public record DayOf(int reminders, int morningEmails) {
    }

    /** What {@code sched-unpaid-reminder} did. */
    public record Unpaid(int emails, int lessons) {
    }

    /** What {@code sched-lesson-roller} did. */
    public record Rolled(int coaches, int added) {
    }

    private static final Logger LOG = Logger.getLogger(ScheduledJobs.class.getName());

    private final NotifyRepository repo;
    private final NotificationService notifications;
    private final ScheduleChangeService schedules;
    private final Mailer mailer;
    /** {@code null}: no threshold set, so the unpaid reminder sends nothing (ADR-MASTER section 12). */
    private final Integer unpaidThresholdDays;

    public ScheduledJobs(NotifyRepository repo, NotificationService notifications, ScheduleChangeService schedules, Mailer mailer,
                         Integer unpaidThresholdDays) {
        this.repo = repo;
        this.notifications = notifications;
        this.schedules = schedules;
        this.mailer = mailer;
        this.unpaidThresholdDays = unpaidThresholdDays;
    }

    // ------------------------------------------------------------ sched-day-reminder

    /**
     * ~7:00am: one day-of reminder per family per coach, listing each of that family's lessons with the coach on
     * {@code date} (owner, 2026-11-13, G-37: one per family per day, replacing one per lesson per skater; per coach because
     * each family email carries its own coach's Reply-To), and the coach's morning email listing that day's lessons with
     * the rinkside link (guard {@code morningEmailSentOn} on the profile). Only {@code BOOKED}, {@code CHECKED_IN} and
     * {@code NO_SHOW} seats, which are the ones on GSI2. A family that switched its day-of reminder off gets none, and a
     * coach who switched the morning email off gets none; neither claims a guard, so switching one back on before a
     * re-run that day sends it.
     *
     * <p>The guard stays {@code remindedOn} on each seat: every seat in the email is claimed before it's sent and all are
     * given back if it isn't accepted, so a re-run sends nothing twice and a failed email is sent whole next time. A
     * failure other than SES's refusal fails the run once every other email is sent, so the Scheduler's retry sends it
     * (ADR-MASTER section 19).
     */
    public DayOf dayOf(LocalDate date) {
        List<SeatRow> seats = repo.seatsOn(date).stream()
                .filter(row -> row.seat().seatStatus() != Seat.Status.INVITED && row.seat().clientId() != null)
                .sorted(Comparator.comparing((SeatRow row) -> row.seat().coachId()).thenComparing(row -> row.seat().startTime()))
                .toList();
        Map<String, List<SeatRow>> byCoach = seats.stream()
                .collect(Collectors.groupingBy(row -> row.seat().coachId(), LinkedHashMap::new, Collectors.toList()));
        int reminders = 0;
        int mornings = 0;
        Sending.Unsent unsent = new Sending.Unsent();
        for (Map.Entry<String, List<SeatRow>> entry : byCoach.entrySet()) {
            CoachProfile coach = repo.coach(entry.getKey()).orElse(null);
            if (coach == null) {
                continue;
            }
            Map<String, List<SeatRow>> byFamily = entry.getValue().stream()
                    .collect(Collectors.groupingBy(row -> row.seat().clientId(), LinkedHashMap::new, Collectors.toList()));
            for (List<SeatRow> family : byFamily.values()) {
                reminders += unsent.of(() -> reminder(coach, family, entry.getValue(), date) ? 1 : 0);
            }
            mornings += unsent.of(() -> morning(coach, entry.getValue(), date) ? 1 : 0);
        }
        unsent.throwIfAny();
        return new DayOf(reminders, mornings);
    }

    /** A job's claims for one email: abandoned after {@link NotifyRepository#JOB_CLAIM_ABANDONED}. */
    private Claims claims() {
        // The claim's own time, not the date the run is for: a claim's age is real time.
        return new Claims(repo, notifications.now(), NotifyRepository.JOB_CLAIM_ABANDONED);
    }

    private boolean reminder(CoachProfile coach, List<SeatRow> mine, List<SeatRow> sameDay, LocalDate date) {
        FamilyProfile family = repo.family(mine.get(0).seat().clientId()).orElse(null);
        if (family == null || !family.emails().dayOf()) {
            return false;
        }
        String pk = "COACH#" + coach.coachId();
        Claims claims = claims();
        List<Seat> claimed = new ArrayList<>();
        for (SeatRow row : mine) {
            if (!date.toString().equals(row.guard(NotifyRepository.REMINDED_ON))
                    && claims.dated(pk, row.seat().key(), NotifyRepository.REMINDED_ON, date.toString())) {
                claimed.add(row.seat());
            }
        }
        if (claimed.isEmpty()) {
            claims.throwIfInProgress("day-of-reminder");
            return false;
        }
        List<Map<String, Object>> lessons = new ArrayList<>();
        for (Seat seat : claimed) {
            Map<String, Object> lesson = new LinkedHashMap<>();
            lesson.put("time", EmailFormat.time(seat.startTime()));
            lesson.put("skater", EmailFormat.first(seat.studentName()));
            lesson.put("length", EmailFormat.length(seat.durationMinutes()));
            lesson.put("rink", NotificationService.RINK);
            sameDay.stream().map(SeatRow::seat)
                    .filter(other -> other.startTime().equals(seat.startTime()) && !other.studentId().equals(seat.studentId()))
                    .map(Seat::studentName).findFirst().ifPresent(name -> lesson.put("sharedWith", name));
            lessons.add(lesson);
        }
        List<String> skaters = claimed.stream().map(seat -> EmailFormat.first(seat.studentName())).distinct().toList();
        Seat first = claimed.get(0);
        Map<String, Object> data = notifications.familyData(coach, family);
        data.put("skaterNames", EmailFormat.and(skaters));
        data.put("plural", skaters.size() > 1);
        data.put("firstTime", EmailFormat.time(first.startTime()));
        data.put("rink", NotificationService.RINK);
        data.put("lessons", lessons);
        repo.lesson(coach.coachId(), first.lessonDate(), first.startTime())
                .ifPresent(lesson -> data.put("noticeHours", Integer.toString(lesson.requiredNoticeHours())));
        boolean sent = claims.send(mailer, Email.toFamily("day-of-reminder", family.email(), coach, data));
        claims.throwIfInProgress("day-of-reminder");
        return sent;
    }

    private boolean morning(CoachProfile coach, List<SeatRow> seats, LocalDate date) {
        if (!coach.emails().morning()) {
            return false;
        }
        String pk = "COACH#" + coach.coachId();
        Claims claims = claims();
        if (!claims.dated(pk, "PROFILE", NotifyRepository.MORNING_EMAIL_SENT_ON, date.toString())) {
            claims.throwIfInProgress("coach-morning");
            return false;
        }
        Map<LocalTime, List<Seat>> byTime = new TreeMap<>();
        seats.forEach(row -> byTime.computeIfAbsent(row.seat().startTime(), ignored -> new ArrayList<>()).add(row.seat()));
        List<Map<String, Object>> lessons = new ArrayList<>();
        byTime.forEach((start, in) -> {
            Map<String, Object> lesson = new LinkedHashMap<>();
            lesson.put("time", EmailFormat.time(start));
            lesson.put("skaters", in.stream().sorted(Comparator.comparing(Seat::joinedAt)).map(Seat::studentName).collect(Collectors.joining(" & ")));
            lesson.put("length", EmailFormat.length(in.get(0).durationMinutes()));
            lesson.put("rink", NotificationService.RINK);
            lesson.put("shared", in.size() > 1);
            lessons.add(lesson);
        });
        Map<String, Object> data = notifications.coachData(coach);
        data.put("today", EmailFormat.date(date));
        data.put("lessonCount", Integer.toString(lessons.size()));
        data.put("firstTime", lessons.get(0).get("time"));
        data.put("lessons", lessons);
        return claims.send(mailer, Email.toCoach("coach-morning", coach, data));
    }

    // --------------------------------------------------------- sched-unpaid-reminder

    /**
     * Monday morning: one email per coach listing every lesson still unpaid from more than the threshold ago (7 days),
     * each at its share, a no-show labelled, and "attendance not recorded" where nothing was
     * recorded. A lesson is listed every Monday until it is paid or waived; each listed seat is stamped
     * {@code settleReminderSentOn} with this Monday, so a re-run for the same Monday doesn't list it twice. No threshold set
     * means nothing is sent, and so does a coach who switched this email off: their lessons aren't stamped, and are listed
     * the first Monday after it's switched back on. A coach's email not accepted fails the run after the others, as {@link #dayOf}.
     */
    public Unpaid unpaid(LocalDate monday) {
        if (unpaidThresholdDays == null) {
            return new Unpaid(0, 0);
        }
        LocalDate before = monday.minusDays(unpaidThresholdDays);
        Map<String, List<SeatRow>> byCoach = repo.unpaid().stream()
                .filter(row -> "UNPAID".equals(row.paymentStatus()) && row.seat().seatStatus() != Seat.Status.INVITED
                        && row.seat().lessonDate().isBefore(before)
                        && !monday.toString().equals(row.guard(NotifyRepository.SETTLE_REMINDER_SENT_ON)))
                .sorted(Comparator.comparing((SeatRow row) -> row.seat().lessonDate()).thenComparing(row -> row.seat().startTime()))
                .collect(Collectors.groupingBy(row -> row.seat().coachId(), LinkedHashMap::new, Collectors.toList()));
        int emails = 0;
        int lessons = 0;
        Sending.Unsent unsent = new Sending.Unsent();
        for (Map.Entry<String, List<SeatRow>> entry : byCoach.entrySet()) {
            CoachProfile coach = repo.coach(entry.getKey()).orElse(null);
            if (coach == null || !coach.emails().unpaid()) {
                continue;
            }
            String pk = "COACH#" + coach.coachId();
            Claims claims = claims();
            List<SeatRow> mine = entry.getValue().stream()
                    .filter(row -> claims.dated(pk, row.seat().key(), NotifyRepository.SETTLE_REMINDER_SENT_ON, monday.toString())).toList();
            if (mine.isEmpty()) {
                unsent.of(() -> {
                    claims.throwIfInProgress("coach-unpaid-weekly");
                    return 0;
                });
                continue;
            }
            String currency = coach.currency().name();
            List<Map<String, Object>> rows = new ArrayList<>();
            for (SeatRow row : mine) {
                Seat seat = row.seat();
                Optional<LessonTime> lessonTime = repo.lesson(coach.coachId(), seat.lessonDate(), seat.startTime());
                List<SeatRow> in = repo.seatsAt(coach.coachId(), seat.lessonDate(), seat.startTime());
                int amount = lessonTime.map(time -> NotificationService.share(time, seat.studentId(), in)).orElse(0);
                currency = lessonTime.map(LessonTime::currency).orElse(currency);
                List<String> notes = new ArrayList<>();
                if (seat.seatStatus() == Seat.Status.NO_SHOW) {
                    notes.add("No-show");
                } else if (seat.seatStatus() == Seat.Status.BOOKED) {
                    notes.add("Attendance not recorded");
                }
                if (NotificationService.booked(in).size() > 1) {
                    notes.add("Shared lesson · their share");
                }
                Map<String, Object> lesson = new LinkedHashMap<>();
                lesson.put("date", EmailFormat.date(seat.lessonDate()));
                lesson.put("time", EmailFormat.time(seat.startTime()));
                lesson.put("skater", seat.studentName());
                NotificationService.amount(lesson, amount, row.fee(), currency);
                lesson.put("note", String.join(" · ", notes));
                rows.add(lesson);
            }
            Map<String, Object> data = notifications.coachData(coach);
            data.put("lessonCount", Integer.toString(rows.size()));
            data.put("threshold", unpaidThresholdDays + (unpaidThresholdDays == 1 ? " day" : " days"));
            data.put("lessons", rows);
            if (unsent.of(() -> {
                int one = claims.send(mailer, Email.toCoach("coach-unpaid-weekly", coach, data)) ? 1 : 0;
                claims.throwIfInProgress("coach-unpaid-weekly");
                return one;
            }) == 1) {
                emails++;
                lessons += rows.size();
            }
        }
        unsent.throwIfAny();
        return new Unpaid(emails, lessons);
    }

    // ----------------------------------------------------------- sched-lesson-roller

    /**
     * Nightly: each coach's missing lesson times, from {@code date} to the end of what's stored (the booking window plus 12
     * months, so a repeating booking has its dates), made from the schedule. It only adds: nothing is removed or re-priced.
     */
    public Rolled roll(LocalDate date) {
        int coaches = 0;
        int added = 0;
        for (String coachId : repo.coachIds()) {
            try {
                added += schedules.roll(new AccessContext(coachId), date);
                coaches++;
            } catch (RuntimeException error) {
                LOG.log(Level.WARNING, "sched-lesson-roller: one coach failed; the rest go on", error);
            }
        }
        return new Rolled(coaches, added);
    }
}
