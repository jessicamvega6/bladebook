package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.DynamoDbLocal;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LessonTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.EnumSet;
import java.util.List;
import java.util.UUID;

import static com.bladebook.core.service.ScheduleTestSupport.days;
import static com.bladebook.core.service.ScheduleTestSupport.mondayMornings;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The schedule-change consumer's work for Batch 2 (ADR-MASTER section 9): after a save, lesson times are
 * made, updated and removed to match, from today to the end of the booking window plus 12 months.
 */
class ScheduleChangeServiceTest {

    /** Monday, November 9, 2026, 6:00 AM in Chicago. */
    private static final Instant NOW = Instant.parse("2026-11-09T12:00:00Z");
    private static final LocalDate TODAY = LocalDate.of(2026, 11, 9);
    private static final LocalDate LAST = LocalDate.of(2028, 1, 31);

    private ScheduleService schedules;
    private ScheduleChangeService change;
    private ScheduleRepository repo;
    private AccessContext ctx;
    private DynamoDbLocal.Fixture f;

    @BeforeEach
    void setUp() {
        f = DynamoDbLocal.freshTable();
        CoachRepository coaches = new CoachRepository(f.clients, f.table);
        repo = new ScheduleRepository(f.clients, f.table);
        schedules = new ScheduleService(repo, coaches);
        change = new ScheduleChangeService(repo, coaches, Clock.fixed(NOW, ZoneOffset.UTC));
        ctx = new AccessContext(UUID.randomUUID().toString());
        ScheduleTestSupport.signUp(coaches, ctx);
    }

    private List<LessonTime> on(LocalDate date) {
        return repo.lessonTimes(ctx, date, date);
    }

    @org.junit.jupiter.api.AfterEach
    void noRacesLeft() {
        WriteRaces.clear();
    }

    private void deleteLesson(LocalDate date, int hour, int minute) {
        f.clients.forSetup().deleteItem(request -> request.tableName(f.table).key(java.util.Map.of(
                "PK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS(ctx.partitionKey()),
                "SK", software.amazon.awssdk.services.dynamodb.model.AttributeValue.fromS(
                        LessonTime.key(date, LocalTime.of(hour, minute))))));
    }

    // ---------------------------------------------------------------- the roller racing a schedule change

    @Test
    void theRollerNeverPutsBackATimeAWeeklyChangeJustRemoved() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);
        LocalDate date = TODAY.plusDays(14);
        deleteLesson(date, 7, 0);
        deleteLesson(date, 7, 30); // missing, so the roller plans to add them
        // Between the roller's read and its write, the coach cuts Mondays to one hour at 6:00 and the change runs.
        WriteRaces.beforeNextWrites(() -> {
            schedules.save(ctx, 1, List.of(days(1, EnumSet.of(DayOfWeek.MONDAY), 6, 7)));
            change.apply(ctx);
        });

        change.roll(ctx, TODAY.plusDays(1));

        assertThat(on(date)).extracting(LessonTime::startTime).containsExactly(LocalTime.of(6, 0));
    }

    @Test
    void theRollerNeverPutsBackATimeADatedChangeJustRemoved() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        LocalDate date = TODAY.plusDays(15); // a Tuesday: only the special schedule makes lessons on it
        com.bladebook.core.domain.TempSchedule camp = new com.bladebook.core.domain.TempSchedule(UUID.randomUUID().toString(),
                com.bladebook.core.domain.TempSchedule.Kind.SPECIAL, "Camp", date, date, List.of(days(1, java.util.Set.of(), 9, 11)),
                java.util.Map.of());
        repo.saveTemp(ctx, camp, null);
        change.apply(ctx);
        deleteLesson(date, 10, 0);
        com.bladebook.core.domain.TempSchedule shorter = new com.bladebook.core.domain.TempSchedule(camp.tempId(),
                com.bladebook.core.domain.TempSchedule.Kind.SPECIAL, "Camp", date, date, List.of(days(1, java.util.Set.of(), 9, 10)),
                java.util.Map.of());
        WriteRaces.beforeNextWrites(() -> {
            repo.saveTemp(ctx, shorter, camp);
            change.apply(ctx);
        });

        change.roll(ctx, TODAY.plusDays(1));

        assertThat(on(date)).extracting(LessonTime::startTime).allMatch(time -> time.isBefore(LocalTime.of(10, 0)));
    }

    @Test
    void theRollerStillAddsWhatIsMissingWhenNothingChanged() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);
        LocalDate date = TODAY.plusDays(14);
        LocalDate camp = TODAY.plusDays(15); // under a special schedule
        repo.saveTemp(ctx, new com.bladebook.core.domain.TempSchedule(UUID.randomUUID().toString(),
                com.bladebook.core.domain.TempSchedule.Kind.SPECIAL, "Camp", camp, camp, List.of(days(1, java.util.Set.of(), 9, 11)),
                java.util.Map.of()), null);
        change.apply(ctx);
        deleteLesson(date, 7, 0);
        deleteLesson(camp, 10, 0);

        assertThat(change.roll(ctx, TODAY.plusDays(1))).isEqualTo(2);
        assertThat(on(date)).hasSize(4);
        assertThat(on(camp)).hasSize(2);
    }

    @Test
    void theFirstSaveMakesLessonTimesFromNowToTheEndOfTheWindowPlusTwelveMonths() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));

        ScheduleChangeService.Result result = change.apply(ctx);

        // Today's 6:00 has started; 6:30, 7:00 and 7:30 are still ahead.
        assertThat(on(TODAY)).extracting(LessonTime::startTime)
                .containsExactly(LocalTime.of(6, 30), LocalTime.of(7, 0), LocalTime.of(7, 30));
        assertThat(on(LocalDate.of(2028, 1, 31))).hasSize(4);           // the last day kept is a Monday
        assertThat(repo.lessonTimes(ctx, LAST.plusDays(1), LAST.plusDays(40))).isEmpty();
        int mondays = repo.lessonTimes(ctx, TODAY, LAST).size();
        assertThat(result.added()).isEqualTo(mondays);
        assertThat(mondays).isEqualTo(3 + 64 * 4);                     // today, then 64 more Mondays
        LessonTime lesson = on(TODAY).get(0);
        assertThat(lesson.lessonStatus()).isEqualTo(LessonTime.Status.OPEN);
        assertThat(lesson.coachTz()).isEqualTo("America/Chicago");
        assertThat(lesson.currency()).isEqualTo("USD");
        assertThat(lesson.requiredNoticeHours()).isEqualTo(24);
        assertThat(lesson.scheduleVersion()).isEqualTo(1);
    }

    @Test
    void runningItTwiceHasOneEffect() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);

        ScheduleChangeService.Result again = change.apply(ctx);

        assertThat(again.added() + again.removed() + again.replaced() + again.skipped()).isZero();
    }

    @Test
    void aChangedScheduleAddsRemovesAndRepricesOpenTimes() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);

        // Mondays drop to $40 and end at 7:00; Wednesdays 3–5 PM are new.
        schedules.save(ctx, 1, List.of(
                new com.bladebook.core.domain.BlockTemplate(1, "Morning ice", LocalTime.of(6, 0), LocalTime.of(7, 0), 30, 4000, 1,
                        com.bladebook.core.domain.IceType.BFSC_FREESTYLE, EnumSet.of(DayOfWeek.MONDAY), java.util.Map.of()),
                days(2, EnumSet.of(DayOfWeek.WEDNESDAY), 15, 17)));
        ScheduleChangeService.Result result = change.apply(ctx);

        LocalDate nextMonday = TODAY.plusDays(7);
        assertThat(on(nextMonday)).extracting(LessonTime::startTime, LessonTime::priceMinor, LessonTime::scheduleVersion)
                .containsExactly(org.assertj.core.groups.Tuple.tuple(LocalTime.of(6, 0), 4000, 2L),
                        org.assertj.core.groups.Tuple.tuple(LocalTime.of(6, 30), 4000, 2L));
        assertThat(on(TODAY.plusDays(2))).extracting(LessonTime::startTime)
                .containsExactly(LocalTime.of(15, 0), LocalTime.of(16, 0));
        assertThat(result.removed()).isGreaterThan(0);
        assertThat(result.replaced()).isGreaterThan(0);
        assertThat(result.added()).isGreaterThan(0);
    }

    @Test
    void aPriceIncreaseWaitsOutTheNoticePeriod() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);

        schedules.save(ctx, 1, List.of(mondayMornings(6000)));
        change.apply(ctx);

        assertThat(on(TODAY)).extracting(LessonTime::priceMinor).containsOnly(5000);      // within 24 hours
        assertThat(on(TODAY.plusDays(7))).extracting(LessonTime::priceMinor).containsOnly(6000);
    }

    @Test
    void emptyingTheWeekRemovesEveryOpenTime() {
        schedules.save(ctx, 0, List.of(mondayMornings(5000)));
        change.apply(ctx);
        repo.saveDefault(ctx, new com.bladebook.core.domain.WeeklySchedule(java.util.Map.of(), 2));

        change.apply(ctx);

        assertThat(repo.lessonTimes(ctx, TODAY, LAST)).isEmpty();
    }

    @Test
    void aCoachWithNoScheduleGetsNoLessonTimes() {
        assertThat(change.apply(ctx).added()).isZero();
    }

    @Test
    void aCoachWhoHasntFinishedSignUpIsNotFound() {
        assertThatThrownBy(() -> change.apply(new AccessContext(UUID.randomUUID().toString())))
                .isInstanceOfSatisfying(DomainException.class,
                        error -> assertThat(error.reason()).isEqualTo(DomainException.Reason.NOT_FOUND));
    }
}
