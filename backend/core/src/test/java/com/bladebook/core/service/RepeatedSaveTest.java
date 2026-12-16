package com.bladebook.core.service;

import com.bladebook.core.accesslog.RequestIds;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.RequestIdStamp;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.ShareRepository;
import com.bladebook.core.domain.BlockTemplate;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.IceType;
import com.bladebook.core.events.EventConsumers;
import com.bladebook.core.events.EventConsumers.Event;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Saving the same thing twice changes nothing the second time (ADR-010 d8, Batch 32b ruling 3). With a {@code requestId}
 * on every write, an identical save now changes the item, so DynamoDB writes a stream record for it and the
 * {@code FamilyChanged}, {@code ScheduleChanged}, {@code LessonBooked} and {@code SharedLessonChanged} rules fire again.
 * Each test makes a save through the services as an API request would, then makes it again with a new request ID, and
 * shows the second one reached the consumers and did nothing: no email, and no item changed but for its
 * {@code requestId}. A save that writes nothing when nothing changed (a check-in recorded again) makes no record at all.
 *
 * <p>The stream is played as DynamoDB writes it: a record for each item that changed since the last look, with its old
 * and new images, handed to each consumer whose EventBridge rule ({@code infra/lib/consumers.ts}) matches it, through
 * {@link EventConsumers} as on AWS, until the consumers' own writes stop. Several writes to one item between two looks
 * are one record here; on AWS each is a record, and each consumer already runs safely twice.
 */
class RepeatedSaveTest {

    /** Monday, November 9, 2026, 9:00 AM in Chicago. */
    private static final Instant START = Instant.parse("2026-11-09T15:00:00Z");
    private static final LocalDate MONDAY = LocalDate.of(2026, 11, 16);
    private static final LocalTime SIX = LocalTime.of(6, 0);
    private static final String DANA = "7K2Q-M9XT";
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final int MAX_ROUNDS = 6;

    private final AtomicReference<Instant> now = new AtomicReference<>(START);
    private final AtomicInteger requests = new AtomicInteger();
    private final AtomicInteger deliveries = new AtomicInteger();
    private final List<Event> delivered = new ArrayList<>();
    private FamilyTestSupport support;
    private LocalOutbox outbox;
    private EventConsumers consumers;
    private ScheduleRepository scheduleRepo;
    private BookingService booking;
    private AttendanceService attendance;
    private AccessContext dana;
    private ClientContext park;
    private String ava;
    private String miaShareCode;
    private Map<List<String>, Map<String, AttributeValue>> seen = Map.of();

    @BeforeEach
    void setUp() {
        support = new FamilyTestSupport();
        Clock clock = new Clock() {
            @Override public ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(ZoneId zone) { return this; }
            @Override public Instant instant() { return now.get(); }
        };
        outbox = new LocalOutbox(clock);
        consumers = new EventConsumers("bladebook-dev-consumer", support.f.clients, support.f.table, outbox,
                new NotificationService.Links("https://app.bladebook.test/", "https://family.bladebook.test"), clock);
        scheduleRepo = new ScheduleRepository(support.f.clients, support.f.table);
        BookingRepository bookingRepo = new BookingRepository(support.f.clients, support.f.table);
        ShareRepository shareRepo = new ShareRepository(support.f.clients, support.f.table);
        booking = new BookingService(new ClientLinks(support.f.clients, support.f.table), bookingRepo, support.families, shareRepo,
                clock, new InviteSyncService(shareRepo));
        attendance = new AttendanceService(new AttendanceRepository(support.f.clients, support.f.table), scheduleRepo,
                support.studentRepo, support.coaches, new CancellationRepository(support.f.clients, support.f.table), clock);

        // Coach Dana teaches Mondays 6:00-8:00; the Parks and the Chens sign up and she approves their skaters.
        dana = support.coach("Dana", DANA);
        asRequest(this::saveWeek);
        ClientContext chen = FamilyTestSupport.newFamily();
        park = FamilyTestSupport.newFamily();
        asRequest(() -> support.registration.register(park, "sarah@example.com", FamilyTestSupport.guardian(List.of(DANA),
                FamilyTestSupport.kid("Ava Park", DANA))));
        asRequest(() -> support.registration.register(chen, "grace@example.com", FamilyTestSupport.guardian(List.of(DANA),
                FamilyTestSupport.kid("Mia Chen", DANA))));
        deliver();
        asRequest(() -> support.studentRepo.list(dana).forEach(student -> support.studentRepo.approve(dana, student.studentId())));
        deliver();
        ava = support.familyService.view(park).skaters().get(0).studentId();
        miaShareCode = support.familyService.view(chen).skaters().get(0).shareCode();
        assertThat(miaShareCode).as("issued by consumer-family-sync").isNotNull();
        outbox.clear();
    }

    @Test
    void aFamilySavingItsDetailsUnchangedChangesNothingMore() {
        FamilyService.Contact contact = support.familyService.view(park).contact();
        assertTheRepeatChangesNothing(List.of(Event.FamilyChanged), () -> support.familyService.updateContact(park,
                contact.firstName(), contact.lastName(), contact.phone()));
    }

    @Test
    void aCoachSavingTheSameWeekChangesNoLessonAndEmailsNobody() {
        asRequest(() -> booking.book(park, BookingRequest.parse(dana.coachId(), ava, "6f1d2c3b-0000-4000-8000-000000000001",
                List.of(new BookingRequest.PickInput(MONDAY.toString(), "06:00"))), null));
        deliver();
        outbox.clear();
        assertTheRepeatChangesNothing(List.of(Event.ScheduleChanged), this::saveWeek, "SCHEDULE#DEFAULT");
    }

    @Test
    void aSharedBookingSentAgainSendsNoSecondConfirmationOrInvitation() {
        BookingRequest request = BookingRequest.parse(dana.coachId(), ava, "6f1d2c3b-0000-4000-8000-000000000002",
                List.of(new BookingRequest.PickInput(MONDAY.toString(), "06:00")));
        asRequest(() -> booking.book(park, request, miaShareCode));
        deliver();
        assertThat(outbox.list()).as("the first time: a confirmation and an invitation").isNotEmpty();
        assertTheRepeatChangesNothing(List.of(Event.LessonBooked, Event.SharedLessonChanged),
                () -> booking.book(park, request, miaShareCode));
    }

    @Test
    void aCheckInRecordedAgainWritesNothingSoNothingRunsAgain() {
        asRequest(() -> booking.book(park, BookingRequest.parse(dana.coachId(), ava, "6f1d2c3b-0000-4000-8000-000000000003",
                List.of(new BookingRequest.PickInput(MONDAY.toString(), "06:00"))), null));
        deliver();
        now.set(Instant.parse("2026-11-16T12:05:00Z"));
        String checkedInAt = now.get().toString();
        asRequest(() -> attendance.record(dana, MONDAY, SIX, ava, "CHECKED_IN", checkedInAt));
        deliver();
        assertThat(outbox.list()).as("the first time: the payment reminder").isNotEmpty();
        outbox.clear();
        Map<List<String>, Map<String, AttributeValue>> before = table();

        // The seat already says CHECKED_IN at that time, so the second record isn't written: no stream record at all.
        asRequest(() -> attendance.record(dana, MONDAY, SIX, ava, "CHECKED_IN", checkedInAt));

        assertThat(deliver()).isZero();
        assertThat(outbox.list()).isEmpty();
        assertThat(table()).isEqualTo(before);
    }

    // ------------------------------------------------------------------------------------------------ the check

    /**
     * Makes the save as a request, lets the consumers act, then makes it again as a new request: that one must reach
     * the consumers, including those for {@code events}, and change nothing. {@code versioned} names items whose version
     * the save itself moves on.
     */
    private void assertTheRepeatChangesNothing(List<Event> events, Runnable save, String... versioned) {
        asRequest(save);
        deliver();
        outbox.clear();
        Map<List<String>, Map<String, AttributeValue>> before = comparable(table(), versioned);

        delivered.clear();
        asRequest(save);
        deliver();

        assertThat(delivered).as("the consumers the repeat reached").containsAll(events);
        assertThat(outbox.list()).as("emails sent by the repeat").isEmpty();
        assertThat(comparable(table(), versioned)).as("items, but for their requestId").isEqualTo(before);
    }

    private void asRequest(Runnable save) {
        RequestIds.begin("api-req-" + requests.incrementAndGet());
        try {
            save.run();
        } finally {
            RequestIds.end();
        }
    }

    private void saveWeek() {
        new ScheduleService(scheduleRepo, support.coaches).save(dana,
                scheduleRepo.findDefault(dana).map(week -> week.scheduleVersion()).orElse(0L),
                List.of(new BlockTemplate(1, "Morning ice", SIX, LocalTime.of(8, 0), 30, 5000, 2, IceType.BFSC_FREESTYLE,
                        EnumSet.of(DayOfWeek.MONDAY), Map.of())));
    }

    private Map<List<String>, Map<String, AttributeValue>> comparable(Map<List<String>, Map<String, AttributeValue>> items,
                                                                    String... versioned) {
        Set<String> moved = Set.of(versioned);
        Map<List<String>, Map<String, AttributeValue>> out = new TreeMap<>(RepeatedSaveTest::byKey);
        items.forEach((key, item) -> {
            Map<String, AttributeValue> copy = new TreeMap<>(item);
            copy.remove(RequestIdStamp.ATTRIBUTE);
            if (moved.contains(key.get(1))) {
                copy.remove("scheduleVersion");
            }
            out.put(key, copy);
        });
        return out;
    }

    private static int byKey(List<String> left, List<String> right) {
        int byPartition = left.get(0).compareTo(right.get(0));
        return byPartition != 0 ? byPartition : left.get(1).compareTo(right.get(1));
    }

    // ------------------------------------------------------------------------------------------------ the stream

    /** Plays the stream until the consumers stop writing; returns how many records it handed them. */
    private int deliver() {
        int before = deliveries.get();
        for (int round = 0; round < MAX_ROUNDS; round++) {
            Map<List<String>, Map<String, AttributeValue>> current = table();
            Set<List<String>> keys = new HashSet<>(seen.keySet());
            keys.addAll(current.keySet());
            Map<List<String>, Map<String, AttributeValue>> previous = seen;
            seen = current;
            boolean changed = false;
            for (List<String> key : keys) {
                Map<String, AttributeValue> oldImage = previous.get(key);
                Map<String, AttributeValue> newImage = current.get(key);
                if (oldImage != null && oldImage.equals(newImage)) {
                    continue; // DynamoDB writes no record for an item that didn't change
                }
                changed = true;
                String change = oldImage == null ? "INSERT" : newImage == null ? "REMOVE" : "MODIFY";
                for (Event event : eventsFor(change, key.get(0), key.get(1), oldImage, newImage)) {
                    consumers.run(event, record(change, key, oldImage, newImage), "lambda-" + deliveries.incrementAndGet());
                    delivered.add(event);
                }
            }
            if (!changed) {
                return deliveries.get() - before;
            }
        }
        throw new AssertionError("the consumers were still writing after " + MAX_ROUNDS + " rounds");
    }

    /** The rules in {@code infra/lib/consumers.ts} ({@code EVENT_PATTERNS}), on one record. */
    static List<Event> eventsFor(String change, String pk, String sk, Map<String, AttributeValue> oldImage,
                                 Map<String, AttributeValue> newImage) {
        boolean written = !change.equals("REMOVE");
        boolean coach = pk.startsWith("COACH#");
        List<Event> events = new ArrayList<>();
        if (written && coach && sk.startsWith("BOOKED#")) {
            events.add(Event.LessonBooked);
        }
        if (written && coach && sk.startsWith("SEAT#") && becomes(oldImage, newImage, "seatStatus", "CHECKED_IN")) {
            events.add(Event.CheckInRecorded);
        }
        if (coach && (sk.startsWith("SCHEDULE#DEFAULT") || sk.startsWith("SCHEDULE#DATE#"))) {
            events.add(Event.ScheduleChanged);
        }
        if (written && coach && sk.startsWith("CHANGEBATCH#") && becomes(oldImage, newImage, "executionStatus", "EXECUTED")) {
            events.add(Event.LessonsChanged);
        }
        if (coach && sk.startsWith("STUDENT#") && "PENDING".equals(string(oldImage, "studentStatus"))
                && (change.equals("REMOVE") || change.equals("MODIFY") && "ACTIVE".equals(string(newImage, "studentStatus")))) {
            events.add(Event.StudentChanged);
        }
        if (written && pk.startsWith("CLIENT#") && (sk.equals("PROFILE") || sk.startsWith("SKATER#"))) {
            events.add(Event.FamilyChanged);
        }
        boolean seatKey = sk.startsWith("SEAT#") || sk.startsWith("SEATEND#");
        boolean markerKey = sk.startsWith("BOOKED#") || sk.startsWith("JOINED#") || sk.startsWith("ENDED#");
        boolean leaveOnLesson = sk.startsWith("LESSON#") && (hasLeave(newImage) || hasLeave(oldImage));
        if (coach && (seatKey || written && markerKey || leaveOnLesson)) {
            events.add(Event.SharedLessonChanged);
        }
        return events;
    }

    private static boolean becomes(Map<String, AttributeValue> oldImage, Map<String, AttributeValue> newImage, String attribute,
                                   String value) {
        return value.equals(string(newImage, attribute)) && !value.equals(string(oldImage, attribute));
    }

    private static String string(Map<String, AttributeValue> image, String attribute) {
        return image == null || !image.containsKey(attribute) ? null : image.get(attribute).s();
    }

    private static boolean hasLeave(Map<String, AttributeValue> image) {
        AttributeValue leave = image == null ? null : image.get("pendingLeave");
        return leave != null && leave.hasM() && leave.m().containsKey("leaveId");
    }

    private Map<List<String>, Map<String, AttributeValue>> table() {
        Map<List<String>, Map<String, AttributeValue>> items = new LinkedHashMap<>();
        support.f.clients.forSetup().scanPaginator(builder -> builder.tableName(support.f.table).consistentRead(true)).items()
                .forEach(item -> items.put(List.of(item.get("PK").s(), item.get("SK").s()), item));
        return items;
    }

    // ------------------------------------------------------------------------------------- the record, as JSON

    private String record(String change, List<String> key, Map<String, AttributeValue> oldImage,
                          Map<String, AttributeValue> newImage) {
        ObjectNode event = JSON.createObjectNode();
        event.put("id", "evt-" + (deliveries.get() + 1));
        ObjectNode detail = event.putObject("detail");
        detail.put("eventName", change);
        ObjectNode dynamodb = detail.putObject("dynamodb");
        ObjectNode keys = dynamodb.putObject("Keys");
        keys.putObject("PK").put("S", key.get(0));
        keys.putObject("SK").put("S", key.get(1));
        if (newImage != null) {
            dynamodb.set("NewImage", image(newImage));
        }
        if (oldImage != null) {
            dynamodb.set("OldImage", image(oldImage));
        }
        return event.toString();
    }

    private static ObjectNode image(Map<String, AttributeValue> item) {
        ObjectNode node = JSON.createObjectNode();
        item.forEach((name, value) -> node.set(name, typed(value)));
        return node;
    }

    private static ObjectNode typed(AttributeValue value) {
        ObjectNode node = JSON.createObjectNode();
        if (value.s() != null) {
            node.put("S", value.s());
        } else if (value.n() != null) {
            node.put("N", value.n());
        } else if (value.bool() != null) {
            node.put("BOOL", value.bool());
        } else if (Boolean.TRUE.equals(value.nul())) {
            node.put("NULL", true);
        } else if (value.hasM()) {
            node.set("M", image(value.m()));
        } else if (value.hasL()) {
            ArrayNode list = node.putArray("L");
            value.l().forEach(element -> list.add(typed(element)));
        } else if (value.hasSs()) {
            ArrayNode list = node.putArray("SS");
            value.ss().forEach(list::add);
        } else if (value.hasNs()) {
            ArrayNode list = node.putArray("NS");
            value.ns().forEach(list::add);
        } else {
            throw new IllegalArgumentException("a type this test doesn't write: " + value);
        }
        return node;
    }
}
