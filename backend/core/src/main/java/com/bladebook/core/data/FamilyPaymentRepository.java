package com.bladebook.core.data;

import com.bladebook.core.domain.LateFee;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.PaymentReport;
import com.bladebook.core.domain.Seat;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * A family's own payments (ADR-MASTER sections 12 and 16): its seats and late cancellations, read from GSI1, which is
 * locked to the family, and its reports of having paid, written on those items in the coach's partition. Each write takes a
 * {@link LinkedSkater} and is conditional on the item being this family's and still unpaid. It never writes
 * {@code paymentStatus}.
 */
public final class FamilyPaymentRepository {

    /**
     * One lesson the family owes, or owed: exactly one of {@code seat} and {@code line} is set, {@code line} on a late
     * cancellation. {@code report} is null unless the family has said it paid. {@code fee}: its late-payment fee, or null.
     */
    public record OwnLesson(String coachId, String key, Seat seat, CancellationLine line, Payment.Status status, PaymentReport report,
                            LateFee fee) {

        public LocalDate date() {
            return seat != null ? seat.lessonDate() : line.lessonDate();
        }

        public String studentId() {
            return seat != null ? seat.studentId() : line.studentId();
        }
    }

    /** What a report writes on a seat or a cancellation line. */
    public static final List<String> ATTRIBUTES = List.of("reportedAsPaid", "reportedVia", "reportedPaidAt");

    /** A lesson to report, whose skater has passed the write link check. */
    public record Target(LinkedSkater skater, String key) {
    }

    private final TenantClients clients;
    private final String table;

    public FamilyPaymentRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** The family's lessons with every coach dated up to {@code to}, and its late cancellations: never an unanswered invitation. */
    public List<OwnLesson> lessons(ClientContext ctx, LocalDate to) {
        List<OwnLesson> out = new ArrayList<>();
        for (Map<String, AttributeValue> item : index(ctx, SeatItems.SEAT, to)) {
            Seat seat = SeatItems.seat(item);
            if (seat.seatStatus() != Seat.Status.INVITED) {
                out.add(new OwnLesson(seat.coachId(), seat.key(), seat, null, status(item), report(item), LateFeeItems.read(item)));
            }
        }
        for (Map<String, AttributeValue> item : index(ctx, CancellationItems.LINE, to)) {
            CancellationLine line = CancellationItems.lineFrom(item);
            out.add(new OwnLesson(FamilyItems.readString(item, "PK").substring("COACH#".length()), line.key(), null, line, status(item),
                    report(item), LateFeeItems.read(item)));
        }
        return out;
    }

    /**
     * Reports every lesson paid with {@code via}, all or none: the family is about to pay their total, so one that has
     * changed (paid, waived, gone or already reported) stops the rest. All are with one coach.
     */
    public boolean report(ClientContext ctx, List<Target> targets, Payment.Via via, Instant now) {
        List<TransactWriteItem> writes = new ArrayList<>();
        for (Target target : targets) {
            Map<String, AttributeValue> values = mine(target.skater());
            values.put(":yes", AttributeValue.fromBool(true));
            values.put(":via", FamilyItems.dynamoString(via.name()));
            values.put(":at", FamilyItems.dynamoString(now.toString()));
            writes.add(TransactWriteItem.builder().update(Update.builder().tableName(table)
                    .key(FamilyItems.key("COACH#" + target.skater().coachId(), target.key()))
                    .conditionExpression(UNPAID_AND_MINE + " AND attribute_not_exists(reportedAsPaid)")
                    .updateExpression("SET reportedAsPaid = :yes, reportedVia = :via, reportedPaidAt = :at")
                    .expressionAttributeValues(values).build()).build());
        }
        try {
            clients.clientFor(ctx, targets.get(0).skater().coach())
                    .transactWriteItems(TransactWriteItemsRequest.builder().transactItems(writes).build());
            return true;
        } catch (TransactionCanceledException error) {
            return false;
        }
    }

    /** Takes a report back, while the coach hasn't marked the lesson paid or waived it. Taking back none is a success. */
    public boolean undoReport(ClientContext ctx, LinkedSkater skater, String key) {
        try {
            clients.clientFor(ctx, skater.coach()).updateItem(UpdateItemRequest.builder().tableName(table)
                    .key(FamilyItems.key("COACH#" + skater.coachId(), key)).conditionExpression(UNPAID_AND_MINE)
                    .updateExpression("REMOVE reportedAsPaid, reportedVia, reportedPaidAt")
                    .expressionAttributeValues(mine(skater)).build());
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    private static final String UNPAID_AND_MINE = "clientId = :me AND studentId = :skater"
            + " AND (attribute_not_exists(paymentStatus) OR paymentStatus = :unpaid)";

    private static Map<String, AttributeValue> mine(LinkedSkater skater) {
        return new HashMap<>(Map.of(":me", FamilyItems.dynamoString(skater.clientId()),
                ":skater", FamilyItems.dynamoString(skater.studentId()), ":unpaid", FamilyItems.dynamoString("UNPAID")));
    }

    private static Payment.Status status(Map<String, AttributeValue> item) {
        return Payment.of(FamilyItems.readString(item, "paymentStatus"));
    }

    /** The family's report on a seat or a cancellation line, or null. */
    static PaymentReport report(Map<String, AttributeValue> item) {
        return item.containsKey("reportedAsPaid") ? new PaymentReport(Payment.Via.valueOf(item.get("reportedVia").s()),
                Instant.parse(item.get("reportedPaidAt").s())) : null;
    }

    private List<Map<String, AttributeValue>> index(ClientContext ctx, String prefix, LocalDate to) {
        List<Map<String, AttributeValue>> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = clients.clientFor(ctx).query(QueryRequest.builder().tableName(table).indexName(LocalTable.GSI1)
                    .keyConditionExpression("GSI1PK = :pk AND GSI1SK BETWEEN :a AND :b")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()),
                            ":a", FamilyItems.dynamoString(prefix), ":b", FamilyItems.dynamoString(prefix + to + "#~")))
                    .exclusiveStartKey(start).build());
            out.addAll(response.items());
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }
}
