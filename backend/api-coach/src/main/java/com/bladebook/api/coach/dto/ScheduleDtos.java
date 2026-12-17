package com.bladebook.api.coach.dto;

import com.bladebook.core.domain.BlockTemplate;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.IceType;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.CoachCancelRequest;
import com.bladebook.core.service.CalendarService;
import com.bladebook.core.service.CoachCancelService;
import com.bladebook.core.service.ScheduleService;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * What api-coach sends and accepts for the weekly schedule and the calendar. Times are the coach's local
 * {@code HH:mm}; days are {@code 0} (Sunday) to {@code 6} (Saturday), as in {@code schedule-cases.json}.
 */
public final class ScheduleDtos {

    private ScheduleDtos() {
    }

    /** One block template. {@code off} lists the slots switched off, by day: {@code {"1": ["07:00"]}}. */
    public record TemplateDto(int seq, String name, String startTime, String endTime, Integer lessonMinutes,
                              Integer priceMinor, Integer maxSkaters, String iceType, List<Integer> days,
                              Map<String, List<String>> off) {

        static TemplateDto of(BlockTemplate template) {
            List<Integer> days = new ArrayList<>();
            for (DayOfWeek day : template.days()) {
                days.add(index(day));
            }
            days.sort(null);
            Map<String, List<String>> off = new TreeMap<>();
            template.off().forEach((day, times) -> off.put(Integer.toString(index(day)),
                    times.stream().sorted().map(LocalTime::toString).toList()));
            return new TemplateDto(template.seq(), template.name(), str(template.startTime()), str(template.endTime()),
                    template.lessonMinutes(), template.priceMinor(), template.maxSkaters(),
                    template.iceType() == null ? null : template.iceType().name(), days, off);
        }

        BlockTemplate toTemplate() {
            Set<DayOfWeek> ds = EnumSet.noneOf(DayOfWeek.class);
            for (Integer dayNumber : days == null ? List.<Integer>of() : days) {
                ds.add(day(dayNumber));
            }
            Map<DayOfWeek, Set<LocalTime>> offSlots = new EnumMap<>(DayOfWeek.class);
            if (off != null) {
                off.forEach((dayKey, times) -> {
                    int dayNumber;
                    try {
                        dayNumber = Integer.parseInt(dayKey);
                    } catch (NumberFormatException error) {
                        throw DomainException.invalid("off", "Something in the form couldn't be read. Reload and try again.");
                    }
                    Set<LocalTime> ts = new HashSet<>();
                    for (String slot : times == null ? List.<String>of() : times) {
                        ts.add(time("off", slot));
                    }
                    offSlots.put(day(dayNumber), ts);
                });
            }
            return new BlockTemplate(seq, name, time("startTime", startTime), time("endTime", endTime), lessonMinutes,
                    priceMinor, maxSkaters, IceType.parse(iceType), ds, offSlots);
        }
    }

    public record ScheduleResponse(long scheduleVersion, boolean exists, List<TemplateDto> templates) {

        public static ScheduleResponse of(ScheduleService.ScheduleView view) {
            return new ScheduleResponse(view.scheduleVersion(), view.exists(),
                    view.templates().stream().map(TemplateDto::of).toList());
        }
    }

    /** A save: the templates, and the version the editor opened. */
    public record SaveRequest(long scheduleVersion, List<TemplateDto> templates) {

        public List<BlockTemplate> toTemplates() {
            if (templates == null) {
                return List.of();
            }
            return templates.stream().map(TemplateDto::toTemplate).toList();
        }
    }

    /** One lesson time as the coach's calendar shows it. */
    /** A skater in a booked time: "Ava P." for the week view; the full name and family for the day view. */
    public record SkaterDto(String studentId, String shortName, String fullName, String familyName, String familyId, int repeatsEveryWeeks) {
    }

    public record LessonDto(String startTime, int durationMinutes, int priceMinor, String currency, String lessonStatus,
                            int maxSkaters, int seatsTaken, List<SkaterDto> skaters) {

        static LessonDto of(LessonTime lessonTime, List<CalendarService.Booked> booked) {
            List<SkaterDto> in = booked.stream().filter(booking -> booking.startTime().equals(lessonTime.startTime()))
                    .map(booking -> new SkaterDto(booking.studentId(), booking.shortName(), booking.fullName(),
                            booking.familyName(), booking.familyId(), booking.repeatsEveryWeeks())).toList();
            return new LessonDto(lessonTime.startTime().toString(), lessonTime.durationMinutes(), lessonTime.priceMinor(),
                    lessonTime.currency(),
                    lessonTime.lessonStatus().name(), lessonTime.maxSkaters(), lessonTime.seatsTaken(), in);
        }
    }

    /** {@code special}: the time off or special schedule on that date ({@code kind}, {@code name}, dates), or null. */
    public record SpecialDto(String kind, String name, String startDate, String endDate) {
    }

    public record DayDto(String date, boolean override, List<LessonDto> lessons, SpecialDto special) {
    }

    /** {@code today} and {@code now} are the coach's, in the coach's time zone. */
    public record CalendarResponse(String coachTimezone, String today, String now, boolean hasSchedule, List<DayDto> days) {

        public static CalendarResponse of(CalendarService.CalendarView view) {
            return new CalendarResponse(view.coachTimezone(), view.today().toString(), view.now().toString(), view.hasSchedule(),
                    view.days().stream().map(day -> new DayDto(day.date().toString(), day.override(),
                            day.lessons().stream().map(lessonTime -> LessonDto.of(lessonTime, day.booked())).toList(),
                            day.special() == null ? null
                                    : new SpecialDto(day.special().kind().name(), day.special().displayName(),
                                            day.special().startDate().toString(), day.special().endDate().toString()))).toList());
        }
    }

    // ---------------------------------------------------------------- helpers

    static int index(DayOfWeek day) {
        return day.getValue() % 7;
    }

    static DayOfWeek day(Integer dayNumber) {
        if (dayNumber == null || dayNumber < 0 || dayNumber > 6) {
            throw DomainException.invalid("days", "Pick days from Sunday to Saturday.");
        }
        return dayNumber == 0 ? DayOfWeek.SUNDAY : DayOfWeek.of(dayNumber);
    }

    /** {@code HH:mm} on the quarter hour (ADR-MASTER section 6), or {@code null} when blank. */
    public static LocalTime time(String field, String text) {
        if (text == null || text.isBlank()) {
            return null;
        }
        LocalTime parsed;
        try {
            parsed = LocalTime.parse(text.trim());
        } catch (DateTimeParseException error) {
            throw DomainException.invalid(field, "Pick a time from the list.");
        }
        if (parsed.getMinute() % 15 != 0 || parsed.getSecond() != 0 || parsed.getNano() != 0) {
            throw DomainException.invalid(field, "Pick a time from the list.");
        }
        return parsed;
    }

    private static String str(LocalTime value) {
        return value == null ? null : value.toString();
    }

    /** One lesson to cancel, with its own release-or-hold choice ({@code RELEASE} or {@code HOLD}). */
    public record CancelPickDto(String date, String startTime, String after) {
    }

    /** {@code scope}: {@code LESSON}, {@code DAY} or {@code WEEK}. The week names only its Sunday. */
    public record CancelRequest(String scope, List<CancelPickDto> picks, String weekStart) {
        public CoachCancelRequest toRequest() {
            return CoachCancelRequest.parse(scope, picks == null ? null
                    : picks.stream().map(pick -> pick == null ? null
                            : new CoachCancelRequest.PickInput(pick.date(), pick.startTime(), pick.after())).toList(),
                    weekStart);
        }
    }

    public record CancelResponse(int cancelled, int held, int openHeld, int families, int skipped) {
        public static CancelResponse of(CoachCancelService.Result result) {
            return new CancelResponse(result.cancelled(), result.held(), result.openHeld(), result.families(), result.skipped());
        }
    }
}
