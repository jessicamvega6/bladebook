package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Which of a skater's other lessons a lesson overlaps (ADR-MASTER section 7, "Clash warning, not refusal"; B7). */
class ClashesTest {

    private static final LocalDate MON = LocalDate.of(2026, 11, 16);

    private static Clashes.Slot slot(LocalDate date, int hour, int minute, int len, String coach) {
        return new Clashes.Slot(date, LocalTime.of(hour, minute), len, coach);
    }

    @Test
    void anOverlapInTimeClashes() {
        var clashes = Clashes.of(List.of(slot(MON, 6, 0, 30, "dana")), List.of(slot(MON, 6, 15, 30, "ben")));
        assertThat(clashes).hasSize(1);
        assertThat(clashes.get(0).lesson().startTime()).isEqualTo(LocalTime.of(6, 0));
        assertThat(clashes.get(0).other().coachId()).isEqualTo("ben");
    }

    @Test
    void lessonsThatOnlyTouchDontClash() {
        assertThat(Clashes.of(List.of(slot(MON, 6, 0, 30, "dana")), List.of(slot(MON, 6, 30, 30, "ben")))).isEmpty();
        assertThat(Clashes.of(List.of(slot(MON, 6, 30, 30, "dana")), List.of(slot(MON, 6, 0, 30, "ben")))).isEmpty();
    }

    @Test
    void anotherDayNeverClashes() {
        assertThat(Clashes.of(List.of(slot(MON, 6, 0, 30, "dana")), List.of(slot(MON.plusDays(1), 6, 0, 30, "ben")))).isEmpty();
    }

    @Test
    void theSameLessonIsntAClashWithItself() {
        assertThat(Clashes.of(List.of(slot(MON, 6, 0, 30, "dana")), List.of(slot(MON, 6, 0, 30, "dana")))).isEmpty();
    }

    @Test
    void everyClashingDateIsListedNotJustTheFirstFew() {
        List<Clashes.Slot> mine = new ArrayList<>();
        List<Clashes.Slot> other = new ArrayList<>();
        for (int week = 0; week < 12; week++) {
            mine.add(slot(MON.plusWeeks(week), 6, 0, 60, "dana"));
            other.add(slot(MON.plusWeeks(week), 6, 30, 30, "ben"));
        }
        assertThat(Clashes.of(mine, other)).hasSize(12);
    }

    @Test
    void oneLessonCanClashWithTwoOthers() {
        var clashes = Clashes.of(List.of(slot(MON, 6, 0, 90, "dana")),
                List.of(slot(MON, 6, 0, 30, "ben"), slot(MON, 7, 0, 30, "lauren")));
        assertThat(clashes).extracting(clash -> clash.other().coachId()).containsExactly("ben", "lauren");
    }
}
