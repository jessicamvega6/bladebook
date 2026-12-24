package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.FamilyPaymentRepository;
import com.bladebook.core.data.PaymentRepository;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.PaymentTypes;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.service.FamilyPaymentService.CoachSection;
import com.bladebook.core.service.FamilyPaymentService.LessonRef;
import com.bladebook.core.service.FamilyPaymentService.Reported;
import com.bladebook.core.service.FamilyPaymentService.Row;
import com.bladebook.core.service.FamilyPaymentService.Shown;
import com.bladebook.core.service.FamilyPaymentService.Why;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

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

/** The family's Payments page and its reports of having paid (Batch 34; Family Pay Buttons.md). */
class FamilyPaymentServiceTest {

    /** Tuesday, November 10, 2026, 9:00 AM in Chicago. */
    private static final Instant BOOKED_AT = Instant.parse("2026-11-10T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final LocalTime SIX = LocalTime.of(6, 0);
    private static final LocalTime HALF_SIX = LocalTime.of(6, 30);
    /** Monday at 6:00 AM in Chicago: Ava's 6:00 is just starting, Jack's 6:30 hasn't. */
    private static final Instant SIX_STARTS = Instant.parse("2026-11-16T12:00:00Z");
    private static final Instant BOTH_ENDED = Instant.parse("2026-11-16T13:00:00Z");

    private final AtomicReference<Instant> now = new AtomicReference<>(BOOKED_AT);
    private FamilyTestSupport support;
    private FamilyPaymentService service;
    private PaymentService coachPayments;
    private AttendanceService attendance;
    private CancellationService cancels;
    private BookingService booking;
    private AccessContext dana;
    private ClientContext park;
    private String ava;
    private String jack;

    @BeforeEach
    void setUp() {
        support = new FamilyTestSupport();
        Clock clock = new Clock() {
            @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(java.time.ZoneId zone) { return this; }
            @Override public Instant instant() { return now.get(); }
        };
        ClientLinks links = new ClientLinks(support.f.clients, support.f.table);
        BookingRepository bookings = new BookingRepository(support.f.clients, support.f.table);
        ScheduleRepository schedules = new ScheduleRepository(support.f.clients, support.f.table);
        service = new FamilyPaymentService(links, new FamilyPaymentRepository(support.f.clients, support.f.table), bookings, support.families, clock);
        coachPayments = new PaymentService(new PaymentRepository(support.f.clients, support.f.table), schedules, support.studentRepo,
                support.coaches, clock);
        attendance = new AttendanceService(new AttendanceRepository(support.f.clients, support.f.table), schedules, support.studentRepo,
                support.coaches, clock);
        cancels = new CancellationService(links, bookings, new CancellationRepository(support.f.clients, support.f.table), clock);
        booking = new BookingService(links, bookings, support.families, clock);

        dana = support.coach("Dana", "7K2Q-M9XT");
        new ScheduleService(schedules, support.coaches).save(dana, 0, List.of(mondayMornings(5000)));
        new ScheduleChangeService(schedules, support.coaches, clock).apply(dana);
        park = FamilyTestSupport.newFamily();
        support.registration.register(park, "sarah@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT"),
                FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT"), FamilyTestSupport.skater("Jack Park", "7K2Q-M9XT")));
        support.studentRepo.list(dana).forEach(student -> support.links.approved(support.studentRepo.approve(dana, student.studentId())));
        ava = skater("Ava Park");
        jack = skater("Jack Park");
        book(ava, "06:00");
        book(jack, "06:30");
    }

    private String skater(String name) {
        return support.familyService.view(park).skaters().stream().filter(skater -> skater.name().equals(name)).findFirst().orElseThrow()
                .studentId();
    }

    private void book(String studentId, String time) {
        booking.book(park, BookingRequest.parse(dana.coachId(), studentId, UUID.randomUUID().toString(),
                List.of(new BookingRequest.PickInput(MONDAY.toString(), time))));
    }

    private CoachSection section() {
        return service.view(park, false).get(0);
    }

    private LessonRef avaRef() {
        return new LessonRef(ava, Seat.key(MONDAY, SIX, ava));
    }

    private LessonRef jackRef() {
        return new LessonRef(jack, Seat.key(MONDAY, HALF_SIX, jack));
    }

    private Reported report(String via, LessonRef... refs) {
        return service.report(park, dana.coachId(), List.of(refs), via);
    }

    private PaymentService.Row coachRow(String studentId) {
        return coachPayments.list(dana, MONDAY, MONDAY).rows().stream().filter(row -> row.studentId().equals(studentId)).findFirst().orElseThrow();
    }

    /** Sets attributes straight on the coach's profile. */
    private void profile(String expression, Map<String, AttributeValue> values) {
        support.f.clients.clientFor(dana).updateItem(UpdateItemRequest.builder().tableName(support.f.table)
                .key(Map.of("PK", AttributeValue.fromS("COACH#" + dana.coachId()), "SK", AttributeValue.fromS("PROFILE")))
                .updateExpression(expression).expressionAttributeValues(values).build());
    }

    private static void refused(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, DomainException.Reason reason) {
        assertThatThrownBy(call).isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.reason()).isEqualTo(reason));
    }

    // ---------------------------------------------------------------- the page

    @Test
    void lessonsAreListedOnTheirDayAndCanBePaidAsSoonAsTheyStart() {
        assertThat(section().toPay()).as("next week's lessons").isEmpty();

        now.set(SIX_STARTS.minusSeconds(1));
        assertThat(section().toPay()).extracting(Row::why, Row::canPay).containsOnly(
                org.assertj.core.groups.Tuple.tuple(Why.NOT_STARTED, false));

        now.set(SIX_STARTS);
        assertThat(section().toPay()).extracting(Row::studentName, Row::status, Row::why, Row::canPay, Row::amountMinor).containsExactly(
                org.assertj.core.groups.Tuple.tuple("Jack Park", Shown.PENDING, Why.NOT_STARTED, false, 5000),
                org.assertj.core.groups.Tuple.tuple("Ava Park", Shown.PENDING, Why.NOT_RECORDED, true, 5000));
    }

    @Test
    void attendanceMakesALessonOwedAndTheCoachsMarkSettlesIt() {
        now.set(BOTH_ENDED);
        attendance.record(dana, MONDAY, SIX, ava, "CHECKED_IN", now.get().toString());
        attendance.record(dana, MONDAY, HALF_SIX, jack, "NO_SHOW", now.get().toString());
        assertThat(section().toPay()).extracting(Row::status, Row::why).containsExactly(
                org.assertj.core.groups.Tuple.tuple(Shown.OWED, Why.NO_SHOW), org.assertj.core.groups.Tuple.tuple(Shown.OWED, Why.PRESENT));

        coachPayments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        coachPayments.waive(dana, MONDAY, HALF_SIX, jack);
        assertThat(section().toPay()).isEmpty();
        assertThat(section().done()).extracting(Row::status).containsExactly(Shown.WAIVED, Shown.PAID);
    }

    @Test
    void theSectionCarriesHowToPayTheCoach() {
        profile("SET paymentInstructions = :note", Map.of(":note", AttributeValue.fromS("Within a week, please.")));
        CoachSection section = section();
        assertThat(section.coach().paymentInstructions()).isEqualTo("Within a week, please.");
        assertThat(section.coach().payments().handle(PaymentTypes.Type.VENMO)).contains("@dana-skates");
        assertThat(section.choices()).containsExactly(Payment.Via.VENMO, Payment.Via.OTHER);
    }

    @Test
    void aLateCancellationIsOwedAndCanBePaidFromItsStartTime() {
        now.set(Instant.parse("2026-11-15T14:30:00Z")); // Sunday, 21 hours before
        cancels.cancel(park, dana.coachId(), ava, MONDAY, SIX);
        now.set(SIX_STARTS.minusSeconds(1));
        Row row = section().toPay().stream().filter(lesson -> lesson.studentId().equals(ava)).findFirst().orElseThrow();
        assertThat(row.status()).isEqualTo(Shown.OWED);
        assertThat(row.why()).isEqualTo(Why.CANCELLED_LATE);
        assertThat(row.canPay()).isFalse();
        refused(() -> report("VENMO", new LessonRef(ava, row.key())), DomainException.Reason.CONFLICT);

        now.set(SIX_STARTS);
        assertThat(report("VENMO", new LessonRef(ava, row.key())).totalMinor()).isEqualTo(5000);
        assertThat(coachRow(ava).report().via()).isEqualTo(Payment.Via.VENMO);
    }

    @Test
    void aCancellationMadeInTimeIsNeverListed() {
        cancels.cancel(park, dana.coachId(), ava, MONDAY, SIX);
        now.set(BOTH_ENDED);
        assertThat(section().toPay()).extracting(Row::studentName).containsExactly("Jack Park");
    }

    @Test
    void settledLessonsOlderThanNinetyDaysWaitForShowOlder() {
        now.set(BOTH_ENDED);
        coachPayments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        now.set(Instant.parse("2027-02-14T18:00:00Z")); // 90 days on
        assertThat(section().done()).hasSize(1);
        assertThat(section().hasOlder()).isFalse();

        now.set(Instant.parse("2027-02-15T18:00:00Z"));
        assertThat(section().done()).isEmpty();
        assertThat(section().hasOlder()).isTrue();
        assertThat(section().toPay()).as("unpaid is always listed").hasSize(1);
        CoachSection older = service.view(park, true).get(0);
        assertThat(older.done()).hasSize(1);
        assertThat(older.hasOlder()).isFalse();
    }

    @Test
    void anUnpaidLessonFromBeforeLastYearIsNeitherListedNorReportable() {
        now.set(Instant.parse("2027-12-31T18:00:00Z"));
        assertThat(section().toPay()).hasSize(2);
        now.set(Instant.parse("2028-01-01T18:00:00Z"));
        assertThat(section().toPay()).isEmpty();
        refused(() -> report("VENMO", avaRef()), DomainException.Reason.CONFLICT);
    }

    // ---------------------------------------------------------------- reporting

    @Test
    void aReportCoversEveryTickedLessonAndLeavesThemUnpaidForTheCoach() {
        now.set(BOTH_ENDED);
        Reported out = report("VENMO", avaRef(), jackRef(), avaRef());
        assertThat(out.totalMinor()).as("each lesson once").isEqualTo(10000);
        assertThat(out.currency()).isEqualTo("USD");

        assertThat(section().toPay()).isEmpty();
        assertThat(section().done()).hasSize(2).allSatisfy(row -> {
            assertThat(row.status()).isEqualTo(Shown.PENDING);
            assertThat(row.report().via()).isEqualTo(Payment.Via.VENMO);
            assertThat(row.report().at()).isEqualTo(BOTH_ENDED);
        });
        assertThat(coachRow(ava).status()).as("only the coach marks it paid").isEqualTo(Payment.Status.UNPAID);
        assertThat(coachRow(ava).report().via()).isEqualTo(Payment.Via.VENMO);
    }

    @Test
    void aLessonThatHasNotStartedStopsTheWholeReport() {
        now.set(SIX_STARTS);
        refused(() -> report("VENMO", avaRef(), jackRef()), DomainException.Reason.CONFLICT);
        assertThat(section().done()).isEmpty();
    }

    @Test
    void aLessonAlreadyReportedPaidOrWaivedStopsTheWholeReport() {
        now.set(BOTH_ENDED);
        report("VENMO", avaRef());
        refused(() -> report("OTHER", avaRef(), jackRef()), DomainException.Reason.CONFLICT);
        assertThat(coachRow(jack).report()).isNull();
        assertThat(coachRow(ava).report().via()).as("the first report stands").isEqualTo(Payment.Via.VENMO);

        coachPayments.waive(dana, MONDAY, HALF_SIX, jack);
        refused(() -> report("VENMO", jackRef()), DomainException.Reason.CONFLICT);
    }

    @Test
    void onlyThePaymentTypesTheCoachTakesOrOtherCanBeReported() {
        now.set(BOTH_ENDED);
        for (String via : new String[] {"PAYPAL", "CASH", "ZELLE", "", null}) {
            refused(() -> report(via, avaRef()), DomainException.Reason.INVALID);
        }
        assertThat(report("OTHER", avaRef()).report().via()).isEqualTo(Payment.Via.OTHER);
    }

    @Test
    void aCanadianDollarCoachIsNotOfferedVenmo() {
        profile("SET currency = :cad", Map.of(":cad", AttributeValue.fromS("CAD")));
        now.set(BOTH_ENDED);
        assertThat(section().choices()).containsExactly(Payment.Via.OTHER);
        refused(() -> report("VENMO", avaRef()), DomainException.Reason.INVALID);
    }

    @Test
    void nothingTickedOrTooMuchIsRefused() {
        refused(() -> service.report(park, dana.coachId(), List.of(), "VENMO"), DomainException.Reason.INVALID);
        refused(() -> service.report(park, dana.coachId(), null, "VENMO"), DomainException.Reason.INVALID);
        List<LessonRef> many = java.util.stream.IntStream.range(0, 101).mapToObj(index -> new LessonRef(ava, "SEAT#" + index)).toList();
        refused(() -> service.report(park, dana.coachId(), many, "VENMO"), DomainException.Reason.INVALID);
    }

    @Test
    void anotherFamilysLessonCantBeReportedOrUndone() {
        ClientContext rossi = FamilyTestSupport.newFamily();
        support.registration.register(rossi, "rossi@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT"),
                FamilyTestSupport.skater("Mia Rossi", "7K2Q-M9XT")));
        support.studentRepo.list(dana).stream().filter(student -> student.studentName().equals("Mia Rossi"))
                .forEach(student -> support.links.approved(support.studentRepo.approve(dana, student.studentId())));
        String mia = support.familyService.view(rossi).skaters().get(0).studentId();
        now.set(BOTH_ENDED);
        report("VENMO", avaRef());

        // Ava's skater ID fails the link check; the family's own skater with Ava's lesson isn't found.
        refused(() -> service.report(rossi, dana.coachId(), List.of(jackRef()), "VENMO"), DomainException.Reason.NO_SUCH_ITEM);
        refused(() -> service.report(rossi, dana.coachId(), List.of(new LessonRef(mia, jackRef().key())), "VENMO"), DomainException.Reason.NO_SUCH_ITEM);
        refused(() -> service.undoReport(rossi, dana.coachId(), avaRef()), DomainException.Reason.NO_SUCH_ITEM);
        refused(() -> service.undoReport(rossi, dana.coachId(), new LessonRef(mia, avaRef().key())), DomainException.Reason.NO_SUCH_ITEM);
        assertThat(coachRow(ava).report()).isNotNull();
        assertThat(coachRow(jack).report()).isNull();
    }

    // ---------------------------------------------------------------- undo

    @Test
    void aReportCanBeTakenBackHoweverLongAgoAndMadeAgain() {
        now.set(BOTH_ENDED);
        report("VENMO", avaRef());
        now.set(Instant.parse("2027-06-01T18:00:00Z"));
        assertThat(section().done()).as("a report the coach hasn't answered stays listed").hasSize(1);
        service.undoReport(park, dana.coachId(), avaRef());
        assertThat(coachRow(ava).report()).isNull();
        assertThat(section().toPay()).hasSize(2);
        service.undoReport(park, dana.coachId(), avaRef()); // a retry changes nothing
        report("OTHER", avaRef());
        assertThat(coachRow(ava).report().via()).isEqualTo(Payment.Via.OTHER);
    }

    @Test
    void onceTheCoachConfirmsTheReportCantBeTakenBackAndItReturnsIfTheCoachUndoes() {
        now.set(BOTH_ENDED);
        report("VENMO", avaRef());
        coachPayments.markPaid(dana, MONDAY, SIX, ava, "VENMO");
        assertThat(coachRow(ava).report()).isNull();
        assertThat(section().done()).singleElement().satisfies(row -> {
            assertThat(row.status()).isEqualTo(Shown.PAID);
            assertThat(row.report()).as("no Undo on the page").isNull();
        });
        refused(() -> service.undoReport(park, dana.coachId(), avaRef()), DomainException.Reason.CONFLICT);

        coachPayments.undo(dana, MONDAY, SIX, ava);
        assertThat(section().done()).singleElement().satisfies(row -> assertThat(row.report().via()).isEqualTo(Payment.Via.VENMO));
        service.undoReport(park, dana.coachId(), avaRef());
        assertThat(section().toPay()).hasSize(2);
    }

    @Test
    void aWaivedLessonsReportCantBeTakenBack() {
        now.set(BOTH_ENDED);
        report("VENMO", avaRef());
        coachPayments.waive(dana, MONDAY, SIX, ava);
        refused(() -> service.undoReport(park, dana.coachId(), avaRef()), DomainException.Reason.CONFLICT);
    }
}
