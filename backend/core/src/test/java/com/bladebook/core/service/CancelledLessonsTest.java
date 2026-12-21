package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.CoachCancelRequest;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.TempSchedule;
import com.bladebook.core.service.AttendanceService.Cancelled;
import com.bladebook.core.service.AttendanceService.CancelledPage;
import com.bladebook.core.service.AttendanceService.Cause;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static com.bladebook.core.service.ScheduleTestSupport.mondayMornings;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The Lessons page's Cancelled tab (Batch 36; ADR-015 amended 2026-12-06; design {@code screens-cancelled}): every
 * cancellation in the range, whatever cancelled it, in lesson-date order, 50 to a page; never on the Attendance tab.
 */
class CancelledLessonsTest {

    /** Tuesday, November 10, 2026, 9:00 AM in Chicago. */
    private static final Instant BOOKED_AT = Instant.parse("2026-11-10T15:00:00Z");
    private static final LocalDate NOV_16 = LocalDate.of(2026, 11, 16);
    private static final LocalDate NOV_23 = LocalDate.of(2026, 11, 23);
    private static final LocalDate NOV_30 = LocalDate.of(2026, 11, 30);
    private static final LocalDate DEC_7 = LocalDate.of(2026, 12, 7);
    private static final String DANA_CODE = "7K2Q-M9XT";

    private final AtomicReference<Instant> now = new AtomicReference<>(BOOKED_AT);
    private AttendanceService service;
    private CoachCancelService coachCancels;
    private CancellationService familyCancels;
    private TempScheduleService temps;
    private ScheduleChangeService change;
    private BookingService booking;
    private ClientContext park;
    private AccessContext dana;
    private String ava;
    private String jack;

    @BeforeEach
    void setUp() {
        FamilyTestSupport t = new FamilyTestSupport();
        Clock clock = new Clock() {
            @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(java.time.ZoneId zone) { return this; }
            @Override public Instant instant() { return now.get(); }
        };
        ScheduleRepository repo = new ScheduleRepository(t.f.clients, t.f.table);
        CancellationRepository cancelRepo = new CancellationRepository(t.f.clients, t.f.table);
        service = new AttendanceService(new AttendanceRepository(t.f.clients, t.f.table), repo, t.studentRepo, t.coaches, cancelRepo, clock);
        familyCancels = new CancellationService(new ClientLinks(t.f.clients, t.f.table), new BookingRepository(t.f.clients, t.f.table),
                cancelRepo, clock);
        change = new ScheduleChangeService(repo, t.coaches, clock);
        coachCancels = new CoachCancelService(repo, cancelRepo, change, t.coaches, clock);
        temps = new TempScheduleService(repo, t.coaches, change, clock);
        booking = new BookingService(new ClientLinks(t.f.clients, t.f.table), new BookingRepository(t.f.clients, t.f.table), t.families, clock);

        dana = t.coach("Dana", DANA_CODE);
        new ScheduleService(repo, t.coaches).save(dana, 0, List.of(mondayMornings(5000)));
        change.apply(dana);
        park = FamilyTestSupport.newFamily();
        t.registration.register(park, "sarah@example.com", FamilyTestSupport.guardian(List.of(DANA_CODE),
                FamilyTestSupport.kid("Ava Park", DANA_CODE), FamilyTestSupport.kid("Jack Park", DANA_CODE)));
        t.studentRepo.list(dana).forEach(r -> t.links.approved(t.studentRepo.approve(dana, r.studentId())));
        ava = t.familyService.view(park).skaters().stream().filter(s -> s.name().equals("Ava Park")).findFirst().orElseThrow().studentId();
        jack = t.familyService.view(park).skaters().stream().filter(s -> s.name().equals("Jack Park")).findFirst().orElseThrow().studentId();
    }

    private void book(String studentId, LocalDate date, String time) {
        booking.book(park, BookingRequest.parse(dana.coachId(), studentId, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(date.toString(), time))));
    }

    private void coachCancel(String scope, LocalDate date, String time) {
        coachCancels.cancel(dana, CoachCancelRequest.parse(scope,
                List.of(new CoachCancelRequest.PickInput(date.toString(), time, "RELEASE")), null));
    }

    @Test
    void everyCauseIsListedInLessonDateOrderWithTheLateOneMarked() {
        book(ava, NOV_16, "06:00");
        book(jack, NOV_23, "06:30");
        book(ava, NOV_23, "07:00");
        book(ava, NOV_30, "06:00");
        book(jack, DEC_7, "06:30");

        familyCancels.cancel(park, dana.coachId(), ava, NOV_16, LocalTime.of(6, 0));      // in time: Tue, Nov 10
        coachCancel("LESSON", NOV_23, "07:00");                                            // the coach, one lesson
        coachCancel("DAY", NOV_30, "06:00");                                               // the coach, a whole day
        temps.save(dana, new TempSchedule(null, TempSchedule.Kind.TIME_OFF, "Holiday", DEC_7, DEC_7, List.of(), Map.of()));
        change.apply(dana, ChangeBatch.Source.DATE_OVERRIDE);                              // time off
        now.set(Instant.parse("2026-11-22T14:30:00Z"));                                    // 22 hours before 6:30 on Nov 23
        familyCancels.cancel(park, dana.coachId(), jack, NOV_23, LocalTime.of(6, 30));    // late

        CancelledPage page = service.cancelled(dana, NOV_16, DEC_7, 0);

        assertThat(page.total()).isEqualTo(5);
        assertThat(page.late()).isEqualTo(1);
        assertThat(page.pages()).isEqualTo(1);
        assertThat(page.rows()).extracting(row -> row.date() + " " + row.startTime() + " " + row.fullName() + " " + row.cause())
                .containsExactly(
                        "2026-11-16 06:00 Ava Park FAMILY",
                        "2026-11-23 06:30 Jack Park FAMILY",
                        "2026-11-23 07:00 Ava Park COACH",
                        "2026-11-30 06:00 Ava Park COACH",
                        "2026-12-07 06:30 Jack Park TIME_OFF");
        Cancelled inTime = page.rows().get(0);
        assertThat(inTime.charge()).isNull();
        assertThat(inTime.familyName()).isEqualTo("Sarah Park");
        assertThat(inTime.noticeHours()).isEqualTo(141);
        assertThat(inTime.cancelledAt()).as("in the coach's time zone").isEqualTo(LocalDateTime.of(2026, 11, 10, 9, 0));
        Cancelled late = page.rows().get(1);
        assertThat(late.charge()).isEqualTo(Payment.Status.UNPAID);
        assertThat(late.noticeHours()).isEqualTo(22);
        assertThat(page.rows().get(4).timeOffName()).isEqualTo("Holiday");
        assertThat(page.rows()).filteredOn(row -> row.charge() == null).hasSize(4);
    }

    @Test
    void onlyTheRangesLessonDatesAreListed() {
        book(ava, NOV_16, "06:00");
        book(ava, NOV_23, "06:00");
        familyCancels.cancel(park, dana.coachId(), ava, NOV_16, LocalTime.of(6, 0));
        familyCancels.cancel(park, dana.coachId(), ava, NOV_23, LocalTime.of(6, 0));

        assertThat(service.cancelled(dana, NOV_23, NOV_23, 0).rows()).extracting(Cancelled::date).containsExactly(NOV_23);
        assertThat(service.cancelled(dana, NOV_30, DEC_7, 0).total()).isZero();
    }

    @Test
    void aCancelledLessonIsNeverOnTheAttendanceTab() {
        book(ava, NOV_16, "06:00");
        book(jack, NOV_16, "06:30");
        familyCancels.cancel(park, dana.coachId(), ava, NOV_16, LocalTime.of(6, 0));
        now.set(Instant.parse("2026-11-16T13:00:00Z")); // both lessons' times have passed

        assertThat(service.lessons(dana, NOV_16, NOV_16)).extracting(lesson -> lesson.skater().fullName()).containsExactly("Jack Park");
        assertThat(service.cancelled(dana, NOV_16, NOV_16, 0).rows()).extracting(Cancelled::fullName).containsExactly("Ava Park");
    }

    @Test
    void theRangeIsCheckedAsTheAttendanceTabsIs() {
        assertThatThrownBy(() -> service.cancelled(dana, NOV_23, NOV_16, 0)).isInstanceOf(DomainException.class)
                .hasMessage("The end date is before the start date.");
        assertThatThrownBy(() -> service.cancelled(dana, NOV_16, NOV_16.plusDays(366), 0)).hasMessage("Pick up to a year at a time.");
    }

    // ------------------------------------------------------------------------------------------- the cause's label

    @Test
    void theCauseComesFromWhoCancelledAndHow() {
        assertThat(AttendanceService.cause(ChangeBatch.By.CLIENT, ChangeBatch.Source.LESSON, null)).isEqualTo(Cause.FAMILY);
        assertThat(AttendanceService.cause(ChangeBatch.By.CLIENT, ChangeBatch.Source.RECURRENCE, null)).isEqualTo(Cause.FAMILY);
        assertThat(AttendanceService.cause(ChangeBatch.By.COACH, ChangeBatch.Source.LESSON, null)).isEqualTo(Cause.COACH);
        // The coach's cancel of a day or the rest of a week is saved as time off and recorded as a schedule change (I35).
        assertThat(AttendanceService.cause(ChangeBatch.By.SCHEDULE_CHANGE, ChangeBatch.Source.DAY, "Cancelled")).isEqualTo(Cause.COACH);
        assertThat(AttendanceService.cause(ChangeBatch.By.SCHEDULE_CHANGE, ChangeBatch.Source.WEEK, null)).isEqualTo(Cause.COACH);
        assertThat(AttendanceService.cause(ChangeBatch.By.SCHEDULE_CHANGE, ChangeBatch.Source.DATE_OVERRIDE, "Holiday")).isEqualTo(Cause.TIME_OFF);
        assertThat(AttendanceService.cause(ChangeBatch.By.SCHEDULE_CHANGE, ChangeBatch.Source.RECONCILE, "Holiday")).isEqualTo(Cause.TIME_OFF);
        // A special schedule, the weekly schedule, or a time off whose line predates Batch 36.
        assertThat(AttendanceService.cause(ChangeBatch.By.SCHEDULE_CHANGE, ChangeBatch.Source.DATE_OVERRIDE, null)).isEqualTo(Cause.SCHEDULE);
        assertThat(AttendanceService.cause(ChangeBatch.By.SCHEDULE_CHANGE, ChangeBatch.Source.DEFAULT, null)).isEqualTo(Cause.SCHEDULE);
        // The no-answer sweep no longer runs (I36); its old lines were the staying family's lesson.
        assertThat(AttendanceService.cause(ChangeBatch.By.NO_ANSWER, ChangeBatch.Source.LESSON, null)).isEqualTo(Cause.FAMILY);
    }

    // ------------------------------------------------------------------------------------------------ paging

    private static List<Cancelled> rows(int count) {
        List<Cancelled> out = new ArrayList<>();
        for (int index = 0; index < count; index++) {
            out.add(new Cancelled(NOV_16.plusDays(index), LocalTime.of(6, 0), 30, "s-" + index, "S.", "Skater " + index, null,
                    Cause.TIME_OFF, "Holiday", LocalDateTime.of(2026, 11, 1, 9, 0), 300, index == 0 ? Payment.Status.UNPAID : null));
        }
        return out;
    }

    @Test
    void fiftyToAPageWithTheRestOnTheNext() {
        CancelledPage first = AttendanceService.page(rows(64), 0);
        assertThat(first.rows()).hasSize(50);
        assertThat(first.rows().get(0).studentId()).isEqualTo("s-0");
        assertThat(first.total()).isEqualTo(64);
        assertThat(first.late()).isEqualTo(1);
        assertThat(first.page()).isZero();
        assertThat(first.pages()).isEqualTo(2);

        CancelledPage second = AttendanceService.page(rows(64), 1);
        assertThat(second.rows()).hasSize(14);
        assertThat(second.rows().get(0).studentId()).isEqualTo("s-50");
        assertThat(second.late()).as("counts the whole range, not the page").isEqualTo(1);
    }

    @Test
    void exactlyFiftyIsOnePageAndAPagePastTheEndShowsTheLast() {
        assertThat(AttendanceService.page(rows(50), 0).pages()).isEqualTo(1);
        assertThat(AttendanceService.page(rows(51), 0).pages()).isEqualTo(2);
        assertThat(AttendanceService.page(rows(64), 9).page()).isEqualTo(1);
        assertThat(AttendanceService.page(rows(64), -1).page()).isZero();
        CancelledPage none = AttendanceService.page(List.of(), 0);
        assertThat(none.rows()).isEmpty();
        assertThat(none.pages()).isEqualTo(1);
    }
}
