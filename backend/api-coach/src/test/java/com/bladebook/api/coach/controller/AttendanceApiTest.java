package com.bladebook.api.coach.controller;

import com.bladebook.core.domain.Acceptance;
import com.bladebook.api.coach.LocalDynamo;
import com.bladebook.api.coach.security.TestTokenStub;
import com.bladebook.core.auth.SessionCheck;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.FamilyRepository;
import com.bladebook.core.domain.RegistrationRules;
import com.bladebook.core.data.CodeRepository;
import com.bladebook.core.data.LinkedSkater;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.StudentRepository;
import com.bladebook.core.data.SyncRepository;
import com.bladebook.core.data.TenantClients;
import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.CoachName;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.IceType;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.ScheduleChange;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.SkatingOrg;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The rinkside page and the Lessons page over HTTP (Batch 7). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"local", "stub-tokens"})
class AttendanceApiTest {

    @DynamicPropertySource
    static void dynamo(DynamicPropertyRegistry registry) {
        LocalDynamo.register(registry);
    }

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final ZoneId CHICAGO = ZoneId.of("America/Chicago");

    @LocalServerPort
    int port;

    @Autowired
    TestTokenStub stub;

    @Autowired
    TenantClients clients;

    @Value("${bladebook.table}")
    String table;

    @Value("${bladebook.auth.coach-app-client-id}")
    String coachClient;

    private String email;
    private String token;
    private AccessContext dana;
    private String ava;
    private LocalDate today;
    private LocalTime started;
    private ClientContext family;
    private LinkedSkater linked;

    record Res(int status, JsonNode body) {
        String s(String field) {
            JsonNode node = body.get(field);
            return node == null || node.isNull() ? null : node.asString();
        }
    }

    private Res call(String method, String path, String bearer, String json) throws IOException, InterruptedException {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json))
                .header("Content-Type", "application/json");
        if (bearer != null) {
            builder.header("Authorization", "Bearer " + bearer);
            String access = stub.accessToken(bearer);
            if (access != null) {
                builder.header(SessionCheck.HEADER, access);
            }
        }
        HttpResponse<String> response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(response.statusCode(),
                response.body().isEmpty() ? JSON.createObjectNode() : JSON.readTree(response.body()));
    }

    /** A coach with one skater booked into a lesson that started a few minutes ago, today in Chicago. */
    @BeforeEach
    void setUp() throws Exception {
        email = "coach-" + UUID.randomUUID() + "@example.com";
        token = stub.coachToken(email);
        String code = call("POST", "/api/coach/signup", token, "{\"acceptance\":" + SignupAcceptance.json() + ",\"firstName\":\"Dana\",\"lastName\":\"Whitfield\",\"useLoginEmail\":true,"
                + "\"phone\":\"(205) 555-0142\",\"coachTimezone\":\"America/Chicago\",\"currency\":\"USD\",\"latePayments\":{\"feeOn\":false,\"blockOn\":false},\"paymentTypes\":[]}").body().get("coachCode").asString();
        // The coach's ID is the token's subject, as Cognito's would be.
        String coachId = JSON.readTree(java.util.Base64.getUrlDecoder().decode(token.split("\\.")[1])).get("sub").asString();
        dana = new AccessContext(coachId);

        ZonedDateTime now = ZonedDateTime.now(CHICAGO);
        today = now.toLocalDate();
        started = now.toLocalTime().minusMinutes(5).withSecond(0).withNano(0);
        if (started.isAfter(now.toLocalTime())) { // just after midnight: use a time a minute in
            started = LocalTime.MIDNIGHT;
        }
        Instant startsAt = today.atTime(started).atZone(CHICAGO).toInstant();
        // Opened as if before it started, then booked, as booking needs a time that hasn't started.
        LessonTime lessonTime = new LessonTime(today, started, startsAt, "America/Chicago", 30, 5000, "USD", 0, 24, 1, 0, 1,
                IceType.PUBLIC, 1, LessonTime.Status.OPEN);
        new ScheduleRepository(clients, table).apply(dana, new ScheduleChange(List.of(lessonTime), List.of(), List.of()));

        family = new ClientContext(UUID.randomUUID().toString());
        Skater skater = new Skater(UUID.randomUUID().toString(), "Ava Park", true, SkatingOrg.USFS, "1234567");
        ava = skater.studentId();
        FamilyProfile familyProfile = new FamilyProfile(family.clientId(), "Sarah", "Park", "sarah@example.com", "(205) 555-0196",
                ClientRelationship.GUARDIAN, Instant.now());
        StudentRecord student = new StudentRecord(coachId, ava, family.clientId(), StudentStatus.PENDING, skater.name(), true,
                ClientRelationship.GUARDIAN, "Sarah Park", "sarah@example.com", "(205) 555-0196", SkatingOrg.USFS, "1234567",
                Instant.now());
        // Registration resolves the code in the family's session, as RegistrationService does (I30).
        CodeRepository.Found coach = new CodeRepository(clients, table).resolve(family, RegistrationRules.code(code)).orElseThrow();
        new FamilyRepository(clients, table).register(family, new Acceptance("1.0", "1.0", Instant.now()), familyProfile, List.of(skater), List.of(student), List.of(coach));
        new StudentRepository(clients, table).approve(dana, ava);
        new SyncRepository(clients, table).setLinkStatus(family.clientId(), coachId, ava, StudentStatus.ACTIVE);
        linked = new ClientLinks(clients, table).requireActive(family, coachId, ava);
        BookingRepository bookings = new BookingRepository(clients, table);
        bookings.book(family, linked, bookings.times(family, linked.coach(), today, today).get(0), UUID.randomUUID().toString(),
                startsAt.minusSeconds(3600));
    }

    private String outcome(String outcome, Instant at) {
        return "{\"date\":\"" + today + "\",\"startTime\":\"" + started + "\",\"studentId\":\"" + ava + "\",\"outcome\":\"" + outcome
                + "\",\"outcomeAt\":\"" + at + "\"}";
    }

    /** Batch 39: the keep-or-cancel question over HTTP; the block reaches the family's link through the local stream. */
    @Test
    void theCoachAnswersAboutABlockedFamilysLessons() throws Exception {
        LocalDate tomorrow = today.plusDays(1);
        LessonTime next = new LessonTime(tomorrow, LocalTime.of(10, 0), tomorrow.atTime(10, 0).atZone(CHICAGO).toInstant(),
                "America/Chicago", 30, 5000, "USD", 0, 24, 1, 0, 1, IceType.PUBLIC, 1, LessonTime.Status.OPEN);
        new ScheduleRepository(clients, table).apply(dana, new ScheduleChange(List.of(next), List.of(), List.of()));
        BookingRepository bookings = new BookingRepository(clients, table);
        bookings.book(family, linked, bookings.times(family, linked.coach(), tomorrow, tomorrow).get(0), UUID.randomUUID().toString(),
                Instant.now());
        assertThat(call("GET", "/api/coach/booking-blocks", token, null).body().get("families")).isEmpty();
        BookingBlockRepository.Coach blocks = new BookingBlockRepository(clients, table).of(dana);
        blocks.start(blocks.family(family.clientId()).orElseThrow(), Instant.now(), 1, null);

        JsonNode asked = call("GET", "/api/coach/booking-blocks", token, null).body().get("families").get(0);
        assertThat(asked.get("skaters")).anySatisfy(skater -> {
            assertThat(skater.get("name").asString()).isEqualTo("Ava P.");
            assertThat(skater.get("lessons").asInt()).isEqualTo(1);
        });
        assertThat(asked.toString()).doesNotContain("Sarah Park");
        assertThat(asked.toString()).doesNotContain(family.clientId());
        Res cancelled = call("POST", "/api/coach/booking-blocks/cancel", token, "{\"studentId\":\"" + ava + "\"}");
        assertThat(cancelled.status()).isEqualTo(200);
        assertThat(cancelled.body().get("lessonsCancelled").asInt()).isEqualTo(1);
        assertThat(call("GET", "/api/coach/booking-blocks", token, null).body().get("families")).isEmpty();
        assertThat(call("POST", "/api/coach/booking-blocks/keep", token, "{\"studentId\":\"" + ava + "\"}").status()).isEqualTo(409);
        assertThat(new FamilyRepository(clients, table).account(family).orElseThrow().links())
                .allSatisfy(link -> assertThat(link.bookingPaused()).isTrue());
        assertThat(call("GET", "/api/coach/booking-blocks", null, null).status()).isEqualTo(401);
    }

    /** The coach website's Today page (Batch 22): the same lesson, with its price, counted this week and as unpaid. */
    @Test
    void theTodayPageListsTheLessonAndCountsItThisWeekAndUnpaid() throws Exception {
        Res day = call("GET", "/api/coach/today", token, null);
        assertThat(day.status()).isEqualTo(200);
        assertThat(day.s("today")).isEqualTo(today.toString());
        assertThat(day.s("currency")).isEqualTo("USD");
        assertThat(day.s("nextLessonDate")).isNull();
        JsonNode lesson = day.body().get("lessons").get(0);
        assertThat(lesson.get("startTime").asString()).isEqualTo(started.toString());
        assertThat(lesson.get("held").asBoolean()).isFalse();
        assertThat(lesson.get("next").asBoolean()).isFalse();   // it has started
        JsonNode skater = lesson.get("skaters").get(0);
        assertThat(skater.get("name").asString()).isEqualTo("Ava Park");
        assertThat(skater.get("amountMinor").asInt()).isEqualTo(5000);
        assertThat(skater.get("attendance").asString()).isEqualTo("BOOKED");
        assertThat(day.body().get("week").get("count").asInt()).isEqualTo(1);
        assertThat(day.body().get("week").get("amounts").get("USD").asLong()).isEqualTo(5000);
        assertThat(day.body().get("unpaid").get("count").asInt()).isEqualTo(1);
        assertThat(day.body().get("unpaid").get("amounts").get("USD").asLong()).isEqualTo(5000);

        assertThat(call("GET", "/api/coach/today", null, null).status()).isEqualTo(401);
    }

    @Test
    void todayRecordAndTheLessonsPageCorrection() throws Exception {
        Res day = call("GET", "/api/coach/rinkside/today", token, null);
        assertThat(day.status()).isEqualTo(200);
        assertThat(day.s("today")).isEqualTo(today.toString());
        JsonNode skater = day.body().get("lessons").get(0).get("skaters").get(0);
        assertThat(skater.get("shortName").asString()).isEqualTo("Ava P.");
        assertThat(skater.get("status").asString()).isEqualTo("BOOKED");

        Instant tap = Instant.now().minusSeconds(30);
        Res rec = call("POST", "/api/coach/rinkside/attendance", token, outcome("CHECKED_IN", tap));
        assertThat(rec.status()).isEqualTo(200);
        assertThat(rec.s("status")).isEqualTo("CHECKED_IN");
        assertThat(Instant.parse(rec.s("outcomeAt"))).isEqualTo(tap);

        Res list = call("GET", "/api/coach/lessons?from=" + today + "&to=" + today, token, null);
        assertThat(list.body()).hasSize(1);
        assertThat(list.body().get(0).get("skater").get("fullName").asString()).isEqualTo("Ava Park");

        Res fixed = call("PUT", "/api/coach/lessons/attendance", token, outcome("NO_SHOW", tap));
        assertThat(fixed.s("status")).isEqualTo("NO_SHOW");
    }

    @Test
    void theCancelledTabAnswersAPageEvenWhenNothingWasCancelled() throws Exception {
        Res page = call("GET", "/api/coach/lessons/cancelled?from=" + today + "&to=" + today + "&page=0", token, null);
        assertThat(page.status()).isEqualTo(200);
        assertThat(page.body().get("rows")).isEmpty();
        assertThat(page.body().get("total").asInt()).isZero();
        assertThat(page.body().get("pages").asInt()).isEqualTo(1);

        Res backwards = call("GET", "/api/coach/lessons/cancelled?from=" + today + "&to=" + today.minusDays(1), token, null);
        assertThat(backwards.status()).isEqualTo(400);
        assertThat(backwards.s("message")).isEqualTo("The end date is before the start date.");
    }

    @Test
    void aWrongClockIsRefusedAndContactDetailsAreFetchedForATap() throws Exception {
        Res wrong = call("POST", "/api/coach/rinkside/attendance", token, outcome("CHECKED_IN", Instant.now().plus(Duration.ofDays(2))));
        assertThat(wrong.status()).isEqualTo(400);
        assertThat(wrong.s("message")).isEqualTo("The phone’s time didn’t match the lesson, so it couldn’t be recorded.");

        Res contact = call("GET", "/api/coach/rinkside/contact/" + ava, token, null);
        assertThat(contact.status()).isEqualTo(200);
        assertThat(contact.s("clientName")).isEqualTo("Sarah Park");
        assertThat(contact.s("phone")).isEqualTo("(205) 555-0196");
    }

    @Test
    void theRinksidePageKeepsAFourHourSessionAndTheWebsiteSixtyMinutes() throws Exception {
        String twoHours = stub.token(email, List.of("Coach"), coachClient, Instant.now().minus(Duration.ofHours(2)));
        assertThat(call("GET", "/api/coach/rinkside/today", twoHours, null).status()).isEqualTo(200);
        Res site = call("GET", "/api/coach/lessons?from=" + today + "&to=" + today, twoHours, null);
        assertThat(site.status()).isEqualTo(401);
        assertThat(site.s("error")).isEqualTo("SIGN_IN_AGAIN");
        String fiveHours = stub.token(email, List.of("Coach"), coachClient, Instant.now().minus(Duration.ofHours(5)));
        assertThat(call("GET", "/api/coach/rinkside/today", fiveHours, null).status()).isEqualTo(401);
    }

    @Test
    void paymentsListMarkPaidWaiveAndUndo() throws Exception {
        Res list = call("GET", "/api/coach/payments?from=" + today + "&to=" + today, token, null);
        assertThat(list.status()).isEqualTo(200);
        assertThat(list.body().get("rows")).hasSize(1);
        JsonNode row = list.body().get("rows").get(0);
        assertThat(row.get("amountMinor").asInt()).isEqualTo(5000);
        assertThat(row.get("status").asString()).isEqualTo("UNPAID");
        assertThat(list.body().get("totals").get("unpaid").get("USD").asLong()).isEqualTo(5000);
        assertThat(list.body().get("choices").get(0).asString()).isEqualTo("OTHER");
        assertThat(list.body().get("thisYear").asInt()).isEqualTo(java.time.LocalDate.now(java.time.ZoneId.of("America/Chicago")).getYear());
        assertThat(row.path("closedYear").isNumber()).isFalse();             // unpaid: no closed year to warn about
        assertThat(row.get("viewOnly").isBoolean()).isTrue();
        assertThat(row.get("viewOnly").asBoolean()).isFalse();                // today's lesson: editable (Batch 27)

        String lesson = "{\"date\":\"" + today + "\",\"startTime\":\"" + started + "\",\"studentId\":\"" + ava + "\",\"paidVia\":\"OTHER\",\"paidViaOther\":\"Zelle\"";
        String unpaid = lesson + ",\"seen\":{\"status\":\"UNPAID\",\"paidAt\":null,\"paidVia\":null}}";
        Res paid = call("POST", "/api/coach/payments/paid", token, unpaid);
        assertThat(paid.s("status")).isEqualTo("PAID");
        assertThat(paid.s("paidVia")).isEqualTo("OTHER");
        assertThat(paid.s("paidViaOther")).isEqualTo("Zelle");
        assertThat(paid.body().path("closedYear").isNumber()).isFalse();     // paid this year
        String paidSeen = lesson + ",\"seen\":{\"status\":\"PAID\",\"paidAt\":\"" + paid.s("paidAt") + "\",\"paidVia\":\"OTHER\"}}";
        // A second window that still shows it unpaid: refused, so its page reloads (no silent overwrite).
        Res stale = call("POST", "/api/coach/payments/paid", token, unpaid);
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.s("message")).isEqualTo("This lesson changed in another window. Reload the page and try again.");
        assertThat(call("POST", "/api/coach/payments/waive", token, paidSeen).status()).isEqualTo(409);
        assertThat(call("POST", "/api/coach/payments/undo", token, paidSeen).s("status")).isEqualTo("UNPAID");
        assertThat(call("POST", "/api/coach/payments/waive", token, unpaid).s("status")).isEqualTo("WAIVED");
        Res again = call("POST", "/api/coach/payments/undo", token, lesson + ",\"seen\":{\"status\":\"WAIVED\"}}");
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.s("message")).isEqualTo("A waived lesson can’t be changed.");
        assertThat(call("POST", "/api/coach/payments/undo", token, lesson + "}").status()).isEqualTo(400);   // no status shown
    }

    // ------------------------------------------- the Week tab (Batch 23)

    @Test
    void theWeekTabListsWhatCanBeCancelledAndCancelsPickedLessonsAsOneBatch() throws Exception {
        // A second lesson later today, booked by the same family. Too close to midnight there's no later today: skipped.
        LocalTime later = started.plusMinutes(90).withMinute(0);
        org.junit.jupiter.api.Assumptions.assumeTrue(later.isAfter(started) && later.isBefore(LocalTime.of(23, 0)));
        Instant laterAt = today.atTime(later).atZone(CHICAGO).toInstant();
        new ScheduleRepository(clients, table).apply(dana, new ScheduleChange(List.of(new LessonTime(today, later, laterAt, "America/Chicago",
                45, 5000, "USD", 0, 24, 1, 0, 1, IceType.PUBLIC, 1, LessonTime.Status.OPEN)), List.of(), List.of()));
        BookingRepository bookings = new BookingRepository(clients, table);
        bookings.book(family, linked, bookings.times(family, linked.coach(), today, today).stream()
                .filter(lessonTime -> lessonTime.startTime().equals(later)).findFirst().orElseThrow(),
                UUID.randomUUID().toString(), Instant.now());

        Res week = call("GET", "/api/coach/rinkside/week", token, null);
        assertThat(week.status()).isEqualTo(200);
        assertThat(week.s("today")).isEqualTo(today.toString());
        LocalDate sunday = LocalDate.parse(week.s("weekStart"));
        assertThat(sunday.getDayOfWeek()).isEqualTo(java.time.DayOfWeek.SUNDAY);
        assertThat(week.body().get("days")).hasSize(7 - (int) java.time.temporal.ChronoUnit.DAYS.between(sunday, today));
        JsonNode first = week.body().get("days").get(0);
        assertThat(first.get("started").asInt()).isEqualTo(1);              // the lesson from setUp
        assertThat(first.get("lessons")).hasSize(1);
        JsonNode lesson = first.get("lessons").get(0);
        assertThat(lesson.get("startTime").asString()).isEqualTo(later.toString());
        assertThat(lesson.get("durationMinutes").asInt()).isEqualTo(45);
        assertThat(lesson.get("skaters").get(0).get("shortName").asString()).isEqualTo("Ava P.");
        assertThat(lesson.get("skaters").get(0).get("familyName").asString()).isEqualTo("Sarah Park");
        assertThat(lesson.get("skaters").get(0).get("familyId").asString()).isEqualTo(family.clientId());

        // Only a lesson, a day or the week (owner, 2026-11-16): lessons on two days are refused; one lesson is cancelled and held.
        Res twoDays = call("POST", "/api/coach/rinkside/cancel", token, "{\"scope\":\"SELECTION\",\"picks\":["
                + "{\"date\":\"" + today + "\",\"startTime\":\"" + later + "\",\"after\":\"HOLD\"},"
                + "{\"date\":\"" + today.plusDays(1) + "\",\"startTime\":\"" + later + "\",\"after\":\"HOLD\"}]}");
        assertThat(twoDays.status()).isEqualTo(400);
        assertThat(twoDays.s("message")).isEqualTo("Choose a lesson, a day or the rest of the week.");
        Res done = call("POST", "/api/coach/rinkside/cancel", token, "{\"scope\":\"LESSON\",\"picks\":["
                + "{\"date\":\"" + today + "\",\"startTime\":\"" + later + "\",\"after\":\"HOLD\"}]}");
        assertThat(done.status()).isEqualTo(200);
        assertThat(done.body().get("cancelled").asInt()).isEqualTo(1);
        assertThat(done.body().get("held").asInt()).isEqualTo(1);
        assertThat(done.body().get("families").asInt()).isEqualTo(1);
        assertThat(call("GET", "/api/coach/rinkside/week", token, null).body().get("days").get(0).get("lessons")).isEmpty();
    }

    @Test
    void theWeekTabKeepsTheRinksideSessionAndRefusesAFamily() throws Exception {
        String twoHours = stub.token(email, List.of("Coach"), coachClient, Instant.now().minus(Duration.ofHours(2)));
        assertThat(call("GET", "/api/coach/rinkside/week", twoHours, null).status()).isEqualTo(200);
        String family = stub.token(email, List.of("Client"), coachClient, Instant.now());
        assertThat(call("GET", "/api/coach/rinkside/week", family, null).status()).isEqualTo(403);
    }
}
