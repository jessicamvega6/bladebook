package com.bladebook.core.data;

import com.bladebook.core.domain.LateFee;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.PaymentReport;
import com.bladebook.core.domain.Seat;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Payment on seats, in the coach's partition (ADR-MASTER section 12). Each write is conditional on the status the
 * coach saw, and on a paid lesson when it was marked paid and how, so two windows can't, say, pay a lesson the other
 * just waived, undo a payment the other made again after undoing the one this window showed, or put back how they paid
 * after the other changed it. {@code paidVia} is stored on the seat, so
 * a payment type switched off later doesn't change past records.
 */
public final class PaymentRepository {

    /** Every seat attribute a payment writes or removes: the status, how and when, the unpaid index's keys (GSI3) and the late-payment fee. */
    public static final List<String> ATTRIBUTES = List.of("paymentStatus", "paidAt", "markedPaidBy", "paidVia", "paidViaOther",
            "waivedAt", "waivedBy", "GSI3PK", "GSI3SK", LateFeeItems.MINOR, LateFeeItems.ADDED_AT, LateFeeItems.WAIVED_AT,
            LateFeeItems.WAIVED_BY);

    /**
     * A seat with its payment as stored. {@code paidVia} and {@code paidAt} only when paid; {@code paidViaOther}, what
     * "Other" was in the coach's words, only with {@code OTHER}. {@code report}: the family's own report that it paid, or null.
     * {@code fee}: its late-payment fee, waived or not, or null.
     */
    public record PaidSeat(Seat seat, Payment.Status status, Payment.Via paidVia, Instant paidAt, String paidViaOther,
                           PaymentReport report, LateFee fee) {
    }

    /** A family's late cancellation with its payment as stored (Batch 36): the line is owed until marked paid or waived. */
    public record OwedLine(CancellationLine line, Payment.Status status, Payment.Via paidVia, Instant paidAt, String paidViaOther,
                           PaymentReport report, LateFee fee) {
    }

    private final TenantClients clients;
    private final String table;

    public PaymentRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** Seats from {@code from} to {@code to} inclusive, in key order. */
    public List<PaidSeat> seats(AccessContext ctx, LocalDate from, LocalDate to) {
        List<PaidSeat> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND SK BETWEEN :a AND :b")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()),
                            ":a", FamilyItems.dynamoString(SeatItems.SEAT + from), ":b", FamilyItems.dynamoString(SeatItems.SEAT + to + "#~")))
                    .exclusiveStartKey(start).build());
            for (Map<String, AttributeValue> item : response.items()) {
                out.add(new PaidSeat(SeatItems.seat(item), Payment.of(FamilyItems.readString(item, "paymentStatus")),
                        item.containsKey("paidVia") ? Payment.Via.valueOf(item.get("paidVia").s()) : null,
                        item.containsKey("paidAt") ? Instant.parse(item.get("paidAt").s()) : null,
                        FamilyItems.readString(item, "paidViaOther"), FamilyPaymentRepository.report(item), LateFeeItems.read(item)));
            }
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    /**
     * Late cancellations whose lesson is from {@code from} to {@code to} inclusive: only lines that carry a payment status.
     * A line's key sorts by when it was cancelled, so every line is read and the range applied here.
     */
    public List<OwedLine> lines(AccessContext ctx, LocalDate from, LocalDate to) {
        List<OwedLine> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND begins_with(SK, :line)").filterExpression("attribute_exists(paymentStatus)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()), ":line", FamilyItems.dynamoString(CancellationItems.LINE)))
                    .exclusiveStartKey(start).build());
            for (Map<String, AttributeValue> item : response.items()) {
                OwedLine owed = owed(item);
                if (!owed.line().lessonDate().isBefore(from) && !owed.line().lessonDate().isAfter(to)) {
                    out.add(owed);
                }
            }
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    /** One late cancellation by its key, if it is one that's owed (carries a payment status). */
    public Optional<OwedLine> line(AccessContext ctx, String key) {
        if (key == null || !key.startsWith(CancellationItems.LINE)) {
            return Optional.empty();
        }
        Map<String, AttributeValue> item = db(ctx).getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(FamilyItems.key(ctx.partitionKey(), key)).build()).item();
        return item == null || !item.containsKey("paymentStatus") ? Optional.empty() : Optional.of(owed(item));
    }

    private static OwedLine owed(Map<String, AttributeValue> item) {
        return new OwedLine(CancellationItems.lineFrom(item), Payment.of(FamilyItems.readString(item, "paymentStatus")),
                item.containsKey("paidVia") ? Payment.Via.valueOf(item.get("paidVia").s()) : null,
                item.containsKey("paidAt") ? Instant.parse(item.get("paidAt").s()) : null,
                FamilyItems.readString(item, "paidViaOther"), FamilyPaymentRepository.report(item), LateFeeItems.read(item));
    }

    /**
     * The date of the coach's oldest unpaid lesson, from the sparse unpaid index (GSI3, access pattern 11:
     * {@code GSI3PK = COACH#<coachId>}, {@code GSI3SK = UNPAID#<date>#<studentId>}, oldest first). Only the sort key is
     * read. The Today page's unpaid figure starts its range here (Batch 22). An index read is eventually consistent, so a
     * payment made a moment ago can still be on it; the seats themselves are then read consistently.
     */
    public Optional<LocalDate> oldestUnpaid(AccessContext ctx) {
        QueryResponse response = db(ctx).query(QueryRequest.builder().tableName(table).indexName(LocalTable.GSI3)
                .keyConditionExpression("GSI3PK = :pk").expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey())))
                .projectionExpression("GSI3SK").limit(1).build());
        return response.items().stream().findFirst().map(item -> LocalDate.parse(item.get("GSI3SK").s().split("#")[1]));
    }

    /**
     * Marks paid (from unpaid, or paid again to change how): {@code paidAt}, {@code markedPaidBy}, {@code paidVia} and,
     * with {@code OTHER}, {@code paidViaOther}; whichever of the last two isn't given is removed. {@code wasPaidAt} and
     * {@code wasVia}: when the payment the coach saw was made and how; null when unpaid or not given. {@code fee}: the late-payment
     * fee they saw, or null: one added or waived since stops the write, so nobody settles an amount they weren't shown.
     */
    public boolean markPaid(AccessContext ctx, String seatKey, Payment.Status was, Instant wasPaidAt, Payment.Via wasVia,
                            Payment.Via via, String other, Instant now, LateFee fee) {
        Map<String, AttributeValue> values = new HashMap<>(Map.of(":paid", FamilyItems.dynamoString("PAID"), ":by", FamilyItems.dynamoString(ctx.coachId())));
        String set = "SET paymentStatus = :paid, markedPaidBy = :by";
        if (was != Payment.Status.PAID) {
            set += ", paidAt = :at";
            values.put(":at", FamilyItems.dynamoString(now.toString()));
            if (isLine(seatKey)) {
                set += ", expiresAt = :exp"; // settled now: kept for the lesson-record window (Batch 36)
                values.put(":exp", AttributeValue.fromN(Long.toString(Payment.expiresAt(now))));
            }
        }
        List<String> remove = new ArrayList<>(List.of("GSI3PK", "GSI3SK"));
        if (via == null) {
            remove.add("paidVia");
        } else {
            set += ", paidVia = :via";
            values.put(":via", FamilyItems.dynamoString(via.name()));
        }
        if (via != Payment.Via.OTHER || other == null) {
            remove.add("paidViaOther");
        } else {
            set += ", paidViaOther = :other";
            values.put(":other", FamilyItems.dynamoString(other));
        }
        return update(ctx, seatKey, was, wasPaidAt, wasVia, fee, set + " REMOVE " + String.join(", ", remove), values);
    }

    /** For tests: on a lesson with no late-payment fee. */
    boolean markPaid(AccessContext ctx, String seatKey, Payment.Status was, Instant wasPaidAt, Payment.Via wasVia,
                     Payment.Via via, String other, Instant now) {
        return markPaid(ctx, seatKey, was, wasPaidAt, wasVia, via, other, now, null);
    }

    /** For tests: on a lesson with no late-payment fee. */
    boolean waive(AccessContext ctx, String seatKey, Instant now) {
        return waive(ctx, seatKey, now, null);
    }

    /** Waives the late-payment fee alone: final. The lesson stays unpaid, at its own price. */
    public boolean waiveFee(AccessContext ctx, String seatKey, LateFee fee, Instant now) {
        return update(ctx, seatKey, Payment.Status.UNPAID, null, null, fee, "SET " + LateFeeItems.WAIVED_AT + " = :at, "
                + LateFeeItems.WAIVED_BY + " = :by", new HashMap<>(Map.of(":at", FamilyItems.dynamoString(now.toString()),
                ":by", FamilyItems.dynamoString(ctx.coachId()))));
    }

    /** Waives an unpaid lesson: final, with no amount. {@code fee}: as {@link #markPaid}'s; waived with it. */
    public boolean waive(AccessContext ctx, String seatKey, Instant now, LateFee fee) {
        Map<String, AttributeValue> values = new HashMap<>(Map.of(":w", FamilyItems.dynamoString("WAIVED"), ":at", FamilyItems.dynamoString(now.toString()),
                ":by", FamilyItems.dynamoString(ctx.coachId())));
        String set = "SET paymentStatus = :w, waivedAt = :at, waivedBy = :by";
        if (isLine(seatKey)) {
            set += ", expiresAt = :exp";
            values.put(":exp", AttributeValue.fromN(Long.toString(Payment.expiresAt(now))));
        }
        return update(ctx, seatKey, Payment.Status.UNPAID, null, null, fee, set + " REMOVE paidVia, paidViaOther, GSI3PK, GSI3SK", values);
    }

    public BookingBlockRepository blocks() {
        return new BookingBlockRepository(clients, table);
    }

    /** A paid lesson back to unpaid. {@code paidAt} and {@code paidVia}: the payment the coach saw. */
    public boolean undo(AccessContext ctx, String seatKey, Instant paidAt, Payment.Via paidVia) {
        return undo(ctx, seatKey, paidAt, paidVia, null);
    }

    /** As below, with no booking block to bring back. */
    public boolean undo(AccessContext ctx, String seatKey, Instant paidAt, Payment.Via paidVia, FinancialRepository.Undone correction) {
        return undo(ctx, seatKey, paidAt, paidVia, correction, null, null);
    }

    /**
     * A paid lesson back to unpaid, conditional on the payment the coach saw, with what goes with it in one transaction, or
     * nothing at all:
     * <ul>
     *   <li>{@code correction}, when the year its payment counted in has closed (Batch 26): the {@code PAYCORRECTION#}, whose
     *       year was worked out from that payment's {@code paidAt}; otherwise null;</li>
     *   <li>{@code blockedAgain}, when marking this line lifted that family's booking block (Batch 39): the block set again
     *       at {@code now}; otherwise null.</li>
     * </ul>
     */
    public boolean undo(AccessContext ctx, String seatKey, Instant paidAt, Payment.Via paidVia, FinancialRepository.Undone correction,
                        BookingBlockRepository.Family blockedAgain, Instant now) {
        Map<String, AttributeValue> values = undoValues(ctx, seatKey);
        // The late-payment fee isn't checked: it never changes on a paid line, and stays in place for the undo.
        String condition = condition(Payment.Status.PAID, paidAt, paidVia, values);
        List<TransactWriteItem> items = new ArrayList<>();
        items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(FamilyItems.key(ctx.partitionKey(), seatKey))
                .conditionExpression(condition).updateExpression(undo(seatKey)).expressionAttributeValues(values).build()).build());
        if (correction != null) {
            items.add(TransactWriteItem.builder().put(Put.builder().tableName(table).item(FinancialRepository.correctionItem(ctx, correction))
                    .conditionExpression("attribute_not_exists(SK)").build()).build());
        }
        if (blockedAgain != null) {
            items.addAll(blocks().of(ctx).restoreItems(blockedAgain, seatKey, now));
        }
        return BookingBlockRepository.write(db(ctx), items);
    }

    private static final String UNDO = "SET paymentStatus = :u, GSI3PK = :GSI3PK, GSI3SK = :GSI3SK REMOVE paidAt, markedPaidBy, paidVia, paidViaOther";

    /** Unpaid again: a late cancellation's expiry goes too, since it isn't settled any more. */
    private static String undo(String key) {
        return isLine(key) ? UNDO + ", expiresAt" : UNDO;
    }

    /** A cancellation line's key, {@code CANCELLED#<stamp>#<batchId>#SEAT#...}, rather than a seat's. */
    private static boolean isLine(String key) {
        return key.startsWith(CancellationItems.LINE);
    }

    private static Map<String, AttributeValue> undoValues(AccessContext ctx, String key) {
        // SEAT#<date>#<startTime>#<studentId>, also the end of a line's key
        String seatKey = isLine(key) ? key.substring(key.indexOf(SeatItems.SEAT)) : key;
        String[] keyParts = seatKey.split("#");
        Map<String, AttributeValue> values = new HashMap<>(Map.of(":u", FamilyItems.dynamoString("UNPAID")));
        SeatItems.unpaidIndex(ctx.coachId(), java.time.LocalDate.parse(keyParts[1]), keyParts[3])
                .forEach((placeholder, val) -> values.put(":" + placeholder, val));
        return values;
    }

    /** One conditional update: the seat must exist and still have the status, payment and late-payment fee the coach saw. */
    private boolean update(AccessContext ctx, String seatKey, Payment.Status was, Instant wasPaidAt, Payment.Via wasVia, LateFee fee,
                           String update, Map<String, AttributeValue> values) {
        String cond = condition(was, wasPaidAt, wasVia, values) + " AND " + LateFeeItems.condition(fee, values);
        return write(ctx, seatKey, cond, update, values);
    }

    private boolean write(AccessContext ctx, String seatKey, String cond, String update, Map<String, AttributeValue> values) {
        try {
            db(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key(ctx.partitionKey(), seatKey))
                    .conditionExpression(cond).updateExpression(update).expressionAttributeValues(values).build());
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /**
     * The seat exists, with the status the coach saw and the payment they saw: {@code paidAt} and {@code paidVia} as they
     * were, or none.
     */
    private static String condition(Payment.Status was, Instant wasPaidAt, Payment.Via wasVia, Map<String, AttributeValue> values) {
        values.put(":was", FamilyItems.dynamoString(was.name()));
        String paid = wasPaidAt == null ? "attribute_not_exists(paidAt)" : "paidAt = :wasAt";
        if (wasPaidAt != null) {
            values.put(":wasAt", FamilyItems.dynamoString(wasPaidAt.toString()));
        }
        paid += wasVia == null ? " AND attribute_not_exists(paidVia)" : " AND paidVia = :wasVia";
        if (wasVia != null) {
            values.put(":wasVia", FamilyItems.dynamoString(wasVia.name()));
        }
        return "attribute_exists(SK) AND " + (was == Payment.Status.UNPAID
                ? "(attribute_not_exists(paymentStatus) OR paymentStatus = :was)" : "paymentStatus = :was") + " AND " + paid;
    }

    private DynamoDbClient db(AccessContext ctx) {
        return clients.clientFor(ctx);
    }
}
