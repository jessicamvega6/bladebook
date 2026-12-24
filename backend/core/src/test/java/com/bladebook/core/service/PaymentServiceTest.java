package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.PaymentRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.Attendance;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.Payment;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static com.bladebook.core.service.ScheduleTestSupport.mondayMornings;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The Payments page (ADR-MASTER section 12; R7). */
class PaymentServiceTest {

    private static final Instant BOOKED_AT = Instant.parse("2026-11-10T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final LocalTime SIX = LocalTime.of(6, 0);
    private static final LocalTime SIX_30 = LocalTime.of(6, 30);
    private static final String DANA_CODE = "7K2Q-M9XT";

    private final AtomicReference<Instant> now = new AtomicReference<>(BOOKED_AT);
    private PaymentService service;
    private AttendanceService attendance;
    private AccessContext dana;
    private String ava;
    private String jack;

    @BeforeEach
    void setUp() {
        FamilyTestSupport support = new FamilyTestSupport();
        Clock clock = new Clock() {
            @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(java.time.ZoneId zone) { return this; }
            @Override public Instant instant() { return now.get(); }
        };
        ScheduleRepository repo = new ScheduleRepository(support.f.clients, support.f.table);
        service = new PaymentService(new PaymentRepository(support.f.clients, support.f.table), repo, support.studentRepo,
                support.coaches, clock);
        attendance = new AttendanceService(new AttendanceRepository(support.f.clients, support.f.table), repo,
                support.studentRepo, support.coaches, clock);
        BookingService booking = new BookingService(new ClientLinks(support.f.clients, support.f.table),
                new BookingRepository(support.f.clients, support.f.table), support.families, clock);

        dana = support.coach("Dana", DANA_CODE);
        new ScheduleService(repo, support.coaches).save(dana, 0, List.of(mondayMornings(5000)));
        new ScheduleChangeService(repo, support.coaches, clock).apply(dana);
        ClientContext park = FamilyTestSupport.newFamily();
        support.registration.register(park, "sarah@example.com", FamilyTestSupport.guardian(List.of(DANA_CODE),
                FamilyTestSupport.skater("Ava Park", DANA_CODE), FamilyTestSupport.skater("Jack Park", DANA_CODE)));
        support.studentRepo.list(dana)
                .forEach(student -> support.links.approved(support.studentRepo.approve(dana, student.studentId())));
        ava = support.familyService.view(park).skaters().stream().filter(skater -> skater.name().equals("Ava Park"))
                .findFirst().orElseThrow().studentId();
        jack = support.familyService.view(park).skaters().stream().filter(skater -> skater.name().equals("Jack Park"))
                .findFirst().orElseThrow().studentId();
        for (String[] pick : new String[][] {{ava, "06:00"}, {jack, "06:30"}, {ava, "07:30"}}) {
            booking.book(park, BookingRequest.parse(dana.coachId(), pick[0], UUID.randomUUID().toString(),
                    List.of(new BookingRequest.PickInput(MONDAY.toString(), pick[1]))));
        }
        now.set(Instant.parse("2026-11-16T13:15:00Z")); // Monday 7:15 AM: 6:00, 6:30 and 7:00 have started
    }

    @Test
    void theListShowsLessonsThatHappenedAtTheirShareWithTotalsPerCurrency() {
        attendance.record(dana, MONDAY, SIX_30, jack, "NO_SHOW", "2026-11-16T12:31:00Z");
        PaymentService.View view = service.list(dana, MONDAY, MONDAY);
        assertThat(view.rows()).extracting(row -> row.startTime() + " " + row.fullName() + " " + row.status())
                .containsExactly("06:00 Ava Park UNPAID", "06:30 Jack Park UNPAID");
        assertThat(view.rows().get(0).amountMinor()).isEqualTo(5000);
        assertThat(view.rows().get(0).familyName()).isEqualTo("Sarah Park");
        assertThat(view.rows().get(0).attendance()).isEqualTo(Attendance.Shown.NOT_RECORDED);
        assertThat(view.totals().unpaid()).containsExactly(Map.entry("USD", 10000L));
        assertThat(view.totals().unpaidCount()).isEqualTo(2);
        assertThat(view.totals().noShows()).isEqualTo(1);
        assertThat(view.totals().noShowsUnpaid()).containsExactly(Map.entry("USD", 5000L));
        assertThat(view.totals().notRecorded()).isEqualTo(1);
        assertThat(view.choices()).containsExactly(Payment.Via.VENMO, Payment.Via.OTHER);
        assertThat(view.currency()).isEqualTo("USD");
    }

    @Test
    void markPaidWithHowTheyPaidChangeItAndUndo() {
        assertThat(service.markPaid(dana, MONDAY, SIX, ava, "VENMO").paidVia()).isEqualTo(Payment.Via.VENMO);
        assertThat(service.markPaid(dana, MONDAY, SIX, ava, "OTHER").paidVia()).isEqualTo(Payment.Via.OTHER);
        PaymentService.View view = service.list(dana, MONDAY, MONDAY);
        assertThat(view.totals().paid()).containsExactly(Map.entry("USD", 5000L));
        assertThat(service.undo(dana, MONDAY, SIX, ava).status()).isEqualTo(Payment.Status.UNPAID);
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, SIX, ava, "CASH")).hasMessage("Pick how they paid from the list.");
    }

    @Test
    void whatOtherWasIsKeptWithOtherAndDroppedOtherwise() {
        assertThat(service.markPaid(dana, MONDAY, SIX, ava, "OTHER", " Zelle ").paidViaOther()).isEqualTo("Zelle");
        assertThat(service.list(dana, MONDAY, MONDAY).rows().get(0).paidViaOther()).isEqualTo("Zelle");
        assertThat(service.markPaid(dana, MONDAY, SIX, ava, "VENMO", "Zelle").paidViaOther()).isNull();
        assertThat(service.markPaid(dana, MONDAY, SIX, ava, "OTHER", "check").paidViaOther()).isEqualTo("check");
        assertThat(service.undo(dana, MONDAY, SIX, ava).paidViaOther()).isNull();
    }

    @Test
    void aLessonFromBeforeLastYearIsViewOnlyButAnUnpaidOneCanStillBeWaived() {
        service.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        // 11:30 PM on December 31, 2027 in Chicago: 2026's lessons are still last year's, so still editable.
        now.set(Instant.parse("2028-01-01T05:30:00Z"));
        assertThat(service.list(dana, MONDAY, MONDAY).rows()).extracting(PaymentService.Row::viewOnly).containsExactly(false, false, false);

        // Half past midnight on January 1, 2028 in Chicago: they're from before last year now.
        now.set(Instant.parse("2028-01-01T06:30:00Z"));
        assertThat(service.list(dana, MONDAY, MONDAY).rows()).extracting(PaymentService.Row::viewOnly).containsExactly(true, true, true);
        String refused = "Lessons from before January 1, 2027 can be viewed but not changed.";
        assertThatThrownBy(() -> service.undo(dana, MONDAY, SIX, ava)).hasMessage(refused);
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, SIX, ava, "OTHER")).hasMessage(refused);  // how they paid
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, SIX_30, jack, "")).hasMessage(refused);
        assertThat(service.list(dana, MONDAY, MONDAY).rows()).extracting(row -> row.status() + " " + row.paidVia())
                .containsExactly("PAID VENMO", "UNPAID null", "UNPAID null");

        // Waive still settles an old unpaid lesson (owner, 2026-11-16), so it leaves the reminders.
        assertThat(service.waive(dana, MONDAY, SIX_30, jack).status()).isEqualTo(Payment.Status.WAIVED);
    }

    @Test
    void waivedIsFinal() {
        assertThat(service.waive(dana, MONDAY, SIX, ava).status()).isEqualTo(Payment.Status.WAIVED);
        assertThatThrownBy(() -> service.undo(dana, MONDAY, SIX, ava)).hasMessage("A waived lesson can’t be changed.");
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, SIX, ava, "")).hasMessage("A waived lesson can’t be changed.");
        assertThat(service.list(dana, MONDAY, MONDAY).totals().unpaid()).containsExactly(Map.entry("USD", 5000L));
    }

    @Test
    void aLessonThatHasntHappenedIsntListedOrPaid() {
        assertThat(service.list(dana, MONDAY, MONDAY).rows()).noneMatch(row -> row.startTime().equals(LocalTime.of(7, 30)));
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, LocalTime.of(7, 30), ava, null)).hasMessage("That lesson hasn’t happened yet.");
        assertThatThrownBy(() -> service.list(dana, MONDAY, MONDAY.minusDays(1))).hasMessage("The end date is before the start date.");
        assertThatThrownBy(() -> service.waive(dana, MONDAY, LocalTime.of(9, 0), ava)).hasMessage("That lesson couldn’t be found.");
    }

    @Test
    void theTotalsCountPaidUnpaidNoShowsAndNotRecordedSeparately() {
        now.set(Instant.parse("2026-11-16T16:00:00Z")); // 10:00 AM: all three lessons are over
        attendance.record(dana, MONDAY, SIX_30, jack, "NO_SHOW", "2026-11-16T12:31:00Z");
        service.markPaid(dana, MONDAY, SIX_30, jack, "");
        PaymentService.View view = service.list(dana, MONDAY, MONDAY);
        assertThat(view.rows()).hasSize(3);
        assertThat(view.totals().paidCount()).isEqualTo(1);
        assertThat(view.totals().paid()).containsExactly(Map.entry("USD", 5000L));
        assertThat(view.totals().unpaidCount()).isEqualTo(2);
        assertThat(view.totals().unpaid()).containsExactly(Map.entry("USD", 10000L));
        assertThat(view.totals().noShows()).isEqualTo(1);
        assertThat(view.totals().noShowsUnpaid()).isEmpty();   // the no-show was paid
        assertThat(view.totals().notRecorded()).isEqualTo(2);
    }

    @Test
    void markPaidReturnsTheLessonItChangedAndChangingHowKeepsWhenTheyPaid() {
        Instant first = now.get();
        PaymentService.Row row = service.markPaid(dana, MONDAY, SIX_30, jack, "VENMO");
        assertThat(row.studentId()).isEqualTo(jack);
        assertThat(row.relationship()).isEqualTo(ClientRelationship.GUARDIAN);
        assertThat(row.currency()).isEqualTo("USD");
        assertThat(row.paidAt()).isEqualTo(first);
        now.set(first.plusSeconds(600));
        assertThat(service.markPaid(dana, MONDAY, SIX_30, jack, "OTHER").paidAt()).isEqualTo(first);
    }

    @Test
    void aWriteFromAPageThatShowedAnOlderStatusIsRefusedSoThePageReloads() {
        PaymentService.Seen unpaid = new PaymentService.Seen(Payment.Status.UNPAID, null, null);
        // Tab A shows Ava unpaid; tab B marks her paid; A's "paid, Venmo" doesn't overwrite B's payment.
        Instant first = now.get();
        service.markPaid(dana, MONDAY, SIX, ava, "OTHER", unpaid);
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, SIX, ava, "VENMO", unpaid)).hasMessage(PaymentService.CHANGED);
        assertThatThrownBy(() -> service.waive(dana, MONDAY, SIX, ava, unpaid)).hasMessage(PaymentService.CHANGED);
        PaymentService.Seen paidFirst = new PaymentService.Seen(Payment.Status.PAID, first, Payment.Via.OTHER);

        // A shows the payment from `first`; B undoes it and marks it paid again later. A's Undo mustn't undo B's newer one.
        service.undo(dana, MONDAY, SIX, ava, paidFirst);
        now.set(first.plusSeconds(60));
        service.markPaid(dana, MONDAY, SIX, ava, "OTHER", unpaid);
        assertThatThrownBy(() -> service.undo(dana, MONDAY, SIX, ava, paidFirst)).hasMessage(PaymentService.CHANGED);
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, SIX, ava, "VENMO", paidFirst)).hasMessage(PaymentService.CHANGED);
        PaymentService.Row row = service.list(dana, MONDAY, MONDAY).rows().get(0);
        assertThat(row.status() + " " + row.paidVia() + " " + row.paidAt()).isEqualTo("PAID OTHER " + first.plusSeconds(60));
        assertThat(service.undo(dana, MONDAY, SIX, ava, new PaymentService.Seen(Payment.Status.PAID, first.plusSeconds(60), Payment.Via.OTHER)).status())
                .isEqualTo(Payment.Status.UNPAID);
    }

    @Test
    void aWriteFromAPageThatShowedAnotherWayOfPayingIsRefused() {
        Instant at = now.get();
        service.markPaid(dana, MONDAY, SIX, ava, "OTHER", new PaymentService.Seen(Payment.Status.UNPAID, null, null));
        PaymentService.Seen other = new PaymentService.Seen(Payment.Status.PAID, at, Payment.Via.OTHER);
        // Tab A shows "paid, Other"; tab B changes it to Venmo (paidAt stays). A's change or Undo is refused.
        service.markPaid(dana, MONDAY, SIX, ava, "VENMO", other);
        assertThatThrownBy(() -> service.markPaid(dana, MONDAY, SIX, ava, "", other)).hasMessage(PaymentService.CHANGED);
        assertThatThrownBy(() -> service.undo(dana, MONDAY, SIX, ava, other)).hasMessage(PaymentService.CHANGED);
        assertThat(service.list(dana, MONDAY, MONDAY).rows().get(0).paidVia()).isEqualTo(Payment.Via.VENMO);
    }

    @Test
    void aPaidLessonCantBeWaived() {
        service.markPaid(dana, MONDAY, SIX, ava, "");
        assertThatThrownBy(() -> service.waive(dana, MONDAY, SIX, ava))
                .hasMessage("This lesson is marked paid. Undo that first if it wasn’t paid.");
    }

    @Test
    void theListIsUpToAYearAtATime() {
        assertThat(service.list(dana, MONDAY.minusDays(365), MONDAY).rows()).hasSize(2);
        assertThatThrownBy(() -> service.list(dana, MONDAY.minusDays(366), MONDAY)).hasMessage("Pick up to a year at a time.");
    }

    @Test
    void aCoachWhoHasntFinishedSettingUpIsToldSo() {
        AccessContext stranger = new AccessContext(UUID.randomUUID().toString());
        assertThatThrownBy(() -> service.list(stranger, MONDAY, MONDAY)).hasMessage("Finish setting up your account first.");
    }
}
