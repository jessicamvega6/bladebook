package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.PaymentRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.FinancialSummary;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.service.PaymentService.Row;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static com.bladebook.core.service.ScheduleTestSupport.mondayMornings;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A family's late cancellation on the coach's Payments page (Batch 36; ADR-015 amended 2026-12-06): unpaid at the skater's
 * seat price, with Mark paid and Waive like any lesson; an in-time cancellation never appears.
 */
class PaymentLateCancelTest {

    /** Tuesday, November 10, 2026, 9:00 AM in Chicago. */
    private static final Instant BOOKED_AT = Instant.parse("2026-11-10T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final LocalTime SIX = LocalTime.of(6, 0);
    private static final LocalTime SIX_30 = LocalTime.of(6, 30);
    /** Sunday, 8:30 AM in Chicago: 21 hours before 6:00 on Monday, inside the 24-hour notice period. */
    private static final Instant LATE = Instant.parse("2026-11-15T14:30:00Z");
    private static final String DANA_CODE = "7K2Q-M9XT";

    private final AtomicReference<Instant> now = new AtomicReference<>(BOOKED_AT);
    private FamilyTestSupport support;
    private Clock clock;
    private PaymentService service;
    private CancellationService familyCancels;
    private CancellationRepository cancelRepo;
    private BookingService booking;
    private AccessContext dana;
    private ClientContext park;
    private String ava;
    private String jack;

    @BeforeEach
    void setUp() {
        support = new FamilyTestSupport();
        clock = new Clock() {
            @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(java.time.ZoneId zone) { return this; }
            @Override public Instant instant() { return now.get(); }
        };
        ScheduleRepository repo = new ScheduleRepository(support.f.clients, support.f.table);
        cancelRepo = new CancellationRepository(support.f.clients, support.f.table);
        service = new PaymentService(new PaymentRepository(support.f.clients, support.f.table), repo, support.studentRepo,
                support.coaches, clock);
        familyCancels = new CancellationService(new ClientLinks(support.f.clients, support.f.table),
                new BookingRepository(support.f.clients, support.f.table), cancelRepo, clock);
        booking = new BookingService(new ClientLinks(support.f.clients, support.f.table),
                new BookingRepository(support.f.clients, support.f.table), support.families, clock);

        dana = support.coach("Dana", DANA_CODE);
        new ScheduleService(repo, support.coaches).save(dana, 0, List.of(mondayMornings(5000)));
        new ScheduleChangeService(repo, support.coaches, clock).apply(dana);
        park = FamilyTestSupport.newFamily();
        support.registration.register(park, "sarah@example.com", FamilyTestSupport.guardian(List.of(DANA_CODE),
                FamilyTestSupport.kid("Ava Park", DANA_CODE), FamilyTestSupport.kid("Jack Park", DANA_CODE)));
        support.studentRepo.list(dana)
                .forEach(student -> support.links.approved(support.studentRepo.approve(dana, student.studentId())));
        ava = support.familyService.view(park).skaters().stream().filter(skater -> skater.name().equals("Ava Park"))
                .findFirst().orElseThrow().studentId();
        jack = support.familyService.view(park).skaters().stream().filter(skater -> skater.name().equals("Jack Park"))
                .findFirst().orElseThrow().studentId();
        book(ava, "06:00");
        book(jack, "06:30");
    }

    private void book(String studentId, String time) {
        booking.book(park, BookingRequest.parse(dana.coachId(), studentId, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(MONDAY.toString(), time))));
    }

    /** Ava's 6:00 cancelled late; the page then looked at on Monday at 7:15 AM. */
    private Row cancelAvaLate() {
        now.set(LATE);
        familyCancels.cancel(park, dana.coachId(), ava, MONDAY, SIX);
        now.set(Instant.parse("2026-11-16T13:15:00Z"));
        return lateRow();
    }

    private Row lateRow() {
        return service.list(dana, MONDAY, MONDAY).rows().stream().filter(row -> row.lateCancel() != null).findFirst().orElseThrow();
    }

    private Map<String, AttributeValue> stored(String key) {
        return support.f.clients.clientFor(dana).getItem(GetItemRequest.builder().tableName(support.f.table)
                .key(Map.of("PK", AttributeValue.fromS("COACH#" + dana.coachId()), "SK", AttributeValue.fromS(key))).build()).item();
    }

    private static PaymentService.Seen seen(Row row) {
        return new PaymentService.Seen(row.status(), row.paidAt(), row.paidVia());
    }

    @Test
    void aLateCancellationIsUnpaidAtTheSeatPriceBesideTheLessons() {
        Row late = cancelAvaLate();

        assertThat(late.fullName()).isEqualTo("Ava Park");
        assertThat(late.familyName()).isEqualTo("Sarah Park");
        assertThat(late.startTime()).isEqualTo(SIX);
        assertThat(late.amountMinor()).isEqualTo(5000);
        assertThat(late.currency()).isEqualTo("USD");
        assertThat(late.status()).isEqualTo(Payment.Status.UNPAID);
        assertThat(late.attendance()).as("it never took place").isNull();
        assertThat(late.lateCancel().cancelledAt()).isEqualTo(LocalDateTime.of(2026, 11, 15, 8, 30));
        assertThat(late.lateCancel().noticeHours()).isEqualTo(21);
        assertThat(late.lateCancel().key()).startsWith("CANCELLED#");

        PaymentService.View view = service.list(dana, MONDAY, MONDAY);
        assertThat(view.rows()).extracting(row -> row.startTime() + " " + row.fullName() + " " + (row.lateCancel() != null))
                .containsExactly("06:00 Ava Park true", "06:30 Jack Park false");
        assertThat(view.totals().unpaid()).as("counts in Unpaid (owner, 2026-12-21)").containsExactly(Map.entry("USD", 10000L));
        assertThat(view.totals().unpaidCount()).isEqualTo(2);
        assertThat(view.totals().notRecorded()).as("not a lesson whose attendance is missing").isEqualTo(1);
    }

    @Test
    void anInTimeCancellationNeverAppears() {
        familyCancels.cancel(park, dana.coachId(), ava, MONDAY, SIX); // Tuesday before: in time
        now.set(Instant.parse("2026-11-16T13:15:00Z"));

        assertThat(service.list(dana, MONDAY, MONDAY).rows()).extracting(Row::fullName).containsExactly("Jack Park");
    }

    @Test
    void itIsOwedFromTheMomentItIsCancelledBeforeTheLessonsTime() {
        now.set(LATE);
        familyCancels.cancel(park, dana.coachId(), ava, MONDAY, SIX);

        assertThat(service.list(dana, MONDAY, MONDAY).rows()).extracting(Row::fullName).containsExactly("Ava Park");
    }

    @Test
    void markPaidWithHowTheyPaidSetsItsExpiryAndUndoPutsItBack() {
        Row late = cancelAvaLate();

        Row paid = service.markLatePaid(dana, late.lateCancel().key(), "VENMO", null, seen(late));

        assertThat(paid.status()).isEqualTo(Payment.Status.PAID);
        assertThat(paid.paidVia()).isEqualTo(Payment.Via.VENMO);
        assertThat(paid.paidAt()).isEqualTo(Instant.parse("2026-11-16T13:15:00Z"));
        Map<String, AttributeValue> item = stored(late.lateCancel().key());
        assertThat(item).doesNotContainKeys("GSI3PK", "GSI3SK");
        // 16 months after it was settled, like a settled seat (owner, 2026-12-21; ADR-017).
        assertThat(item.get("expiresAt").n()).isEqualTo(Long.toString(Instant.parse("2028-03-16T13:15:00Z").getEpochSecond()));
        assertThat(service.list(dana, MONDAY, MONDAY).totals().paid()).containsExactly(Map.entry("USD", 5000L));

        Row undone = service.undoLate(dana, late.lateCancel().key(), seen(paid));

        assertThat(undone.status()).isEqualTo(Payment.Status.UNPAID);
        Map<String, AttributeValue> back = stored(late.lateCancel().key());
        assertThat(back).doesNotContainKeys("expiresAt", "paidAt", "paidVia");
        assertThat(back.get("GSI3SK").s()).isEqualTo("UNPAID#2026-11-16#" + ava);
    }

    @Test
    void changingHowTheyPaidKeepsTheFirstExpiry() {
        Row late = cancelAvaLate();
        Row paid = service.markLatePaid(dana, late.lateCancel().key(), "VENMO", null, seen(late));
        String expiry = stored(late.lateCancel().key()).get("expiresAt").n();
        now.set(Instant.parse("2026-11-20T13:15:00Z"));

        Row other = service.markLatePaid(dana, late.lateCancel().key(), "OTHER", "Zelle", seen(paid));

        assertThat(other.paidViaOther()).isEqualTo("Zelle");
        assertThat(stored(late.lateCancel().key()).get("expiresAt").n()).isEqualTo(expiry);
    }

    @Test
    void waivingIsFinalAndSetsItsExpiry() {
        Row late = cancelAvaLate();

        Row waived = service.waiveLate(dana, late.lateCancel().key(), seen(late));

        assertThat(waived.status()).isEqualTo(Payment.Status.WAIVED);
        Map<String, AttributeValue> item = stored(late.lateCancel().key());
        assertThat(item).doesNotContainKeys("GSI3PK", "GSI3SK");
        assertThat(item.get("expiresAt").n()).isEqualTo(Long.toString(Instant.parse("2028-03-16T13:15:00Z").getEpochSecond()));
        assertThatThrownBy(() -> service.markLatePaid(dana, late.lateCancel().key(), "VENMO", null, seen(waived)))
                .hasMessage("A waived lesson can’t be changed.");
    }

    @Test
    void aStaleWindowCantOverwriteANewerPayment() {
        Row late = cancelAvaLate();
        service.markLatePaid(dana, late.lateCancel().key(), "VENMO", null, seen(late));

        assertThatThrownBy(() -> service.waiveLate(dana, late.lateCancel().key(), seen(late)))
                .hasMessage(PaymentService.CHANGED);
    }

    @Test
    void onlyAnOwedCancellationCanBePaid() {
        familyCancels.cancel(park, dana.coachId(), ava, MONDAY, SIX); // in time: not charged
        CancellationLine inTime = cancelRepo.lines(dana).get(0);

        assertThatThrownBy(() -> service.markLatePaid(dana, inTime.key(), "VENMO", null,
                new PaymentService.Seen(Payment.Status.UNPAID, null, null))).hasMessage("That lesson couldn’t be found.");
        assertThatThrownBy(() -> service.waiveLate(dana, "SEAT#2026-11-16#06:30#" + jack,
                new PaymentService.Seen(Payment.Status.UNPAID, null, null))).hasMessage("That lesson couldn’t be found.");
    }

    @Test
    void aLessonBookedAgainAfterALateCancelIsItsOwnRow() {
        cancelAvaLate();
        now.set(Instant.parse("2026-11-15T15:00:00Z"));
        book(ava, "06:00");
        now.set(Instant.parse("2026-11-16T13:15:00Z"));

        assertThat(service.list(dana, MONDAY, MONDAY).rows()).filteredOn(row -> row.startTime().equals(SIX))
                .extracting(row -> row.lateCancel() != null).containsExactlyInAnyOrder(true, false);
        Row lesson = service.list(dana, MONDAY, MONDAY).rows().stream()
                .filter(row -> row.startTime().equals(SIX) && row.lateCancel() == null).findFirst().orElseThrow();
        assertThat(service.markPaid(dana, MONDAY, SIX, ava, "VENMO").status()).isEqualTo(Payment.Status.PAID);
        assertThat(lateRow().status()).as("paying the lesson leaves the cancellation owed").isEqualTo(Payment.Status.UNPAID);
        assertThat(lesson.lateCancel()).isNull();
    }

    @Test
    void theMondayReminderSkipsItAndTodaysUnpaidFigureCountsIt() {
        cancelAvaLate();
        NotifyRepository notify = new NotifyRepository(support.f.clients, support.f.table);
        TodayService today = new TodayService(new PaymentRepository(support.f.clients, support.f.table),
                new ScheduleRepository(support.f.clients, support.f.table), support.studentRepo, support.coaches, clock);

        // The weekly unpaid email lists lessons only (owner, 2026-12-21): the unpaid index's late cancellation is skipped.
        assertThat(notify.unpaid()).extracting(row -> row.seat().studentId()).containsExactly(jack);

        TodayService.View view = today.today(dana);
        assertThat(view.unpaid().count()).as("Jack's 6:30 and Ava's late cancellation").isEqualTo(2);
        assertThat(view.unpaid().amounts()).containsExactly(Map.entry("USD", 10000L));

        Row late = lateRow();
        service.waiveLate(dana, late.lateCancel().key(), seen(late));
        assertThat(today.today(dana).unpaid().count()).isEqualTo(1);
    }

    @Test
    void aPaidOneCountsInGrossAndTheDownloadButNotAsAPaidLesson() {
        Row late = cancelAvaLate();
        service.markPaid(dana, MONDAY, SIX_30, jack, "VENMO");
        service.markLatePaid(dana, late.lateCancel().key(), "VENMO", null, seen(late));
        FinancialService finances = new FinancialService(service, support.coaches,
                new com.bladebook.core.data.FinancialRepository(support.f.clients, support.f.table), clock);

        FinancialSummary.Month november = finances.year(dana, 2026).summary().months().get(10);

        assertThat(november.paidLessons()).isEqualTo(1);
        assertThat(november.gross()).containsExactly(Map.entry("USD", 10000L));
        assertThat(november.lateGross()).containsExactly(Map.entry("USD", 5000L));
        assertThat(finances.download(dana, 2026).csv()).contains("November 2026 (to Nov 16),1,100.00,0.00,0.00,50.00\r\n");
    }

    @Test
    void undoingOneWhoseYearHasClosedWritesACorrectionThatTakesNoLessonOff() {
        Row late = cancelAvaLate();
        service.markLatePaid(dana, late.lateCancel().key(), "VENMO", null, seen(late));
        FinancialService finances = new FinancialService(service, support.coaches,
                new com.bladebook.core.data.FinancialRepository(support.f.clients, support.f.table), clock);
        now.set(Instant.parse("2027-02-03T15:00:00Z"));

        Row undone = service.undoLate(dana, late.lateCancel().key(), seen(lateRow()));

        assertThat(undone.status()).isEqualTo(Payment.Status.UNPAID);
        assertThat(finances.year(dana, 2026).summary().lateGross()).as("the closed year doesn't change").containsExactly(Map.entry("USD", 5000L));
        FinancialSummary.Month february = finances.year(dana, 2027).summary().months().get(1);
        assertThat(february.gross()).containsExactly(Map.entry("USD", -5000L));
        assertThat(february.undoneLessons()).isZero();
    }
}
