package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.DynamoDbLocal;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.StudentRepository;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LessonTime;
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

/** The coach's month, week and day views read one range of dates (ADR-MASTER section 6, Calendars). */
class CalendarServiceTest {

    /** Monday, November 9, 2026, 6:10 AM in Chicago. */
    private static final Instant NOW = Instant.parse("2026-11-09T12:10:00Z");
    private static final LocalDate SUNDAY = LocalDate.of(2026, 11, 8);

    private CalendarService calendar;
    private ScheduleService schedules;
    private ScheduleChangeService change;
    private AccessContext ctx;
    private TempScheduleService temps;

    @BeforeEach
    void setUp() {
        DynamoDbLocal.Fixture fixture = DynamoDbLocal.freshTable();
        CoachRepository coaches = new CoachRepository(fixture.clients, fixture.table);
        ScheduleRepository repo = new ScheduleRepository(fixture.clients, fixture.table);
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        schedules = new ScheduleService(repo, coaches);
        change = new ScheduleChangeService(repo, coaches, clock);
        calendar = new CalendarService(repo, coaches, new StudentRepository(fixture.clients, fixture.table), clock);
        temps = new TempScheduleService(repo, coaches, change, clock);
        ctx = new AccessContext(UUID.randomUUID().toString());
        ScheduleTestSupport.signUp(coaches, ctx);
    }

    @Test
    void aWeekShowsEveryDayWithItsLessonTimesInTheCoachsTimeZone() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);

        CalendarService.CalendarView view = calendar.range(ctx, SUNDAY, SUNDAY.plusDays(6));

        assertThat(view.coachTimezone()).isEqualTo("America/Chicago");
        assertThat(view.today()).isEqualTo(LocalDate.of(2026, 11, 9));
        assertThat(view.now()).isEqualTo(LocalTime.of(6, 10));
        assertThat(view.hasSchedule()).isTrue();
        assertThat(view.days()).hasSize(7);
        assertThat(view.days().get(0).lessons()).isEmpty();
        assertThat(view.days().get(1).date()).isEqualTo(LocalDate.of(2026, 11, 9));
        assertThat(view.days().get(1).lessons()).extracting(lessonTime -> lessonTime.startTime().toString())
                .containsExactly("06:30", "07:00", "07:30");
        assertThat(view.days().get(1).override()).isFalse();
    }

    @Test
    void aCoachWithNoScheduleIsToldSo() {
        CalendarService.CalendarView view = calendar.range(ctx, SUNDAY, SUNDAY.plusDays(6));
        assertThat(view.hasSchedule()).isFalse();
        assertThat(view.days()).allSatisfy(day -> assertThat(day.lessons()).isEmpty());
    }

    @Test
    void aMonthGridOfSixWeeksIsAllowedButNotMore() {
        assertThat(calendar.range(ctx, SUNDAY, SUNDAY.plusDays(41)).days()).hasSize(42);
        assertThatThrownBy(() -> calendar.range(ctx, SUNDAY, SUNDAY.plusDays(42))).isInstanceOf(DomainException.class);
    }

    @Test
    void theEndCantComeBeforeTheStart() {
        assertThatThrownBy(() -> calendar.range(ctx, SUNDAY, SUNDAY.minusDays(1))).isInstanceOf(DomainException.class);
    }

    @Test
    void aBookedTimeNamesTheSkaterShortForTheWeekAndInFullWithTheFamilyForTheDay() {
        FamilyTestSupport support = new FamilyTestSupport();
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        ScheduleRepository repo = new ScheduleRepository(support.f.clients, support.f.table);
        AccessContext dana = support.coach("Dana", "7K2Q-M9XT");
        new ScheduleService(repo, support.coaches).save(dana, 0, List.of(mondayMornings(5000)));
        new ScheduleChangeService(repo, support.coaches, clock).apply(dana);
        ClientContext park = FamilyTestSupport.newFamily();
        support.registration.register(park, "sarah@example.com",
                FamilyTestSupport.guardian(List.of("7K2Q-M9XT"), FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));
        support.studentRepo.list(dana)
                .forEach(student -> support.links.approved(support.studentRepo.approve(dana, student.studentId())));
        String ava = support.familyService.view(park).skaters().get(0).studentId();
        new BookingService(new ClientLinks(support.f.clients, support.f.table),
                new BookingRepository(support.f.clients, support.f.table), support.families, clock)
                .book(park, BookingRequest.parse(dana.coachId(), ava, UUID.randomUUID().toString(),
                        List.of(new BookingRequest.PickInput("2026-11-16", "07:00"))));

        CalendarService.CalendarView view = new CalendarService(repo, support.coaches, support.studentRepo, clock)
                .range(dana, LocalDate.of(2026, 11, 15), LocalDate.of(2026, 11, 21));

        CalendarService.CalendarDay monday = view.days().get(1);
        assertThat(monday.booked()).singleElement().satisfies(booked -> {
            assertThat(booked.startTime()).isEqualTo(LocalTime.of(7, 0));
            assertThat(booked.shortName()).isEqualTo("Ava P.");
            assertThat(booked.fullName()).isEqualTo("Ava Park");
            assertThat(booked.familyName()).isEqualTo("Sarah Park");
        });
        assertThat(monday.lessons()).filteredOn(lesson -> lesson.startTime().equals(LocalTime.of(7, 0)))
                .singleElement().satisfies(lesson -> assertThat(lesson.lessonStatus()).isEqualTo(LessonTime.Status.BOOKED));
        assertThat(view.days().get(2).booked()).isEmpty();
    }

    @Test
    void timeOffShowsOnlyOnTheDaysItCovers() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);
        temps.save(ctx, new com.bladebook.core.domain.TempSchedule(null, com.bladebook.core.domain.TempSchedule.Kind.TIME_OFF, "Away",
                LocalDate.of(2026, 11, 11), LocalDate.of(2026, 11, 12), List.of(), java.util.Map.of()));

        CalendarService.CalendarView view = calendar.range(ctx, SUNDAY, SUNDAY.plusDays(6));

        assertThat(view.days()).extracting(day -> day.special() == null ? "-" : day.special().name())
                .containsExactly("-", "-", "-", "Away", "Away", "-", "-");
    }

    @Test
    void aCoachWhoHasntFinishedSettingUpIsToldSo() {
        assertThatThrownBy(() -> calendar.range(new AccessContext(UUID.randomUUID().toString()), SUNDAY, SUNDAY.plusDays(6)))
                .hasMessage("Finish setting up your account first.");
    }
}
