package com.bladebook.api.coach.dto;

import com.bladebook.core.service.AttendanceService;
import com.bladebook.core.service.RinksideWeekService;

import java.util.List;

/** The rinkside page and the Lessons page (Batch 7). Dates and times are the coach's own. */
public final class AttendanceDtos {

    private AttendanceDtos() {
    }

    /** {@code status}: {@code BOOKED}, {@code CHECKED_IN}, {@code NO_SHOW} or {@code NOT_RECORDED}. */
    public record SkaterDto(String studentId, String shortName, String fullName, String familyName, String status, String outcomeAt) {
        public static SkaterDto of(AttendanceService.Skater skater) {
            return new SkaterDto(skater.studentId(), skater.shortName(), skater.fullName(), skater.familyName(),
                    skater.status().name(), skater.outcomeAt() == null ? null : skater.outcomeAt().toString());
        }
    }

    /** {@code lessonStatus}: {@code BOOKED} or {@code HELD}. */
    public record RinkLessonDto(String date, String startTime, int durationMinutes, String startsAtUtc, String lessonStatus, List<SkaterDto> skaters) {
    }

    public record TodayDto(String coachFirstName, String coachTimezone, String today, String now, List<RinkLessonDto> lessons) {
        public static TodayDto of(AttendanceService.RinkDay rinkDay) {
            return new TodayDto(rinkDay.coachFirstName(), rinkDay.coachTimezone(), rinkDay.today().toString(),
                    rinkDay.now().toString(), rinkDay.lessons().stream()
                    .map(lesson -> new RinkLessonDto(lesson.time().lessonDate().toString(),
                            lesson.time().startTime().toString(), lesson.time().durationMinutes(),
                            lesson.time().startsAtUtc().toString(), lesson.time().lessonStatus().name(),
                            lesson.skaters().stream().map(SkaterDto::of).toList()))
                    .toList());
        }
    }

    /** A skater in a lesson on the Week tab: {@code familyId} lets the page count the families it will email. */
    public record WeekSkaterDto(String studentId, String shortName, String familyName, String familyId) {
    }

    public record WeekLessonDto(String date, String startTime, int durationMinutes, List<WeekSkaterDto> skaters) {
    }

    public record OpenTimeDto(String date, String startTime, int durationMinutes) {
    }

    /** {@code started}: booked lessons that day that can't be cancelled any more. */
    public record WeekDayDto(String date, List<WeekLessonDto> lessons, int started, List<OpenTimeDto> open) {
    }

    /** The rinkside Week tab (Batch 23): today to Saturday; {@code weekStart} is the Sunday that Cancel rest of week sends. */
    public record WeekDto(String coachTimezone, String today, String now, String weekStart, List<WeekDayDto> days) {
        public static WeekDto of(RinksideWeekService.RinkWeek week) {
            return new WeekDto(week.coachTimezone(), week.today().toString(), week.now().toString(),
                    week.weekStart().toString(), week.days().stream()
                    .map(day -> new WeekDayDto(day.date().toString(),
                            day.lessons().stream().map(lesson -> new WeekLessonDto(lesson.date().toString(),
                                    lesson.startTime().toString(), lesson.durationMinutes(),
                                    lesson.skaters().stream().map(skater -> new WeekSkaterDto(skater.studentId(),
                                            skater.shortName(), skater.familyName(), skater.familyId())).toList()))
                                    .toList(),
                            day.started(),
                            day.open().stream().map(openTime -> new OpenTimeDto(openTime.date().toString(),
                                    openTime.startTime().toString(), openTime.durationMinutes())).toList()))
                    .toList());
        }
    }

    /** {@code outcome}: {@code CHECKED_IN} or {@code NO_SHOW}; {@code outcomeAt} the phone's tap time (rinkside only). */
    public record OutcomeBody(String date, String startTime, String studentId, String outcome, String outcomeAt) {
    }

    public record ContactDto(String studentName, boolean isMinor, String relationship, String clientName, String phone, String email) {
        public static ContactDto of(AttendanceService.Contact contact) {
            return new ContactDto(contact.studentName(), contact.isMinor(), contact.relationship().name(), contact.clientName(),
                    contact.phone(), contact.email());
        }
    }

    public record PastLessonDto(String date, String startTime, int durationMinutes, SkaterDto skater, List<String> sharedWith) {
        public static PastLessonDto of(AttendanceService.PastLesson pastLesson) {
            return new PastLessonDto(pastLesson.date().toString(), pastLesson.startTime().toString(),
                    pastLesson.durationMinutes(), SkaterDto.of(pastLesson.skater()), pastLesson.sharedWith());
        }
    }
}
