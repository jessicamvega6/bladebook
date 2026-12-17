package com.bladebook.api.coach.dto;

import com.bladebook.core.domain.TodayBoard;
import com.bladebook.core.service.TodayService;

import java.util.List;
import java.util.Map;

/** The Today page (Batch 22, G-6). Amounts are minor units, per currency; dates and times are the coach's local ones. */
public final class TodayDtos {

    private TodayDtos() {
    }

    /** {@code attendance}: BOOKED, CHECKED_IN, NO_SHOW or NOT_RECORDED. */
    public record SkaterDto(String studentId, String name, int amountMinor, String currency, String attendance) {
        static SkaterDto of(TodayBoard.Skater skater) {
            return new SkaterDto(skater.studentId(), skater.name(), skater.amountMinor(), skater.currency(),
                    skater.shown().name());
        }
    }

    /** A booked lesson time with its skaters, or a held one ({@code held}, no skaters). */
    public record LessonDto(String startTime, int durationMinutes, boolean held, boolean next, List<SkaterDto> skaters) {
        static LessonDto of(TodayBoard.Lesson lesson) {
            return new LessonDto(lesson.time().startTime().toString(), lesson.time().durationMinutes(), lesson.held(),
                    lesson.next(), lesson.skaters().stream().map(SkaterDto::of).toList());
        }
    }

    /** {@code count}: skaters' lessons; {@code amounts}: per currency code. */
    public record FiguresDto(int count, Map<String, Long> amounts) {
        static FiguresDto of(TodayBoard.Figures figures) {
            return new FiguresDto(figures.count(), figures.amounts());
        }
    }

    public record TodayDto(String coachTimezone, String currency, String today, String now, String weekStart, String weekEnd,
                           List<LessonDto> lessons, String nextLessonDate, FiguresDto week, FiguresDto unpaid) {
        public static TodayDto of(TodayService.View view) {
            return new TodayDto(view.coachTimezone(), view.currency(), view.today().toString(), view.now().toString(),
                    view.weekStart().toString(), view.weekEnd().toString(), view.lessons().stream().map(LessonDto::of).toList(),
                    view.nextLessonDate() == null ? null : view.nextLessonDate().toString(), FiguresDto.of(view.week()),
                    FiguresDto.of(view.unpaid()));
        }
    }
}
