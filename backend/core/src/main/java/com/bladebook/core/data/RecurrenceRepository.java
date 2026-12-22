package com.bladebook.core.data;

import com.bladebook.core.domain.Recurrence;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * A family's repeating-booking headers, in its own partition (ADR-MASTER section 7). The application never deletes one.
 */
public final class RecurrenceRepository {

    private final TenantClients clients;
    private final String table;

    public RecurrenceRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** Writes the header only if there isn't one: after booking, and for the header repair. False if it was there. */
    public boolean putIfMissing(ClientContext ctx, Recurrence recurrence) {
        try {
            clients.clientFor(ctx).putItem(request -> request.tableName(table).item(item(ctx, recurrence)).conditionExpression("attribute_not_exists(SK)"));
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /**
     * Claims the header for one change (end earlier, less often, stop) before anything is cancelled: only if it's still as
     * read and no other change is in progress, or the one in progress started before {@code abandonedBefore} (its request
     * died). Sets {@code changingId} and {@code changingSince}. False if another window got there first.
     */
    public boolean claim(ClientContext ctx, Recurrence asRead, String changeId, Instant now, Instant abandonedBefore) {
        try {
            clients.clientFor(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key(ctx.partitionKey(), asRead.key()))
                    .conditionExpression("recurrenceStatus = :st AND endDate = :end AND intervalWeeks = :iw"
                            + " AND (attribute_not_exists(changingId) OR changingSince < :stale)")
                    .updateExpression("SET changingId = :id, changingSince = :now")
                    .expressionAttributeValues(Map.of(":st", FamilyItems.dynamoString(asRead.status().name()),
                            ":end", FamilyItems.dynamoString(asRead.endDate().toString()),
                            ":iw", AttributeValue.fromN(Integer.toString(asRead.intervalWeeks())),
                            ":stale", FamilyItems.dynamoString(abandonedBefore.toString()), ":id", FamilyItems.dynamoString(changeId),
                            ":now", FamilyItems.dynamoString(now.toString()))).build());
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /** The change's result (the new end date, interval or status), with the claim removed: only while it's still this change's. */
    public boolean save(ClientContext ctx, Recurrence recurrence, String changeId) {
        try {
            clients.clientFor(ctx).putItem(request -> request.tableName(table).item(item(ctx, recurrence))
                    .conditionExpression("changingId = :id")
                    .expressionAttributeValues(Map.of(":id", FamilyItems.dynamoString(changeId))));
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /** A change that couldn't finish lets go of the header, as it was. */
    public void release(ClientContext ctx, Recurrence recurrence, String changeId) {
        try {
            clients.clientFor(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key(ctx.partitionKey(), recurrence.key()))
                    .conditionExpression("changingId = :id").updateExpression("REMOVE changingId, changingSince")
                    .expressionAttributeValues(Map.of(":id", FamilyItems.dynamoString(changeId))).build());
        } catch (ConditionalCheckFailedException gone) {
            // no longer ours
        }
    }

    public List<Recurrence> list(ClientContext ctx) {
        List<Recurrence> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = clients.clientFor(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND begins_with(SK, :p)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()), ":p", FamilyItems.dynamoString("RECURRENCE#")))
                    .exclusiveStartKey(start).build());
            response.items().forEach(item -> out.add(from(item)));
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    private static Map<String, AttributeValue> item(ClientContext ctx, Recurrence recurrence) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key(ctx.partitionKey(), recurrence.key()));
        item.put("coachId", FamilyItems.dynamoString(recurrence.coachId()));
        item.put("recurrenceId", FamilyItems.dynamoString(recurrence.recurrenceId()));
        item.put("studentId", FamilyItems.dynamoString(recurrence.studentId()));
        item.put("clientId", FamilyItems.dynamoString(recurrence.clientId()));
        item.put("weekday", FamilyItems.dynamoString(recurrence.weekday().name()));
        item.put("startTime", FamilyItems.dynamoString(recurrence.startTime().toString()));
        item.put("intervalWeeks", AttributeValue.fromN(Integer.toString(recurrence.intervalWeeks())));
        item.put("endDate", FamilyItems.dynamoString(recurrence.endDate().toString()));
        item.put("startedOn", FamilyItems.dynamoString(recurrence.startedOn().toString()));
        item.put("recurrenceStatus", FamilyItems.dynamoString(recurrence.status().name()));
        return item;
    }

    private static Recurrence from(Map<String, AttributeValue> item) {
        return new Recurrence(FamilyItems.readString(item, "coachId"), FamilyItems.readString(item, "recurrenceId"),
                FamilyItems.readString(item, "studentId"), FamilyItems.readString(item, "clientId"),
                DayOfWeek.valueOf(FamilyItems.readString(item, "weekday")), LocalTime.parse(FamilyItems.readString(item, "startTime")),
                Integer.parseInt(item.get("intervalWeeks").n()), LocalDate.parse(FamilyItems.readString(item, "endDate")),
                LocalDate.parse(FamilyItems.readString(item, "startedOn")),
                Recurrence.Status.valueOf(FamilyItems.readString(item, "recurrenceStatus")));
    }
}
