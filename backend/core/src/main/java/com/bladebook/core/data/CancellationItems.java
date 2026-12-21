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
        item.put("batchId", FamilyItems.s(batch.batchId()));
        item.put("createdAt", FamilyItems.s(batch.createdAt().toString()));
        item.put("batchSource", FamilyItems.s(batch.batchSource().name()));
        item.put("cancelledBy", FamilyItems.s(batch.cancelledBy().name()));
        item.put("actedBy", FamilyItems.s(batch.actedBy()));
        if (batch.affectedFrom() != null) {
            item.put("affectedFrom", FamilyItems.s(batch.affectedFrom().toString()));
            item.put("affectedTo", FamilyItems.s(batch.affectedTo().toString()));
        }
        item.put("lessonCount", n(batch.lessonCount()));
        item.put("clientCount", n(batch.clientCount()));
        item.put("planStatus", FamilyItems.s(planStatus));
        item.put("executionStatus", FamilyItems.s(batch.executionStatus().name()));
        if (!batch.notes().isEmpty()) {
            Map<String, AttributeValue> notes = new HashMap<>();
            batch.notes().forEach((name, note) -> notes.put(name, FamilyItems.s(note)));
            item.put("notes", AttributeValue.fromM(notes));
        }
        return item;
    }

    static ChangeBatch batch(Map<String, AttributeValue> item) {
        return new ChangeBatch(FamilyItems.str(item, "batchId"), Instant.parse(FamilyItems.str(item, "createdAt")),
                ChangeBatch.Source.valueOf(FamilyItems.str(item, "batchSource")), ChangeBatch.By.valueOf(FamilyItems.str(item, "cancelledBy")),
                FamilyItems.str(item, "actedBy"),
                item.containsKey("affectedFrom") ? LocalDate.parse(FamilyItems.str(item, "affectedFrom")) : null,
                item.containsKey("affectedTo") ? LocalDate.parse(FamilyItems.str(item, "affectedTo")) : null,
                i(item, "lessonCount"), i(item, "clientCount"),
                ChangeBatch.Execution.valueOf(FamilyItems.str(item, "executionStatus")),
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
        item.put("batchId", FamilyItems.s(line.batchId()));
        item.put("batchStamp", FamilyItems.s(line.batchStamp()));
        item.put("seatKey", FamilyItems.s(line.seatKey()));
        item.put("lessonDate", FamilyItems.s(line.lessonDate().toString()));
        item.put("startTime", FamilyItems.s(line.startTime().toString()));
        item.put("durationMinutes", n(line.durationMinutes()));
        item.put("priceMinor", n(line.priceMinor()));
        item.put("currency", FamilyItems.s(line.currency()));
        item.put("studentId", FamilyItems.s(line.studentId()));
        item.put("studentName", FamilyItems.s(line.studentName()));
        item.put("clientId", FamilyItems.s(line.clientId()));
        item.put("cancelledBy", FamilyItems.s(line.cancelledBy().name()));
        item.put("cancelledAt", FamilyItems.s(line.cancelledAt().toString()));
        item.put("noticeHours", n(line.noticeHours()));
        item.put("executionStatus", FamilyItems.s(line.executionStatus().name()));
        if (line.charge() != null) {
            item.put("paymentStatus", FamilyItems.s(line.charge().name()));
            if (line.charge() == Payment.Status.UNPAID) {
                // On the unpaid index like an unpaid seat (ADR-MASTER section 3, GSI3; Batch 36).
                item.put("GSI3PK", FamilyItems.s("COACH#" + coachId));
                item.put("GSI3SK", FamilyItems.s("UNPAID#" + line.lessonDate() + "#" + line.studentId()));
            }
        }
        if (line.timeOffName() != null) {
            item.put("timeOffName", FamilyItems.s(line.timeOffName()));
        }
        return item;
    }

    static CancellationLine lineFrom(Map<String, AttributeValue> item) {
        return new CancellationLine(FamilyItems.str(item, "batchId"), FamilyItems.str(item, "batchStamp"), FamilyItems.str(item, "seatKey"),
                LocalDate.parse(FamilyItems.str(item, "lessonDate")), LocalTime.parse(FamilyItems.str(item, "startTime")),
                i(item, "durationMinutes"), i(item, "priceMinor"), FamilyItems.str(item, "currency"),
                FamilyItems.str(item, "studentId"), FamilyItems.str(item, "studentName"), FamilyItems.str(item, "clientId"),
                ChangeBatch.By.valueOf(FamilyItems.str(item, "cancelledBy")),
                Instant.parse(FamilyItems.str(item, "cancelledAt")), Long.parseLong(item.get("noticeHours").n()),
                ChangeBatch.Execution.valueOf(FamilyItems.str(item, "executionStatus")),
                item.containsKey("paymentStatus") ? Payment.Status.valueOf(FamilyItems.str(item, "paymentStatus")) : null,
                item.containsKey("timeOffName") ? FamilyItems.str(item, "timeOffName") : null);
    }

    static Map<String, AttributeValue> reprice(String coachId, RepriceLine reprice) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key("COACH#" + coachId, reprice.key()));
        item.put("batchId", FamilyItems.s(reprice.batchId()));
        item.put("batchStamp", FamilyItems.s(reprice.batchStamp()));
        item.put("seatKey", FamilyItems.s(reprice.seatKey()));
        item.put("lessonDate", FamilyItems.s(reprice.lessonDate().toString()));
        item.put("startTime", FamilyItems.s(reprice.startTime().toString()));
        item.put("studentId", FamilyItems.s(reprice.studentId()));
        item.put("studentName", FamilyItems.s(reprice.studentName()));
        item.put("clientId", FamilyItems.s(reprice.clientId()));
        item.put("oldPriceMinor", n(reprice.oldPriceMinor()));
        item.put("newPriceMinor", n(reprice.newPriceMinor()));
        item.put("currency", FamilyItems.s(reprice.currency()));
        item.put("direction", FamilyItems.s(reprice.direction()));
        item.put("executionStatus", FamilyItems.s(reprice.executionStatus().name()));
        return item;
    }

    static RepriceLine repriceFrom(Map<String, AttributeValue> item) {
        return new RepriceLine(FamilyItems.str(item, "batchId"), FamilyItems.str(item, "batchStamp"), FamilyItems.str(item, "seatKey"),
                LocalDate.parse(FamilyItems.str(item, "lessonDate")), LocalTime.parse(FamilyItems.str(item, "startTime")),
                FamilyItems.str(item, "studentId"), FamilyItems.str(item, "studentName"), FamilyItems.str(item, "clientId"),
                i(item, "oldPriceMinor"), i(item, "newPriceMinor"), FamilyItems.str(item, "currency"),
                ChangeBatch.Execution.valueOf(FamilyItems.str(item, "executionStatus")));
    }

    private static AttributeValue n(long value) {
        return AttributeValue.fromN(Long.toString(value));
    }

    private static int i(Map<String, AttributeValue> item, String name) {
        return Integer.parseInt(item.get(name).n());
    }
}
