package com.bladebook.core.service;

import com.bladebook.core.domain.ChangeBatch;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Which family cancels may be charged (ADR-015, amended 2026-12-06; Batch 36). */
class FamilyCancelsTest {

    private static final Instant NOW = Instant.parse("2026-11-15T14:30:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);

    private static ChangeBatch batch(ChangeBatch.By by, Map<String, String> notes) {
        return new ChangeBatch("b-1", NOW, ChangeBatch.Source.LESSON, by, "park-1", MONDAY, MONDAY, 1, 1,
                ChangeBatch.Execution.PLANNED).withNotes(notes);
    }

    @Test
    void aFamilysLateCancelIsChargeable() {
        assertThat(FamilyCancels.chargeable(batch(ChangeBatch.By.CLIENT, Map.of()), true)).isTrue();
    }

    @Test
    void anInTimeCancelIsNot() {
        assertThat(FamilyCancels.chargeable(batch(ChangeBatch.By.CLIENT, Map.of()), false)).isFalse();
    }

    @Test
    void theStayingFamilysCancelIsNeverChargedEvenLate() {
        assertThat(FamilyCancels.chargeable(batch(ChangeBatch.By.CLIENT, Map.of("kind", ChangeBatch.STAYING_CANCEL)), true)).isFalse();
    }

    @Test
    void onlyTheFamilysOwnCancelIsCharged() {
        assertThat(FamilyCancels.chargeable(batch(ChangeBatch.By.COACH, Map.of()), true)).isFalse();
        assertThat(FamilyCancels.chargeable(batch(ChangeBatch.By.SCHEDULE_CHANGE, Map.of()), true)).isFalse();
    }
}
