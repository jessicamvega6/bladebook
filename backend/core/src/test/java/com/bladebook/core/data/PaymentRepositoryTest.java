package com.bladebook.core.data;

import com.bladebook.core.domain.AvailableTime;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Skater;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Payment writes are conditional on the status the coach saw (ADR-MASTER section 12). */
class PaymentRepositoryTest {

    private static final Instant NOW = Instant.parse("2026-11-20T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);

    private DynamoDbLocal.Fixture f;
    private PaymentRepository payments;
    private AccessContext dana;
    private String seatKey;

    @BeforeEach
    void setUp() {
        f = DynamoDbLocal.freshTable();
        payments = new PaymentRepository(f.clients, f.table);
        dana = FamilyTestData.coach(f, "Dana", "7K2Q-M9XT");
        Skater ava = FamilyTestData.skater("Ava Park");
        ClientContext park = FamilyTestData.register(f, List.of(ava), dana);
        FamilyTestData.approve(f, dana, park, ava);
        LinkedSkater linked = new ClientLinks(f.clients, f.table).requireActive(park, dana.coachId(), ava.studentId());
        FamilyTestData.openTime(f, dana, MONDAY, LocalTime.of(6, 0), 5000, 1);
        BookingRepository bookings = new BookingRepository(f.clients, f.table);
        AvailableTime six = bookings.times(park, linked.coach(), MONDAY, MONDAY).get(0);
        bookings.book(park, linked, six, UUID.randomUUID().toString(), Instant.parse("2026-11-10T15:00:00Z"));
        seatKey = Seat.key(MONDAY, LocalTime.of(6, 0), ava.studentId());
    }

    private PaymentRepository.PaidSeat seat() {
        return payments.seats(dana, MONDAY, MONDAY).get(0);
    }

    @Test
    void aNewSeatIsUnpaid() {
        assertThat(seat().status()).isEqualTo(Payment.Status.UNPAID);
        assertThat(seat().paidVia()).isNull();
    }

    @Test
    void paidWithHowTheyPaidThenChangedThenUndone() {
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, Payment.Via.VENMO, null, NOW)).isTrue();
        assertThat(seat().status()).isEqualTo(Payment.Status.PAID);
        assertThat(seat().paidVia()).isEqualTo(Payment.Via.VENMO);
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.PAID, NOW, Payment.Via.VENMO, null, null, NOW)).isTrue();
        assertThat(seat().paidVia()).isNull();
        assertThat(payments.undo(dana, seatKey, NOW, null)).isTrue();
        assertThat(seat().status()).isEqualTo(Payment.Status.UNPAID);
    }

    @Test
    void whatOtherWasIsStoredWithOtherAndRemovedByAnythingElse() {
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, Payment.Via.OTHER, "Zelle", NOW)).isTrue();
        assertThat(seat().paidViaOther()).isEqualTo("Zelle");
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.PAID, NOW, Payment.Via.OTHER, Payment.Via.CASH, "Zelle", NOW)).isTrue();
        assertThat(seat().paidViaOther()).isNull();
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.PAID, NOW, Payment.Via.CASH, Payment.Via.OTHER, "check", NOW)).isTrue();
        assertThat(seat().paidViaOther()).isEqualTo("check");
        assertThat(payments.undo(dana, seatKey, NOW, Payment.Via.OTHER)).isTrue();
        assertThat(seat().paidViaOther()).isNull();
    }

    @Test
    void aWaiveLeavesNoNoteForOther() {
        payments.waive(dana, seatKey, NOW);
        assertThat(seat().paidViaOther()).isNull();
    }

    @Test
    void aWriteFromAStaleViewFails() {
        payments.waive(dana, seatKey, NOW);
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, null, null, NOW)).isFalse();
        assertThat(payments.undo(dana, seatKey, NOW, null)).isFalse();
        assertThat(payments.waive(dana, seatKey, NOW)).isFalse();
        assertThat(seat().status()).isEqualTo(Payment.Status.WAIVED);
    }

    @Test
    void aSeatFromBeforePaymentsWereRecordedCountsAsUnpaid() {
        f.clients.forSetup().updateItem(request -> request.tableName(f.table).key(FamilyItems.key("COACH#" + dana.coachId(), seatKey))
                .updateExpression("REMOVE paymentStatus"));
        assertThat(seat().status()).isEqualTo(Payment.Status.UNPAID);
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, Payment.Via.CASH, null, NOW)).isTrue();
        assertThat(seat().status()).isEqualTo(Payment.Status.PAID);
    }

    @Test
    void theOldestUnpaidLessonIsFoundOnTheCoachsUnpaidIndexAndGoesWhenPaidOrWaived() {
        assertThat(payments.oldestUnpaid(dana)).contains(MONDAY);
        AccessContext sam = FamilyTestData.coach(f, "Sam", "8M3R-P2WX");
        assertThat(payments.oldestUnpaid(sam)).isEmpty();
        payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, null, null, NOW);
        assertThat(payments.oldestUnpaid(dana)).isEmpty();
        payments.undo(dana, seatKey, NOW, null);
        assertThat(payments.oldestUnpaid(dana)).contains(MONDAY);
        payments.waive(dana, seatKey, NOW);
        assertThat(payments.oldestUnpaid(dana)).isEmpty();
    }

    @Test
    void anUndoAfterItsYearClosedWritesItsCorrectionInTheSameTransaction() {
        FinancialRepository finances = new FinancialRepository(f.clients, f.table);
        payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, Payment.Via.CASH, null, NOW);
        Instant at = Instant.parse("2027-02-01T15:00:00Z");
        FinancialRepository.Undone correction = new FinancialRepository.Undone(at, seatKey, MONDAY, LocalTime.of(6, 0), seat().seat().studentId(),
                5000, "USD", 2026);
        assertThat(payments.undo(dana, seatKey, NOW, Payment.Via.CASH, correction)).isTrue();
        assertThat(seat().status()).isEqualTo(Payment.Status.UNPAID);
        assertThat(finances.corrections(dana, Instant.parse("2027-01-01T06:00:00Z"), Instant.parse("2028-01-01T06:00:00Z")))
                .containsExactly(new com.bladebook.core.domain.FinancialSummary.Correction(at, MONDAY, 5000, "USD"));

        // From a stale view (already unpaid) neither the seat nor a second correction is written.
        assertThat(payments.undo(dana, seatKey, NOW, null, correction)).isFalse();
        payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, null, null, NOW);
        // The same correction can't be written twice.
        assertThat(payments.undo(dana, seatKey, NOW, null, correction)).isFalse();
        assertThat(seat().status()).isEqualTo(Payment.Status.PAID);
        assertThat(finances.corrections(dana, Instant.parse("2027-01-01T06:00:00Z"), Instant.parse("2028-01-01T06:00:00Z"))).hasSize(1);
    }

    @Test
    void aWriteConditionsOnWhenThePaymentTheCoachSawWasMade() {
        payments.markPaid(dana, seatKey, Payment.Status.UNPAID, null, null, Payment.Via.CASH, null, NOW);
        Instant older = NOW.minusSeconds(60);
        assertThat(payments.markPaid(dana, seatKey, Payment.Status.PAID, older, Payment.Via.CASH, Payment.Via.VENMO, null, NOW)).isFalse();
        assertThat(payments.undo(dana, seatKey, older, Payment.Via.CASH)).isFalse();
        // A closed year's undo reads the year from paidAt: it can't write a correction for a payment it didn't see.
        FinancialRepository.Undone correction = new FinancialRepository.Undone(Instant.parse("2027-02-01T15:00:00Z"), seatKey, MONDAY,
                LocalTime.of(6, 0), seat().seat().studentId(), 5000, "USD", 2026);
        assertThat(payments.undo(dana, seatKey, older, Payment.Via.CASH, correction)).isFalse();
        assertThat(seat().paidVia()).isEqualTo(Payment.Via.CASH);
        assertThat(payments.undo(dana, seatKey, NOW, Payment.Via.VENMO, correction)).isFalse();      // shown paid another way
        assertThat(payments.undo(dana, seatKey, NOW, Payment.Via.CASH, correction)).isTrue();
    }

    @Test
    void aSeatThatIsGoneCantBePaid() {
        assertThat(payments.markPaid(dana, Seat.key(MONDAY, LocalTime.of(7, 0), "nobody"), Payment.Status.UNPAID, null, null, null, null, NOW)).isFalse();
        assertThat(Map.<String, AttributeValue>of()).isEmpty();
    }
}
