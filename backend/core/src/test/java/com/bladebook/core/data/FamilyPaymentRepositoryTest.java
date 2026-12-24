package com.bladebook.core.data;

import com.bladebook.core.data.FamilyPaymentRepository.OwnLesson;
import com.bladebook.core.data.FamilyPaymentRepository.Target;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.Seat;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The report's own conditions, which hold even when the service's checks read something stale (Batch 34). */
class FamilyPaymentRepositoryTest {

    private static final LocalDate DAY = LocalDate.of(2026, 11, 16);
    private static final Instant NOW = Instant.parse("2026-11-16T18:00:00Z");

    private DynamoDbLocal.Fixture fixture;
    private FamilyPaymentRepository repo;
    private ClientContext family;
    private String coachId;

    @BeforeEach
    void setUp() {
        fixture = DynamoDbLocal.freshTable();
        repo = new FamilyPaymentRepository(fixture.clients, fixture.table);
        family = new ClientContext(UUID.randomUUID().toString());
        coachId = UUID.randomUUID().toString();
    }

    private void seat(String studentId, String clientId, Seat.Status status, String paymentStatus) {
        Map<String, AttributeValue> item = new HashMap<>(SeatItems.item(new Seat(coachId, DAY, LocalTime.of(6, 0), studentId, clientId, "Ava P.",
                status, Instant.parse("2026-11-16T12:00:00Z"), "America/Chicago", 30, NOW, "key")));
        item.put("paymentStatus", AttributeValue.fromS(paymentStatus));
        fixture.clients.clientFor(new AccessContext(coachId)).putItem(PutItemRequest.builder().tableName(fixture.table).item(item).build());
    }

    private Target target(String studentId) {
        return new Target(new LinkedSkater(family.clientId(), coachId, studentId, "Ava Park", "Dana"), Seat.key(DAY, LocalTime.of(6, 0), studentId));
    }

    private boolean report(Target... targets) {
        return repo.report(family, List.of(targets), Payment.Via.VENMO, NOW);
    }

    @Test
    void reportsAreAllOrNone() {
        seat("ava", family.clientId(), Seat.Status.BOOKED, "UNPAID");
        seat("jack", family.clientId(), Seat.Status.BOOKED, "PAID");
        assertThat(report(target("ava"), target("jack"))).isFalse();
        assertThat(repo.lessons(family, DAY)).extracting(OwnLesson::report).containsOnlyNulls();
        assertThat(report(target("ava"))).isTrue();
        assertThat(report(target("ava"))).as("already reported").isFalse();
    }

    @Test
    void anotherFamilysOrAWaivedOrMissingSeatIsNeverWritten() {
        seat("mia", UUID.randomUUID().toString(), Seat.Status.BOOKED, "UNPAID");
        seat("ava", family.clientId(), Seat.Status.BOOKED, "WAIVED");
        assertThat(report(target("mia"))).isFalse();
        assertThat(report(target("ava"))).isFalse();
        assertThat(report(target("nobody"))).isFalse();
        assertThat(repo.undoReport(family, target("mia").skater(), target("mia").key())).isFalse();
        assertThat(repo.undoReport(family, target("nobody").skater(), target("nobody").key())).as("creates nothing").isFalse();
    }

    @Test
    void anUnansweredInvitationIsNotALessonOwed() {
        seat("ava", family.clientId(), Seat.Status.INVITED, "UNPAID");
        assertThat(repo.lessons(family, DAY)).isEmpty();
    }

    @Test
    void lessonsAfterTheDateAreLeftOut() {
        seat("ava", family.clientId(), Seat.Status.BOOKED, "UNPAID");
        assertThat(repo.lessons(family, DAY.minusDays(1))).isEmpty();
        assertThat(repo.lessons(family, DAY)).hasSize(1);
    }
}
