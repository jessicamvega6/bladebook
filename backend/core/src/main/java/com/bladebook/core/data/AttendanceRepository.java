package com.bladebook.core.data;

import java.util.HashMap;
import com.bladebook.core.domain.Seat;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.OptionalInt;

/**
 * Attendance on seats, in the coach's partition (ADR-MASTER section 11). Capture is a conditional write: the seat must
 * still be {@code BOOKED}, so a replay of something already recorded fails the condition and is reported as already
 * recorded, and one onto a cancelled seat finds no seat. Correction (the coach website's Lessons page) overwrites on
 * purpose, without that condition.
 */
public final class AttendanceRepository {

    public enum Capture { RECORDED, ALREADY_RECORDED, GONE }

    /** A seat with its outcome's tap time ({@code null} until something is recorded). */
    public record SeatOutcome(Seat seat, Instant outcomeAt) {
    }

    private final TenantClients clients;
    private final String table;

    public AttendanceRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    public BookingBlockRepository blocks() {
        return new BookingBlockRepository(clients, table);
    }

    /**
     * As {@link #capture} and {@link #correct}, on a seat with nothing recorded yet whose late-payment days have already
     * passed: the outcome, the fee and the family's booking block in one write, or none of them. False if the seat isn't as it
     * was read (recorded, paid or gone since) or the family has been blocked since.
     *
     * @param fee    the late-payment fee, or empty: none is due
     * @param family the family to block, or null
     */
    public boolean recordLate(AccessContext ctx, String seatKey, Seat.Status outcome, Instant outcomeAt, Instant now, OptionalInt fee,
                              BookingBlockRepository.Family family, int blockDays) {
        Map<String, AttributeValue> values = new HashMap<>(fee.isPresent() ? LateFeeItems.values(fee.getAsInt(), now)
                : Map.of(":unpaid", FamilyItems.dynamoString("UNPAID")));
        values.putAll(Map.of(":booked", FamilyItems.dynamoString(Seat.Status.BOOKED.name()), ":st", FamilyItems.dynamoString(outcome.name()),
                ":at", FamilyItems.dynamoString(outcomeAt.toString()), ":now", FamilyItems.dynamoString(now.toString())));
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(FamilyItems.key(ctx.partitionKey(), seatKey))
                .conditionExpression("seatStatus = :booked AND " + (fee.isPresent() ? LateFeeItems.CAN_ADD : LateFeeItems.UNPAID))
                .updateExpression("SET seatStatus = :st, outcomeAt = :at, recordedAt = :now" + (fee.isPresent() ? ", " + LateFeeItems.ADD : ""))
                .expressionAttributeValues(values).build()).build());
        if (family != null) {
            items.addAll(blocks().of(ctx).startItems(family, now, blockDays));
        }
        return BookingBlockRepository.write(db(ctx), items);
    }

    /** Records present or absent on a seat still {@code BOOKED}: {@code outcomeAt} the tap time, {@code recordedAt} now. */
    public Capture capture(AccessContext ctx, String seatKey, Seat.Status outcome, Instant outcomeAt, Instant now) {
        try {
            db(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key(ctx.partitionKey(), seatKey))
                    .conditionExpression("seatStatus = :booked")
                    .updateExpression("SET seatStatus = :st, outcomeAt = :at, recordedAt = :now")
                    .expressionAttributeValues(Map.of(":booked", FamilyItems.dynamoString(Seat.Status.BOOKED.name()), ":st", FamilyItems.dynamoString(outcome.name()),
                            ":at", FamilyItems.dynamoString(outcomeAt.toString()), ":now", FamilyItems.dynamoString(now.toString()))).build());
            return Capture.RECORDED;
        } catch (ConditionalCheckFailedException error) {
            Map<String, AttributeValue> item = db(ctx).getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                    .key(FamilyItems.key(ctx.partitionKey(), seatKey)).build()).item();
            return item == null || item.isEmpty() ? Capture.GONE : Capture.ALREADY_RECORDED;
        }
    }

    /** The Lessons page's correction: overwrites whatever was recorded. False if the seat no longer exists. */
    public boolean correct(AccessContext ctx, String seatKey, Seat.Status outcome, Instant now) {
        try {
            db(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key(ctx.partitionKey(), seatKey))
                    .conditionExpression("attribute_exists(SK) AND seatStatus IN (:booked, :in, :no)")
                    .updateExpression("SET seatStatus = :st, recordedAt = :now, outcomeAt = if_not_exists(outcomeAt, :now)")
                    .expressionAttributeValues(Map.of(":booked", FamilyItems.dynamoString("BOOKED"), ":in", FamilyItems.dynamoString("CHECKED_IN"),
                            ":no", FamilyItems.dynamoString("NO_SHOW"), ":st", FamilyItems.dynamoString(outcome.name()), ":now", FamilyItems.dynamoString(now.toString()))).build());
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /** Seats from {@code from} to {@code to} inclusive, in key order, with their outcome times. */
    public List<SeatOutcome> seats(AccessContext ctx, LocalDate from, LocalDate to) {
        List<SeatOutcome> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND SK BETWEEN :a AND :b")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()),
                            ":a", FamilyItems.dynamoString(SeatItems.SEAT + from), ":b", FamilyItems.dynamoString(SeatItems.SEAT + to + "#~")))
                    .exclusiveStartKey(start).build());
            for (Map<String, AttributeValue> item : response.items()) {
                out.add(new SeatOutcome(SeatItems.seat(item), item.containsKey("outcomeAt") ? Instant.parse(item.get("outcomeAt").s()) : null));
            }
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    private DynamoDbClient db(AccessContext ctx) {
        return clients.clientFor(ctx);
    }
}
