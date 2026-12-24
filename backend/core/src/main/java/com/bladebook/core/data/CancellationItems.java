package com.bladebook.core.data;

import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.RepriceLine;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.Map;

/**
 * Change-batch headers and cancellation lines as DynamoDB attributes (ADR-MASTER section 3). Both live in the coach's
 * partition. {@code planStatus} is always {@code COMPLETE} here: the API writes the whole of a cancel as it goes,
 * and only the schedule-change consumer plans first (section 9).
 */
final class CancellationItems {

    static final String BATCH = "CHANGEBATCH#";
    static final String LINE = "CANCELLED#";
    static final String REPRICED = "REPRICED#";

    private CancellationItems() {
    }

    static Map<String, AttributeValue> header(String coachId, ChangeBatch batch) {
        return header(coachId, batch, "COMPLETE");
    }

    /** A schedule change writes its header {@code WRITING} until every line is planned. */
    static Map<String, AttributeValue> header(String coachId, ChangeBatch batch, String planStatus) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key("COACH#" + coachId, batch.key()));
        item.put("batchId", FamilyItems.dynamoString(batch.batchId()));
        item.put("createdAt", FamilyItems.dynamoString(batch.createdAt().toString()));
        item.put("batchSource", FamilyItems.dynamoString(batch.batchSource().name()));
        item.put("cancelledBy", FamilyItems.dynamoString(batch.cancelledBy().name()));
        item.put("actedBy", FamilyItems.dynamoString(batch.actedBy()));
        if (batch.affectedFrom() != null) {
            item.put("affectedFrom", FamilyItems.dynamoString(batch.affectedFrom().toString()));
            item.put("affectedTo", FamilyItems.dynamoString(batch.affectedTo().toString()));
        }
        item.put("lessonCount", dynamoNumber(batch.lessonCount()));
        item.put("clientCount", dynamoNumber(batch.clientCount()));
        item.put("planStatus", FamilyItems.dynamoString(planStatus));
        item.put("executionStatus", FamilyItems.dynamoString(batch.executionStatus().name()));
        if (!batch.notes().isEmpty()) {
            Map<String, AttributeValue> notes = new HashMap<>();
            batch.notes().forEach((name, note) -> notes.put(name, FamilyItems.dynamoString(note)));
            item.put("notes", AttributeValue.fromM(notes));
        }
        return item;
    }

    static ChangeBatch batch(Map<String, AttributeValue> item) {
        return new ChangeBatch(FamilyItems.readString(item, "batchId"), Instant.parse(FamilyItems.readString(item, "createdAt")),
                ChangeBatch.Source.valueOf(FamilyItems.readString(item, "batchSource")), ChangeBatch.By.valueOf(FamilyItems.readString(item, "cancelledBy")),
                FamilyItems.readString(item, "actedBy"),
                item.containsKey("affectedFrom") ? LocalDate.parse(FamilyItems.readString(item, "affectedFrom")) : null,
                item.containsKey("affectedTo") ? LocalDate.parse(FamilyItems.readString(item, "affectedTo")) : null,
                readInt(item, "lessonCount"), readInt(item, "clientCount"),
                ChangeBatch.Execution.valueOf(FamilyItems.readString(item, "executionStatus")),
                notes(item));
    }

    private static Map<String, String> notes(Map<String, AttributeValue> item) {
        if (!item.containsKey("notes") || item.get("notes").m() == null) {
            return Map.of();
        }
        Map<String, String> out = new HashMap<>();
        item.get("notes").m().forEach((name, note) -> out.put(name, note.s()));
        return out;
    }

    static Map<String, AttributeValue> line(String coachId, CancellationLine line) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key("COACH#" + coachId, line.key()));
        item.put("batchId", FamilyItems.dynamoString(line.batchId()));
        item.put("batchStamp", FamilyItems.dynamoString(line.batchStamp()));
        item.put("seatKey", FamilyItems.dynamoString(line.seatKey()));
        item.put("lessonDate", FamilyItems.dynamoString(line.lessonDate().toString()));
        item.put("startTime", FamilyItems.dynamoString(line.startTime().toString()));
        item.put("durationMinutes", dynamoNumber(line.durationMinutes()));
        item.put("priceMinor", dynamoNumber(line.priceMinor()));
        item.put("currency", FamilyItems.dynamoString(line.currency()));
        item.put("studentId", FamilyItems.dynamoString(line.studentId()));
        item.put("studentName", FamilyItems.dynamoString(line.studentName()));
        item.put("clientId", FamilyItems.dynamoString(line.clientId()));
        item.put("cancelledBy", FamilyItems.dynamoString(line.cancelledBy().name()));
        item.put("cancelledAt", FamilyItems.dynamoString(line.cancelledAt().toString()));
        item.put("noticeHours", dynamoNumber(line.noticeHours()));
        item.put("executionStatus", FamilyItems.dynamoString(line.executionStatus().name()));
        if (line.charge() != null) {
            item.put("paymentStatus", FamilyItems.dynamoString(line.charge().name()));
            // The family's own index, so its Payments page can list what it owes: the coach's partition never shows it.
            item.put("GSI1PK", FamilyItems.dynamoString("CLIENT#" + line.clientId()));
            item.put("GSI1SK", FamilyItems.dynamoString(LINE + line.lessonDate() + "#" + line.startTime()));
            if (line.charge() == Payment.Status.UNPAID) {
                // On the unpaid index like an unpaid seat (ADR-MASTER section 3, GSI3; Batch 36).
                item.put("GSI3PK", FamilyItems.dynamoString("COACH#" + coachId));
                item.put("GSI3SK", FamilyItems.dynamoString("UNPAID#" + line.lessonDate() + "#" + line.studentId()));
            }
        }
        if (line.timeOffName() != null) {
            item.put("timeOffName", FamilyItems.dynamoString(line.timeOffName()));
        }
        return item;
    }

    static CancellationLine lineFrom(Map<String, AttributeValue> item) {
        return new CancellationLine(FamilyItems.readString(item, "batchId"), FamilyItems.readString(item, "batchStamp"), FamilyItems.readString(item, "seatKey"),
                LocalDate.parse(FamilyItems.readString(item, "lessonDate")), LocalTime.parse(FamilyItems.readString(item, "startTime")),
                readInt(item, "durationMinutes"), readInt(item, "priceMinor"), FamilyItems.readString(item, "currency"),
                FamilyItems.readString(item, "studentId"), FamilyItems.readString(item, "studentName"), FamilyItems.readString(item, "clientId"),
                ChangeBatch.By.valueOf(FamilyItems.readString(item, "cancelledBy")),
                Instant.parse(FamilyItems.readString(item, "cancelledAt")), Long.parseLong(item.get("noticeHours").n()),
                ChangeBatch.Execution.valueOf(FamilyItems.readString(item, "executionStatus")),
                item.containsKey("paymentStatus") ? Payment.Status.valueOf(FamilyItems.readString(item, "paymentStatus")) : null,
                item.containsKey("timeOffName") ? FamilyItems.readString(item, "timeOffName") : null);
    }

    static Map<String, AttributeValue> reprice(String coachId, RepriceLine reprice) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key("COACH#" + coachId, reprice.key()));
        item.put("batchId", FamilyItems.dynamoString(reprice.batchId()));
        item.put("batchStamp", FamilyItems.dynamoString(reprice.batchStamp()));
        item.put("seatKey", FamilyItems.dynamoString(reprice.seatKey()));
        item.put("lessonDate", FamilyItems.dynamoString(reprice.lessonDate().toString()));
        item.put("startTime", FamilyItems.dynamoString(reprice.startTime().toString()));
        item.put("studentId", FamilyItems.dynamoString(reprice.studentId()));
        item.put("studentName", FamilyItems.dynamoString(reprice.studentName()));
        item.put("clientId", FamilyItems.dynamoString(reprice.clientId()));
        item.put("oldPriceMinor", dynamoNumber(reprice.oldPriceMinor()));
        item.put("newPriceMinor", dynamoNumber(reprice.newPriceMinor()));
        item.put("currency", FamilyItems.dynamoString(reprice.currency()));
        item.put("direction", FamilyItems.dynamoString(reprice.direction()));
        item.put("executionStatus", FamilyItems.dynamoString(reprice.executionStatus().name()));
        return item;
    }

    static RepriceLine repriceFrom(Map<String, AttributeValue> item) {
        return new RepriceLine(FamilyItems.readString(item, "batchId"), FamilyItems.readString(item, "batchStamp"), FamilyItems.readString(item, "seatKey"),
                LocalDate.parse(FamilyItems.readString(item, "lessonDate")), LocalTime.parse(FamilyItems.readString(item, "startTime")),
                FamilyItems.readString(item, "studentId"), FamilyItems.readString(item, "studentName"), FamilyItems.readString(item, "clientId"),
                readInt(item, "oldPriceMinor"), readInt(item, "newPriceMinor"), FamilyItems.readString(item, "currency"),
                ChangeBatch.Execution.valueOf(FamilyItems.readString(item, "executionStatus")));
    }

    private static AttributeValue dynamoNumber(long value) {
        return AttributeValue.fromN(Long.toString(value));
    }

    private static int readInt(Map<String, AttributeValue> item, String name) {
        return Integer.parseInt(item.get(name).n());
    }
}
