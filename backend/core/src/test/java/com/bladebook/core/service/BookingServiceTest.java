package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.BookingOutcome;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.BookingRequest.PickInput;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.service.BookingService.BookingPage;
import com.bladebook.core.service.BookingService.BookingResult;
import com.bladebook.core.service.BookingService.PickResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static com.bladebook.core.service.ScheduleTestSupport.mondayMornings;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Booking one lesson, family side (ADR-MASTER section 7; FeatureDecriptions/Bookings:). */
class BookingServiceTest {

    /** Tuesday, November 10, 2026, 9:00 AM in Chicago. */
    private static final Instant NOW = Instant.parse("2026-11-10T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final String DANA_CODE = "7K2Q-M9XT";

    private FamilyTestSupport t;
    private BookingService booking;
    private ScheduleRepository scheduleRepo;
    private AccessContext dana;
    private ClientContext park;
    private String ava;
    private String jack;

    @BeforeEach
    void setUp() {
        t = new FamilyTestSupport();
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        scheduleRepo = new ScheduleRepository(t.f.clients, t.f.table);
        booking = new BookingService(new ClientLinks(t.f.clients, t.f.table), new BookingRepository(t.f.clients, t.f.table),
                t.families, clock);

        dana = t.coach("Dana", DANA_CODE);
        new ScheduleService(scheduleRepo, t.coaches).save(dana, 0, List.of(mondayMornings(5000)));
        new ScheduleChangeService(scheduleRepo, t.coaches, clock).apply(dana);

        park = FamilyTestSupport.newFamily();
        t.registration.register(park, "sarah@example.com", FamilyTestSupport.guardian(List.of(DANA_CODE),
                FamilyTestSupport.skater("Ava Park", DANA_CODE), FamilyTestSupport.skater("Jack Park", DANA_CODE)));
        ava = idOf(park, "Ava Park");
        jack = idOf(park, "Jack Park");
        approve("Ava Park");
    }

    private String idOf(ClientContext family, String name) {
        return t.familyService.view(family).skaters().stream()
                .filter(skater -> skater.name().equals(name)).findFirst().orElseThrow().studentId();
    }

    private void approve(String name) {
        t.studentRepo.list(dana).stream().filter(student -> student.studentName().equals(name)).forEach(student ->
                t.links.approved(t.studentRepo.approve(dana, student.studentId())));
    }

    private static PickInput pick(LocalDate date, String time) {
        return new PickInput(date.toString(), time);
    }

    private BookingResult book(ClientContext family, String studentId, String key, PickInput... picks) {
        return booking.book(family, BookingRequest.parse(dana.coachId(), studentId, key, List.of(picks)));
    }

    @Test
    void thePageShowsTheCoachTheWindowAndEveryFreeTimeInsideIt() {
        BookingPage page = booking.page(park, dana.coachId(), ava);

        assertThat(page.coachFirstName()).isEqualTo("Dana");
        assertThat(page.coachTimezone()).isEqualTo("America/Chicago");
        assertThat(page.requiredNoticeHours()).isEqualTo(24);
        assertThat(page.today()).isEqualTo(LocalDate.of(2026, 11, 10));
        assertThat(page.now()).isEqualTo(LocalTime.of(9, 0));
        assertThat(page.windowFirst()).isEqualTo(LocalDate.of(2026, 11, 10));
        assertThat(page.windowLast()).isEqualTo(LocalDate.of(2027, 1, 31));
        assertThat(page.hasSchedule()).isTrue();
        // Mondays 6:00 to 8:00 in 30 minutes: Nov 16 to Jan 25, eleven Mondays of four times.
        assertThat(page.times()).hasSize(44);
        assertThat(page.times().get(0)).satisfies(time -> {
            assertThat(time.date()).isEqualTo(MONDAY);
            assertThat(time.startTime()).isEqualTo(LocalTime.of(6, 0));
            assertThat(time.endTime()).isEqualTo(LocalTime.of(6, 30));
            assertThat(time.priceMinor()).isEqualTo(5000);
            assertThat(time.currency()).isEqualTo("USD");
            assertThat(time.blockName()).isEqualTo("Morning ice");
            assertThat(time.free()).isTrue();
            assertThat(time.started()).isFalse();
        });
        assertThat(page.times().get(43).date()).isEqualTo(LocalDate.of(2027, 1, 25));
        assertThat(page.familyLessons()).isEmpty();
    }

    @Test
    void aSkaterStillWaitingCantSeeTheCoachsTimes() {
        assertThatThrownBy(() -> booking.page(park, dana.coachId(), jack))
                .isInstanceOf(DomainException.class)
                .hasMessage("Jack’s lessons are no longer available to book. Contact Coach Dana.");
    }

    @Test
    void bookingTwoTimesBooksBothAndThePageThenShowsThemAsTheFamilys() {
        BookingResult result = book(park, ava, UUID.randomUUID().toString(), pick(MONDAY, "06:00"),
                pick(MONDAY.plusDays(7), "07:30"));

        assertThat(result.coachFirstName()).isEqualTo("Dana");
        assertThat(result.picks()).extracting(PickResult::outcome).containsExactly(BookingOutcome.BOOKED, BookingOutcome.BOOKED);
        assertThat(result.picks().get(0).priceMinor()).isEqualTo(5000);
        assertThat(result.picks().get(0).durationMinutes()).isEqualTo(30);

        BookingPage page = booking.page(park, dana.coachId(), ava);
        assertThat(page.times().get(0).free()).isFalse();
        assertThat(page.familyLessons()).extracting(BookingService.FamilyLesson::studentId).containsExactly(ava, ava);
        assertThat(page.familyLessons().get(0).studentName()).isEqualTo("Ava Park");
        assertThat(scheduleRepo.lessonTimes(dana, MONDAY, MONDAY).get(0).lessonStatus()).isEqualTo(LessonTime.Status.BOOKED);
    }

    @Test
    void sendingTheSameRequestAgainBooksNothingTwice() {
        String key = UUID.randomUUID().toString();
        book(park, ava, key, pick(MONDAY, "06:00"));

        assertThat(book(park, ava, key, pick(MONDAY, "06:00")).picks().get(0).outcome()).isEqualTo(BookingOutcome.BOOKED);
        assertThat(book(park, ava, UUID.randomUUID().toString(), pick(MONDAY, "06:00")).picks().get(0).outcome())
                .isEqualTo(BookingOutcome.ALREADY_BOOKED);
        assertThat(scheduleRepo.seats(dana, MONDAY, MONDAY)).hasSize(1);
    }

    @Test
    void aTimeThatDoesntExistOrIsTakenIsUnavailableAndTheRestStillBook() {
        ClientContext rossi = FamilyTestSupport.newFamily();
        t.registration.register(rossi, "rossi@example.com", FamilyTestSupport.guardian(List.of(DANA_CODE), FamilyTestSupport.skater("Mia Rossi", DANA_CODE)));
        approve("Mia Rossi");
        book(rossi, idOf(rossi, "Mia Rossi"), UUID.randomUUID().toString(), pick(MONDAY, "06:30"));

        BookingResult result = book(park, ava, UUID.randomUUID().toString(),
                pick(MONDAY, "06:00"), pick(MONDAY, "06:30"), pick(MONDAY, "09:00"));

        assertThat(result.picks()).extracting(PickResult::outcome)
                .containsExactly(BookingOutcome.BOOKED, BookingOutcome.UNAVAILABLE, BookingOutcome.UNAVAILABLE);
        assertThat(result.picks().get(2).priceMinor()).isNull();
    }

    @Test
    void onePickPastTheWindowRefusesTheWholeRequest() {
        assertThatThrownBy(() -> book(park, ava, UUID.randomUUID().toString(),
                pick(MONDAY, "06:00"), pick(LocalDate.of(2027, 2, 1), "06:00")))
                .isInstanceOf(DomainException.class).hasMessage("That date is further ahead than you can book.");
        assertThat(scheduleRepo.seats(dana, MONDAY, LocalDate.of(2027, 2, 28))).isEmpty();
    }

    @Test
    void aSkaterStillWaitingCantBook() {
        assertThatThrownBy(() -> book(park, jack, UUID.randomUUID().toString(), pick(MONDAY, "06:00")))
                .isInstanceOf(DomainException.class)
                .extracting(error -> ((DomainException) error).reason()).isEqualTo(DomainException.Reason.CONFLICT);
        assertThat(scheduleRepo.seats(dana, MONDAY, MONDAY)).isEmpty();
    }

    @Test
    void anotherFamilysSkaterIsNotFound() {
        ClientContext rossi = FamilyTestSupport.newFamily();
        t.registration.register(rossi, "rossi@example.com", FamilyTestSupport.guardian(List.of(DANA_CODE), FamilyTestSupport.skater("Mia Rossi", DANA_CODE)));
        approve("Mia Rossi");

        assertThatThrownBy(() -> book(park, idOf(rossi, "Mia Rossi"), UUID.randomUUID().toString(), pick(MONDAY, "06:00")))
                .isInstanceOf(DomainException.class)
                .extracting(error -> ((DomainException) error).reason()).isEqualTo(DomainException.Reason.NO_SUCH_ITEM);
    }

    @Test
    void upcomingListsTheFamilysLessonsWithEveryCoachInOrder() {
        book(park, ava, UUID.randomUUID().toString(), pick(MONDAY.plusDays(7), "07:00"), pick(MONDAY, "06:30"));

        List<BookingService.FamilyLesson> up = booking.upcoming(park).stream().map(BookingService.MyLesson::lesson).toList();
        assertThat(booking.upcoming(park).get(0).priceMinor()).isEqualTo(5000);

        assertThat(up).extracting(BookingService.FamilyLesson::date).containsExactly(MONDAY, MONDAY.plusDays(7));
        assertThat(up.get(0).coachFirstName()).isEqualTo("Dana");
        assertThat(up.get(0).studentName()).isEqualTo("Ava Park");
        assertThat(up.get(0).startTime()).isEqualTo(LocalTime.of(6, 30));
        assertThat(up.get(0).durationMinutes()).isEqualTo(30);
        assertThat(up.get(0).startsAtUtc()).isEqualTo(Instant.parse("2026-11-16T12:30:00Z"));
    }

    @Test
    void thePageListsTheSkatersLessonsWithEveryCoachPastTheWindowForTheClashWarning() {
        // The website checks for clashes from this list before booking.
        AccessContext ben = t.coach("Ben", "4R8T-WH6C");
        new ScheduleService(scheduleRepo, t.coaches).save(ben, 0, List.of(mondayMornings(6000)));
        new ScheduleChangeService(scheduleRepo, t.coaches, Clock.fixed(NOW, ZoneOffset.UTC)).apply(ben);
        t.registration.addCoach(park, "4R8T-WH6C", List.of(ava));
        t.studentRepo.list(ben).forEach(student -> t.links.approved(t.studentRepo.approve(ben, student.studentId())));
        approve("Jack Park");

        // Ava with Ben every Monday at 6:30 until June, past Dana's window (Jan 31); Ava and Jack with Dana.
        booking.book(park, BookingRequest.parse(ben.coachId(), ava, UUID.randomUUID().toString(), List.of(pick(MONDAY, "06:30")),
                true, 1, "2027-06-28"));
        booking.book(park, BookingRequest.parse(dana.coachId(), ava, UUID.randomUUID().toString(), List.of(pick(MONDAY, "06:00")),
                true, 1, "2027-03-01"));
        book(park, jack, UUID.randomUUID().toString(), pick(MONDAY, "07:00"));

        BookingPage page = booking.page(park, dana.coachId(), ava);

        assertThat(page.skaterLessons()).allSatisfy(lesson -> assertThat(lesson.studentId()).isEqualTo(ava));
        assertThat(page.skaterLessons()).filteredOn(lesson -> lesson.coachId().equals(dana.coachId()))
                .hasSize(16).extracting(BookingService.FamilyLesson::date).contains(MONDAY, LocalDate.of(2027, 3, 1));
        assertThat(page.skaterLessons()).filteredOn(lesson -> lesson.coachId().equals(ben.coachId()))
                .hasSize(33)
                .allSatisfy(lesson -> {
                    assertThat(lesson.startTime()).isEqualTo(LocalTime.of(6, 30));
                    assertThat(lesson.durationMinutes()).isEqualTo(30);
                    assertThat(lesson.coachFirstName()).isEqualTo("Ben");
                })
                .extracting(BookingService.FamilyLesson::date).contains(MONDAY, LocalDate.of(2027, 6, 28));
        // The page's own list is unchanged: this coach's lessons, every skater, inside the window (Ava's 11 Mondays and Jack's).
        assertThat(page.familyLessons()).hasSize(12).allSatisfy(lesson -> {
            assertThat(lesson.coachId()).isEqualTo(dana.coachId());
            assertThat(lesson.date()).isBeforeOrEqualTo(page.windowLast());
        });
        assertThat(page.familyLessons()).filteredOn(lesson -> lesson.studentId().equals(jack)).hasSize(1);
    }

    @Test
    void aCoachWithNoScheduleSaysSo() {
        AccessContext ben = t.coach("Ben", "4R8T-WH6C");
        ClientContext lee = FamilyTestSupport.newFamily();
        t.registration.register(lee, "lee@example.com", FamilyTestSupport.guardian(List.of("4R8T-WH6C"), FamilyTestSupport.skater("Sam Lee", "4R8T-WH6C")));
        t.studentRepo.list(ben).forEach(student -> t.links.approved(t.studentRepo.approve(ben, student.studentId())));

        BookingPage page = booking.page(lee, ben.coachId(), idOf(lee, "Sam Lee"));
        assertThat(page.hasSchedule()).isFalse();
        assertThat(page.times()).isEmpty();
    }

    @Test
    void myBookingsListsWhatsComingWithItsPriceAndTheLastLessonsNewestFirst() {
        book(park, ava, UUID.randomUUID().toString(), pick(MONDAY, "07:00"), pick(MONDAY, "06:00"), pick(MONDAY.plusDays(7), "06:00"));

        BookingService.MyBookings mine = booking.myBookings(park);
        assertThat(mine.upcoming()).extracting(myLesson -> myLesson.lesson().date() + " " + myLesson.lesson().startTime())
                .containsExactly("2026-11-16 06:00", "2026-11-16 07:00", "2026-11-23 06:00");
        assertThat(mine.upcoming().get(0).priceMinor()).isEqualTo(5000);
        assertThat(mine.upcoming().get(0).currency()).isEqualTo("USD");
        assertThat(mine.upcoming().get(0).requiredNoticeHours()).isEqualTo(24);
        assertThat(mine.upcoming().get(0).lesson().studentName()).isEqualTo("Ava Park");
        assertThat(mine.recent()).isEmpty();

        // Monday at 7:15 AM: both of Monday's lessons have started.
        BookingService later = new BookingService(new ClientLinks(t.f.clients, t.f.table), new BookingRepository(t.f.clients, t.f.table),
                t.families, Clock.fixed(Instant.parse("2026-11-16T13:15:00Z"), ZoneOffset.UTC));
        BookingService.MyBookings after = later.myBookings(park);
        assertThat(after.upcoming()).extracting(myLesson -> myLesson.lesson().date().toString()).containsExactly("2026-11-23");
        assertThat(after.recent()).extracting(myLesson -> myLesson.lesson().startTime().toString())
                .containsExactly("07:00", "06:00");
        assertThat(after.recent()).extracting(BookingService.MyLesson::attendance).containsOnlyNulls();
    }

    @Test
    void myBookingsShowsTheLastFourOnly() {
        for (LocalDate date = MONDAY; date.isBefore(MONDAY.plusDays(35)); date = date.plusDays(7)) {
            book(park, ava, UUID.randomUUID().toString(), pick(date, "06:00"));
        }
        BookingService later = new BookingService(new ClientLinks(t.f.clients, t.f.table), new BookingRepository(t.f.clients, t.f.table),
                t.families, Clock.fixed(Instant.parse("2026-12-30T15:00:00Z"), ZoneOffset.UTC));
        assertThat(later.myBookings(park).recent()).extracting(myLesson -> myLesson.lesson().date().toString())
                .containsExactly("2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23");
    }

    @Test
    void myBookingsIsEmptyForAFamilyWithNothingBooked() {
        BookingService.MyBookings mine = booking.myBookings(park);
        assertThat(mine.upcoming()).isEmpty();
        assertThat(mine.recent()).isEmpty();
    }

    @Test
    void thePageNamesTheCoachsTimeOffAndSpecialSchedulesInTheWindow() {
        scheduleRepo.saveTemp(dana, new com.bladebook.core.domain.TempSchedule("t1", com.bladebook.core.domain.TempSchedule.Kind.TIME_OFF,
                "", MONDAY, MONDAY, List.of(), java.util.Map.of()), null);
        scheduleRepo.saveTemp(dana, new com.bladebook.core.domain.TempSchedule("t2", com.bladebook.core.domain.TempSchedule.Kind.TIME_OFF,
                "Far off", LocalDate.of(2027, 6, 1), LocalDate.of(2027, 6, 2), List.of(), java.util.Map.of()), null);
        BookingPage page = booking.page(park, dana.coachId(), ava);
        assertThat(page.specials()).extracting(com.bladebook.core.data.BookingRepository.Special::name).containsExactly("Time off");
        assertThat(page.specials().get(0).kind()).isEqualTo("TIME_OFF");
    }

    private BookingResult bookSeries(String studentId, String key, int every, String until, PickInput... picks) {
        return booking.book(park, BookingRequest.parse(dana.coachId(), studentId, key, List.of(picks), true, every, until));
    }

    @Test
    void aRepeatingPickBooksEveryDateWritesItsHeaderAndMyBookingsListsTheSeries() {
        BookingResult result = bookSeries(ava, "series-key-0001", 1, "2026-12-07", pick(MONDAY, "06:00"));
        assertThat(result.picks()).extracting(PickResult::outcome).containsOnly(BookingOutcome.BOOKED).hasSize(4);
        assertThat(result.series()).singleElement().satisfies(sr -> {
            assertThat(sr.weekday()).isEqualTo(java.time.DayOfWeek.MONDAY);
            assertThat(sr.intervalWeeks()).isEqualTo(1);
            assertThat(sr.until()).isEqualTo(LocalDate.of(2026, 12, 7));
        });
        BookingService.MyBookings mine = booking.myBookings(park);
        assertThat(mine.upcoming()).allSatisfy(lesson -> {
            assertThat(lesson.recurrenceId()).isEqualTo(result.series().get(0).recurrenceId());
            assertThat(lesson.intervalWeeks()).isEqualTo(1);
        });
        assertThat(mine.series()).singleElement().satisfies(series -> {
            assertThat(series.lessonsLeft()).isEqualTo(4);
            assertThat(series.lastLesson()).isEqualTo(LocalDate.of(2026, 12, 7));
            assertThat(series.studentName()).isEqualTo("Ava Park");
            assertThat(series.recurrence().startedOn()).isEqualTo(MONDAY);
        });
    }

    @Test
    void aSeriesMayRunPastTheWindowButItsFirstPickMayNot() {
        BookingResult result = bookSeries(ava, "series-key-0002", 4, "2027-05-31", pick(MONDAY, "06:00"));
        assertThat(result.picks()).extracting(pickResult -> pickResult.date().toString()).contains("2027-05-31");
        assertThat(result.picks()).extracting(PickResult::outcome).containsOnly(BookingOutcome.BOOKED);
        assertThatThrownBy(() -> bookSeries(ava, "series-key-0003", 1, "2027-03-01", pick(LocalDate.of(2027, 2, 15), "06:00")))
                .hasMessage("That date is further ahead than you can book.");
    }

    @Test
    void aRetryWithTheSameKeyBooksNothingTwiceAndATakenDateIsReported() {
        book(park, ava, "single-key-0001", pick(MONDAY.plusDays(7), "06:00"));
        BookingResult result = bookSeries(ava, "series-key-0004", 1, "2026-11-30", pick(MONDAY, "06:00"));
        assertThat(result.picks()).extracting(PickResult::outcome)
                .containsExactly(BookingOutcome.BOOKED, BookingOutcome.ALREADY_BOOKED, BookingOutcome.BOOKED);
        BookingResult again = bookSeries(ava, "series-key-0004", 1, "2026-11-30", pick(MONDAY, "06:00"));
        assertThat(again.picks()).extracting(PickResult::outcome)
                .containsExactly(BookingOutcome.BOOKED, BookingOutcome.ALREADY_BOOKED, BookingOutcome.BOOKED);
        assertThat(booking.myBookings(park).series()).hasSize(1);
    }

    @Test
    void aMissingHeaderIsRebuiltFromTheSeatsWhenBookingsLoad() {
        BookingResult result = bookSeries(ava, "series-key-0005", 2, "2026-12-14", pick(MONDAY, "06:00"));
        String rid = result.series().get(0).recurrenceId();
        t.f.clients.forSetup().deleteItem(request -> request.tableName(t.f.table).key(java.util.Map.of(
                "PK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS("CLIENT#" + park.clientId()),
                "SK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS("RECURRENCE#" + dana.coachId() + "#" + rid))));
        BookingService.MyBookings mine = booking.myBookings(park);
        assertThat(mine.series()).singleElement().satisfies(series -> {
            assertThat(series.recurrence().intervalWeeks()).isEqualTo(2);
            assertThat(series.recurrence().endDate()).isEqualTo(LocalDate.of(2026, 12, 14));
            assertThat(series.recurrence().startedOn()).isEqualTo(MONDAY);
        });
    }

    @Test
    void aKeySeenAgainWithADifferentRequestIsRefusedAndBooksNothing() {
        book(park, ava, "reused-key-0001", pick(MONDAY, "06:00"));

        assertThatThrownBy(() -> book(park, ava, "reused-key-0001", pick(MONDAY, "06:00"), pick(MONDAY, "06:30")))
                .isInstanceOf(DomainException.class).hasMessage(BookingService.KEY_REUSED)
                .satisfies(error -> assertThat(((DomainException) error).reason()).isEqualTo(DomainException.Reason.CONFLICT));

        assertThat(booking.myBookings(park).upcoming()).singleElement()
                .satisfies(lesson -> assertThat(lesson.lesson().startTime()).isEqualTo(LocalTime.of(6, 0)));
    }

    @Test
    void aRefusedRequestLeavesItsKeyFree() {
        assertThatThrownBy(() -> book(park, ava, "refused-key-001", pick(LocalDate.of(2027, 2, 15), "06:00")))
                .hasMessage("That date is further ahead than you can book.");
        assertThat(book(park, ava, "refused-key-001", pick(MONDAY, "06:00")).picks()).extracting(PickResult::outcome)
                .containsExactly(BookingOutcome.BOOKED);
    }

    @Test
    void theKeyIsRememberedInTheFamilysPartitionForThirtyDaysWithoutTheRequestItself() {
        book(park, ava, "kept-key-000001", pick(MONDAY, "06:00"));
        var item = t.f.clients.forSetup().getItem(request -> request.tableName(t.f.table).key(java.util.Map.of(
                "PK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS("CLIENT#" + park.clientId()),
                "SK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS("BOOKREQUEST#kept-key-000001")))).item();
        assertThat(item.get("requestHash").s()).hasSize(64);
        assertThat(item.get("expiresAt").n()).isEqualTo(Long.toString(NOW.plus(java.time.Duration.ofDays(30)).getEpochSecond()));
    }

    @Test
    void aSeriesNamesTheRequestThatBookedItEvenWhenItsHeaderWasNeverWritten() {
        BookingResult result = bookSeries(ava, "series-key-0006", 1, "2026-11-30", pick(MONDAY, "06:00"));
        t.f.clients.forSetup().deleteItem(request -> request.tableName(t.f.table).key(java.util.Map.of(
                "PK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS("CLIENT#" + park.clientId()),
                "SK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS(
                        "RECURRENCE#" + dana.coachId() + "#" + result.series().get(0).recurrenceId()))));
        assertThat(booking.myBookings(park).series()).singleElement()
                .satisfies(series -> assertThat(series.requestKey()).isEqualTo("series-key-0006"));
    }
}
