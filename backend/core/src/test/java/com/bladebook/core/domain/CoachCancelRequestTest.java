package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CoachCancelRequestTest {

    private static CoachCancelRequest.PickInput pick(String date, String time, String after) {
        return new CoachCancelRequest.PickInput(date, time, after);
    }

    @Test
    void oneLessonWithItsChoice() {
        CoachCancelRequest request = CoachCancelRequest.parse("LESSON", List.of(pick("2026-11-16", "06:00", "HOLD")), null);
        assertThat(request.scope()).isEqualTo(ChangeBatch.Source.LESSON);
        assertThat(request.picks()).containsExactly(new CoachCancelRequest.Pick(LocalDate.of(2026, 11, 16), LocalTime.of(6, 0), AfterCancel.HOLD));
        assertThat(request.first()).isEqualTo(LocalDate.of(2026, 11, 16));
        assertThat(request.last()).isEqualTo(LocalDate.of(2026, 11, 16));
    }

    @Test
    void aDayAsksNoReleaseOrHold() {
        // A day is time off (owner, 2026-11-18, I24): any choice sent is ignored, and none is needed.
        CoachCancelRequest request = CoachCancelRequest.parse("DAY", List.of(pick("2026-11-16", "06:00", "RELEASE"),
                pick("2026-11-16", "06:30", null)), null);
        assertThat(request.picks()).extracting(CoachCancelRequest.Pick::after).containsOnlyNulls();
    }

    @Test
    void aRepeatedTimeIsCountedOnce() {
        CoachCancelRequest request = CoachCancelRequest.parse("DAY", List.of(pick("2026-11-16", "06:00", null),
                pick("2026-11-16", "06:00", null)), null);
        assertThat(request.picks()).hasSize(1);
    }

    @Test
    void aDayCantSpanTwoDates() {
        assertThatThrownBy(() -> CoachCancelRequest.parse("DAY", List.of(pick("2026-11-16", "06:00", "HOLD"),
                pick("2026-11-17", "06:00", "HOLD")), null)).hasMessage("Cancel day takes the lessons of one day.");
    }

    @Test
    void oneLessonMeansOne() {
        assertThatThrownBy(() -> CoachCancelRequest.parse("LESSON", List.of(pick("2026-11-16", "06:00", "HOLD"),
                pick("2026-11-16", "06:30", "HOLD")), null)).hasMessage("Cancel one lesson at a time here.");
    }

    @Test
    void theWeekNamesItsSundayAndNothingElse() {
        CoachCancelRequest request = CoachCancelRequest.parse("WEEK", null, "2026-11-15");
        assertThat(request.scope()).isEqualTo(ChangeBatch.Source.WEEK);
        assertThat(request.picks()).isEmpty();
        assertThat(request.first()).isEqualTo(LocalDate.of(2026, 11, 15));
        assertThat(request.last()).isEqualTo(LocalDate.of(2026, 11, 21));
    }

    @Test
    void theWeekMustStartOnASundayAndTakesNoPicks() {
        assertThatThrownBy(() -> CoachCancelRequest.parse("WEEK", null, "2026-11-16")).hasMessage("A week starts on a Sunday.");
        assertThatThrownBy(() -> CoachCancelRequest.parse("WEEK", List.of(pick("2026-11-16", "06:00", "RELEASE")), "2026-11-15"))
                .hasMessage("Cancel rest of week picks its own lessons.");
        assertThatThrownBy(() -> CoachCancelRequest.parse("WEEK", null, "next week")).hasMessage("That date isn’t valid.");
    }

    @Test
    void badInputIsRefused() {
        assertThatThrownBy(() -> CoachCancelRequest.parse("MONTH", List.of(), null)).isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> CoachCancelRequest.parse("DAY", List.of(), null)).hasMessage("Choose at least one lesson to cancel.");
        assertThatThrownBy(() -> CoachCancelRequest.parse("DAY", null, null)).hasMessage("Choose at least one lesson to cancel.");
        assertThatThrownBy(() -> CoachCancelRequest.parse("DAY", List.of(pick("2026-11-16", "6am", "HOLD")), null)).hasMessage("That time isn’t valid.");
        assertThatThrownBy(() -> CoachCancelRequest.parse("LESSON", List.of(pick("2026-11-16", "06:00", "KEEP")), null))
                .hasMessage("Choose release or hold for each lesson.");
        List<CoachCancelRequest.PickInput> withNull = new ArrayList<>();
        withNull.add(null);
        assertThatThrownBy(() -> CoachCancelRequest.parse("DAY", withNull, null)).isInstanceOf(DomainException.class);
    }

    @Test
    void atMostOneHundredPicks() {
        List<CoachCancelRequest.PickInput> many = new ArrayList<>();
        for (int lesson = 0; lesson < 101; lesson++) {
            many.add(pick("2026-11-16", LocalTime.of(0, 0).plusMinutes(lesson * 10L).toString(), "HOLD"));
        }
        assertThatThrownBy(() -> CoachCancelRequest.parse("DAY", many, null)).hasMessage("That’s more lessons than one day holds.");
        assertThat(CoachCancelRequest.parse("DAY", many.subList(0, 100), null).picks()).hasSize(100);
    }

    // ------------------------------------------- the rinkside Week tab (Batch 23; owner 2026-11-16)

    @Test
    void thereAreOnlyThreeKindsOfCancelLessonDayOrWeek() {
        // Lessons on different days are cancelled one by one; there is no fourth "selection" kind (owner, 2026-11-16).
        assertThatThrownBy(() -> CoachCancelRequest.parse("SELECTION", List.of(pick("2026-11-16", "06:00", "HOLD"),
                pick("2026-11-18", "06:00", "HOLD")), null)).hasMessage("Choose a lesson, a day or the rest of the week.");
        assertThatThrownBy(() -> CoachCancelRequest.parse("DAY", List.of(pick("2026-11-16", "06:00", "HOLD"),
                pick("2026-11-18", "06:00", "HOLD")), null)).hasMessage("Cancel day takes the lessons of one day.");
        assertThatThrownBy(() -> CoachCancelRequest.parse("LESSON", List.of(pick("2026-11-16", "06:00", "HOLD"),
                pick("2026-11-18", "06:00", "HOLD")), null)).hasMessage("Cancel one lesson at a time here.");
    }
}
