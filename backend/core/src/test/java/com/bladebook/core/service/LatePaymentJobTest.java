package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.FamilyPaymentRepository;
import com.bladebook.core.data.FinancialRepository;
import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.PaymentRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.FinancialSummary;
import com.bladebook.core.domain.LateFee;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.service.PaymentService.Row;
import com.bladebook.core.service.PaymentService.Seen;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static com.bladebook.core.service.ScheduleTestSupport.mondayMornings;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The late-payment fee from the setting to the figures (Batch 38; docs/specs/mvp/late-payment-fee.md). Dana's fee is $10
 * after 7 days. Ava's lesson is Monday, November 16, 2026, 6:00 to 6:30 AM in Chicago, at $50, so it's late from Monday the
 * 23rd at 6:30 AM and the run on Tuesday the 24th at 2:00 AM adds the fee.
 */
class LatePaymentJobTest {

    private static final Instant BOOKED_AT = Instant.parse("2026-11-10T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final LocalTime SIX = LocalTime.of(6, 0);
    private static final Instant AT_LESSON = Instant.parse("2026-11-16T12:05:00Z");
    private static final Instant RUN_BEFORE = Instant.parse("2026-11-23T08:00:00Z");
    private static final Instant RUN = Instant.parse("2026-11-24T08:00:00Z");
    private static final LateFee ADDED = new LateFee(1000, RUN, null);
    private static final String CODE = "7K2Q-M9XT";

    private final AtomicReference<Instant> now = new AtomicReference<>(BOOKED_AT);
    private FamilyTestSupport support;
    private LocalOutbox outbox;
    private NotifyRepository notify;
    private NotificationService notifications;
    private LatePaymentJob job;
    private ScheduledJobs jobs;
    private PaymentService payments;
    private FinancialService finances;
    private FamilyPaymentService family;
    private AttendanceService attendance;
    private CancellationService cancels;
    private BookingService booking;
    private AccessContext dana;
    private ClientContext park;
    private String ava;

    @BeforeEach
    void setUp() {
        support = new FamilyTestSupport();
        Clock clock = new Clock() {
            @Override public ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(ZoneId zone) { return this; }
            @Override public Instant instant() { return now.get(); }
        };
        String table = support.f.table;
        ScheduleRepository schedules = new ScheduleRepository(support.f.clients, table);
        ScheduleChangeService change = new ScheduleChangeService(schedules, support.coaches, clock);
        BookingRepository bookings = new BookingRepository(support.f.clients, table);
        CancellationRepository cancelRepo = new CancellationRepository(support.f.clients, table);
        ClientLinks links = new ClientLinks(support.f.clients, table);
        outbox = new LocalOutbox(clock);
        notify = new NotifyRepository(support.f.clients, table);
        notifications = new NotificationService(notify, outbox, new NotificationService.Links("https://app.b.test", "https://family.b.test"), clock);
        job = new LatePaymentJob(notify, new com.bladebook.core.data.BookingBlockRepository(support.f.clients, support.f.table),
                notifications, outbox);
        jobs = new ScheduledJobs(notify, notifications, change, outbox, 7);
        payments = new PaymentService(new PaymentRepository(support.f.clients, table), schedules, support.studentRepo, support.coaches, clock);
        finances = new FinancialService(payments, support.coaches, new FinancialRepository(support.f.clients, table), clock);
        family = new FamilyPaymentService(links, new FamilyPaymentRepository(support.f.clients, table), bookings, support.families, clock);
        attendance = new AttendanceService(new AttendanceRepository(support.f.clients, table), schedules, support.studentRepo,
                support.coaches, cancelRepo, clock);
        cancels = new CancellationService(links, bookings, cancelRepo, clock);
        booking = new BookingService(links, bookings, support.families, clock);

        dana = support.coach("Dana", CODE);
        settings(new LatePaymentSettings(1000, 7, BOOKED_AT, 7, BOOKED_AT));
        price(schedules, change, 5000);
        park = FamilyTestSupport.newFamily();
        support.registration.register(park, "sarah@example.com",
                FamilyTestSupport.guardian(List.of(CODE), FamilyTestSupport.skater("Ava Park", CODE)));
        support.studentRepo.list(dana).forEach(student -> support.links.approved(support.studentRepo.approve(dana, student.studentId())));
        ava = support.familyService.view(park).skaters().get(0).studentId();
        booking.book(park, BookingRequest.parse(dana.coachId(), ava, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(MONDAY.toString(), "06:00"))));
    }

    private void price(ScheduleRepository schedules, ScheduleChangeService change, int minor) {
        new ScheduleService(schedules, support.coaches).save(dana, 0, List.of(mondayMornings(minor)));
        change.apply(dana);
    }

    private void settings(LatePaymentSettings late) {
        CoachProfile coach = support.coaches.find(dana).orElseThrow();
        support.coaches.updatePayments(dana, coach.paymentInstructions(), coach.payments(), late);
    }

    private void checkIn(String outcome) {
        now.set(AT_LESSON);
        attendance.record(dana, MONDAY, SIX, ava, outcome, AT_LESSON.toString());
    }

    private LatePaymentJob.Result runAt(Instant at) {
        now.set(at);
        return job.run(at);
    }

    private Row row() {
        return payments.list(dana, MONDAY, MONDAY).rows().get(0);
    }

    private static Seen seen(Row row) {
        return new Seen(row.status(), row.paidAt(), row.paidVia(), LateFee.counted(row.fee()));
    }

    /** Checked in, and the fee added by the run, which blocks the family from booking too: the block is on. */
    private void late() {
        checkIn("CHECKED_IN");
        assertThat(runAt(RUN)).isEqualTo(new LatePaymentJob.Result(1, 1, 1, 0, 0));
    }

    // ------------------------------------------------------------------ when it's added

    @Test
    void theRunAddsTheFeeOnceTheDaysAreUpAndNeverAgain() {
        checkIn("CHECKED_IN");
        assertThat(runAt(RUN_BEFORE)).as("not until the 7 days are up").isEqualTo(new LatePaymentJob.Result(1, 0));
        assertThat(row().amountMinor()).isEqualTo(5000);

        assertThat(runAt(RUN).feesAdded()).isEqualTo(1);
        assertThat(row().amountMinor()).isEqualTo(6000);
        assertThat(row().fee()).isEqualTo(ADDED);
        assertThat(row().status()).isEqualTo(Payment.Status.UNPAID);

        assertThat(runAt(RUN)).as("the same night again").isEqualTo(new LatePaymentJob.Result(0, 0));
        assertThat(runAt(RUN.plusSeconds(7 * 86_400)).feesAdded()).isZero();
        assertThat(row().amountMinor()).isEqualTo(6000);
    }

    @Test
    void addingItTwiceAtOnceAddsItOnce() {
        checkIn("CHECKED_IN");
        assertThat(notify.addLateFee(dana.coachId(), "SEAT#2026-11-16#06:00#" + ava, 1000, RUN)).isTrue();
        assertThat(notify.addLateFee(dana.coachId(), "SEAT#2026-11-16#06:00#" + ava, 1500, RUN)).isFalse();
        assertThat(row().fee()).isEqualTo(ADDED);
        assertThat(notify.addLateFee(dana.coachId(), "SEAT#2026-11-16#06:00#nobody", 1000, RUN)).as("never makes an item").isFalse();
    }

    @Test
    void aNoShowGetsItToo() {
        checkIn("NO_SHOW");
        assertThat(runAt(RUN).feesAdded()).isEqualTo(1);
        assertThat(row().amountMinor()).isEqualTo(6000);
    }

    @Test
    void anOwedLateCancellationCountsFromTheLessonsEnd() {
        now.set(Instant.parse("2026-11-15T14:30:00Z")); // Sunday, inside the notice period
        cancels.cancel(park, dana.coachId(), ava, MONDAY, SIX);
        assertThat(runAt(RUN_BEFORE)).as("7 days after the cancellation, not after the lesson").isEqualTo(new LatePaymentJob.Result(1, 0));
        assertThat(runAt(RUN).feesAdded()).isEqualTo(1);

        Row owed = row();
        assertThat(owed.lateCancel()).isNotNull();
        assertThat(owed.amountMinor()).isEqualTo(6000);

        Row waived = payments.waiveLateFee(dana, owed.lateCancel().key(), seen(owed));
        assertThat(waived.amountMinor()).isEqualTo(5000);
        Row paid = payments.markLatePaid(dana, owed.lateCancel().key(), "VENMO", null, seen(waived));
        assertThat(paid.amountMinor()).isEqualTo(5000);
    }

    @Test
    void aLessonPaidInTimeWithNoAttendanceOrWithTheFeeOffGetsNone() {
        assertThat(runAt(RUN)).as("no attendance recorded").isEqualTo(new LatePaymentJob.Result(0, 0));
        settings(LatePaymentSettings.OFF);
        now.set(AT_LESSON.plusSeconds(86_400));
        attendance.correct(dana, MONDAY, SIX, ava, "CHECKED_IN");
        assertThat(runAt(RUN)).as("switched off").isEqualTo(new LatePaymentJob.Result(1, 0));
        payments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        settings(new LatePaymentSettings(1000, 7, BOOKED_AT, null, null));
        assertThat(runAt(RUN)).as("paid").isEqualTo(new LatePaymentJob.Result(0, 0));
        assertThat(row().amountMinor()).isEqualTo(5000);
    }

    @Test
    void aLessonThatEndedBeforeTheFeeWasSwitchedOnNeverGetsIt() {
        checkIn("CHECKED_IN");
        settings(new LatePaymentSettings(1000, 7, AT_LESSON.plusSeconds(3600), null, null));
        assertThat(runAt(RUN.plusSeconds(60L * 86_400)).feesAdded()).isZero();
    }

    @Test
    void theFeeKeepsItsAmountWhenTheSettingChangesOrGoesOff() {
        late();
        settings(new LatePaymentSettings(1500, 14, BOOKED_AT, null, null));
        assertThat(runAt(RUN.plusSeconds(30L * 86_400)).feesAdded()).isZero();
        settings(LatePaymentSettings.OFF);
        assertThat(row().amountMinor()).isEqualTo(6000);
    }

    @Test
    void attendanceRecordedLateAddsItAtOnce() {
        now.set(RUN.plusSeconds(86_400));
        attendance.correct(dana, MONDAY, SIX, ava, "NO_SHOW");
        assertThat(row().fee()).isEqualTo(new LateFee(1000, now.get(), null));
        assertThat(row().amountMinor()).isEqualTo(6000);
    }

    @Test
    void aCheckInTheRinksidePageSendsLateAddsItAtOnce() {
        now.set(RUN);
        attendance.record(dana, MONDAY, SIX, ava, "CHECKED_IN", AT_LESSON.toString()); // tapped then, sent now
        assertThat(row().amountMinor()).isEqualTo(6000);
        assertThat(attendance.today(dana).lessons()).isEmpty();
    }

    @Test
    void attendanceRecordedBeforeTheDaysAreUpOrOnAPaidLessonAddsNone() {
        now.set(Instant.parse("2026-11-23T12:29:59Z")); // one second before
        attendance.correct(dana, MONDAY, SIX, ava, "CHECKED_IN");
        assertThat(row().fee()).isNull();
        now.set(RUN);
        attendance.correct(dana, MONDAY, SIX, ava, "NO_SHOW"); // a correction: the run adds it, not this
        assertThat(row().fee()).isNull();
    }

    @Test
    void attendanceRecordedLateOnALessonAlreadyPaidIsRecordedWithoutTheFee() {
        now.set(AT_LESSON);
        payments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        now.set(RUN);
        attendance.correct(dana, MONDAY, SIX, ava, "CHECKED_IN");
        assertThat(row().fee()).isNull();
        assertThat(row().attendance().name()).isEqualTo("CHECKED_IN");
    }

    // ------------------------------------------------------------------ paying and waiving

    @Test
    void markingPaidSettlesBothAndUndoBringsBothBack() {
        late();
        Row paid = payments.markPaid(dana, MONDAY, SIX, ava, "VENMO", null, seen(row()));
        assertThat(paid.amountMinor()).isEqualTo(6000);
        assertThat(paid.status()).isEqualTo(Payment.Status.PAID);
        Row undone = payments.undo(dana, MONDAY, SIX, ava, seen(paid));
        assertThat(undone.amountMinor()).isEqualTo(6000);
        assertThat(undone.fee()).isEqualTo(ADDED);
        assertThat(runAt(RUN).feesAdded()).as("back on the unpaid list, never a second fee").isZero();
    }

    @Test
    void aPageThatShowedNoFeeCantSettleTheLesson() {
        checkIn("CHECKED_IN");
        Seen before = seen(row());
        runAt(RUN);
        assertThatThrownBy(() -> payments.markPaid(dana, MONDAY, SIX, ava, "VENMO", null, before))
                .isInstanceOf(DomainException.class).hasMessage(PaymentService.CHANGED);
        assertThatThrownBy(() -> payments.waive(dana, MONDAY, SIX, ava, before)).hasMessage(PaymentService.CHANGED);
        assertThat(row().status()).isEqualTo(Payment.Status.UNPAID);
    }

    @Test
    void aFeeAddedBetweenTheReadAndTheWriteStopsTheWrite() {
        late();
        PaymentRepository repo = new PaymentRepository(support.f.clients, support.f.table);
        String key = "SEAT#2026-11-16#06:00#" + ava;
        assertThat(repo.markPaid(dana, key, Payment.Status.UNPAID, null, null, null, null, RUN, null)).isFalse();
        assertThat(repo.waive(dana, key, RUN, null)).isFalse();
        assertThat(repo.waiveFee(dana, key, new LateFee(999, RUN, null), RUN)).isFalse();
        assertThat(repo.markPaid(dana, key, Payment.Status.UNPAID, null, null, null, null, RUN, ADDED)).isTrue();
    }

    @Test
    void waivingTheFeeAloneLeavesTheLessonAtItsPriceForGood() {
        late();
        Row waived = payments.waiveFee(dana, MONDAY, SIX, ava, seen(row()));
        assertThat(waived.amountMinor()).isEqualTo(5000);
        assertThat(waived.status()).isEqualTo(Payment.Status.UNPAID);
        assertThat(waived.fee().waived()).isTrue();
        assertThat(runAt(RUN.plusSeconds(86_400)).feesAdded()).isZero();
        assertThatThrownBy(() -> payments.waiveFee(dana, MONDAY, SIX, ava, seen(row()))).hasMessage(PaymentService.NO_FEE);
        assertThat(payments.markPaid(dana, MONDAY, SIX, ava, "VENMO", null, seen(row())).amountMinor()).isEqualTo(5000);
        assertThatThrownBy(() -> payments.waiveFee(dana, MONDAY, SIX, ava, seen(row()))).isInstanceOf(DomainException.class);
    }

    @Test
    void waivingTheLessonWaivesBoth() {
        late();
        assertThat(payments.waive(dana, MONDAY, SIX, ava, seen(row())).status()).isEqualTo(Payment.Status.WAIVED);
        assertThat(payments.list(dana, MONDAY, MONDAY).totals().unpaid()).isEmpty();
    }

    @Test
    void todaysUnpaidFigureCountsTheFee() {
        late();
        TodayService today = new TodayService(new PaymentRepository(support.f.clients, support.f.table),
                new ScheduleRepository(support.f.clients, support.f.table), support.studentRepo, support.coaches,
                Clock.fixed(RUN, ZoneOffset.UTC));
        assertThat(today.today(dana).unpaid().amounts()).containsExactly(Map.entry("USD", 6000L));
    }

    // ------------------------------------------------------------------ the family

    @Test
    void theFamilySeesTheFeeAndItsReportCoversIt() {
        checkIn("CHECKED_IN");
        FamilyPaymentService.Row before = family.view(park, false).get(0).toPay().get(0);
        assertThat(before.lateFeeMinor()).isZero();
        runAt(RUN);
        FamilyPaymentService.Row owed = family.view(park, false).get(0).toPay().get(0);
        assertThat(owed.amountMinor()).isEqualTo(6000);
        assertThat(owed.lateFeeMinor()).isEqualTo(1000);

        List<FamilyPaymentService.LessonRef> lesson = List.of(new FamilyPaymentService.LessonRef(ava, owed.key()));
        assertThatThrownBy(() -> family.report(park, dana.coachId(), lesson, "VENMO", 5000L)).as("the page still showed $50")
                .hasMessage(FamilyPaymentService.CHANGED);
        assertThat(row().report()).isNull();
        assertThat(family.report(park, dana.coachId(), lesson, "VENMO", 6000L).totalMinor()).isEqualTo(6000);
    }

    @Test
    void aFamilysReportDoesntStopTheFee() {
        checkIn("CHECKED_IN");
        String key = family.view(park, false).get(0).toPay().get(0).key();
        family.report(park, dana.coachId(), List.of(new FamilyPaymentService.LessonRef(ava, key)), "VENMO");
        assertThat(runAt(RUN).feesAdded()).isEqualTo(1);
        assertThat(row().amountMinor()).isEqualTo(6000);
        assertThat(row().report()).isNotNull();
    }

    @Test
    void theBookingPageCarriesTheCoachsTerms() {
        assertThat(booking.page(park, dana.coachId(), ava).late()).isEqualTo(new BookingRepository.LateTerms(1000, "USD", 7, 7));
        settings(LatePaymentSettings.OFF);
        assertThat(booking.page(park, dana.coachId(), ava).late()).isEqualTo(new BookingRepository.LateTerms(null, "USD", null, null));
    }

    // ------------------------------------------------------------------ emails

    private Email reminder() {
        assertThat(notifications.paymentReminder(dana.coachId(), "SEAT#2026-11-16#06:00#" + ava)).isTrue();
        return outbox.list().get(0).email();
    }

    @Test
    void thePaymentReminderWarnsOfTheDate() {
        checkIn("CHECKED_IN");
        assertThat(reminder().data()).containsEntry("amount", "$50").containsEntry("feeSplit", "").containsEntry("lateWarning", true)
                .containsEntry("feeOn", true).containsEntry("blockOn", true).containsEntry("lateFee", "$10")
                .containsEntry("lateDate", "Mon, Nov 23");
    }

    @Test
    void withOnlyTheBlockOnItWarnsOfThePause() {
        settings(new LatePaymentSettings(null, null, null, 1, BOOKED_AT));
        checkIn("CHECKED_IN");
        assertThat(reminder().data()).containsEntry("lateWarning", true).containsEntry("feeOn", false).containsEntry("blockOn", true)
                .containsEntry("lateDate", "Tue, Nov 17");
    }

    @Test
    void withBothOffItWarnsOfNothing() {
        settings(LatePaymentSettings.OFF);
        checkIn("CHECKED_IN");
        assertThat(reminder().data()).containsEntry("lateWarning", false).containsEntry("lateDate", "").containsEntry("lateFee", "");
    }

    @Test
    void aReminderForAttendanceRecordedLateShowsTheFeeAndNoWarning() {
        now.set(RUN);
        attendance.correct(dana, MONDAY, SIX, ava, "CHECKED_IN");
        assertThat(reminder().data()).containsEntry("amount", "$60.00")
                .containsEntry("feeSplit", "$60.00 ($50.00 + $10.00 late-payment fee)").containsEntry("lateWarning", false).containsEntry("lateDate", "");
    }

    @Test
    @SuppressWarnings("unchecked")
    void theWeeklyEmailSplitsTheFeeOutAndTheRunItselfSendsNothing() {
        late();
        assertThat(outbox.list()).isEmpty();
        assertThat(jobs.unpaid(LocalDate.of(2026, 11, 30)).lessons()).isEqualTo(1);
        List<Map<String, Object>> lessons = (List<Map<String, Object>>) outbox.list().get(0).email().data().get("lessons");
        assertThat(lessons.get(0)).containsEntry("amount", "$60.00").containsEntry("feeSplit", "$60.00 ($50.00 + $10.00 late-payment fee)");
    }

    // ------------------------------------------------------------------ the financial page

    @Test
    void aPaidFeeCountsInGrossAndInItsOwnColumn() {
        late();
        payments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        FinancialSummary.Month november = finances.year(dana, 2026).summary().months().get(10);
        assertThat(november.gross()).containsExactly(Map.entry("USD", 6000L));
        assertThat(november.feeGross()).containsExactly(Map.entry("USD", 1000L));
        assertThat(finances.download(dana, 2026).csv()).contains("November 2026 (to Nov 24),1,60.00,0.00,0.00,0.00,10.00\r\n");
    }

    @Test
    void aFeeWaivedAloneCountsNowhere() {
        late();
        payments.waiveFee(dana, MONDAY, SIX, ava, seen(row()));
        payments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        FinancialSummary.Summary year = finances.year(dana, 2026).summary();
        assertThat(year.gross()).containsExactly(Map.entry("USD", 5000L));
        assertThat(year.feeGross()).isEmpty();
    }

    @Test
    void aClosedYearKeepsItsFeesAndAnUndoTakesTheWholeAmountOff() {
        late();
        payments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        now.set(Instant.parse("2027-01-10T15:00:00Z"));
        payments.undo(dana, MONDAY, SIX, ava);
        assertThat(finances.year(dana, 2026).summary().feeGross()).as("saved, and unchanged").containsExactly(Map.entry("USD", 1000L));
        assertThat(finances.year(dana, 2027).summary().undoneGross()).containsExactly(Map.entry("USD", 6000L));
    }
}
