package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.PaymentRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.ShareRepository;
import com.bladebook.core.domain.BlockTemplate;
import com.bladebook.core.domain.BookingOutcome;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.IceType;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.service.PaymentService.Row;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The booking block's server side (Batch 39; docs/specs/mvp/prevent-booking.md). Dana's block is on at 1 day and her
 * late-payment fee is off. Mia's lesson is Monday, November 16, 2026, 6:00 to 6:30 AM in Chicago, so the run on Wednesday
 * the 18th at 2:00 AM blocks the family. Numbers in the test names' comments are the spec's scenarios.
 */
class BookingBlockServiceTest {

    private static final Instant BOOKED_AT = Instant.parse("2026-11-10T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final LocalDate NEXT_MONDAY = MONDAY.plusWeeks(1);
    private static final LocalDate THIRD_MONDAY = MONDAY.plusWeeks(2);
    private static final LocalTime SIX = LocalTime.of(6, 0);
    private static final LocalTime HALF_PAST = LocalTime.of(6, 30);
    private static final Instant AT_LESSON = Instant.parse("2026-11-16T12:05:00Z");
    private static final Instant RUN_BEFORE = Instant.parse("2026-11-17T08:00:00Z");
    private static final Instant RUN = Instant.parse("2026-11-18T08:00:00Z");
    private static final Instant AFTER_RUN = Instant.parse("2026-11-18T15:00:00Z");
    private static final Instant NEXT_RUN = Instant.parse("2026-11-19T08:00:00Z");
    private static final String CODE = "7K2Q-M9XT";
    private static final String SAM_CODE = "8K2Q-M9XT";
    private static final String PAUSED = "Booking with Dana is paused until your balance is paid. "
            + "Already paid? You can book again once Dana confirms it.";

    private final AtomicReference<Instant> now = new AtomicReference<>(BOOKED_AT);
    private FamilyTestSupport support;
    private ScheduleRepository schedules;
    private ScheduleChangeService change;
    private CancellationRepository cancelRepo;
    private ShareRepository shares;
    private LocalOutbox outbox;
    private NotificationService notifications;
    private LatePaymentJob job;
    private PaymentService payments;
    private AttendanceService attendance;
    private CancellationService cancels;
    private BookingService booking;
    private ShareService sharing;
    private BookingBlockRepository blockRepo;
    private BookingBlockService blocks;
    private AccessContext dana;
    private ClientContext rossi;
    private ClientContext tran;
    private String mia;
    private String ava;
    private String leo;

    @BeforeEach
    void setUp() {
        support = new FamilyTestSupport();
        Clock clock = new Clock() {
            @Override public ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(ZoneId zone) { return this; }
            @Override public Instant instant() { return now.get(); }
        };
        String table = support.f.table;
        schedules = new ScheduleRepository(support.f.clients, table);
        change = new ScheduleChangeService(schedules, support.coaches, clock);
        BookingRepository bookings = new BookingRepository(support.f.clients, table);
        cancelRepo = new CancellationRepository(support.f.clients, table);
        shares = new ShareRepository(support.f.clients, table);
        SeatEvents events = new InviteSyncService(shares);
        ClientLinks links = new ClientLinks(support.f.clients, table);
        outbox = new LocalOutbox(clock);
        NotifyRepository notify = new NotifyRepository(support.f.clients, table);
        notifications = new NotificationService(notify, outbox, new NotificationService.Links("https://app.b.test", "https://family.b.test"), clock);
        blockRepo = new BookingBlockRepository(support.f.clients, table);
        job = new LatePaymentJob(notify, blockRepo, notifications, outbox);
        payments = new PaymentService(new PaymentRepository(support.f.clients, table), schedules, support.studentRepo, support.coaches, clock);
        attendance = new AttendanceService(new AttendanceRepository(support.f.clients, table), schedules, support.studentRepo,
                support.coaches, cancelRepo, clock);
        cancels = new CancellationService(links, bookings, cancelRepo, clock, events);
        booking = new BookingService(links, bookings, support.families, shares, clock, events);
        sharing = new ShareService(links, bookings, support.families, shares, cancelRepo, clock, events);
        blocks = new BookingBlockService(blockRepo, schedules, cancelRepo, support.coaches, clock, events);

        dana = coach("Dana", CODE);
        block(1);
        rossi = family("Mia Rossi", "Ava Rossi");
        tran = family("Leo Tran");
        mia = student(rossi, "Mia Rossi");
        ava = student(rossi, "Ava Rossi");
        leo = student(tran, "Leo Tran");
        book(rossi, mia, MONDAY, SIX);
    }

    // ------------------------------------------------------------------ helpers

    private AccessContext coach(String first, String code) {
        AccessContext ctx = support.coach(first, code);
        new ScheduleService(schedules, support.coaches).save(ctx, 0, List.of(new BlockTemplate(1, "Morning ice", SIX, LocalTime.of(8, 0),
                30, 5000, 2, IceType.BFSC_FREESTYLE, EnumSet.of(DayOfWeek.MONDAY), Map.of())));
        change.apply(ctx);
        return ctx;
    }

    private ClientContext family(String... skaters) {
        ClientContext ctx = FamilyTestSupport.newFamily();
        support.registration.register(ctx, UUID.randomUUID() + "@example.com", FamilyTestSupport.guardian(List.of(CODE),
                java.util.Arrays.stream(skaters).map(name -> FamilyTestSupport.skater(name, CODE)).toArray(com.bladebook.core.domain.RegistrationRequest.SkaterRequest[]::new)));
        support.familySync.issueShareCodes(ctx.clientId());
        support.studentRepo.list(dana).forEach(student -> support.links.approved(support.studentRepo.approve(dana, student.studentId())));
        return ctx;
    }

    private String student(ClientContext family, String name) {
        return support.familyService.view(family).skaters().stream().filter(skater -> skater.name().equals(name)).findFirst().orElseThrow().studentId();
    }

    private String shareCode(ClientContext family, String name) {
        return support.families.account(family).orElseThrow().skaters().stream().filter(skater -> skater.name().equals(name))
                .findFirst().orElseThrow().shareCode();
    }

    /** The block on at {@code days}, or off with null; the late-payment fee off. */
    private void block(Integer days) {
        CoachProfile coach = support.coaches.find(dana).orElseThrow();
        support.coaches.updatePayments(dana, coach.paymentInstructions(), coach.payments(),
                new LatePaymentSettings(null, null, null, days, days == null ? null : BOOKED_AT));
    }

    private BookingRequest request(String studentId, LocalDate date, LocalTime start) {
        return BookingRequest.parse(dana.coachId(), studentId, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(date.toString(), start.toString())));
    }

    private void book(ClientContext family, String studentId, LocalDate date, LocalTime start) {
        assertThat(booking.book(family, request(studentId, date, start)).picks().get(0).outcome()).isEqualTo(BookingOutcome.BOOKED);
    }

    private void share(ClientContext host, String studentId, LocalDate date, LocalTime start, String code) {
        assertThat(booking.book(host, request(studentId, date, start), code).shared()).isNotNull();
    }

    private void acceptOnlyInvitation(ClientContext family) {
        sharing.accept(family, sharing.invitations(family).get(0).inviteId());
    }

    private void checkIn(String studentId, LocalTime start) {
        now.set(AT_LESSON.plusSeconds(start.equals(SIX) ? 0 : 1800));
        attendance.record(dana, MONDAY, start, studentId, "CHECKED_IN", now.get().toString());
    }

    private LatePaymentJob.Result runAt(Instant at) {
        now.set(at);
        return job.run(at);
    }

    /** Mia's lesson attended and unpaid, the run done, and the time now a few hours after it. */
    private void blocked() {
        checkIn(mia, SIX);
        assertThat(runAt(RUN).blocksStarted()).isEqualTo(1);
        now.set(AFTER_RUN);
    }

    private boolean isBlocked(ClientContext family) {
        return blockRepo.of(dana).family(family.clientId()).orElseThrow().blocked();
    }

    private Row pay(String studentId, LocalTime start) {
        return payments.markPaid(dana, MONDAY, start, studentId, null, (String) null);
    }

    private void assertPaused(Runnable booking) {
        assertThatThrownBy(booking::run).isInstanceOfSatisfying(DomainException.class, refused -> {
            assertThat(refused.getMessage()).isEqualTo(PAUSED);
            assertThat(refused.reason()).isEqualTo(DomainException.Reason.BOOKING_PAUSED);
        });
    }

    private List<CancellationLine> lines() {
        return cancelRepo.lines(dana);
    }

    private LessonTime lesson(LocalDate date, LocalTime start) {
        return schedules.lessonTimes(dana, date, date).stream().filter(time -> time.startTime().equals(start)).findFirst().orElseThrow();
    }

    // ------------------------------------------------------------------ starting (spec section 2)

    @Test
    void theRunBlocksTheWholeFamilyOnceTheDayIsUp() { // 2.1, 2.8
        checkIn(mia, SIX);
        assertThat(runAt(RUN_BEFORE).blocksStarted()).isZero();
        assertThat(isBlocked(rossi)).isFalse();

        assertThat(runAt(RUN).blocksStarted()).isEqualTo(1);
        assertThat(blockRepo.of(dana).family(rossi.clientId()).orElseThrow().members()).hasSize(2)
                .allSatisfy(member -> assertThat(member.blockedAt()).isEqualTo(RUN));
        assertThat(isBlocked(tran)).isFalse();
        assertThat(outbox.list()).isEmpty();
        assertThat(runAt(RUN)).as("the same night again").isEqualTo(new LatePaymentJob.Result(1, 0, 0, 0, 0));
    }

    @Test
    void aPaidLessonOrOneWithNoAttendanceDoesntBlock() { // 2.2, 2.5
        assertThat(runAt(RUN).blocksStarted()).as("no attendance recorded").isZero();
        checkIn(mia, SIX);
        pay(mia, SIX);
        assertThat(runAt(RUN).blocksStarted()).isZero();
    }

    @Test
    void anUnpaidNoShowBlocks() { // 2.3
        now.set(AT_LESSON);
        attendance.record(dana, MONDAY, SIX, mia, "NO_SHOW", AT_LESSON.toString());
        assertThat(runAt(RUN).blocksStarted()).isEqualTo(1);
    }

    @Test
    void anOwedLateCancellationBlocksFromTheLessonsEnd() { // 2.4
        now.set(Instant.parse("2026-11-15T14:30:00Z"));
        cancels.cancel(rossi, dana.coachId(), mia, MONDAY, SIX);
        assertThat(runAt(RUN_BEFORE).blocksStarted()).isZero();
        assertThat(runAt(RUN).blocksStarted()).isEqualTo(1);
    }

    @Test
    void attendanceRecordedLateBlocksAtOnce() { // 2.6
        runAt(RUN);
        now.set(AFTER_RUN);
        attendance.correct(dana, MONDAY, SIX, mia, "CHECKED_IN");
        assertThat(isBlocked(rossi)).isTrue();
        assertPaused(() -> booking.book(rossi, request(ava, NEXT_MONDAY, SIX)));
    }

    @Test
    void attendanceRecordedLateOnAPaidLessonDoesntBlock() {
        now.set(AT_LESSON);
        pay(mia, SIX);
        now.set(AFTER_RUN);
        attendance.correct(dana, MONDAY, SIX, mia, "CHECKED_IN");
        assertThat(isBlocked(rossi)).isFalse();
    }

    @Test
    void withTheBlockOffNobodyIsBlocked() { // 2.9
        checkIn(mia, SIX);
        block(null);
        assertThat(runAt(RUN).blocksStarted()).isZero();
    }

    @Test
    void aSkaterApprovedWhileTheFamilyIsBlockedIsBlockedToo() { // 2.11
        book(rossi, mia, NEXT_MONDAY, SIX);
        blocked();
        blocks.keep(dana, mia);
        support.registration.addSkater(rossi, new RegistrationService.AddSkater("Leah Rossi", "USFS", "1234567", List.of(dana.coachId()), false));
        String leah = student(rossi, "Leah Rossi");
        support.links.approved(support.studentRepo.approve(dana, leah));
        assertPaused(() -> booking.book(rossi, request(leah, NEXT_MONDAY, HALF_PAST)));
        assertThat(blocks.waiting(dana)).as("not asked again").isEmpty();
    }

    // ------------------------------------------------------------------ enforcing (sections 3 and 6)

    @Test
    void aBlockedFamilyCantBookAnySkaterWithThatCoach() { // 2.10, 3.1
        AccessContext sam = coach("Sam", SAM_CODE);
        blocked();
        assertPaused(() -> booking.book(rossi, request(ava, NEXT_MONDAY, SIX)));
        assertThat(lesson(NEXT_MONDAY, SIX).lessonStatus()).isEqualTo(LessonTime.Status.OPEN);
        assertThat(new BookingBlockRepository(support.f.clients, support.f.table).of(sam).family(rossi.clientId())).isEmpty();
        book(tran, leo, NEXT_MONDAY, SIX);
    }

    @Test
    void aWeeklySeriesIsRefusedWhole() { // 3.6
        blocked();
        assertPaused(() -> booking.book(rossi, BookingRequest.parse(dana.coachId(), ava, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(NEXT_MONDAY.toString(), "06:00")), true, 1, NEXT_MONDAY.plusWeeks(4).toString())));
        assertThat(schedules.seats(dana, NEXT_MONDAY, NEXT_MONDAY.plusWeeks(4))).isEmpty();
    }

    @Test
    void theBookingTransactionItselfRefusesABlockThatStartsMidBooking() { // 3.5, section 7
        checkIn(mia, SIX);
        ClientLinks links = new ClientLinks(support.f.clients, support.f.table);
        BookingRepository bookings = new BookingRepository(support.f.clients, support.f.table);
        var skater = links.requireActive(rossi, dana.coachId(), ava);
        var time = bookings.times(rossi, skater.coach(), NEXT_MONDAY, NEXT_MONDAY).get(0);
        runAt(RUN);
        assertThat(bookings.book(rossi, skater, time, UUID.randomUUID().toString(), now.get())).isEqualTo(BookingOutcome.PAUSED);
        assertThat(schedules.seats(dana, NEXT_MONDAY, NEXT_MONDAY)).isEmpty();
    }

    @Test
    void theBookingPageShowsThePauseOnceTheLinkIsMirrored() {
        blocked();
        mirror(rossi, mia, ava);
        assertThat(booking.page(rossi, dana.coachId(), ava).paused()).isTrue();
        assertThat(booking.page(tran, dana.coachId(), leo).paused()).isFalse();
        pay(mia, SIX);
        mirror(rossi, mia, ava);
        assertThat(booking.page(rossi, dana.coachId(), ava).paused()).isFalse();
    }

    private void mirror(ClientContext family, String... studentIds) {
        for (String studentId : studentIds) {
            support.links.blockChanged(dana.coachId(), studentId);
        }
    }

    @Test
    void invitingABlockedSkaterIsRefusedGivingNothingAway() { // 6.1, 6.2
        blocked();
        String code = shareCode(rossi, "Mia Rossi");
        ShareService.ShareCheck check = sharing.check(tran, dana.coachId(), code);
        assertThat(check.onCoachRoster()).isTrue();
        assertThat(check.bookable()).isFalse();
        assertThatThrownBy(() -> booking.book(tran, request(leo, NEXT_MONDAY, SIX), code))
                .hasMessage("Problem with booking for Mia R. Please have them reach out to Coach Dana.");
        assertThat(schedules.seats(dana, NEXT_MONDAY, NEXT_MONDAY)).isEmpty();
    }

    @Test
    void aBlockedFamilyCantAcceptAnEarlierInvitationButCanDecline() { // 6.3
        share(tran, leo, NEXT_MONDAY, SIX, shareCode(rossi, "Mia Rossi"));
        blocked();
        String inviteId = sharing.invitations(rossi).get(0).inviteId();
        assertPaused(() -> sharing.accept(rossi, inviteId));
        assertThat(sharing.invitations(rossi)).hasSize(1);
        assertThat(sharing.decline(rossi, inviteId).done()).containsExactly(NEXT_MONDAY);
    }

    // ------------------------------------------------------------------ keep or cancel (section 4)

    @Test
    void theCoachIsAskedAndKeepLeavesTheLessons() { // 4.2, 4.3
        book(rossi, mia, NEXT_MONDAY, SIX);
        book(rossi, ava, THIRD_MONDAY, SIX);
        blocked();
        assertThat(blocks.waiting(dana)).singleElement().satisfies(asked -> {
            assertThat(asked.skaters()).containsExactly(new BookingBlockService.SkaterLessons("Ava R.", 1),
                    new BookingBlockService.SkaterLessons("Mia R.", 1));
            assertThat(asked.sharedLessons()).isZero();
        });
        blocks.keep(dana, mia);
        assertThat(blocks.waiting(dana)).isEmpty();
        assertThat(isBlocked(rossi)).isTrue();
        assertThat(schedules.seats(dana, NEXT_MONDAY, THIRD_MONDAY)).hasSize(2);
        assertThatThrownBy(() -> blocks.cancel(dana, mia)).isInstanceOf(DomainException.class);
    }

    @Test
    void withNoUpcomingLessonsTheCoachIsntAsked() { // 4.1a
        blocked();
        assertThat(isBlocked(rossi)).isTrue();
        assertThat(blocks.waiting(dana)).isEmpty();
    }

    @Test
    void cancelEndsEveryUpcomingLessonUncharged() { // 4.5
        booking.book(rossi, BookingRequest.parse(dana.coachId(), mia, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(NEXT_MONDAY.toString(), "06:00")), true, 1, NEXT_MONDAY.plusWeeks(2).toString()));
        book(tran, leo, NEXT_MONDAY, HALF_PAST);
        blocked();
        assertThat(blocks.cancel(dana, ava)).isEqualTo(3);

        assertThat(schedules.seats(dana, NEXT_MONDAY, NEXT_MONDAY.plusWeeks(3))).extracting(Seat::studentId).containsExactly(leo);
        assertThat(lesson(NEXT_MONDAY, SIX).lessonStatus()).isEqualTo(LessonTime.Status.OPEN);
        assertThat(lines()).hasSize(3).allSatisfy(line -> {
            assertThat(line.cancelledBy()).isEqualTo(ChangeBatch.By.UNPAID_BALANCE);
            assertThat(line.charge()).isNull();
        });
        assertThat(cancelRepo.batches(dana)).singleElement().satisfies(batch -> {
            assertThat(batch.batchSource()).isEqualTo(ChangeBatch.Source.UNPAID_BALANCE);
            assertThat(batch.executionStatus()).isEqualTo(ChangeBatch.Execution.EXECUTED);
            assertThat(batch.lessonCount()).isEqualTo(3);
        });
        assertThat(booking.myBookings(rossi).series()).isEmpty();
        assertThat(blocks.waiting(dana)).isEmpty();
        assertThat(isBlocked(rossi)).isTrue();
    }

    @Test
    void cancelLeavesTheOtherFamilysPlaceAndAsksThemInTime() { // 4.5a
        share(rossi, mia, NEXT_MONDAY, SIX, shareCode(tran, "Leo Tran"));
        acceptOnlyInvitation(tran);
        blocked();
        assertThat(blocks.waiting(dana).get(0).sharedLessons()).isEqualTo(1);
        blocks.cancel(dana, mia);

        assertThat(schedules.seats(dana, NEXT_MONDAY, NEXT_MONDAY)).extracting(Seat::studentId).containsExactly(leo);
        LessonTime left = lesson(NEXT_MONDAY, SIX);
        assertThat(left.lessonStatus()).isEqualTo(LessonTime.Status.BOOKED);
        assertThat(left.shareCount()).as("private at the full price").isEqualTo(1);
        notifications.changeBatch(dana.coachId(), cancelRepo.batches(dana).get(0).key());
        assertThat(outbox.list()).extracting(sent -> sent.email().template())
                .containsExactlyInAnyOrder("coach-booking-paused", "lessons-cancelled-unpaid", "share-other-cant-make-it");
    }

    @Test
    void insideTheNoticePeriodTheOtherSkaterKeepsTheirShareAndNobodyIsCharged() { // d45
        share(rossi, mia, NEXT_MONDAY, SIX, shareCode(tran, "Leo Tran"));
        acceptOnlyInvitation(tran);
        blocked();
        now.set(Instant.parse("2026-11-22T20:00:00Z"));
        blocks.cancel(dana, mia);
        assertThat(lesson(NEXT_MONDAY, SIX).shareCount()).as("the shares stand").isEqualTo(2);
        assertThat(lines()).singleElement().satisfies(line -> {
            assertThat(line.charge()).isNull();
            assertThat(line.priceMinor()).isEqualTo(2500);
        });
    }

    @Test
    void cancelWithdrawsAnUnansweredInvitationAndReleasesSiblingsTogether() {
        share(rossi, mia, NEXT_MONDAY, SIX, shareCode(tran, "Leo Tran"));
        share(rossi, mia, THIRD_MONDAY, SIX, shareCode(rossi, "Ava Rossi"));
        blocked();
        assertThat(blocks.waiting(dana).get(0).sharedLessons()).as("no other family is in either").isZero();
        assertThat(blocks.cancel(dana, mia)).isEqualTo(2);
        assertThat(schedules.seats(dana, NEXT_MONDAY, THIRD_MONDAY)).isEmpty();
        assertThat(lesson(NEXT_MONDAY, SIX).lessonStatus()).isEqualTo(LessonTime.Status.OPEN);
        assertThat(lesson(THIRD_MONDAY, SIX).lessonStatus()).isEqualTo(LessonTime.Status.OPEN);
        assertThat(sharing.invitations(tran)).isEmpty();
        assertThat(lines()).hasSize(3);
    }

    // ------------------------------------------------------------------ the emails (sections 4 and 8)

    private List<Email> emails(String template) {
        return outbox.list().stream().map(LocalOutbox.Sent::email).filter(email -> email.template().equals(template)).toList();
    }

    private void bookWeekly(String studentId, LocalDate first, int weeks, int every) {
        booking.book(rossi, BookingRequest.parse(dana.coachId(), studentId, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(first.toString(), "06:00")), true, every, first.plusWeeks(weeks).toString()));
    }

    @Test
    void theCoachIsEmailedOncePerBlockWithOneLinePerSeries() {
        bookWeekly(mia, NEXT_MONDAY, 2, 1);
        book(rossi, ava, NEXT_MONDAY, HALF_PAST);
        checkIn(mia, SIX);
        assertThat(runAt(RUN).emails()).isEqualTo(1);
        assertThat(emails("coach-booking-paused")).singleElement().satisfies(email -> {
            assertThat(email.data()).containsEntry("skaterNames", "Ava R. and Mia R.").containsEntry("severalSkaters", true)
                    .containsEntry("days", "1 day").containsEntry("sharedCount", "").containsEntry("sharedPlural", false)
                    .containsEntry("paymentsUrl", "https://app.b.test/#/payments")
                    .containsEntry("lessons", List.of(
                            Map.of("date", "Mon, Nov 23", "time", "6:00 AM", "skater", "Mia R.", "frequency", "weekly until Dec 7"),
                            Map.of("date", "Mon, Nov 23", "time", "6:30 AM", "skater", "Ava R.", "frequency", "")));
            assertThat(email.data().toString()).doesNotContain("Sarah", "$");
        });
        assertThat(runAt(NEXT_RUN).emails()).as("the next night").isZero();

        now.set(AFTER_RUN);
        pay(mia, SIX);
        payments.undo(dana, MONDAY, SIX, mia);
        assertThat(runAt(NEXT_RUN).emails()).as("the same block, back by Undo").isZero();
    }

    @Test
    void aSeriesEveryTwoWeeksSaysSo() {
        bookWeekly(mia, NEXT_MONDAY, 4, 2);
        blocked();
        assertThat(emails("coach-booking-paused").get(0).data().get("lessons").toString()).contains("every 2 weeks until Dec 21");
    }

    @Test
    void withNoUpcomingLessonsTheCoachIsntEmailed() {
        blocked();
        assertThat(emails("coach-booking-paused")).isEmpty();
    }

    @Test
    void aBlockFromLateAttendanceIsEmailedAtTheNextRunUnlessAnswered() { // d46
        book(rossi, mia, NEXT_MONDAY, SIX);
        runAt(RUN);
        now.set(AFTER_RUN);
        attendance.correct(dana, MONDAY, SIX, mia, "CHECKED_IN");
        assertThat(emails("coach-booking-paused")).isEmpty();
        assertThat(runAt(NEXT_RUN).emails()).isEqualTo(1);
    }

    @Test
    void anAnswerBeforeTheRunMeansNoEmail() {
        book(rossi, mia, NEXT_MONDAY, SIX);
        runAt(RUN);
        now.set(AFTER_RUN);
        attendance.correct(dana, MONDAY, SIX, mia, "CHECKED_IN");
        blocks.keep(dana, mia);
        assertThat(runAt(NEXT_RUN).emails()).isZero();
    }

    @Test
    void anEmailNotAcceptedFailsTheRunAndGoesOnTheRetryEvenWithASkaterApprovedSince() {
        book(rossi, mia, NEXT_MONDAY, SIX);
        checkIn(mia, SIX);
        NotifyRepository notify = new NotifyRepository(support.f.clients, support.f.table);
        LatePaymentJob failing = new LatePaymentJob(notify, blockRepo, notifications, email -> {
            throw new IllegalStateException("SES is down");
        });
        assertThatThrownBy(() -> failing.run(RUN)).isInstanceOf(EmailNotAccepted.class);
        assertThat(isBlocked(rossi)).isTrue();
        support.registration.addSkater(rossi, new RegistrationService.AddSkater("Leah Rossi", "USFS", "1234567", List.of(dana.coachId()), false));
        support.links.approved(support.studentRepo.approve(dana, student(rossi, "Leah Rossi")));
        assertThat(runAt(RUN).emails()).isEqualTo(1);
        assertThat(runAt(RUN).emails()).isZero();
    }

    @Test
    void theFamilyIsSentOneEmailListingEveryCancelledLesson() { // d29
        bookWeekly(mia, NEXT_MONDAY, 1, 1);
        book(rossi, ava, NEXT_MONDAY, HALF_PAST);
        blocked();
        blocks.cancel(dana, mia);
        String batch = cancelRepo.batches(dana).get(0).key();
        assertThat(notifications.changeBatch(dana.coachId(), batch)).isEqualTo(1);
        assertThat(notifications.changeBatch(dana.coachId(), batch)).as("a replay").isZero();
        assertThat(emails("lessons-cancelled-unpaid")).singleElement().satisfies(email -> assertThat(email.data())
                .containsEntry("coachFirst", "Dana").containsEntry("paymentsUrl", "https://family.b.test/#/payments")
                .containsEntry("lessons", List.of(
                        Map.of("date", "Mon, Nov 23", "time", "6:00 AM", "skater", "Mia R."),
                        Map.of("date", "Mon, Nov 23", "time", "6:30 AM", "skater", "Ava R."),
                        Map.of("date", "Mon, Nov 30", "time", "6:00 AM", "skater", "Mia R."))));
    }

    @Test
    void aCancelThatStopsPartWayStillEmailsWhatItCancelledAndCanBeAnsweredAgain() {
        book(rossi, ava, NEXT_MONDAY, HALF_PAST);
        share(rossi, mia, THIRD_MONDAY, SIX, shareCode(tran, "Leo Tran"));
        acceptOnlyInvitation(tran);
        blocked();
        BookingBlockService stopping = new BookingBlockService(blockRepo, schedules, cancelRepo, support.coaches,
                Clock.fixed(AFTER_RUN, ZoneOffset.UTC), (coachId, date, start) -> {
            throw new IllegalStateException("stopped");
        });
        assertThatThrownBy(() -> stopping.cancel(dana, mia)).hasMessage("stopped");
        assertThat(cancelRepo.batches(dana)).singleElement()
                .satisfies(batch -> assertThat(batch.executionStatus()).isEqualTo(ChangeBatch.Execution.EXECUTED));
        notifications.changeBatch(dana.coachId(), cancelRepo.batches(dana).get(0).key());
        assertThat(emails("lessons-cancelled-unpaid")).hasSize(1);
        assertThat(blocks.cancel(dana, mia)).as("nothing left, and the question is answered").isZero();
        assertThat(blockRepo.of(dana).family(rossi.clientId()).orElseThrow().answer()).isNotNull();
    }

    // ------------------------------------------------------------------ lifting (section 5)

    @Test
    void theCoachsPaymentLiftsItAndUndoBringsItBackWithTheAnswer() { // 5.1, 5.4, 5.4a
        book(rossi, mia, NEXT_MONDAY, SIX);
        blocked();
        blocks.keep(dana, mia);
        Row paid = pay(mia, SIX);
        assertThat(paid.block()).isEqualTo(new PaymentService.BlockChange(false, List.of("Ava R.", "Mia R."), false));
        assertThat(isBlocked(rossi)).isFalse();
        book(rossi, ava, NEXT_MONDAY, HALF_PAST);

        Row undone = payments.undo(dana, MONDAY, SIX, mia);
        assertThat(undone.status()).isEqualTo(Payment.Status.UNPAID);
        assertThat(undone.block()).isEqualTo(new PaymentService.BlockChange(true, List.of("Ava R.", "Mia R."), false));
        assertPaused(() -> booking.book(rossi, request(ava, THIRD_MONDAY, SIX)));
        assertThat(blocks.waiting(dana)).as("not asked again").isEmpty();
    }

    @Test
    void afterCancelLiftingAndUndoBothSayTheLessonsDontComeBack() { // 5.4b, 5.4c
        book(rossi, mia, NEXT_MONDAY, SIX);
        blocked();
        blocks.cancel(dana, mia);
        assertThat(pay(mia, SIX).block().lessonsCancelled()).isTrue();
        assertThat(payments.undo(dana, MONDAY, SIX, mia).block()).isEqualTo(new PaymentService.BlockChange(true, List.of("Ava R.", "Mia R."), true));
        assertThat(schedules.seats(dana, NEXT_MONDAY, NEXT_MONDAY)).isEmpty();
    }

    @Test
    void itStaysUntilEveryOverdueLineIsSettled() { // 5.2, 5.4d, 5.5
        now.set(BOOKED_AT);
        book(rossi, ava, MONDAY, HALF_PAST);
        checkIn(ava, HALF_PAST);
        blocked();
        assertThat(pay(mia, SIX).block()).isNull();
        assertThat(isBlocked(rossi)).isTrue();
        assertThat(payments.waive(dana, MONDAY, HALF_PAST, ava).block()).isNotNull();
        assertThat(isBlocked(rossi)).isFalse();

        assertThat(payments.undo(dana, MONDAY, SIX, mia).block()).as("not the payment that lifted it").isNull();
        assertThat(isBlocked(rossi)).isFalse();
        assertThat(runAt(NEXT_RUN).blocksStarted()).isEqualTo(1);
    }

    @Test
    void aLessonNotYetOverdueDoesntKeepIt() { // 5.3
        block(2);
        now.set(BOOKED_AT);
        book(rossi, ava, MONDAY, HALF_PAST);
        checkIn(ava, HALF_PAST);
        checkIn(mia, SIX);
        Instant between = Instant.parse("2026-11-18T12:45:00Z"); // 6:45 AM on the 18th: Mia's is past its 2 days, Ava's isn't
        runAt(between);
        assertThat(isBlocked(rossi)).isTrue();
        assertThat(pay(mia, SIX).block()).isNotNull();
        assertThat(isBlocked(rossi)).isFalse();
    }

    @Test
    void aLaterBlockAsksAgain() { // 5.6, 5.7
        book(rossi, mia, NEXT_MONDAY, SIX);
        blocked();
        pay(mia, SIX);
        assertThat(blocks.waiting(dana)).as("lifted before the answer").isEmpty();
        payments.undo(dana, MONDAY, SIX, mia);
        blocks.keep(dana, mia);
        pay(mia, SIX);
        now.set(Instant.parse("2026-11-23T12:05:00Z"));
        attendance.record(dana, NEXT_MONDAY, SIX, mia, "CHECKED_IN", now.get().toString());
        now.set(BOOKED_AT);
        book(rossi, ava, THIRD_MONDAY, SIX);
        assertThat(runAt(Instant.parse("2026-11-25T08:00:00Z")).blocksStarted()).isEqualTo(1);
        assertThat(blocks.waiting(dana)).hasSize(1);
    }

    @Test
    void switchingItOffKeepsBlocksInForceUntilPaid() { // 5.9
        blocked();
        block(null);
        assertThat(runAt(NEXT_RUN)).isEqualTo(new LatePaymentJob.Result(1, 0, 0, 0, 0));
        assertThat(isBlocked(rossi)).isTrue();
        assertThat(pay(mia, SIX).block()).isNotNull();
        assertThat(isBlocked(rossi)).isFalse();
    }

    @Test
    void theRunLiftsABlockWithNothingOverdueAndNoUndoBringsItBack() { // 5.4e
        checkIn(mia, SIX);
        pay(mia, SIX);
        blockRepo.of(dana).start(blockRepo.of(dana).family(rossi.clientId()).orElseThrow(), RUN, 1, null);
        assertThat(runAt(NEXT_RUN)).isEqualTo(new LatePaymentJob.Result(0, 0, 0, 1, 0));
        assertThat(isBlocked(rossi)).isFalse();
        assertThat(payments.undo(dana, MONDAY, SIX, mia).block()).isNull();
        assertThat(isBlocked(rossi)).isFalse();
    }

    @Test
    void aBlockThatStartsPartWayThroughASeriesKeepsTheDatesBooked() {
        checkIn(mia, SIX);
        now.set(BOOKED_AT);
        BookingRepository bookings = new BookingRepository(support.f.clients, support.f.table);
        ClientLinks links = new ClientLinks(support.f.clients, support.f.table);
        BookingRequest series = BookingRequest.parse(dana.coachId(), mia, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(MONDAY.toString(), "07:00")), true, 1, THIRD_MONDAY.toString());
        // The first date was booked by a try that stopped; the block came before the retry.
        var skater = links.requireActive(rossi, dana.coachId(), mia);
        var seven = bookings.times(rossi, skater.coach(), MONDAY, MONDAY).stream().filter(time -> time.startTime().equals(LocalTime.of(7, 0)))
                .findFirst().orElseThrow();
        assertThat(bookings.book(rossi, skater, seven, series.idempotencyKey(), now.get(), series.occurrences().get(0).recurrenceId(), 1))
                .isEqualTo(BookingOutcome.BOOKED);
        blockRepo.of(dana).start(blockRepo.of(dana).family(rossi.clientId()).orElseThrow(), BOOKED_AT, 1, null);
        assertThat(booking.book(rossi, series).picks()).extracting(BookingService.PickResult::outcome)
                .containsExactly(BookingOutcome.BOOKED, BookingOutcome.PAUSED, BookingOutcome.PAUSED);
    }

    @Test
    void addingASiblingToASharedLessonIsRefusedToo() {
        blocked();
        assertPaused(() -> booking.book(rossi, request(mia, NEXT_MONDAY, SIX), shareCode(rossi, "Ava Rossi")));
    }

    @Test
    void theFeeAndTheBlockAreBothMadeWhenAttendanceIsLate() {
        CoachProfile coach = support.coaches.find(dana).orElseThrow();
        support.coaches.updatePayments(dana, coach.paymentInstructions(), coach.payments(),
                new LatePaymentSettings(1500, 1, BOOKED_AT, 1, BOOKED_AT));
        now.set(AFTER_RUN);
        attendance.correct(dana, MONDAY, SIX, mia, "NO_SHOW");
        assertThat(isBlocked(rossi)).isTrue();
        assertThat(payments.list(dana, MONDAY, MONDAY).rows()).singleElement()
                .satisfies(row -> assertThat(row.amountMinor()).isEqualTo(6500));
    }

    @Test
    void waivingTheLateFeeAloneLiftsNothing() {
        CoachProfile coach = support.coaches.find(dana).orElseThrow();
        support.coaches.updatePayments(dana, coach.paymentInstructions(), coach.payments(),
                new LatePaymentSettings(1500, 1, BOOKED_AT, 1, BOOKED_AT));
        checkIn(mia, SIX);
        assertThat(runAt(RUN)).isEqualTo(new LatePaymentJob.Result(1, 1, 1, 0, 0));
        payments.waiveFee(dana, MONDAY, SIX, mia, new PaymentService.Seen(Payment.Status.UNPAID, null, null, 1500));
        assertThat(isBlocked(rossi)).isTrue();
    }

    @Test
    void payingALateCancellationLiftsItAndItsUndoBringsItBack() {
        now.set(Instant.parse("2026-11-15T14:30:00Z"));
        cancels.cancel(rossi, dana.coachId(), mia, MONDAY, SIX);
        runAt(RUN);
        now.set(AFTER_RUN);
        String key = payments.list(dana, MONDAY, MONDAY).rows().get(0).lateCancel().key();
        Row paid = payments.markLatePaid(dana, key, null, null, new PaymentService.Seen(Payment.Status.UNPAID, null, null));
        assertThat(paid.block().paused()).isFalse();
        assertThat(isBlocked(rossi)).isFalse();
        Row undone = payments.undoLate(dana, key, new PaymentService.Seen(Payment.Status.PAID, paid.paidAt(), null));
        assertThat(undone.block().paused()).isTrue();
        assertThat(isBlocked(rossi)).isTrue();
    }

    @Test
    void theCancelledTabShowsItAsTheCoachsCancel() {
        book(rossi, mia, NEXT_MONDAY, SIX);
        blocked();
        blocks.cancel(dana, mia);
        assertThat(attendance.cancelled(dana, NEXT_MONDAY, NEXT_MONDAY, 0).rows()).singleElement()
                .satisfies(row -> assertThat(row.cause()).isEqualTo(AttendanceService.Cause.COACH));
    }

    @Test
    void aLinePaidAsTheRunReachesItStartsNoBlock() {
        checkIn(mia, SIX);
        var family = blockRepo.of(dana).family(rossi.clientId()).orElseThrow();
        pay(mia, SIX);
        assertThat(blockRepo.of(dana).start(family, RUN, 1, Seat.key(MONDAY, SIX, mia))).isFalse();
        assertThat(isBlocked(rossi)).isFalse();
    }
}
