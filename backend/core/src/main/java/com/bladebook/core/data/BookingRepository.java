package com.bladebook.core.data;

import com.bladebook.core.domain.AvailableTime;
import com.bladebook.core.domain.BookingOutcome;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.ScheduleBlock;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.StudentStatus;
import com.bladebook.core.domain.WeeklySchedule;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.BatchGetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.BatchGetItemResponse;
import software.amazon.awssdk.services.dynamodb.model.ConditionCheck;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.KeysAndAttributes;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.Select;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.Update;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Booking, on the family path (ADR-MASTER sections 7 and 16). Every read of the coach's partition takes a
 * {@link LinkedCoach} and asks only for named attributes ({@code Select = SPECIFIC_ATTRIBUTES}), and returns
 * nothing unless the family is {@code ACTIVE} with that coach. Every write takes a {@link LinkedSkater}.
 * Nothing here asks for values back, on success or on a failed condition.
 *
 * <p>Lesson-time reads name only what availability needs, never a name or anything about who holds a time.
 * The family's only {@code SEAT#} reads are its own seat by key (retry attribution) and its own seats through
 * GSI1.
 */
public final class BookingRepository {

    /**
     * What a family is told in advance about paying the coach late (Late-Payment Fee.md, decisions 13, 21 and 24; Prevent
     * Booking.md, decision 28). {@code feeMinor} and {@code feeDays} are null with the late-payment fee off;
     * {@code blockDays} with the booking pause off.
     */
    public record LateTerms(Integer feeMinor, String currency, Integer feeDays, Integer blockDays) {
    }

    /** The coach's name, clock, notice period and late-payment settings: public profile fields (read allowlist). */
    public record CoachClock(String firstName, String lastName, String coachTimezone, int requiredNoticeHours, LateTerms late) {
    }

    private static final String LESSON = "LESSON#";
    /**
     * What a family's lesson-time read may name (ADR-MASTER section 16): never {@code pendingLeave}. Batch 11 adds
     * {@code maxSkaters} (read only to say whether a time can be shared) and {@code seatsTaken} (G-26).
     */
    private static final List<String> TIME_FIELDS = List.of("lessonDate", "startTime", "startsAtUtc", "coachTz",
            "durationMinutes", "priceMinor", "currency", "lessonStatus", "shareCount", "joinOrder", "blockSeq", "requiredNoticeHours",
            "maxSkaters", "seatsTaken");

    private final TenantClients clients;
    private final String table;

    public BookingRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** The family's repeating-booking headers, on the same table. */
    public RecurrenceRepository recurrences() {
        return new RecurrenceRepository(clients, table);
    }

    // ------------------------------------------------------------- the coach's side, read

    public Optional<CoachClock> coach(ClientContext ctx, LinkedCoach coach) {
        if (!coach.active()) {
            return Optional.empty();
        }
        Map<String, AttributeValue> item = db(ctx, coach).getItem(get(coach, "PROFILE",
                List.of("firstName", "lastName", "coachTimezone", "requiredNoticeHours", "currency",
                        "latePaymentFeeMinor", "latePaymentFeeDays", "bookingBlockDays"))).item();
        if (item == null || item.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new CoachClock(FamilyItems.readString(item, "firstName"), FamilyItems.readString(item, "lastName"),
                FamilyItems.readString(item, "coachTimezone"), Integer.parseInt(item.get("requiredNoticeHours").n()),
                new LateTerms(number(item, "latePaymentFeeMinor"), FamilyItems.readString(item, "currency"), number(item, "latePaymentFeeDays"),
                        number(item, "bookingBlockDays"))));
    }

    private static Integer number(Map<String, AttributeValue> item, String name) {
        return item.containsKey(name) ? Integer.valueOf(item.get(name).n()) : null;
    }

    /** Lesson times from {@code from} to {@code to} inclusive, in key order: free or taken, and the price. */
    public List<AvailableTime> times(ClientContext ctx, LinkedCoach coach, LocalDate from, LocalDate to) {
        if (!coach.active()) {
            return List.of();
        }
        List<AvailableTime> out = new ArrayList<>();
        for (Map<String, AttributeValue> item : range(ctx, coach, LESSON + from, LESSON + to + "#~", TIME_FIELDS)) {
            out.add(time(item));
        }
        return out;
    }

    /**
     * The lesson times at these keys ({@code LESSON#<date>#<startTime>}), by key: for pricing the family's own
     * lessons on My bookings. Read with the same named attributes as {@link #times}.
     */
    public Map<String, AvailableTime> timesAt(ClientContext ctx, LinkedCoach coach, Collection<String> keys) {
        Map<String, AvailableTime> out = new HashMap<>();
        if (!coach.active() || keys.isEmpty()) {
            return out;
        }
        Map<String, String> names = names(TIME_FIELDS);
        List<String> all = new ArrayList<>(new java.util.LinkedHashSet<>(keys));
        for (int chunkStart = 0; chunkStart < all.size(); chunkStart += 100) {
            List<Map<String, AttributeValue>> want = new ArrayList<>();
            for (String key : all.subList(chunkStart, Math.min(all.size(), chunkStart + 100))) {
                want.add(FamilyItems.key("COACH#" + coach.coachId(), key));
            }
            Map<String, KeysAndAttributes> request = Map.of(table, KeysAndAttributes.builder().keys(want).consistentRead(true)
                    .projectionExpression(String.join(", ", names.keySet())).expressionAttributeNames(names).build());
            while (request != null && !request.isEmpty()) {
                BatchGetItemResponse response = db(ctx, coach)
                        .batchGetItem(BatchGetItemRequest.builder().requestItems(request).build());
                response.responses().getOrDefault(table, List.of()).forEach(item -> {
                    AvailableTime availableTime = time(item);
                    out.put(availableTime.key(), availableTime);
                });
                request = response.hasUnprocessedKeys() && !response.unprocessedKeys().isEmpty() ? response.unprocessedKeys() : null;
            }
        }
        return out;
    }

    /** A coach's time off or special schedule as a family may read it: the kind, the coach's name for it, its dates. */
    public record Special(String kind, String name, LocalDate startDate, LocalDate endDate) {
    }

    /** The coach's time off and special schedules that touch {@code from} to {@code to} (G-24). */
    public List<Special> specials(ClientContext ctx, LinkedCoach coach, LocalDate from, LocalDate to) {
        List<Special> out = new ArrayList<>();
        if (!coach.active()) {
            return out;
        }
        for (Map<String, AttributeValue> item : range(ctx, coach, "SCHEDULE#TEMP#", "SCHEDULE#TEMP#~",
                List.of("tempKind", "scheduleName", "startDate", "endDate"))) {
            LocalDate startDate = LocalDate.parse(FamilyItems.readString(item, "startDate"));
            LocalDate endDate = LocalDate.parse(FamilyItems.readString(item, "endDate"));
            if (!endDate.isBefore(from) && !startDate.isAfter(to)) {
                String kind = FamilyItems.readString(item, "tempKind");
                String name = FamilyItems.readString(item, "scheduleName");
                out.add(new Special(kind, name == null || name.isBlank() ? ("TIME_OFF".equals(kind) ? "Time off" : "Special schedule") : name, startDate, endDate));
            }
        }
        return out;
    }

    /** The coach's weekly schedule, for the block names the booking page shows. */
    public Optional<WeeklySchedule> weekly(ClientContext ctx, LinkedCoach coach) {
        if (!coach.active()) {
            return Optional.empty();
        }
        Map<String, AttributeValue> item = db(ctx, coach).getItem(get(coach, ScheduleRepository.DEFAULT, List.of("days", "scheduleVersion"))).item();
        return item == null || item.isEmpty() ? Optional.empty() : Optional.of(ScheduleRepository.weekly(item));
    }

    /** Date overrides from {@code from} to {@code to}, by date. */
    public Map<LocalDate, List<ScheduleBlock>> overrides(ClientContext ctx, LinkedCoach coach, LocalDate from, LocalDate to) {
        Map<LocalDate, List<ScheduleBlock>> out = new HashMap<>();
        if (!coach.active()) {
            return out;
        }
        for (Map<String, AttributeValue> item : range(ctx, coach, ScheduleRepository.DATE + from, ScheduleRepository.DATE + to,
                List.of("SK", "blocks"))) {
            out.put(LocalDate.parse(item.get("SK").s().substring(ScheduleRepository.DATE.length())),
                    item.containsKey("blocks") ? ScheduleRepository.blocks(item.get("blocks")) : List.of());
        }
        return out;
    }

    // --------------------------------------------------------------------- booking

    /**
     * Books one time for one skater: one transaction that turns the lesson time from {@code OPEN} to {@code BOOKED}
     * (only if it hasn't started, has a place, and still has the start and length that were read) and puts the
     * seat if it doesn't exist. If the transaction fails, the family's own seat for that time is read to say why.
     *
     * @param time the lesson time as the family read it; its start, zone and length are copied onto the seat
     */
    public BookingOutcome book(ClientContext ctx, LinkedSkater skater, AvailableTime time, String idempotencyKey, Instant now) {
        return book(ctx, skater, time, idempotencyKey, now, null, 0);
    }

    /** As above, as one date of a series: the seat carries {@code recurrenceId} and the interval it was booked with. */
    public BookingOutcome book(ClientContext ctx, LinkedSkater skater, AvailableTime time, String idempotencyKey, Instant now,
                               String recurrenceId, int intervalWeeks) {
        return book(ctx, skater, time, idempotencyKey, now, recurrenceId, intervalWeeks, null);
    }

    /**
     * Who else a booking puts in the lesson (ADR-MASTER section 8, "Inviting"): another family's skater, invited
     * ({@code sibling} null), or one of the booking family's own skaters, added directly ({@code sibling} set). Either must be
     * {@code ACTIVE} with the coach; the transaction checks it ({@code ConditionCheckItem}).
     */
    public record Partner(String studentId, String fullName, LinkedSkater sibling, String inviteId, String invitedByName) {

        public static Partner invited(String studentId, String fullName, String inviteId, String invitedByName) {
            return new Partner(studentId, fullName, null, inviteId, invitedByName);
        }

        public static Partner sibling(LinkedSkater sibling) {
            return new Partner(sibling.studentId(), sibling.studentName(), sibling, null, null);
        }
    }

    /**
     * As above, with a second skater on a time that can be shared: the invited seat ({@code INVITED}, no family, holding the
     * place at once) or the sibling's ({@code BOOKED}). {@code partner} null books the time private.
     */
    public BookingOutcome book(ClientContext ctx, LinkedSkater skater, AvailableTime time, String idempotencyKey, Instant now,
                               String recurrenceId, int intervalWeeks, Partner partner) {
        Seat seat = Seat.booked(skater.coachId(), time, skater.studentId(), skater.clientId(), skater.studentName(), now, idempotencyKey,
                recurrenceId, intervalWeeks);
        List<String> order = new ArrayList<>(List.of(skater.studentId()));
        List<TransactWriteItem> items = new ArrayList<>();
        int places = 1;
        if (partner != null) {
            places = 2;
            Seat second;
            if (partner.sibling() != null) {
                // Like an invited skater's, a sibling's seat isn't part of the booking skater's series (settled in Batch 11).
                second = Seat.booked(skater.coachId(), time, partner.studentId(), skater.clientId(), partner.fullName(), now, idempotencyKey,
                        null, 0);
                order.add(partner.studentId());
            } else {
                seat = seat.withShare(new Seat.Share(partner.inviteId(), null, null, partner.studentId(), null, null, null, null, false));
                second = Seat.invited(seat, partner.studentId(), partner.fullName(), partner.inviteId(), partner.invitedByName());
            }
            items.add(TransactWriteItem.builder().put(Put.builder().tableName(table).item(SeatItems.item(second))
                    .conditionExpression("attribute_not_exists(SK)").build()).build());
            items.add(rosterCheck(skater.coachId(), partner.studentId()));
        }
        Map<String, AttributeValue> values = new HashMap<>();
        values.put(":open", FamilyItems.dynamoString(LessonTime.Status.OPEN.name()));
        values.put(":booked", FamilyItems.dynamoString(LessonTime.Status.BOOKED.name()));
        values.put(":start", FamilyItems.dynamoString(time.startsAtUtc().toString()));
        values.put(":len", AttributeValue.fromN(Integer.toString(time.durationMinutes())));
        // Whole seconds: Instant text sorts by time only at the same precision as startsAtUtc's.
        values.put(":now", FamilyItems.dynamoString(now.truncatedTo(ChronoUnit.SECONDS).toString()));
        values.put(":places", AttributeValue.fromN(Integer.toString(places)));
        values.put(":paying", AttributeValue.fromN(Integer.toString(order.size())));
        values.put(":order", AttributeValue.fromL(order.stream().map(FamilyItems::dynamoString).toList()));
        // An open time holds nobody, so it has room for these places exactly when maxSkaters allows them.
        items.add(0, TransactWriteItem.builder().update(Update.builder().tableName(table)
                .key(FamilyItems.key("COACH#" + skater.coachId(), time.key()))
                .conditionExpression("lessonStatus = :open AND startsAtUtc = :start AND durationMinutes = :len"
                        + " AND startsAtUtc > :now AND maxSkaters >= :places")
                .updateExpression("SET lessonStatus = :booked, seatsTaken = :places, shareCount = :paying, joinOrder = :order")
                .expressionAttributeValues(values).build()).build());
        items.add(1, TransactWriteItem.builder().put(Put.builder().tableName(table).item(SeatItems.item(seat))
                .conditionExpression("attribute_not_exists(SK)").build()).build());
        items.add(notBlocked(skater.coachId(), skater.studentId()));
        try {
            db(ctx, skater.coach()).transactWriteItems(TransactWriteItemsRequest.builder().transactItems(items).build());
            return BookingOutcome.BOOKED;
        } catch (TransactionCanceledException error) {
            if (!error.hasCancellationReasons() || error.cancellationReasons().stream().noneMatch(reason -> "ConditionalCheckFailed".equals(reason.code()))) {
                throw error;
            }
            // The last item is the check on this skater's own record: anything it says is the family's own business. An invited
            // skater's failed check says nothing here.
            if ("ConditionalCheckFailed".equals(error.cancellationReasons().get(items.size() - 1).code())) {
                return BookingOutcome.PAUSED;
            }
            return attribute(ctx, skater, time.lessonDate(), time.startTime(), idempotencyKey);
        }
    }

    /** What a booking key was first used for: {@code CLIENT#<clientId> / BOOKREQUEST#<idempotencyKey>}. */
    static final String BOOK_REQUEST = "BOOKREQUEST#";

    /**
     * Keeps a booking request's key with the request's hash, in the family's own partition, before any date is written: so a
     * key seen again is known even if the first try died part-way. True for a new key or the same request sent again; false
     * if the key was used for a different request. Kept as long as a marker ({@link #MARKER_LIFETIME}).
     */
    public boolean claimKey(ClientContext ctx, String idempotencyKey, String requestHash, Instant now) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key(ctx.partitionKey(), BOOK_REQUEST + idempotencyKey));
        item.put("requestHash", FamilyItems.dynamoString(requestHash));
        item.put("requestedAt", FamilyItems.dynamoString(now.truncatedTo(ChronoUnit.SECONDS).toString()));
        item.put("expiresAt", AttributeValue.fromN(Long.toString(now.plus(MARKER_LIFETIME).getEpochSecond())));
        try {
            clients.clientFor(ctx).putItem(PutItemRequest.builder().tableName(table).item(item)
                    .conditionExpression("attribute_not_exists(SK) OR requestHash = :hash")
                    .expressionAttributeValues(Map.of(":hash", FamilyItems.dynamoString(requestHash))).build());
            return true;
        } catch (ConditionalCheckFailedException usedForAnother) {
            return false;
        }
    }

    /** A booking request's marker: {@code COACH#<coachId> / BOOKED#<clientId>#<idempotencyKey>}. */
    public static final String BOOKED = "BOOKED#";

    /** How long a marker stays before TTL removes it: long enough for any retry or dead-letter replay. */
    static final Duration MARKER_LIFETIME = Duration.ofDays(30);

    public static String markerKey(String clientId, String idempotencyKey) {
        return BOOKED + clientId + "#" + idempotencyKey;
    }

    /** An invitation answer's marker: {@code COACH#<coachId> / JOINED#<clientId>#<inviteId>}. */
    public static final String JOINED = "JOINED#";

    public static String joinedMarkerKey(String clientId, String inviteId) {
        return JOINED + clientId + "#" + inviteId;
    }

    /** An invitation ended by one family's action: {@code COACH#<coachId> / ENDED#<clientId>#<inviteId>#<outcome>}. */
    public static final String ENDED = "ENDED#";

    public static String endedMarkerKey(String clientId, String inviteId, ShareRepository.Ended outcome) {
        return ENDED + clientId + "#" + inviteId + "#" + outcome.name();
    }

    /**
     * An invitation's dates ended by one action of this family (declined, or withdrawn), written after all of them: {@code
     * consumer-invite} sends that email once, for every date (owner, 2026-11-25). It names the invitation and the outcome;
     * the endings themselves are found by those.
     */
    public void markEnded(ClientContext ctx, LinkedSkater skater, String inviteId, ShareRepository.Ended outcome, Instant now) {
        putMarker(db(ctx, skater.coach()), table, skater.coachId(), endedMarkerKey(skater.clientId(), inviteId, outcome),
                skater.clientId(), List.of(), now);
    }

    /**
     * The request's marker, written once its seats are: the seat keys it booked, so {@code consumer-booking-confirmation}
     * sends the family one email for the whole request ({@code LessonBooked} matches this item, not each seat). A retry of
     * the request writes it again with that try's seats; their guards stop a second email for any already confirmed.
     */
    public void markBooked(ClientContext ctx, LinkedSkater skater, String idempotencyKey, List<String> seatKeys, Instant now) {
        putMarker(ctx, skater, markerKey(skater.clientId(), idempotencyKey), seatKeys, now);
    }

    /**
     * An accepted invitation's marker, written once every date of the answer is: the seats that joined, so {@code
     * consumer-invite} sends each family one "joined" email for the whole answer (owner, 2026-11-25).
     */
    public void markJoined(ClientContext ctx, LinkedSkater skater, String inviteId, List<String> seatKeys, Instant now) {
        putMarker(ctx, skater, joinedMarkerKey(skater.clientId(), inviteId), seatKeys, now);
    }

    private void putMarker(ClientContext ctx, LinkedSkater skater, String sk, List<String> seatKeys, Instant now) {
        putMarker(db(ctx, skater.coach()), table, skater.coachId(), sk, skater.clientId(), seatKeys, now);
    }

    /** One marker item in the coach's partition, removed by TTL after {@link #MARKER_LIFETIME}. */
    static void putMarker(DynamoDbClient db, String table, String coachId, String sk, String clientId, List<String> seatKeys, Instant now) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key("COACH#" + coachId, sk));
        item.put("clientId", FamilyItems.dynamoString(clientId));
        item.put("seatKeys", AttributeValue.fromL(seatKeys.stream().map(FamilyItems::dynamoString).toList()));
        item.put("bookedAt", FamilyItems.dynamoString(now.truncatedTo(ChronoUnit.SECONDS).toString()));
        item.put("expiresAt", AttributeValue.fromN(Long.toString(now.plus(MARKER_LIFETIME).getEpochSecond())));
        db.putItem(PutItemRequest.builder().tableName(table).item(item).build());
    }

    /** Why a date didn't book, from the family's own seat for that skater and time, read strongly consistent. */
    public BookingOutcome attribute(ClientContext ctx, LinkedSkater skater, LocalDate date, LocalTime start, String idempotencyKey) {
        Map<String, AttributeValue> item = db(ctx, skater.coach()).getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(FamilyItems.key("COACH#" + skater.coachId(), Seat.key(date, start, skater.studentId())))
                .projectionExpression("#k").expressionAttributeNames(Map.of("#k", "idempotencyKey")).build()).item();
        boolean exists = item != null && !item.isEmpty();
        return BookingOutcome.afterFailure(exists, exists ? FamilyItems.readString(item, "idempotencyKey") : null, idempotencyKey);
    }

    // ------------------------------------------------------------- the family's seats

    /**
     * The family's own seats with every coach, from {@code from} to {@code to} inclusive, through GSI1. An index
     * read can miss a seat made a second earlier (ADR-MASTER section 7); nothing booking-critical depends on it.
     */
    public List<Seat> familySeats(ClientContext ctx, LocalDate from, LocalDate to) {
        List<Seat> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = clients.clientFor(ctx).query(QueryRequest.builder().tableName(table).indexName(LocalTable.GSI1)
                    .keyConditionExpression("GSI1PK = :pk AND GSI1SK BETWEEN :a AND :b")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()),
                            ":a", FamilyItems.dynamoString(SeatItems.SEAT + from), ":b", FamilyItems.dynamoString(SeatItems.SEAT + to + "#~")))
                    .exclusiveStartKey(start).build());
            response.items().forEach(item -> out.add(SeatItems.seat(item)));
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    // --------------------------------------------------------------------- helpers

    /** The booking skater's family isn't blocked from booking with the coach (Prevent Booking.md, decision 36). */
    private TransactWriteItem notBlocked(String coachId, String studentId) {
        return TransactWriteItem.builder().conditionCheck(ConditionCheck.builder().tableName(table)
                .key(FamilyItems.studentKey(coachId, studentId))
                .conditionExpression("attribute_not_exists(" + BookingBlockRepository.BLOCKED_AT + ")").build()).build();
    }

    /** The skater added to a lesson is {@code ACTIVE} with the coach and not blocked, checked in the same transaction. */
    static TransactWriteItem rosterCheck(String table, String coachId, String studentId) {
        return TransactWriteItem.builder().conditionCheck(ConditionCheck.builder().tableName(table)
                .key(FamilyItems.studentKey(coachId, studentId))
                .conditionExpression("studentStatus = :active AND attribute_not_exists(" + BookingBlockRepository.BLOCKED_AT + ")")
                .expressionAttributeValues(Map.of(":active", FamilyItems.dynamoString(StudentStatus.ACTIVE.name()))).build()).build();
    }

    private TransactWriteItem rosterCheck(String coachId, String studentId) {
        return rosterCheck(table, coachId, studentId);
    }

    private List<Map<String, AttributeValue>> range(ClientContext ctx, LinkedCoach coach, String from, String to, List<String> fields) {
        Map<String, String> names = names(fields);
        List<Map<String, AttributeValue>> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db(ctx, coach).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .select(Select.SPECIFIC_ATTRIBUTES).projectionExpression(String.join(", ", names.keySet()))
                    .expressionAttributeNames(names)
                    .keyConditionExpression("PK = :pk AND SK BETWEEN :a AND :b")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString("COACH#" + coach.coachId()),
                            ":a", FamilyItems.dynamoString(from), ":b", FamilyItems.dynamoString(to)))
                    .exclusiveStartKey(start).build());
            out.addAll(response.items());
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    private GetItemRequest get(LinkedCoach coach, String sk, List<String> fields) {
        Map<String, String> names = names(fields);
        return GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(FamilyItems.key("COACH#" + coach.coachId(), sk))
                .projectionExpression(String.join(", ", names.keySet())).expressionAttributeNames(names).build();
    }

    /** {@code #a0 -> lessonDate}, ...: every name goes through a placeholder, so none can collide with a reserved word. */
    private static Map<String, String> names(List<String> fields) {
        Map<String, String> out = new java.util.LinkedHashMap<>();
        for (int index = 0; index < fields.size(); index++) {
            out.put("#a" + index, fields.get(index));
        }
        return out;
    }

    private static AvailableTime time(Map<String, AttributeValue> item) {
        List<String> order = new ArrayList<>();
        if (item.containsKey("joinOrder")) {
            item.get("joinOrder").l().forEach(joined -> order.add(joined.s()));
        }
        return new AvailableTime(LocalDate.parse(FamilyItems.readString(item, "lessonDate")), LocalTime.parse(FamilyItems.readString(item, "startTime")),
                Instant.parse(FamilyItems.readString(item, "startsAtUtc")), FamilyItems.readString(item, "coachTz"), readInt(item, "durationMinutes"),
                readInt(item, "priceMinor"), FamilyItems.readString(item, "currency"),
                LessonTime.Status.OPEN.name().equals(FamilyItems.readString(item, "lessonStatus")),
                item.containsKey("shareCount") ? readInt(item, "shareCount") : 0, order, readInt(item, "blockSeq"), readInt(item, "requiredNoticeHours"),
                item.containsKey("maxSkaters") && readInt(item, "maxSkaters") >= 2,
                item.containsKey("seatsTaken") ? readInt(item, "seatsTaken") : 0);
    }

    private static int readInt(Map<String, AttributeValue> item, String name) {
        return Integer.parseInt(item.get(name).n());
    }

    private DynamoDbClient db(ClientContext ctx, LinkedCoach coach) {
        return clients.clientFor(ctx, coach);
    }
}
