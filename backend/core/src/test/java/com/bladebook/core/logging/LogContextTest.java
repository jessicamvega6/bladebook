package com.bladebook.core.logging;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The event type and internal IDs a consumer run's log lines carry (Batch 32b). */
class LogContextTest {

    @AfterEach
    void end() {
        LogContext.end();
    }

    @Test
    void aRunsEventTypeAndIdsAreThereUntilItEnds() {
        assertThat(LogContext.eventType()).isNull();
        assertThat(LogContext.ids()).isEmpty();
        LogContext.begin("ScheduleChanged", Map.of("coachId", "c1"));
        assertThat(LogContext.eventType()).isEqualTo("ScheduleChanged");
        assertThat(LogContext.ids()).containsExactlyEntriesOf(Map.of("coachId", "c1"));
        LogContext.end();
        assertThat(LogContext.eventType()).isNull();
        assertThat(LogContext.ids()).isEmpty();
    }

    @Test
    void onlyInternalIdsAreAllowed() {
        assertThatThrownBy(() -> LogContext.begin("FamilyChanged", Map.of("clientEmail", "x")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("clientEmail");
        assertThat(LogContext.INTERNAL_IDS).contains("coachId", "clientId", "studentId", "seatId", "batchId")
                .doesNotContainAnyElementsOf(LogDenylist.FIELDS);
    }
}
