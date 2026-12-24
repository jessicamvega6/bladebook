package com.bladebook.core.data;

import com.bladebook.core.domain.AfterCancel;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.CoachCancelPlan;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Sharing;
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
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Cancelling (ADR-MASTER sections 9 and 10). A seat that ends is moved, not kept: each cancelled seat is deleted
 * and its {@code CANCELLED#} line put in one transaction with the lesson time's change, so nothing is ever half
 * cancelled. Every write is conditional on what was read; a failed condition writes nothing and returns
 * {@code false}, and the caller reads again to say why.
 *
 * <p>The family path takes a {@link LinkedSkater} and touches only that skater's own seat. The coach path takes an
 * {@link AccessContext} and stays in the coach's own partition.
 */
public final class CancellationRepository {


    private final TenantClients clients;
    private final String table;

    /** The marker for invitations this family's cancel withdrew ({@link BookingRepository#markEnded}), after all its dates. */
    public void markWithdrawn(ClientContext ctx, LinkedSkater skater, String inviteId, Instant now) {
        BookingRepository.putMarker(clients.clientFor(ctx, skater.coach()), table, skater.coachId(),
                BookingRepository.endedMarkerKey(skater.clientId(), inviteId, ShareRepository.Ended.WITHDRAWN), skater.clientId(),
                List.of(), now);
    }

    public CancellationRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    // --------------------------------------------------------------------- the family

    /**
     * The family's own seat for one skater and time, or empty if there's none. Read from GSI1, which {@code LeadingKeys}
     * locks to the family: in the coach's partition a seat gives up only {@code idempotencyKey} (I2).
     * The index can be a moment behind a write, which is safe: the cancel's own conditions check the seat
     * is still this family's and still booked, so a stale read fails the write rather than touching anything else.
     */
    public Optional<Seat> ownSeat(ClientContext ctx, LinkedSkater skater, LocalDate date, LocalTime start) {
        QueryResponse response = clients.clientFor(ctx).query(QueryRequest.builder().tableName(table).indexName("GSI1")
                .keyConditionExpression("GSI1PK = :c AND GSI1SK = :s")
                .filterExpression("PK = :p AND studentId = :k")
                .expressionAttributeValues(Map.of(
                        ":c", FamilyItems.dynamoString("CLIENT#" + skater.clientId()),
                        ":s", FamilyItems.dynamoString(SeatItems.SEAT + date + "#" + start),
                        ":p", FamilyItems.dynamoString("COACH#" + skater.coachId()),
                        ":k", FamilyItems.dynamoString(skater.studentId())))
                .build());
        return response.items().stream().filter(item -> skater.clientId().equals(FamilyItems.readString(item, "clientId")))
                .findFirst().map(SeatItems::seat);
    }

    /**
     * A family cancels one booked seat: the seat deleted (still theirs, still {@code BOOKED}, not started, the same
     * one that was read), its line and the batch header put, and the lesson time changed as {@code leave} says
     * (ADR-MASTER section 8, "Leaving" and "Ending an invitation"):
     * <ul>
     *   <li>{@code RELEASE}: its last seat goes, so it's {@code OPEN} again, any pending leave cleared;</li>
     *   <li>{@code WITHDRAW}: the invitation this family sent, still unanswered, ends {@code WITHDRAWN} in the same
     *       transaction, and the time is released;</li>
     *   <li>{@code IN_TIME}: the time stays booked for the other skater, private at the full price at once
     *  ({@code shareCount = 1}), with {@code pending} recorded for their family's keep-or-cancel question; no answer
     *       keeps it (owner, 2026-11-23);</li>
     *   <li>{@code LATE}: the time stays booked; {@code shareCount} and {@code joinOrder} don't change.</li>
     * </ul>
     *
     * @param header the batch header, put in the same transaction; {@code null} when the batch's header is written by
     *               {@link #startForFamily} and {@link #finishForFamily} (a series change)
     */
    public boolean cancelOwn(ClientContext ctx, LinkedSkater skater, ChangeBatch header, Seat seat, CancellationLine line,
                             Sharing.Leave leave, ShareRepository.PendingLeave pending, Instant now) {
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(deleteSeat(seat, now, ":c", skater.clientId()));
        switch (leave) {
            case RELEASE -> items.add(lessonAfter(skater.coachId(), seat.lessonDate(), seat.startTime(), 1, AfterCancel.RELEASE, now));
            case WITHDRAW -> {
                if (seat.share().invitedStudentId() == null) {
                    return false;
                }
                Seat invited = ShareRepository.invitedSeatOf(seat);
                items.add(ShareRepository.deleteInvited(table, skater.coachId(), invited.key(), skater.clientId()));
                items.add(put(ShareRepository.ended(invited, ShareRepository.Ended.WITHDRAWN, null, skater.clientId(), now)));
                items.add(lessonAfter(skater.coachId(), seat.lessonDate(), seat.startTime(), 2, AfterCancel.RELEASE, now));
            }
            case IN_TIME -> items.add(leaveShared(skater.coachId(), seat, pending, now));
            case LATE -> items.add(leaveShared(skater.coachId(), seat, null, now));
            default -> throw new IllegalStateException(leave.name());
        }
        if (header != null) {
            items.add(put(CancellationItems.header(skater.coachId(), header)));
        }
        items.add(put(CancellationItems.line(skater.coachId(), line)));
        return write(clients.clientFor(ctx, skater.coach()), items);
    }

    /** As {@link #cancelOwn}, for a lesson nobody shares: the time released. */
    public boolean cancelByFamily(ClientContext ctx, LinkedSkater skater, ChangeBatch batch, Seat seat, CancellationLine line, Instant now) {
        return cancelOwn(ctx, skater, batch, seat, line, Sharing.Leave.RELEASE, null, now);
    }

    /** One seat of a family's batch (a series change, ADR-MASTER section 10), with the batch's header written separately. */
    public boolean cancelSeatByFamily(ClientContext ctx, LinkedSkater skater, Seat seat, CancellationLine line, Instant now) {
        return cancelOwn(ctx, skater, null, seat, line, Sharing.Leave.RELEASE, null, now);
    }

    /** A joined lesson one skater leaves: one place freed, and for an in-time leave the staying family's question. */
    private TransactWriteItem leaveShared(String coachId, Seat seat, ShareRepository.PendingLeave pending, Instant now) {
        Map<String, AttributeValue> values = new HashMap<>();
        values.put(":booked", FamilyItems.dynamoString(LessonTime.Status.BOOKED.name()));
        values.put(":one", AttributeValue.fromN("1"));
        values.put(":two", AttributeValue.fromN("2"));
        values.put(":now", FamilyItems.dynamoString(seconds(now)));
        String set = "SET seatsTaken = :one";
        if (pending != null) {
            // In time: the staying skater's lesson is private at the full price at once, and their family is asked to keep
            // it or cancel free by the answer-by time; no answer keeps it (owner, 2026-11-23). joinOrder keeps the leaver
            // until the answer, so the email can say what the share was. Nothing is due for the sweep.
            values.put(":p", AttributeValue.fromM(ShareRepository.pendingLeaveItem(pending)));
            set += ", shareCount = :one, pendingLeave = :p";
        }
        return TransactWriteItem.builder().update(Update.builder().tableName(table)
                .key(FamilyItems.key("COACH#" + coachId, LessonTime.key(seat.lessonDate(), seat.startTime())))
                .conditionExpression("lessonStatus = :booked AND seatsTaken = :two AND shareCount = :two AND startsAtUtc > :now"
                        + " AND attribute_not_exists(pendingLeave)")
                .updateExpression(set).expressionAttributeValues(values).build()).build();
    }

    /** A family's batch header, {@code PLANNED}, in the coach's partition. */
    public void startForFamily(ClientContext ctx, LinkedSkater skater, ChangeBatch planned) {
        clients.clientFor(ctx, skater.coach()).putItem(request -> request.tableName(table).item(CancellationItems.header(skater.coachId(), planned))
                .conditionExpression("attribute_not_exists(SK)"));
    }

    public void finishForFamily(ClientContext ctx, LinkedSkater skater, ChangeBatch executed) {
        clients.clientFor(ctx, skater.coach()).putItem(request -> request.tableName(table).item(CancellationItems.header(skater.coachId(), executed)));
    }

    // ---------------------------------------------------------------------- the coach

    /**
     * One lesson the coach cancels, in its own transaction: every seat in it deleted (as read), a line for each
     * booked seat, and the lesson time released or held. An unanswered invitation is deleted with no line (S11).
     *
     * @param header put in the same transaction when the whole batch is this one lesson; otherwise {@code null}
     */
    public boolean cancelByCoach(AccessContext ctx, ChangeBatch batch, CoachCancelPlan.Cancel cancel, List<CancellationLine> lines,
                                 ChangeBatch header, Instant now) {
        List<TransactWriteItem> items = new ArrayList<>();
        for (Seat seat : cancel.seats()) {
            items.add(deleteSeat(seat, now, null, null));
        }
        items.add(lessonAfter(ctx.coachId(), cancel.time().lessonDate(), cancel.time().startTime(), cancel.seats().size(),
                cancel.after(), now));
        lines.forEach(line -> items.add(put(CancellationItems.line(ctx.coachId(), line))));
        if (header != null) {
            items.add(put(CancellationItems.header(ctx.coachId(), header)));
        }
        return write(clients.clientFor(ctx), items);
    }

    /**
     * One lesson a blocked family leaves because the coach chose Cancel (Prevent Booking.md, decisions 2, 40 and 45): its
     * seats deleted as read, a line for each, and the lesson time changed as {@code leave} says, as {@link #cancelOwn} does
     * for the family's own cancel. Another family's booked seat is never touched.
     *
     * @param mine    the family's booked seats in it: two when siblings share it, with {@code leave} then {@code RELEASE}
     * @param invited with {@code WITHDRAW}, the unanswered invitation that ends with it; otherwise null
     * @param pending with {@code IN_TIME}, the staying family's question; otherwise null
     */
    public boolean cancelForBalance(AccessContext ctx, List<Seat> mine, List<CancellationLine> lines, Sharing.Leave leave, Seat invited,
                                    ShareRepository.PendingLeave pending, Instant now) {
        Seat any = mine.get(0);
        List<TransactWriteItem> items = new ArrayList<>();
        mine.forEach(seat -> items.add(deleteSeat(seat, now, ":c", seat.clientId())));
        if (leave == Sharing.Leave.IN_TIME || leave == Sharing.Leave.LATE) {
            items.add(leaveShared(ctx.coachId(), any, pending, now));
        } else {
            if (invited != null) {
                items.add(deleteSeat(invited, now, null, null));
                items.add(put(ShareRepository.ended(invited, ShareRepository.Ended.WITHDRAWN, null, ctx.coachId(), now)));
            }
            items.add(lessonAfter(ctx.coachId(), any.lessonDate(), any.startTime(), mine.size() + (invited == null ? 0 : 1),
                    AfterCancel.RELEASE, now));
        }
        lines.forEach(line -> items.add(put(CancellationItems.line(ctx.coachId(), line))));
        return write(clients.clientFor(ctx), items);
    }

    /** As {@link #markWithdrawn(ClientContext, LinkedSkater, String, Instant)}, for the family {@link #cancelForBalance} cancelled. */
    public void markWithdrawn(AccessContext ctx, String clientId, String inviteId, Instant now) {
        BookingRepository.putMarker(clients.clientFor(ctx), table, ctx.coachId(),
                BookingRepository.endedMarkerKey(clientId, inviteId, ShareRepository.Ended.WITHDRAWN), clientId, List.of(), now);
    }

    /** Cancel rest of week: an open time that hasn't started becomes {@code HELD}, if it's still open and empty. */
    public boolean holdOpen(AccessContext ctx, LessonTime time, Instant now) {
        Map<String, AttributeValue> values = new HashMap<>();
        values.put(":open", FamilyItems.dynamoString(LessonTime.Status.OPEN.name()));
        values.put(":held", FamilyItems.dynamoString(LessonTime.Status.HELD.name()));
        values.put(":zero", AttributeValue.fromN("0"));
        values.put(":now", FamilyItems.dynamoString(seconds(now)));
        try {
            clients.clientFor(ctx).updateItem(UpdateItemRequest.builder().tableName(table)
                    .key(FamilyItems.key("COACH#" + ctx.coachId(), time.key()))
                    .conditionExpression("lessonStatus = :open AND seatsTaken = :zero AND startsAtUtc > :now")
                    .updateExpression("SET lessonStatus = :held").expressionAttributeValues(values).build());
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /** A batch larger than one lesson: the header first, {@code PLANNED}, then each lesson, then {@link #finish}. */
    public void start(AccessContext ctx, ChangeBatch planned) {
        clients.clientFor(ctx).putItem(request -> request.tableName(table).item(CancellationItems.header(ctx.coachId(), planned))
                .conditionExpression("attribute_not_exists(SK)"));
    }

    /** The header marked {@code EXECUTED} last, with what was actually done. */
    public void finish(AccessContext ctx, ChangeBatch executed) {
        clients.clientFor(ctx).putItem(request -> request.tableName(table).item(CancellationItems.header(ctx.coachId(), executed)));
    }

    /** The coach's change-batch headers, oldest first. */
    public List<ChangeBatch> batches(AccessContext ctx) {
        return query(ctx, CancellationItems.BATCH).stream().map(CancellationItems::batch).toList();
    }

    /** The coach's cancellation lines, oldest first. */
    public List<CancellationLine> lines(AccessContext ctx) {
        return query(ctx, CancellationItems.LINE).stream().map(CancellationItems::lineFrom).toList();
    }

    // --------------------------------------------------------------------- helpers

    /** Delete one seat as it was read: same status and join time, and not started. Optionally still the family's. */
    private TransactWriteItem deleteSeat(Seat seat, Instant now, String clientParam, String clientId) {
        Map<String, AttributeValue> values = new HashMap<>();
        values.put(":st", FamilyItems.dynamoString(seat.seatStatus().name()));
        values.put(":joined", FamilyItems.dynamoString(seat.joinedAt().toString()));
        values.put(":now", FamilyItems.dynamoString(seconds(now)));
        String cond = "seatStatus = :st AND joinedAt = :joined AND startsAtUtc > :now";
        if (clientParam != null) {
            values.put(clientParam, FamilyItems.dynamoString(clientId));
            cond += " AND clientId = " + clientParam;
        }
        return TransactWriteItem.builder().delete(Delete.builder().tableName(table)
                .key(FamilyItems.key("COACH#" + seat.coachId(), seat.key())).conditionExpression(cond)
                .expressionAttributeValues(values).build()).build();
    }

    /** The lesson time once {@code leaving} seats have gone, all of them: released ({@code OPEN}) or held. */
    private TransactWriteItem lessonAfter(String coachId, LocalDate date, LocalTime start, int leaving, AfterCancel after, Instant now) {
        Map<String, AttributeValue> values = new HashMap<>();
        values.put(":booked", FamilyItems.dynamoString(LessonTime.Status.BOOKED.name()));
        values.put(":n", AttributeValue.fromN(Integer.toString(leaving)));
        values.put(":now", FamilyItems.dynamoString(seconds(now)));
        values.put(":after", FamilyItems.dynamoString(after.lessonStatus(0).name()));
        values.put(":zero", AttributeValue.fromN("0"));
        values.put(":none", AttributeValue.fromL(List.of()));
        return TransactWriteItem.builder().update(Update.builder().tableName(table)
                .key(FamilyItems.key("COACH#" + coachId, LessonTime.key(date, start)))
                .conditionExpression("lessonStatus = :booked AND seatsTaken = :n AND startsAtUtc > :now")
                .updateExpression("SET lessonStatus = :after, seatsTaken = :zero, shareCount = :zero, joinOrder = :none"
                        + " REMOVE pendingLeave, GSI4PK, GSI4SK, dueKind, dueAt")
                .expressionAttributeValues(values).build()).build();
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

    private List<Map<String, AttributeValue>> query(AccessContext ctx, String prefix) {
        List<Map<String, AttributeValue>> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = clients.clientFor(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND begins_with(SK, :p)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()), ":p", FamilyItems.dynamoString(prefix)))
                    .exclusiveStartKey(start).build());
            out.addAll(response.items());
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    /** Whole seconds: {@code startsAtUtc} text compares by time only at the same precision (as booking does). */
    private static String seconds(Instant now) {
        return now.truncatedTo(ChronoUnit.SECONDS).toString();
    }
}
