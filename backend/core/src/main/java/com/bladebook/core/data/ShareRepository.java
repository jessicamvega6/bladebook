package com.bladebook.core.data;

import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.ShareCode;
import com.bladebook.core.domain.StudentStatus;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.Delete;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Shared lessons (ADR-MASTER section 8), apart from booking with a second skater
 * ({@link BookingRepository#book}) and a family's cancel of its own seat ({@link CancellationRepository}).
 *
 * <p>The family path takes a {@link LinkedSkater} for every write into a coach's partition and touches only its own seats,
 * by key, each write conditional on the seat being theirs: the invited family's on {@code invitedClientId}, the inviting
 * family's on {@code invitedByClientId}, the staying family's on the lesson's pending leave naming their skater. A family
 * never reads another family's seat.
 *
 * <p>The {@code consumer-invite} copies ({@link #syncLesson}) and the hourly sweep ({@link #due}, {@link #expire},
 * {@link #cancelNoAnswer}) run as their own roles: on AWS, from the stream and the scheduler; locally, called in-process
 * (a listed shortcut).
 */
public final class ShareRepository {

    /** A share code, {@code SKATERCODE#<code> / CODE}: the skater's ID and display name (ADR-MASTER section 3). */
    static final String SKATERCODE = "SKATERCODE#";
    static final String SEATEND = "SEATEND#";

    /** A share code's answer: who it is. The ID never leaves {@code api-client}. */
    public record CodeMatch(String studentId, String displayName) {
    }

    /** How an invitation ended, on its {@code SEATEND#} record. */
    public enum Ended { DECLINED, WITHDRAWN, EXPIRED }

    /** A lesson time's pending leave (ADR-MASTER section 8, "Leaving"): who left in time, who stays, and by when they answer. */
    public record PendingLeave(String leaveId, String leftStudentId, String leftStudentName, Instant leftAt, String stayingStudentId,
                               Instant answerBy) {
    }

    /** One deadline on GSI4: {@code EXPIRE} on an invited seat ({@code ANSWER} on a lesson time only on records before 2026-11-23). */
    public record Due(String coachId, String itemKey, String kind, Instant dueAt) {
    }

    private final TenantClients clients;
    private final String table;

    public ShareRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    // ------------------------------------------------------------------ the share code

    /**
     * The skater a share code belongs to, as typed (any case, dash or not), or empty when there's none. Read as the
     * signed-in family: on AWS the first {@code client-tenant} session, which may read a {@code SKATERCODE#} item's
     * {@code studentId} and name only (ADR-MASTER section 16). Never {@code code-lookup}, which reads
     * {@code CODE#} items and nothing else (owner, 2026-11-17, I10).
     */
    public Optional<CodeMatch> shareCode(ClientContext ctx, String typed) {
        Optional<String> code = ShareCode.normalise(typed);
        if (code.isEmpty()) {
            return Optional.empty();
        }
        Map<String, AttributeValue> item = clients.clientFor(ctx).getItem(GetItemRequest.builder().tableName(table)
                .key(FamilyItems.key(SKATERCODE + code.get(), "CODE"))
                .projectionExpression("studentId, studentName").build()).item();
        if (item == null || item.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new CodeMatch(FamilyItems.readString(item, "studentId"), FamilyItems.readString(item, "studentName")));
    }

    /** A skater with a coach: whether accepted, and whether their family is blocked from booking. */
    public record Roster(StudentStatus status, boolean blocked) {

        public boolean active() {
            return status == StudentStatus.ACTIVE;
        }
    }

    /**
     * The share-check's roster read: that coach's {@code STUDENT#<studentId>}, projecting only {@code studentStatus} and
     * {@code bookingBlockedAt}. Empty when the coach has never had the skater.
     */
    public Optional<Roster> roster(ClientContext ctx, LinkedCoach coach, String studentId) {
        if (!coach.active()) {
            return Optional.empty();
        }
        Map<String, AttributeValue> item = clients.clientFor(ctx, coach).getItem(GetItemRequest.builder().tableName(table)
                .consistentRead(true).key(FamilyItems.studentKey(coach.coachId(), studentId))
                .projectionExpression("studentStatus, " + BookingBlockRepository.BLOCKED_AT).build()).item();
        return item == null || item.isEmpty() ? Optional.empty() : Optional.of(new Roster(
                StudentStatus.parse(FamilyItems.readString(item, "studentStatus")), item.containsKey(BookingBlockRepository.BLOCKED_AT)));
    }

    // -------------------------------------------------------------- the invited family

    /**
     * Go ahead, one date (ADR-MASTER section 8, "The invited family"): the invited seat, still {@code INVITED}, with no
     * family, copied to this one and not started, becomes theirs and {@code BOOKED}; the skater joins the lesson's price.
     */
    public boolean accept(ClientContext ctx, LinkedSkater invited, Seat seat, Instant now) {
        Map<String, AttributeValue> values = new HashMap<>();
        values.put(":invited", FamilyItems.dynamoString(Seat.Status.INVITED.name()));
        values.put(":booked", FamilyItems.dynamoString(Seat.Status.BOOKED.name()));
        values.put(":me", FamilyItems.dynamoString(invited.clientId()));
        values.put(":now", FamilyItems.dynamoString(seconds(now)));
        values.put(":at", FamilyItems.dynamoString(now.toString()));
        values.put(":g1", FamilyItems.dynamoString("CLIENT#" + invited.clientId()));
        values.put(":g1s", FamilyItems.dynamoString(SeatItems.SEAT + seat.lessonDate() + "#" + seat.startTime()));
        SeatItems.dateIndex(seat.coachId(), seat.lessonDate(), seat.startTime())
                .forEach((placeholder, val) -> values.put(":" + placeholder, val));
        SeatItems.unpaidIndex(seat.coachId(), seat.lessonDate(), invited.studentId())
                .forEach((placeholder, val) -> values.put(":" + placeholder, val));
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(seatKey(seat.coachId(), seat.key()))
                .conditionExpression("seatStatus = :invited AND attribute_not_exists(clientId) AND invitedClientId = :me AND startsAtUtc > :now")
                .updateExpression("SET clientId = :me, seatStatus = :booked, joinedAt = :at, GSI1PK = :g1, GSI1SK = :g1s,"
                        + " GSI2PK = :GSI2PK, GSI2SK = :GSI2SK, GSI3PK = :GSI3PK, GSI3SK = :GSI3SK"
                        + " REMOVE GSI4PK, GSI4SK, dueKind, dueAt")
                .expressionAttributeValues(values).build()).build());
        Map<String, AttributeValue> lv = new HashMap<>();
        lv.put(":booked", FamilyItems.dynamoString(LessonTime.Status.BOOKED.name()));
        lv.put(":one", AttributeValue.fromN("1"));
        lv.put(":me", AttributeValue.fromL(List.of(FamilyItems.dynamoString(invited.studentId()))));
        lv.put(":none", AttributeValue.fromL(List.of()));
        items.add(TransactWriteItem.builder().update(Update.builder().tableName(table)
                .key(seatKey(seat.coachId(), LessonTime.key(seat.lessonDate(), seat.startTime())))
                .conditionExpression("lessonStatus = :booked")
                .updateExpression("SET shareCount = shareCount + :one, joinOrder = list_append(if_not_exists(joinOrder, :none), :me)")
                .expressionAttributeValues(lv).build()).build());
        items.add(BookingRepository.rosterCheck(table, seat.coachId(), invited.studentId()));
        return write(clients.clientFor(ctx, invited.coach()), items);
    }

    /**
     * Decline, one date: the invited seat moves to {@code SEATEND#} as {@code DECLINED} and its place is freed. The same
     * condition as accepting, the start included (ADR-MASTER section 8): once the lesson starts, the sweep expires it.
     */
    public boolean decline(ClientContext ctx, LinkedSkater invited, Seat seat, Instant now) {
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(TransactWriteItem.builder().delete(Delete.builder().tableName(table).key(seatKey(seat.coachId(), seat.key()))
                .conditionExpression("seatStatus = :invited AND attribute_not_exists(clientId) AND invitedClientId = :me AND startsAtUtc > :now")
                .expressionAttributeValues(Map.of(":invited", FamilyItems.dynamoString(Seat.Status.INVITED.name()), ":me", FamilyItems.dynamoString(invited.clientId()),
                        ":now", FamilyItems.dynamoString(seconds(now))))
                .build()).build());
        items.add(put(ended(seat, Ended.DECLINED, invited.clientId(), invited.clientId(), now)));
        items.add(placeFreed(seat.coachId(), seat.lessonDate(), seat.startTime()));
        return write(clients.clientFor(ctx, invited.coach()), items);
    }

    // ------------------------------------------------------------- the inviting family

    /**
     * Withdraw, one date: allowed only while the invited seat is {@code INVITED} and this family invited it. It moves to
     * {@code SEATEND#} as {@code WITHDRAWN}; the inviting skater's lesson stays booked, private at the full price.
     */
    public boolean withdraw(ClientContext ctx, LinkedSkater host, Seat invitedSeat, Instant now) {
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(deleteInvited(host.coachId(), invitedSeat.key(), host.clientId()));
        items.add(put(ended(invitedSeat, Ended.WITHDRAWN, null, host.clientId(), now)));
        items.add(placeFreed(host.coachId(), invitedSeat.lessonDate(), invitedSeat.startTime()));
        return write(clients.clientFor(ctx, host.coach()), items);
    }

    /**
     * The invited seat on the inviting family's lesson, as far as that family knows it: its key (from {@code invitedStudentId})
     * and the display name {@code consumer-invite} copied as {@code partnerName}. The family never reads it.
     */
    public static Seat invitedSeatOf(Seat host) {
        String name = host.share().partnerName() == null ? "" : host.share().partnerName();
        return new Seat(host.coachId(), host.lessonDate(), host.startTime(), host.share().invitedStudentId(), null, name, Seat.Status.INVITED,
                host.startsAtUtc(), host.coachTz(), host.durationMinutes(), host.joinedAt(), host.idempotencyKey(), host.recurrenceId(),
                host.bookedIntervalWeeks(), new Seat.Share(host.share().inviteId(), host.clientId(), null, null, null, null, null, null, false));
    }

    // --------------------------------------------------------------- the staying family

    /**
     * Keep it private at the full price (ADR-MASTER section 8, "Leaving"): the family's own write to the lesson time,
     * conditional on its pending leave naming their skater as staying and not being past its answer-by time. The leave
     * already made the lesson private at the full price and a freed place (owner, 2026-11-23); keeping ends the question
     * and drops the one who left from {@code joinOrder}.
     */
    public boolean keep(ClientContext ctx, LinkedSkater staying, Seat seat, Instant now) {
        Map<String, AttributeValue> lv = new HashMap<>();
        lv.put(":me", FamilyItems.dynamoString(staying.studentId()));
        lv.put(":now", FamilyItems.dynamoString(seconds(now)));
        lv.put(":booked", FamilyItems.dynamoString(LessonTime.Status.BOOKED.name()));
        lv.put(":one", AttributeValue.fromN("1"));
        lv.put(":order", AttributeValue.fromL(List.of(FamilyItems.dynamoString(staying.studentId()))));
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(TransactWriteItem.builder().update(Update.builder().tableName(table)
                .key(seatKey(staying.coachId(), LessonTime.key(seat.lessonDate(), seat.startTime())))
                .conditionExpression("lessonStatus = :booked AND pendingLeave.stayingStudentId = :me AND pendingLeave.answerBy > :now")
                .updateExpression("SET shareCount = :one, joinOrder = :order REMOVE pendingLeave")
                .expressionAttributeValues(lv).build()).build());
        items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(seatKey(staying.coachId(), seat.key()))
                .conditionExpression("clientId = :c AND seatStatus = :booked")
                .updateExpression("SET freedPlace = :t REMOVE choiceAnswerBy")
                .expressionAttributeValues(Map.of(":c", FamilyItems.dynamoString(staying.clientId()), ":booked", FamilyItems.dynamoString(Seat.Status.BOOKED.name()),
                        ":t", AttributeValue.fromBool(true))).build()).build());
        return write(clients.clientFor(ctx, staying.coach()), items);
    }

    // ----------------------------------------------------------------- a freed place

    /**
     * Invite a skater to a freed place, that one lesson only (ADR-MASTER section 8, "Freed places"): the same as a
     * booking-time invitation, or a sibling added directly. The lesson must still hold only this family's skater, at the
     * full price, and not have started. If the other skater left in time and the staying family hasn't answered yet,
     * filling the place answers for them: the pending leave ends, so their keep-or-cancel choice, with its free cancel,
     * goes too (owner, 2026-11-23).
     */
    public boolean fillFreedPlace(ClientContext ctx, LinkedSkater host, Seat hostSeat, BookingRepository.Partner partner, Instant now) {
        boolean sibling = partner.sibling() != null;
        List<TransactWriteItem> items = new ArrayList<>();
        Map<String, AttributeValue> lv = new HashMap<>();
        lv.put(":booked", FamilyItems.dynamoString(LessonTime.Status.BOOKED.name()));
        lv.put(":one", AttributeValue.fromN("1"));
        lv.put(":two", AttributeValue.fromN("2"));
        lv.put(":now", FamilyItems.dynamoString(seconds(now)));
        // Filling the place before answering the staying family's question answers it: the pending leave ends, and the
        // one who left goes from joinOrder (owner, 2026-11-23).
        String set = "SET seatsTaken = :two";
        if (sibling) {
            lv.put(":order", AttributeValue.fromL(List.of(FamilyItems.dynamoString(hostSeat.studentId()), FamilyItems.dynamoString(partner.studentId()))));
            set += ", shareCount = :two, joinOrder = :order";
        } else {
            lv.put(":order", AttributeValue.fromL(List.of(FamilyItems.dynamoString(hostSeat.studentId()))));
            set += ", joinOrder = :order";
        }
        set += " REMOVE pendingLeave";
        items.add(TransactWriteItem.builder().update(Update.builder().tableName(table)
                .key(seatKey(host.coachId(), LessonTime.key(hostSeat.lessonDate(), hostSeat.startTime())))
                .conditionExpression("lessonStatus = :booked AND seatsTaken = :one AND shareCount = :one AND maxSkaters >= :two"
                        + " AND startsAtUtc > :now")
                .updateExpression(set).expressionAttributeValues(lv).build()).build());
        Map<String, AttributeValue> sv = new HashMap<>();
        sv.put(":c", FamilyItems.dynamoString(host.clientId()));
        sv.put(":t", AttributeValue.fromBool(true));
        Seat second;
        if (sibling) {
            second = new Seat(host.coachId(), hostSeat.lessonDate(), hostSeat.startTime(), partner.studentId(), host.clientId(),
                    com.bladebook.core.domain.DisplayName.of(partner.fullName()), Seat.Status.BOOKED, hostSeat.startsAtUtc(), hostSeat.coachTz(),
                    hostSeat.durationMinutes(), now, hostSeat.idempotencyKey());
            items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(seatKey(host.coachId(), hostSeat.key()))
                    .conditionExpression("clientId = :c AND freedPlace = :t")
                    .updateExpression("SET freedPlace = :f").expressionAttributeValues(Map.of(":c", sv.get(":c"), ":t", sv.get(":t"),
                            ":f", AttributeValue.fromBool(false))).build()).build());
        } else {
            sv.put(":inv", FamilyItems.dynamoString(partner.inviteId()));
            sv.put(":sid", FamilyItems.dynamoString(partner.studentId()));
            second = Seat.invited(hostSeat, partner.studentId(), partner.fullName(), partner.inviteId(), partner.invitedByName());
            items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(seatKey(host.coachId(), hostSeat.key()))
                    .conditionExpression("clientId = :c AND freedPlace = :t")
                    .updateExpression("SET inviteId = :inv, invitedStudentId = :sid").expressionAttributeValues(sv).build()).build());
        }
        items.add(TransactWriteItem.builder().put(Put.builder().tableName(table).item(SeatItems.item(second))
                .conditionExpression("attribute_not_exists(SK)").build()).build());
        items.add(BookingRepository.rosterCheck(table, host.coachId(), partner.studentId()));
        return write(clients.clientFor(ctx, host.coach()), items);
    }

    // ---------------------------------------------------------------- consumer-invite

    /**
     * {@code consumer-invite}'s read-only copies for one lesson (ADR-MASTER section 8, "Read-only copies"), worked out
     * afresh from the lesson's seats, its pending leave and its ended invitations, so running it twice changes nothing:
     * <ul>
     *   <li>an invited seat gets the invited family's {@code invitedClientId} and GSI1 keys, from the coach's
     *       {@code STUDENT#} record of the skater;</li>
     *   <li>each seat gets {@code partnerName} and {@code partnerStatus}: the other skater's display name and status; while a
     *       pending leave waits, the one who left, {@code LEFT}, and {@code choiceAnswerBy} on the staying seat; with no
     *       other seat, how the last invitation ended ({@code DECLINED}, {@code WITHDRAWN} or {@code EXPIRED}).</li>
     * </ul>
     */
    public void syncLesson(String coachId, LocalDate date, LocalTime start) {
        DynamoDbClient db = clients.forConsumer();
        String at = date + "#" + start + "#";
        List<Seat> seats = queryPrefix(db, coachId, SeatItems.SEAT + at).stream().map(SeatItems::seat).toList();
        Optional<PendingLeave> pending = pendingLeave(coachId, date, start);
        List<Map<String, AttributeValue>> endings = new ArrayList<>(queryPrefix(db, coachId, SEATEND + at));
        endings.sort(Comparator.comparing(ending -> FamilyItems.readString(ending, "endedAt")));
        Map<String, AttributeValue> lastEnd = endings.isEmpty() ? null : endings.get(endings.size() - 1);
        for (Seat seat : seats) {
            Map<String, AttributeValue> values = new HashMap<>();
            List<String> set = new ArrayList<>();
            List<String> remove = new ArrayList<>();
            if (seat.seatStatus() == Seat.Status.INVITED && seat.share().invitedClientId() == null) {
                Map<String, AttributeValue> student = db.getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                        .key(FamilyItems.studentKey(coachId, seat.studentId())).projectionExpression("clientId").build()).item();
                if (student != null && student.containsKey("clientId")) {
                    values.put(":ic", student.get("clientId"));
                    values.put(":g1", FamilyItems.dynamoString("CLIENT#" + student.get("clientId").s()));
                    values.put(":g1s", FamilyItems.dynamoString(SeatItems.SEAT + date + "#" + start));
                    set.add("invitedClientId = :ic");
                    set.add("GSI1PK = :g1");
                    set.add("GSI1SK = :g1s");
                }
            }
            Optional<Seat> other = seats.stream().filter(candidate -> !candidate.studentId().equals(seat.studentId())).findFirst();
            String partnerName = null;
            String partnerStatus = null;
            if (other.isPresent()) {
                partnerName = other.get().studentName();
                partnerStatus = other.get().seatStatus().name();
            } else if (pending.isPresent() && pending.get().stayingStudentId().equals(seat.studentId())) {
                partnerName = pending.get().leftStudentName();
                partnerStatus = "LEFT";
            } else if (lastEnd != null) {
                partnerName = FamilyItems.readString(lastEnd, "studentName");
                partnerStatus = FamilyItems.readString(lastEnd, "seatOutcome");
            }
            if (partnerName != null) {
                values.put(":pn", FamilyItems.dynamoString(partnerName));
                values.put(":ps", FamilyItems.dynamoString(partnerStatus));
                set.add("partnerName = :pn");
                set.add("partnerStatus = :ps");
            } else {
                remove.add("partnerName");
                remove.add("partnerStatus");
            }
            if (pending.isPresent() && pending.get().stayingStudentId().equals(seat.studentId())) {
                values.put(":cab", FamilyItems.dynamoString(pending.get().answerBy().toString()));
                set.add("choiceAnswerBy = :cab");
                // The leave made the lesson private at once, so it's a freed place straight away (owner, 2026-11-23).
                values.put(":fp", AttributeValue.fromBool(true));
                set.add("freedPlace = :fp");
            } else {
                remove.add("choiceAnswerBy");
            }
            String expr = (set.isEmpty() ? "" : "SET " + String.join(", ", set)) + (remove.isEmpty() ? "" : " REMOVE " + String.join(", ", remove));
            try {
                db.updateItem(UpdateItemRequest.builder().tableName(table).key(seatKey(coachId, seat.key()))
                        .conditionExpression("attribute_exists(PK)").updateExpression(expr.trim())
                        .expressionAttributeValues(values.isEmpty() ? null : values).build());
            } catch (ConditionalCheckFailedException gone) {
                // the seat ended meanwhile: the next change's run copies again
            }
        }
    }

    /** The lesson time's pending leave, read by the consumer and the sweep (never by a family). */
    public Optional<PendingLeave> pendingLeave(String coachId, LocalDate date, LocalTime start) {
        Map<String, AttributeValue> item = clients.forConsumer().getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(seatKey(coachId, LessonTime.key(date, start))).projectionExpression("pendingLeave").build()).item();
        if (item == null || !item.containsKey("pendingLeave")) {
            return Optional.empty();
        }
        Map<String, AttributeValue> leave = item.get("pendingLeave").m();
        return Optional.of(new PendingLeave(FamilyItems.readString(leave, "leaveId"), FamilyItems.readString(leave, "leftStudentId"),
                FamilyItems.readString(leave, "leftStudentName"), Instant.parse(FamilyItems.readString(leave, "leftAt")), FamilyItems.readString(leave, "stayingStudentId"),
                Instant.parse(FamilyItems.readString(leave, "answerBy"))));
    }

    /** A pending leave as the lesson time stores it (written by the leaver's cancel); nothing is due on GSI4 for it. */
    static Map<String, AttributeValue> pendingLeaveItem(PendingLeave leave) {
        Map<String, AttributeValue> item = new HashMap<>();
        item.put("leaveId", FamilyItems.dynamoString(leave.leaveId()));
        item.put("leftStudentId", FamilyItems.dynamoString(leave.leftStudentId()));
        item.put("leftStudentName", FamilyItems.dynamoString(leave.leftStudentName()));
        item.put("leftAt", FamilyItems.dynamoString(leave.leftAt().toString()));
        item.put("stayingStudentId", FamilyItems.dynamoString(leave.stayingStudentId()));
        item.put("answerBy", FamilyItems.dynamoString(leave.answerBy().truncatedTo(ChronoUnit.SECONDS).toString()));
        return item;
    }

    // ------------------------------------------------------------- sched-deadline-sweep

    /** Every deadline due by {@code now}, soonest first, through GSI4 (only the sweep reads it). */
    public List<Due> due(Instant now) {
        List<Due> out = new ArrayList<>();
        Map<String, AttributeValue> startKey = null;
        do {
            QueryResponse response = clients.forConsumer().query(QueryRequest.builder().tableName(table).indexName(LocalTable.GSI4)
                    .keyConditionExpression("GSI4PK = :due AND GSI4SK <= :now")
                    .expressionAttributeValues(Map.of(":due", FamilyItems.dynamoString(SeatItems.DUE), ":now", FamilyItems.dynamoString(seconds(now) + "#~")))
                    .exclusiveStartKey(startKey).build());
            for (Map<String, AttributeValue> item : response.items()) {
                out.add(new Due(item.get("PK").s().substring("COACH#".length()), item.get("SK").s(), FamilyItems.readString(item, "dueKind"),
                        Instant.parse(FamilyItems.readString(item, "dueAt"))));
            }
            startKey = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (startKey != null);
        out.sort(Comparator.comparing(Due::dueAt));
        return out;
    }

    /** A seat as stored, read by the sweep to re-check it; empty if it's gone. */
    public Optional<Seat> seatAt(String coachId, String seatKey) {
        Map<String, AttributeValue> item = clients.forConsumer().getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(seatKey(coachId, seatKey)).build()).item();
        return item == null || item.isEmpty() ? Optional.empty() : Optional.of(SeatItems.seat(item));
    }

    /** A lesson time as the coach's side reads it, for the sweep's price share; empty if it's gone. */
    public Optional<LessonTime> lessonAt(String coachId, LocalDate date, LocalTime start) {
        Map<String, AttributeValue> item = clients.forConsumer().getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(seatKey(coachId, LessonTime.key(date, start))).build()).item();
        return item == null || item.isEmpty() ? Optional.empty() : Optional.of(ScheduleRepository.lessonFrom(item));
    }

    /**
     * {@code EXPIRE}: an invitation still unanswered once its lesson has started moves to {@code SEATEND#} as {@code EXPIRED};
     * the lesson goes ahead private (ADR-MASTER section 8, "Deadlines").
     */
    public boolean expire(Seat invited, Instant now) {
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(TransactWriteItem.builder().delete(Delete.builder().tableName(table).key(seatKey(invited.coachId(), invited.key()))
                .conditionExpression("seatStatus = :invited AND startsAtUtc <= :now")
                .expressionAttributeValues(Map.of(":invited", FamilyItems.dynamoString(Seat.Status.INVITED.name()), ":now", FamilyItems.dynamoString(seconds(now))))
                .build()).build());
        items.add(put(ended(invited, Ended.EXPIRED, invited.share().invitedClientId(), "SWEEP", now)));
        items.add(placeFreed(invited.coachId(), invited.lessonDate(), invited.startTime()));
        return write(clients.forConsumer(), items);
    }

    /** A deadline whose record no longer needs it (answered, accepted, cancelled meanwhile): its GSI4 keys are removed. */
    public void clearDeadline(String coachId, String itemKey) {
        try {
            clients.forConsumer().updateItem(UpdateItemRequest.builder().tableName(table).key(seatKey(coachId, itemKey))
                    .conditionExpression("attribute_exists(PK)").updateExpression("REMOVE GSI4PK, GSI4SK, dueKind, dueAt").build());
        } catch (ConditionalCheckFailedException gone) {
            // nothing left to clear
        }
    }

    // ---------------------------------------------------------------------- helpers

    /** Delete an invited seat, still {@code INVITED} and invited by this family. */
    static TransactWriteItem deleteInvited(String table, String coachId, String seatKey, String hostClientId) {
        return TransactWriteItem.builder().delete(Delete.builder().tableName(table).key(FamilyItems.key("COACH#" + coachId, seatKey))
                .conditionExpression("seatStatus = :invited AND invitedByClientId = :host")
                .expressionAttributeValues(Map.of(":invited", FamilyItems.dynamoString(Seat.Status.INVITED.name()), ":host", FamilyItems.dynamoString(hostClientId)))
                .build()).build();
    }

    private TransactWriteItem deleteInvited(String coachId, String seatKey, String hostClientId) {
        return deleteInvited(table, coachId, seatKey, hostClientId);
    }

    /** One place on a booked lesson freed by an ended invitation: the lesson stays booked for its other skater. */
    private TransactWriteItem placeFreed(String coachId, LocalDate date, LocalTime start) {
        return TransactWriteItem.builder().update(Update.builder().tableName(table).key(seatKey(coachId, LessonTime.key(date, start)))
                .conditionExpression("attribute_exists(PK) AND seatsTaken > :zero")
                .updateExpression("SET seatsTaken = seatsTaken - :one")
                .expressionAttributeValues(Map.of(":one", AttributeValue.fromN("1"), ":zero", AttributeValue.fromN("0"))).build()).build();
    }

    /** An ended invitation, {@code SEATEND#<date>#<startTime>#<studentId>#<isoTs>} (ADR-MASTER section 3). */
    static Map<String, AttributeValue> ended(Seat seat, Ended how, String clientId, String endedBy, Instant now) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key("COACH#" + seat.coachId(),
                SEATEND + seat.lessonDate() + "#" + seat.startTime() + "#" + seat.studentId() + "#" + now));
        item.put("seatOutcome", FamilyItems.dynamoString(how.name()));
        item.put("endedAt", FamilyItems.dynamoString(now.toString()));
        item.put("endedBy", FamilyItems.dynamoString(endedBy));
        item.put("studentId", FamilyItems.dynamoString(seat.studentId()));
        item.put("studentName", FamilyItems.dynamoString(seat.studentName()));
        // The invited family: given, or as consumer-invite copied it onto the seat (a withdrawal knows only the seat).
        String invitedFamily = clientId != null ? clientId : seat.share().invitedClientId();
        if (invitedFamily != null) {
            item.put("clientId", FamilyItems.dynamoString(invitedFamily));
        }
        // Batch 13: who invited, for the "declined" email to them (not in the ADR's list).
        if (seat.share().invitedByClientId() != null) {
            item.put("invitedByClientId", FamilyItems.dynamoString(seat.share().invitedByClientId()));
        }
        if (seat.share().inviteId() != null) {
            item.put("inviteId", FamilyItems.dynamoString(seat.share().inviteId()));
        }
        return item;
    }

    private List<Map<String, AttributeValue>> queryPrefix(DynamoDbClient db, String coachId, String prefix) {
        List<Map<String, AttributeValue>> out = new ArrayList<>();
        Map<String, AttributeValue> startKey = null;
        do {
            QueryResponse response = db.query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND begins_with(SK, :p)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString("COACH#" + coachId), ":p", FamilyItems.dynamoString(prefix)))
                    .exclusiveStartKey(startKey).build());
            out.addAll(response.items());
            startKey = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (startKey != null);
        return out;
    }

    private Map<String, AttributeValue> seatKey(String coachId, String sk) {
        return FamilyItems.key("COACH#" + coachId, sk);
    }

    private TransactWriteItem put(Map<String, AttributeValue> item) {
        return TransactWriteItem.builder().put(Put.builder().tableName(table).item(item)
                .conditionExpression("attribute_not_exists(SK)").build()).build();
    }

    private static boolean write(DynamoDbClient db, List<TransactWriteItem> items) {
        try {
            db.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(items).build());
            return true;
        } catch (TransactionCanceledException error) {
            if (!error.hasCancellationReasons() || error.cancellationReasons().stream().noneMatch(reason -> "ConditionalCheckFailed".equals(reason.code()))) {
                throw error;
            }
            return false;
        }
    }

    private static String seconds(Instant now) {
        return now.truncatedTo(ChronoUnit.SECONDS).toString();
    }
}
