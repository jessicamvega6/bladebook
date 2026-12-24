package com.bladebook.core.data;

import com.bladebook.core.domain.FinancialSummary;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * A closed year's saved figures and the corrections to closed years, in the coach's partition (Batch 26
 * decision 4 and ADR-MASTER section 12, amended 2026-11-16).
 *
 * <ul>
 *   <li>{@code CLOSEDYEAR#<year>}: the year's twelve months as they stood when it was first saved: {@code months}
 *       (each {@code month}, {@code hasLessons}, {@code paidLessons}, {@code gross}, {@code earlierLessons},
 *       {@code earlierGross}, {@code undoneLessons}, {@code undoneGross}, {@code lateGross}, {@code feeGross}; amounts per currency in minor units),
 *       {@code savedAt}, {@code savedBy}. Written only if not already there, so it never changes once saved.</li>
 *   <li>{@code PAYCORRECTION#<undoneAt>#<seatKey>}: a payment undone after the year it counted in had closed:
 *       {@code undoneAt}, {@code lessonDate}, {@code startTime}, {@code studentId}, {@code amountMinor},
 *       {@code currency}, {@code forYear} (the closed year it counted in), {@code undoneBy}. Written with the undo,
 *       in one transaction ({@link PaymentRepository#undo(AccessContext, String, Undone)}).</li>
 * </ul>
 * Neither holds a name or any personal data.
 */
public final class FinancialRepository {

    /** Who saved a closed year first: the January job, a read of the year, or an undo of one of its payments. */
    public enum SavedBy { JOB, READ, UNDO }

    public record SavedYear(int year, List<FinancialSummary.Month> months, Instant savedAt, SavedBy savedBy) {

        public SavedYear {
            months = List.copyOf(months);
        }
    }

    /** A payment undone after the year it counted in ({@code forYear}) had closed. {@code amountMinor}: what it counted. */
    public record Undone(Instant at, String seatKey, LocalDate lessonDate, LocalTime startTime, String studentId, int amountMinor,
                         String currency, int forYear) {
    }

    static final String CLOSED_YEAR = "CLOSEDYEAR#";
    static final String CORRECTION = "PAYCORRECTION#";

    private final TenantClients clients;
    private final String table;

    public FinancialRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    public Optional<SavedYear> savedYear(AccessContext ctx, int year) {
        Map<String, AttributeValue> item = db(ctx).getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(FamilyItems.key(ctx.partitionKey(), CLOSED_YEAR + year)).build()).item();
        if (item == null || item.isEmpty()) {
            return Optional.empty();
        }
        List<FinancialSummary.Month> months = new ArrayList<>();
        for (AttributeValue value : item.get("months").l()) {
            Map<String, AttributeValue> monthItem = value.m();
            months.add(new FinancialSummary.Month(YearMonth.parse(monthItem.get("month").s()), monthItem.get("hasLessons").bool(),
                    Integer.parseInt(monthItem.get("paidLessons").n()), amounts(monthItem.get("gross")), Map.of(),
                    Integer.parseInt(monthItem.get("earlierLessons").n()), amounts(monthItem.get("earlierGross")),
                    Integer.parseInt(monthItem.get("undoneLessons").n()), amounts(monthItem.get("undoneGross")),
                    monthItem.containsKey("lateGross") ? amounts(monthItem.get("lateGross")) : Map.of(), // none before Batch 36
                    monthItem.containsKey("feeGross") ? amounts(monthItem.get("feeGross")) : Map.of())); // none before Batch 38
        }
        return Optional.of(new SavedYear(Integer.parseInt(item.get("year").n()), months, Instant.parse(item.get("savedAt").s()),
                SavedBy.valueOf(item.get("savedBy").s())));
    }

    /** Saves a closed year's figures unless they're already there. False: already saved, and left as they were. */
    public boolean saveYear(AccessContext ctx, SavedYear savedYear) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key(ctx.partitionKey(), CLOSED_YEAR + savedYear.year()));
        item.put("year", dynamoNumber(savedYear.year()));
        item.put("savedAt", FamilyItems.dynamoString(savedYear.savedAt().toString()));
        item.put("savedBy", FamilyItems.dynamoString(savedYear.savedBy().name()));
        List<AttributeValue> months = new ArrayList<>();
        for (FinancialSummary.Month month : savedYear.months()) {
            Map<String, AttributeValue> monthItem = new LinkedHashMap<>();
            monthItem.put("month", FamilyItems.dynamoString(month.month().toString()));
            monthItem.put("hasLessons", AttributeValue.fromBool(month.hasLessons()));
            monthItem.put("paidLessons", dynamoNumber(month.paidLessons()));
            monthItem.put("gross", amounts(month.gross()));
            monthItem.put("earlierLessons", dynamoNumber(month.earlierLessons()));
            monthItem.put("earlierGross", amounts(month.earlierGross()));
            monthItem.put("undoneLessons", dynamoNumber(month.undoneLessons()));
            monthItem.put("undoneGross", amounts(month.undoneGross()));
            monthItem.put("lateGross", amounts(month.lateGross()));
            monthItem.put("feeGross", amounts(month.feeGross()));
            months.add(AttributeValue.fromM(monthItem));
        }
        item.put("months", AttributeValue.fromL(months));
        try {
            db(ctx).putItem(PutItemRequest.builder().tableName(table).item(item).conditionExpression("attribute_not_exists(SK)").build());
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /**
     * Corrections made from {@code from} to {@code to}, with a day's margin each side (the keys are UTC timestamps,
     * whose text doesn't always sort as time does); {@link FinancialSummary} keeps only the year's own.
     */
    public List<FinancialSummary.Correction> corrections(AccessContext ctx, Instant from, Instant to) {
        List<FinancialSummary.Correction> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND SK BETWEEN :a AND :b")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()),
                            ":a", FamilyItems.dynamoString(CORRECTION + from.minus(Duration.ofDays(1))),
                            ":b", FamilyItems.dynamoString(CORRECTION + to.plus(Duration.ofDays(1)) + "~")))
                    .exclusiveStartKey(start).build());
            for (Map<String, AttributeValue> item : response.items()) {
                out.add(new FinancialSummary.Correction(Instant.parse(item.get("undoneAt").s()), LocalDate.parse(item.get("lessonDate").s()),
                        Integer.parseInt(item.get("amountMinor").n()), item.get("currency").s(),
                        item.get("SK").s().contains("#" + CancellationItems.LINE))); // PAYCORRECTION#<at>#CANCELLED#...: a late cancellation's
            }
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    /** The correction item, for the undo's transaction. */
    static Map<String, AttributeValue> correctionItem(AccessContext ctx, Undone undone) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key(ctx.partitionKey(), CORRECTION + undone.at() + "#" + undone.seatKey()));
        item.put("undoneAt", FamilyItems.dynamoString(undone.at().toString()));
        item.put("lessonDate", FamilyItems.dynamoString(undone.lessonDate().toString()));
        item.put("startTime", FamilyItems.dynamoString(undone.startTime().toString()));
        item.put("studentId", FamilyItems.dynamoString(undone.studentId()));
        item.put("amountMinor", dynamoNumber(undone.amountMinor()));
        item.put("currency", FamilyItems.dynamoString(undone.currency()));
        item.put("forYear", dynamoNumber(undone.forYear()));
        item.put("undoneBy", FamilyItems.dynamoString(ctx.coachId()));
        return item;
    }

    private static AttributeValue dynamoNumber(long value) {
        return AttributeValue.fromN(Long.toString(value));
    }

    private static AttributeValue amounts(Map<String, Long> byCurrency) {
        Map<String, AttributeValue> item = new LinkedHashMap<>();
        byCurrency.forEach((currency, amount) -> item.put(currency, dynamoNumber(amount)));
        return AttributeValue.fromM(item);
    }

    private static Map<String, Long> amounts(AttributeValue stored) {
        Map<String, Long> out = new HashMap<>();
        stored.m().forEach((currency, amount) -> out.put(currency, Long.parseLong(amount.n())));
        return out;
    }

    private DynamoDbClient db(AccessContext ctx) {
        return clients.clientFor(ctx);
    }
}
