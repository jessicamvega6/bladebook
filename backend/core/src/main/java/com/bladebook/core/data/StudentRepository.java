package com.bladebook.core.data;

import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The coach's {@code STUDENT#} records (ADR-MASTER section 5, "Approval"). {@code api-coach} writes only
 * these; the family's link item follows through {@code consumer-student-link}.
 */
public final class StudentRepository {

    private static final String GONE = "That skater isn’t waiting for approval any more. Reload the page.";

    private final TenantClients clients;
    private final String table;
    private final BookingBlockRepository blocks;

    public StudentRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
        this.blocks = new BookingBlockRepository(clients, table);
    }

    /** Every skater with this coach, waiting or approved. */
    public List<StudentRecord> list(AccessContext ctx) {
        List<StudentRecord> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = clients.clientFor(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND begins_with(SK, :sk)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(ctx.partitionKey()), ":sk", FamilyItems.dynamoString(FamilyItems.STUDENT)))
                    .exclusiveStartKey(start).build());
            response.items().forEach(item -> out.add(FamilyItems.student(item)));
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    /**
     * {@code PENDING} to {@code ACTIVE}. Approving an approved skater again changes nothing. While the skater's family is
     * blocked from booking, the skater gets the family's block and the coach's answer with the approval (Prevent
     * Booking.md, decision 52), checked against the block in the same transaction in case it's lifted meanwhile.
     *
     * @throws DomainException CONFLICT when the coach has no such skater (declined, or never theirs)
     */
    public StudentRecord approve(AccessContext ctx, String studentId) {
        Map<String, AttributeValue> key = FamilyItems.studentKey(ctx.coachId(), FamilyItems.safeStudentId(studentId));
        for (int attempt = 0; attempt < 3; attempt++) {
            BookingBlockRepository.Family family = blocks.of(ctx).families().values().stream()
                    .filter(candidate -> candidate.members().stream().anyMatch(member -> member.studentId().equals(studentId)))
                    .findFirst().orElseThrow(() -> DomainException.conflict(GONE));
            if (blocks.of(ctx).approve(family, studentId)) {
                Map<String, AttributeValue> after = clients.clientFor(ctx).getItem(GetItemRequest.builder().tableName(table)
                        .consistentRead(true).key(key).build()).item();
                if (after == null || after.isEmpty()) {
                    break;
                }
                return FamilyItems.student(after);
            }
        }
        throw DomainException.conflict(GONE);
    }

    /**
     * Declining deletes the record outright; nothing is archived (ADR-MASTER section 5). Only a skater
     * still waiting can be declined.
     *
     * @return what the record held, for the family's email and the link's removal
     * @throws DomainException CONFLICT when the skater is already approved or isn't there
     */
    public StudentRecord decline(AccessContext ctx, String studentId) {
        Map<String, AttributeValue> key = FamilyItems.studentKey(ctx.coachId(), FamilyItems.safeStudentId(studentId));
        try {
            Map<String, AttributeValue> before = clients.clientFor(ctx).deleteItem(DeleteItemRequest.builder().tableName(table)
                    .key(key)
                    .conditionExpression("studentStatus = :p")
                    .expressionAttributeValues(Map.of(":p", FamilyItems.dynamoString(StudentStatus.PENDING.name())))
                    .returnValues(ReturnValue.ALL_OLD).build()).attributes();
            return FamilyItems.student(before);
        } catch (ConditionalCheckFailedException error) {
            Map<String, AttributeValue> now = clients.clientFor(ctx).getItem(GetItemRequest.builder().tableName(table)
                    .consistentRead(true).key(key).build()).item();
            throw DomainException.conflict(now == null || now.isEmpty() ? GONE
                    : FamilyItems.readString(now, "studentName") + " is already approved, so they can’t be declined.");
        }
    }
}
