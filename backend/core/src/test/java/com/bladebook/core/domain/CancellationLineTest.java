package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;

import static org.assertj.core.api.Assertions.assertThat;

class CancellationLineTest {

    private static final Instant NOW = Instant.parse("2026-11-15T14:30:00Z");
    private static final Seat SEAT = new Seat("coach-1", LocalDate.of(2026, 11, 16), LocalTime.of(6, 0), "ava-1", "park-1",
            "Ava P.", Seat.Status.BOOKED, Instant.parse("2026-11-16T12:00:00Z"), "America/Chicago", 30,
            Instant.parse("2026-11-10T15:00:00Z"), "key-12345678");
    private static final ChangeBatch BATCH = new ChangeBatch("b-1", NOW, ChangeBatch.Source.LESSON, ChangeBatch.By.CLIENT,
            "park-1", SEAT.lessonDate(), SEAT.lessonDate(), 1, 1, ChangeBatch.Execution.EXECUTED);

    @Test
    void theLineCopiesTheSeatAndRecordsWhenAndWithHowMuchNotice() {
        CancellationLine line = CancellationLine.of(BATCH, SEAT, 5000, "USD", NOW);
        assertThat(line.key()).isEqualTo("CANCELLED#2026-11-15T14:30:00.000Z#b-1#SEAT#2026-11-16#06:00#ava-1");
        assertThat(line.lessonDate()).isEqualTo(LocalDate.of(2026, 11, 16));
        assertThat(line.startTime()).isEqualTo(LocalTime.of(6, 0));
        assertThat(line.durationMinutes()).isEqualTo(30);
        assertThat(line.priceMinor()).isEqualTo(5000);
        assertThat(line.currency()).isEqualTo("USD");
        assertThat(line.studentId()).isEqualTo("ava-1");
        assertThat(line.studentName()).isEqualTo("Ava P.");
        assertThat(line.clientId()).isEqualTo("park-1");
        assertThat(line.cancelledBy()).isEqualTo(ChangeBatch.By.CLIENT);
        assertThat(line.cancelledAt()).isEqualTo(NOW);
        assertThat(line.noticeHours()).isEqualTo(21);
        assertThat(line.executionStatus()).isEqualTo(ChangeBatch.Execution.EXECUTED);
    }

    @Test
    void theLineSortsUnderItsBatch() {
        CancellationLine line = CancellationLine.of(BATCH, SEAT, 5000, "USD", NOW);
        assertThat(line.key()).contains(BATCH.stamp() + "#" + BATCH.batchId());
    }

    @Test
    void withStatusChangesOnlyTheStatus() {
        CancellationLine line = CancellationLine.of(BATCH, SEAT, 5000, "USD", NOW);
        CancellationLine planned = line.withStatus(ChangeBatch.Execution.PLANNED);
        assertThat(planned.executionStatus()).isEqualTo(ChangeBatch.Execution.PLANNED);
        assertThat(planned.withStatus(ChangeBatch.Execution.EXECUTED)).isEqualTo(line);
    }
}
