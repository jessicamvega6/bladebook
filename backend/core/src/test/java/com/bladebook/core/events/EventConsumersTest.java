package com.bladebook.core.events;

import com.bladebook.core.domain.AcceptanceFixtures;
import com.bladebook.core.accesslog.AccessLog;
import com.bladebook.core.accesslog.AccessLogCapture;
import com.bladebook.core.accesslog.RequestIds;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.DynamoDbLocal;
import com.bladebook.core.domain.CoachCode;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.Email;
import com.bladebook.core.logging.LogCapture;
import com.bladebook.core.logging.LogContext;
import com.bladebook.core.service.LocalOutbox;
import com.bladebook.core.service.NotificationService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The event consumers' routing (ADR-MASTER sections 2 and 3). Each service's own flows are tested with the service; here,
 * that each event reaches it from a stream record, that a record the event doesn't act on is ignored, and the access-log
 * line each event writes (I21).
 */
class EventConsumersTest {

    private static final Instant NOW = Instant.parse("2026-11-18T12:00:00Z");

    private final DynamoDbLocal.Fixture fixture = DynamoDbLocal.freshTable();
    private final LocalOutbox outbox = new LocalOutbox(Clock.fixed(NOW, ZoneOffset.UTC));
    private final EventConsumers consumers = new EventConsumers("bladebook-dev-consumer-student-link", fixture.clients, fixture.table, outbox,
            new NotificationService.Links("https://app.bladebook.test", "https://family.bladebook.test"), Clock.fixed(NOW, ZoneOffset.UTC));
    private final AccessLogCapture log = AccessLogCapture.start();

    @AfterEach
    void tearDown() {
        log.close();
    }

    private String coach() {
        AccessContext ctx = new AccessContext(UUID.randomUUID().toString());
        new CoachRepository(fixture.clients, fixture.table).create(ctx, AcceptanceFixtures.AGREED, CoachProfile.builder().coachId(ctx.coachId()).firstName("Dana")
                .lastName("Whitfield").loginEmail("dana@gmail.com").businessEmail("dana@gmail.com").phone("(205) 555-0142")
                .coachTimezone("America/Chicago").currency(CoachProfile.Currency.USD).coachCode(CoachCode.parse("7K2Q-M9XT")).build());
        return ctx.coachId();
    }

    private static String student(String coachId, String status) {
        return """
                {"PK":{"S":"COACH#%s"},"SK":{"S":"STUDENT#s1"},"studentId":{"S":"s1"},"clientId":{"S":"f1"},
                 "studentStatus":{"S":"%s"},"studentName":{"S":"Sam Lee"},"isMinor":{"BOOL":true},
                 "clientRelationship":{"S":"GUARDIAN"},"clientName":{"S":"Kim Lee"},"clientEmail":{"S":"lee@example.com"},
                 "clientPhone":{"S":"(205) 555-0122"},"skatingOrg":{"S":"USFS"},"registrationNumber":{"S":"1234567"},
                 "signedUpAt":{"S":"2026-11-09T15:00:00Z"}}""".formatted(coachId, status);
    }

    private static String record(String eventName, String pk, String sk, String newImage, String oldImage) {
        return """
                {"detail":{"eventName":"%s","dynamodb":{"Keys":{"PK":{"S":"%s"},"SK":{"S":"%s"}}%s%s}}}"""
                .formatted(eventName, pk, sk, newImage == null ? "" : ",\"NewImage\":" + newImage,
                        oldImage == null ? "" : ",\"OldImage\":" + oldImage);
    }

    /** The family's link to the coach, as signing up writes it, with the sign-up time of the coach's record it goes with. */
    private void link(String coachId, String signedUpAt) {
        fixture.clients.forSetup().putItem(builder -> builder.tableName(fixture.table).item(Map.of("PK", AttributeValue.fromS("CLIENT#f1"),
                "SK", AttributeValue.fromS("STUDENT#" + coachId + "#s1"), "coachId", AttributeValue.fromS(coachId),
                "studentId", AttributeValue.fromS("s1"), "studentName", AttributeValue.fromS("Sam Lee"),
                "studentStatus", AttributeValue.fromS("PENDING"), "signedUpAt", AttributeValue.fromS(signedUpAt))));
    }

    private boolean linked(String coachId) {
        return fixture.clients.forSetup().getItem(builder -> builder.tableName(fixture.table).consistentRead(true).key(Map.of("PK", AttributeValue.fromS("CLIENT#f1"),
                "SK", AttributeValue.fromS("STUDENT#" + coachId + "#s1")))).hasItem();
    }

    @Test
    void aDeclineDeliveredTwiceSendsOneEmail() {
        String coachId = coach();
        link(coachId, "2026-11-09T15:00:00Z");
        String declined = record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING"));
        assertThat(consumers.run(EventConsumers.Event.StudentChanged, declined, "req-1").count()).isEqualTo(1);
        assertThat(consumers.run(EventConsumers.Event.StudentChanged, declined, "req-1b").count()).isZero();
        assertThat(outbox.list()).hasSize(1);
        assertThat(linked(coachId)).isFalse();
    }

    @Test
    void aDeclineRetriedAfterTheFamilyAddedTheCoachAgainLeavesTheNewLink() {
        String coachId = coach();
        link(coachId, "2026-11-10T09:00:00Z"); // the declined record was signed up on the 9th; this is the family's new one
        assertThat(consumers.run(EventConsumers.Event.StudentChanged,
                record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING")), "req-1").count()).isZero();
        assertThat(linked(coachId)).isTrue();
        assertThat(outbox.list()).isEmpty();
    }

    @Test
    void anEmailNotAcceptedFailsTheEventSoItIsRetriedAndStillLogsTheRead() {
        String coachId = coach();
        EventConsumers failing = new EventConsumers("bladebook-dev-consumer-student-link", fixture.clients, fixture.table, email -> {
            throw new IllegalStateException("SES is unavailable");
        }, new NotificationService.Links("https://app.bladebook.test", "https://family.bladebook.test"), Clock.fixed(NOW, ZoneOffset.UTC));
        link(coachId, "2026-11-09T15:00:00Z");
        assertThatThrownBy(() -> failing.run(EventConsumers.Event.StudentChanged,
                record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING")), "req-9"))
                .hasMessageContaining("not accepted");
        // Marked failed: it may have read these fields before failing, or none of them (2026-11-23).
        // A removal carries no requestId, so the line has the run's own correlation ID (Batch 32b).
        assertThat(log.only("StudentChanged:failed").requestId()).isEqualTo("bladebook-dev-consumer-student-link:req-9");
    }

    @Test
    void whenTheAccessLogCantBeWrittenEitherTheRunsOwnFailureIsTheOneThrown() {
        String coachId = coach();
        EventConsumers failing = new EventConsumers("bladebook-dev-consumer-student-link", fixture.clients, fixture.table, email -> {
            throw new IllegalStateException("SES is unavailable");
        }, new NotificationService.Links("https://app.bladebook.test", "https://family.bladebook.test"), Clock.fixed(NOW, ZoneOffset.UTC));
        link(coachId, "2026-11-09T15:00:00Z");
        AccessLog.install(lines -> { throw new IllegalStateException("CloudWatch is unavailable"); }, Clock.systemUTC());

        assertThatThrownBy(() -> failing.run(EventConsumers.Event.StudentChanged,
                record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING")), "req-10"))
                .hasMessageContaining("not accepted")
                .satisfies(error -> assertThat(error.getSuppressed()).extracting(Throwable::getMessage).containsExactly("CloudWatch is unavailable"));
    }

    @Test
    void aDeclineEmailNotAcceptedIsSentByTheRetryAndOnlyThenTheLinkGoes() {
        String coachId = coach();
        EventConsumers failing = new EventConsumers("bladebook-dev-consumer-student-link", fixture.clients, fixture.table, email -> {
            throw new IllegalStateException("SES is unavailable");
        }, new NotificationService.Links("https://app.bladebook.test", "https://family.bladebook.test"), Clock.fixed(NOW, ZoneOffset.UTC));
        link(coachId, "2026-11-09T15:00:00Z");
        String declined = record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING"));

        assertThatThrownBy(() -> failing.run(EventConsumers.Event.StudentChanged, declined, "req-1")).hasMessageContaining("not accepted");
        assertThat(linked(coachId)).isTrue(); // kept, with the claim given back

        assertThat(consumers.run(EventConsumers.Event.StudentChanged, declined, "req-1-retry").count()).isEqualTo(1);
        assertThat(outbox.list()).hasSize(1);
        assertThat(linked(coachId)).isFalse();
    }

    @Test
    void aCopyThatFindsTheEmailBeingSentFailsSoItIsRetriedAndLeavesTheLink() {
        String coachId = coach();
        link(coachId, "2026-11-09T15:00:00Z");
        // another run claimed the email just now and is sending it
        new com.bladebook.core.data.SyncRepository(fixture.clients, fixture.table).claimDeclineEmail("f1", coachId, "s1",
                Instant.parse("2026-11-09T15:00:00Z"), NOW.minusSeconds(10));

        assertThatThrownBy(() -> consumers.run(EventConsumers.Event.StudentChanged,
                record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING")), "req-2"))
                .isInstanceOf(com.bladebook.core.service.StudentLinkService.DeclineEmailInProgress.class);
        assertThat(linked(coachId)).isTrue();
        assertThat(outbox.list()).isEmpty();
    }

    @Test
    void aDeclinedSignUpIsEmailedAndLoggedAsOneLineForTheEvent() {
        String coachId = coach();
        link(coachId, "2026-11-09T15:00:00Z");
        EventConsumers.Outcome outcome = consumers.run(EventConsumers.Event.StudentChanged,
                record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING")), "req-1");

        assertThat(outcome.count()).isEqualTo(1);
        Email email = outbox.list().get(0).email();
        assertThat(email.template()).isEqualTo("signup-declined");
        assertThat(email.to()).isEqualTo("lee@example.com");

        AccessLog.Line line = log.only("StudentChanged");
        assertThat(line.role()).isEqualTo("consumer");
        assertThat(line.actor()).isEqualTo("bladebook-dev-consumer-student-link");
        assertThat(line.requestId()).isEqualTo("bladebook-dev-consumer-student-link:req-1"); // a removal: the run's own ID
        assertThat(line.ids()).isEqualTo(Map.of("coachId", java.util.Set.of(coachId), "studentId", java.util.Set.of("s1"),
                "clientId", java.util.Set.of("f1")));
        assertThat(line.fields()).containsExactly("clientEmail", "clientName", "studentName");
        assertThat(line.json()).doesNotContain("lee@example.com", "Sam Lee");
    }

    @Test
    void aRecordTheEventDoesntActOnIsIgnoredAndWritesNoLine() {
        String coachId = coach();
        assertThat(consumers.run(EventConsumers.Event.StudentChanged, record("MODIFY", "COACH#" + coachId, "STUDENT#s1",
                student(coachId, "ACTIVE"), student(coachId, "ACTIVE")), "req-2").count()).isEqualTo(-1); // a name change
        assertThat(consumers.run(EventConsumers.Event.LessonBooked, record("MODIFY", "CLIENT#f1", "PROFILE", "{}", null), "r")
                .count()).isEqualTo(-1);
        // A seat is no longer the event: the request's marker is (one email per booking, 2026-11-25).
        assertThat(consumers.run(EventConsumers.Event.LessonBooked, record("INSERT", "COACH#" + coachId, "SEAT#2026-11-23#06:00#s1",
                "{}", null), "r").count()).isEqualTo(-1);
        assertThat(consumers.run(EventConsumers.Event.ScheduleChanged, record("INSERT", "COACH#" + coachId, "SCHEDULE#TEMP#t1", "{}",
                null), "r").count()).isEqualTo(-1);
        assertThat(consumers.run(EventConsumers.Event.FamilyChanged, record("REMOVE", "CLIENT#f1", "PROFILE", null, "{}"), "r")
                .count()).isEqualTo(-1);
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", "COACH#" + coachId, "PROFILE", "{}", null),
                "r").count()).isEqualTo(-1);
        assertThat(consumers.run(EventConsumers.Event.LessonsChanged, record("MODIFY", "COACH#" + coachId, "PROFILE", "{}", null),
                "r").count()).isEqualTo(-1);
        assertThat(outbox.list()).isEmpty();
        assertThat(log.lines).isEmpty();
    }

    @Test
    void eachEventReachesItsServiceAndAMissingItemSendsNothing() {
        String coachId = coach();
        String pk = "COACH#" + coachId;
        assertThat(consumers.run(EventConsumers.Event.LessonBooked, record("INSERT", pk, "BOOKED#f1#k1", "{\"clientId\":{\"S\":\"f1\"}}", null), "a")
                .count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.CheckInRecorded, record("MODIFY", pk, "SEAT#2026-11-23#06:00#s1", "{}", null), "b")
                .count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.LessonsChanged, record("MODIFY", pk, "CHANGEBATCH#2026-11-18T12:00:00.000Z#b1",
                "{}", null), "c").count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", pk, "LESSON#2026-11-23#06:00", "{}", null),
                "d").count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.ScheduleChanged, record("INSERT", pk, "SCHEDULE#DEFAULT", "{}", null), "e")
                .count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.ScheduleChanged, record("REMOVE", pk, "SCHEDULE#DATE#2026-11-23", null, "{}"), "f")
                .count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.FamilyChanged, record("INSERT", "CLIENT#f1", "PROFILE", "{\"clientName\":{\"S\":\"Kim\"}}", null), "g")
                .count()).isZero();
        assertThat(outbox.list()).isEmpty();
        assertThat(log.lines).extracting(AccessLog.Line::operation).containsExactly("LessonBooked", "CheckInRecorded",
                "LessonsChanged", "SharedLessonChanged", "ScheduleChanged", "ScheduleChanged", "FamilyChanged");
        assertThat(log.lines.get(6).ids()).containsOnlyKeys("clientId");
    }

    @Test
    void aBookingMarkerReachesConsumerInviteAndItsRemovalDoesNot() {
        String coachId = coach();
        String pk = "COACH#" + coachId;
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("INSERT", pk, "BOOKED#f1#k1",
                "{\"clientId\":{\"S\":\"f1\"}}", null), "a").count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("REMOVE", pk, "BOOKED#f1#k1", null,
                "{\"clientId\":{\"S\":\"f1\"}}"), "b").count()).isEqualTo(-1);
        assertThat(outbox.list()).isEmpty();
        assertThat(log.lines).extracting(AccessLog.Line::operation).containsExactly("SharedLessonChanged");
    }

    /** A coach's seat image, with {@code extra} attributes after the common ones. */
    private static String seat(String coachId, String seatStatus, String extra) {
        return """
                {"PK":{"S":"COACH#%s"},"SK":{"S":"SEAT#2026-11-23#06:00#s1"},"studentId":{"S":"s1"},"clientId":{"S":"f1"},
                 "seatStatus":{"S":"%s"},"studentName":{"S":"Sam Lee"},%s}""".formatted(coachId, seatStatus, extra);
    }

    @Test
    void aSeatChangedOnlyInOtherConsumersGuardsItsPaymentOrItsRequestIdIsSkippedBeforeAnythingIsRead() {
        String coachId = coach();
        String pk = "COACH#" + coachId;
        String seatKey = "SEAT#2026-11-23#06:00#s1";
        String unpaid = "\"paymentStatus\":{\"S\":\"UNPAID\"},\"GSI3PK\":{\"S\":\"" + pk + "\"},"
                + "\"GSI3SK\":{\"S\":\"UNPAID#2026-11-23#s1\"}";
        String booked = seat(coachId, "BOOKED", unpaid + ",\"requestId\":{\"S\":\"req-book\"}");
        // The day-of reminder's claim, then its confirm (2026-12-21: each ran the lesson's copies and emails for nothing).
        String claimed = seat(coachId, "BOOKED", unpaid + ",\"requestId\":{\"S\":\"job-1\"},"
                + "\"remindedOn\":{\"S\":\"PENDING2026-11-23@2026-11-23T13:00:00.000Z\"}");
        String reminded = seat(coachId, "BOOKED", unpaid + ",\"requestId\":{\"S\":\"job-1\"},\"remindedOn\":{\"S\":\"2026-11-23\"}");
        String paid = seat(coachId, "BOOKED", "\"paymentStatus\":{\"S\":\"PAID\"},\"paidAt\":{\"S\":\"2026-11-23T15:00:00Z\"},"
                + "\"markedPaidBy\":{\"S\":\"" + coachId + "\"},\"paidVia\":{\"S\":\"CASH\"},\"requestId\":{\"S\":\"req-pay\"},"
                + "\"remindedOn\":{\"S\":\"2026-11-23\"}");
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", pk, seatKey, claimed, booked), "a")
                .count()).isEqualTo(-1);
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", pk, seatKey, reminded, claimed), "b")
                .count()).isEqualTo(-1);
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", pk, seatKey, paid, reminded), "c")
                .count()).isEqualTo(-1);
        String reported = seat(coachId, "BOOKED", unpaid + ",\"requestId\":{\"S\":\"job-1\"},\"remindedOn\":{\"S\":\"2026-11-23\"},"
                + "\"reportedAsPaid\":{\"BOOL\":true},\"reportedVia\":{\"S\":\"VENMO\"},\"reportedPaidAt\":{\"S\":\"2026-11-23T16:00:00Z\"}");
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", pk, seatKey, reported, reminded), "d")
                .count()).as("a family's report of paying (Batch 34)").isEqualTo(-1);
        assertThat(log.lines).isEmpty();

        // What consumer-invite does read still runs it: a check-in (the other seat's copy of its status), its own invitation
        // guard (a claim given back runs it again), and a new seat.
        String checkedIn = seat(coachId, "CHECKED_IN", unpaid + ",\"requestId\":{\"S\":\"req-check\"}");
        String inviteClaimed = seat(coachId, "BOOKED", unpaid + ",\"requestId\":{\"S\":\"req-book\"},"
                + "\"inviteEmailSent\":{\"S\":\"PENDING@2026-11-23T13:00:00.000Z\"}");
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", pk, seatKey, checkedIn, booked), "d")
                .count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("MODIFY", pk, seatKey, inviteClaimed, booked), "e")
                .count()).isZero();
        assertThat(consumers.run(EventConsumers.Event.SharedLessonChanged, record("INSERT", pk, seatKey, booked, null), "f")
                .count()).isZero();
        assertThat(log.lines).extracting(AccessLog.Line::operation)
                .containsExactly("SharedLessonChanged", "SharedLessonChanged", "SharedLessonChanged");
        assertThat(outbox.list()).isEmpty();
    }

    @Test
    void aBookingBlockStartedOrLiftedReachesTheLinkSync() {
        String coachId = coach();
        String active = student(coachId, "ACTIVE");
        String blocked = active.substring(0, active.lastIndexOf('}')) + ",\"bookingBlockedAt\":{\"S\":\"2026-11-18T08:00:00Z\"}}";
        assertThat(consumers.run(EventConsumers.Event.StudentChanged, record("MODIFY", "COACH#" + coachId, "STUDENT#s1",
                blocked, active), "req-b1").count()).isEqualTo(1);
        assertThat(consumers.run(EventConsumers.Event.StudentChanged, record("MODIFY", "COACH#" + coachId, "STUDENT#s1",
                active, blocked), "req-b2").count()).isEqualTo(1);
        assertThat(consumers.run(EventConsumers.Event.StudentChanged, record("MODIFY", "COACH#" + coachId, "STUDENT#s1",
                blocked, blocked), "req-b3").count()).as("the coach's answer changes nothing the family sees").isEqualTo(-1);
        assertThat(outbox.list()).isEmpty();
    }

    @Test
    void anApprovalUpdatesTheFamilysLinkAndSendsNoEmail() {
        String coachId = coach();
        EventConsumers.Outcome outcome = consumers.run(EventConsumers.Event.StudentChanged, record("MODIFY", "COACH#" + coachId, "STUDENT#s1",
                student(coachId, "ACTIVE"), student(coachId, "PENDING")), "req-3");
        assertThat(outcome.count()).isEqualTo(1);
        assertThat(outbox.list()).isEmpty();
        assertThat(log.only("StudentChanged").actor()).isEqualTo("bladebook-dev-consumer-student-link");
    }

    @Test
    void everyEventNamesTheFieldsItReads() {
        for (EventConsumers.Event event : EventConsumers.Event.values()) {
            assertThat(EventConsumers.FIELDS.get(event)).as(event.name()).isNotEmpty();
        }
    }

    @Test
    void onLambdaTheFunctionsNameAndTheTableMustBeSet() {
        assertThatThrownBy(() -> EventConsumers.fromEnvironment(Map.<String, String>of()::get))
                .hasMessageContaining("AWS_LAMBDA_FUNCTION_NAME");
    }

    @Test
    void consumerScheduleChangeTakesAReconcileRequestAndOnlyItDoes() {
        String coachId = coach();
        EventConsumers.Outcome outcome = consumers.run(EventConsumers.Event.ScheduleChanged, "{\"reconcile\":\"" + coachId + "\"}", "req-r");
        assertThat(outcome.count()).isZero(); // nothing stuck and nothing different
        assertThat(log.only("reconcile").ids()).isEqualTo(Map.of("coachId", java.util.Set.of(coachId)));
        assertThatThrownBy(() -> consumers.run(EventConsumers.Event.LessonBooked, "{\"reconcile\":\"" + coachId + "\"}", "x"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(EventConsumers.reconcileRequest("{\"detail\":{}}")).isNull();
    }

    // ------------------------------------------------------------------------------- the correlation ID (Batch 32b)

    private static String withRequestId(String image, String requestId) {
        return image.replaceFirst("\\{", "{\"requestId\":{\"S\":\"" + requestId + "\"},");
    }

    @Test
    void theRunTakesTheRecordsRequestIdSoItsOwnWritesKeepIt() {
        String coachId = coach();
        link(coachId, "2026-11-09T15:00:00Z");
        String approved = record("MODIFY", "COACH#" + coachId, "STUDENT#s1",
                withRequestId(student(coachId, "ACTIVE"), "api-req-7"), student(coachId, "PENDING"));
        consumers.run(EventConsumers.Event.StudentChanged, approved, "lambda-1");

        var link = fixture.clients.forSetup().getItem(builder -> builder.tableName(fixture.table).consistentRead(true).key(Map.of(
                "PK", AttributeValue.fromS("CLIENT#f1"), "SK", AttributeValue.fromS("STUDENT#" + coachId + "#s1")))).item();
        assertThat(link.get("requestId").s()).isEqualTo("api-req-7");
        assertThat(log.only("StudentChanged").requestId()).isEqualTo("api-req-7"); // the access log line too
        assertThat(RequestIds.current()).isNull(); // ended with the run
    }

    @Test
    void aRecordWithNoRequestIdRunsUnderTheFunctionsOwnIdAndItEndsEvenOnFailure() {
        String coachId = coach();
        List<String> seen = new ArrayList<>();
        EventConsumers failing = new EventConsumers("bladebook-dev-consumer-student-link", fixture.clients, fixture.table, email -> {
            seen.add(RequestIds.current());
            throw new IllegalStateException("SES is unavailable");
        }, new NotificationService.Links("https://app.bladebook.test", "https://family.bladebook.test"), Clock.fixed(NOW, ZoneOffset.UTC));
        link(coachId, "2026-11-09T15:00:00Z");
        // A removal has no new image, so nothing carries the ID of the request that removed it.
        assertThatThrownBy(() -> failing.run(EventConsumers.Event.StudentChanged,
                record("REMOVE", "COACH#" + coachId, "STUDENT#s1", null, student(coachId, "PENDING")), "lambda-9"));
        assertThat(seen).containsExactly("bladebook-dev-consumer-student-link:lambda-9");
        assertThat(RequestIds.current()).isNull();
    }

    @Test
    void eachRunLogsOneLineWithItsEventTypeIdAndInternalIds() {
        String coachId = coach();
        link(coachId, "2026-11-09T15:00:00Z");
        try (LogCapture lines = LogCapture.on(EventConsumers.class)) {
            consumers.run(EventConsumers.Event.StudentChanged, record("MODIFY", "COACH#" + coachId, "STUDENT#s1",
                    withRequestId(student(coachId, "ACTIVE"), "api-req-7"), student(coachId, "PENDING")), "lambda-1");
            assertThat(lines.lines).hasSize(1);
            LogCapture.Seen line = lines.lines.get(0);
            assertThat(line.requestId()).isEqualTo("api-req-7");
            assertThat(line.eventType()).isEqualTo("StudentChanged");
            assertThat(line.ids()).isEqualTo(Map.of("coachId", coachId));
            assertThat(line.message()).startsWith("StudentChanged: ");
        }
        assertThat(LogContext.eventType()).isNull(); // ended with the run
    }

    @Test
    void aReconcileKeepsTheIdOfWhatAskedForIt() {
        assertThat(EventConsumers.correlationId("{\"reconcile\":\"c1\",\"requestId\":\"sched-drift-check:abc\"}", null,
                "f", "lambda-1")).isEqualTo("sched-drift-check:abc");
        assertThat(EventConsumers.correlationId("{\"reconcile\":\"c1\"}", null, "f", "lambda-1")).isEqualTo("f:lambda-1");
    }
}
