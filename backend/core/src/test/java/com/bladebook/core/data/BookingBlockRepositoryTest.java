package com.bladebook.core.data;

import com.bladebook.core.data.BookingBlockRepository.Family;
import com.bladebook.core.domain.BookingBlockAnswer;
import com.bladebook.core.domain.LatePaymentSettings;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Instant;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The booking block's writes: each covers the whole family or nothing, and only if nothing changed since it was read. */
class BookingBlockRepositoryTest {

    private static final Instant NOW = Instant.parse("2026-11-18T08:00:00Z");
    private static final Instant LATER = NOW.plusSeconds(3600);
    private static final String LINE = "SEAT#2026-11-16#06:00#mia";

    private final DynamoDbLocal.Fixture f = DynamoDbLocal.freshTable();
    private final AccessContext dana = new AccessContext(UUID.randomUUID().toString());
    private final BookingBlockRepository.Coach blocks = new BookingBlockRepository(f.clients, f.table).of(dana);

    @BeforeEach
    void setUp() {
        student("mia", "rossi", "ACTIVE");
        student("ava", "rossi", "ACTIVE");
        student("leo", "tran", "ACTIVE");
    }

    private void student(String studentId, String clientId, String status) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.studentKey(dana.coachId(), studentId));
        item.put("studentId", FamilyItems.dynamoString(studentId));
        item.put("studentName", FamilyItems.dynamoString(studentId + " " + clientId));
        item.put("clientId", FamilyItems.dynamoString(clientId));
        item.put("clientName", FamilyItems.dynamoString("Pat " + clientId));
        item.put("studentStatus", FamilyItems.dynamoString(status));
        f.clients.forConsumer().putItem(request -> request.tableName(f.table).item(item));
    }

    private Family rossi() {
        return blocks.family("rossi").orElseThrow();
    }

    @Test
    void aBlockCoversTheFamilyAndNoOther() {
        assertThat(blocks.start(rossi(), NOW, 1, null)).isTrue();
        assertThat(rossi().members()).hasSize(2).allSatisfy(member -> assertThat(member.blockedAt()).isEqualTo(NOW));
        assertThat(rossi().days()).isEqualTo(1);
        assertThat(blocks.family("tran").orElseThrow().blocked()).isFalse();
        assertThat(blocks.family(null)).isEmpty();
    }

    @Test
    void aSecondStartOnTheSameReadWritesNothing() {
        Family read = rossi();
        assertThat(blocks.start(read, NOW, 1, null)).isTrue();
        assertThat(blocks.start(read, LATER, 1, null)).isFalse();
        assertThat(rossi().blockedAt()).isEqualTo(NOW);
    }

    @Test
    void anAnswerIsGivenOnceAndOnlyToTheBlockItWasAskedAbout() {
        blocks.start(rossi(), NOW, 1, null);
        Family asked = rossi();
        assertThat(blocks.answer(asked, BookingBlockAnswer.KEEP)).isTrue();
        assertThat(blocks.answer(asked, BookingBlockAnswer.CANCEL)).isFalse();
        blocks.lift(rossi(), LINE);
        blocks.start(rossi(), LATER, 1, null);
        assertThat(rossi().answer()).as("a new block asks again").isNull();
        assertThat(blocks.answer(asked, BookingBlockAnswer.CANCEL)).as("the old page").isFalse();
    }

    @Test
    void liftingKeepsTheAnswerAndAStaleLiftWritesNothing() {
        blocks.start(rossi(), NOW, 1, null);
        Family read = rossi();
        blocks.answer(read, BookingBlockAnswer.CANCEL);
        assertThat(blocks.lift(read, LINE)).isTrue();
        assertThat(rossi().blocked()).isFalse();
        assertThat(rossi().answer()).isEqualTo(BookingBlockAnswer.CANCEL);
        assertThat(rossi().liftedBy()).isEqualTo(LINE);
        assertThat(blocks.lift(read, LINE)).isFalse();
        assertThat(blocks.lift(rossi(), LINE)).as("not blocked").isFalse();
    }

    @Test
    void aSkaterApprovedAsTheBlockIsLiftedIsntBlocked() {
        blocks.start(rossi(), NOW, 1, null);
        student("leah", "rossi", "PENDING");
        Family read = rossi();
        blocks.lift(rossi(), LINE);
        assertThat(blocks.approve(read, "leah")).as("read while blocked").isFalse();
        assertThat(blocks.approve(rossi(), "leah")).isTrue();
        assertThat(rossi().blocked()).isFalse();
    }

    @Test
    void undoBlocksASkaterApprovedSinceTheLiftToo() {
        blocks.start(rossi(), NOW, 1, null);
        blocks.answer(rossi(), BookingBlockAnswer.KEEP);
        blocks.lift(rossi(), LINE);
        student("leah", "rossi", "ACTIVE");
        assertThat(BookingBlockRepository.write(f.clients.forConsumer(), blocks.restoreItems(rossi(), LINE, LATER))).isTrue();
        assertThat(rossi().members()).hasSize(3).allSatisfy(member -> {
            assertThat(member.blockedAt()).isEqualTo(LATER);
            assertThat(member.answer()).isEqualTo(BookingBlockAnswer.KEEP);
            assertThat(member.liftedBy()).isNull();
        });
    }

    @Test
    void theDaysAreTheCoachsNowOrTheBlocksOwnOnceSwitchedOff() {
        blocks.start(rossi(), NOW, 3, null);
        assertThat(rossi().overdueDays(new LatePaymentSettings(null, null, null, 5, NOW))).isEqualTo(5);
        assertThat(rossi().overdueDays(LatePaymentSettings.OFF)).isEqualTo(3);
    }

    @Test
    void overdueIsToTheMinuteByTheCoachsClock() {
        ZoneId chicago = ZoneId.of("America/Chicago");
        Instant ended = Instant.parse("2026-10-31T17:00:00Z"); // noon, the day before the clocks go back
        assertThat(BookingBlockRepository.overdue(ended, chicago, 1, Instant.parse("2026-11-01T17:59:00Z"))).isFalse();
        assertThat(BookingBlockRepository.overdue(ended, chicago, 1, Instant.parse("2026-11-01T18:00:00Z"))).isTrue();
    }
}
