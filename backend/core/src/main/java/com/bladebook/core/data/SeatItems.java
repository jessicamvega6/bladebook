package com.bladebook.core.data;

import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Sharing;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.Map;

/**
 * A seat as DynamoDB attributes (ADR-031 decision 2): {@code COACH#<coachId> / SEAT#<date>#<startTime>#<studentId>},
 * with GSI1 by client ({@code GSI1PK = CLIENT#<clientId>}, {@code GSI1SK = SEAT#<date>#<startTime>}) for the
 * family's own seats. A new seat is {@code paymentStatus = UNPAID} (Batch 8). Batch 13 adds GSI2, by local date, for
 * the 7am job ({@code GSI2PK = DATE#<date>}, {@code GSI2SK = COACH#<coachId>#<startTime>}, on every {@code BOOKED},
 * {@code CHECKED_IN} or {@code NO_SHOW} seat), and GSI3, sparse, for the unpaid list ({@code GSI3PK = COACH#<coachId>},
 * {@code GSI3SK = UNPAID#<date>#<studentId>}, while {@code UNPAID}). An invited seat carries neither until it's accepted.
 *
 * <p>An {@code INVITED} seat (Batch 11) has no {@code clientId} and no GSI1 keys until {@code consumer-invite} copies the
 * invited family's on; it carries the {@code EXPIRE} deadline on GSI4 ({@code GSI4PK = DUE}), due at the lesson's start.
 */
final class SeatItems {

    static final String SEAT = "SEAT#";

    private SeatItems() {
    }

    static Map<String, AttributeValue> item(Seat seat) {
        Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key("COACH#" + seat.coachId(), seat.key()));
        if (seat.clientId() != null) {
            item.put("GSI1PK", FamilyItems.s("CLIENT#" + seat.clientId()));
            item.put("GSI1SK", FamilyItems.s(SEAT + seat.lessonDate() + "#" + seat.startTime()));
            item.put("clientId", FamilyItems.s(seat.clientId()));
        }
        if (seat.seatStatus() != Seat.Status.INVITED) {
            item.putAll(dateIndex(seat.coachId(), seat.lessonDate(), seat.startTime()));
            item.putAll(unpaidIndex(seat.coachId(), seat.lessonDate(), seat.studentId()));
        }
        if (seat.seatStatus() == Seat.Status.INVITED) {
            item.put(DUE_PK, FamilyItems.s(DUE));
            item.put(DUE_SK, FamilyItems.s(Sharing.dueKey(seat.startsAtUtc(), seat.coachId(), seat.key())));
            item.put("dueKind", FamilyItems.s(EXPIRE));
            item.put("dueAt", FamilyItems.s(seat.startsAtUtc().toString()));
        }
        item.put("lessonDate", FamilyItems.s(seat.lessonDate().toString()));
        item.put("startTime", FamilyItems.s(seat.startTime().toString()));
        item.put("studentId", FamilyItems.s(seat.studentId()));
        item.put("studentName", FamilyItems.s(seat.studentName()));
        item.put("seatStatus", FamilyItems.s(seat.seatStatus().name()));
        item.put("startsAtUtc", FamilyItems.s(seat.startsAtUtc().toString()));
        item.put("coachTz", FamilyItems.s(seat.coachTz()));
        item.put("durationMinutes", AttributeValue.fromN(Integer.toString(seat.durationMinutes())));
        item.put("joinedAt", FamilyItems.s(seat.joinedAt().toString()));
        item.put("idempotencyKey", FamilyItems.s(seat.idempotencyKey()));
        item.put("paymentStatus", FamilyItems.s("UNPAID"));
        if (seat.recurrenceId() != null) {
            item.put("recurrenceId", FamilyItems.s(seat.recurrenceId()));
            item.put("bookedIntervalWeeks", AttributeValue.fromN(Integer.toString(seat.bookedIntervalWeeks())));
        }
        Seat.Share share = seat.share();
        putIf(item, "inviteId", share.inviteId());
        putIf(item, "invitedByClientId", share.invitedByClientId());
        putIf(item, "invitedByName", share.invitedByName());
        putIf(item, "invitedStudentId", share.invitedStudentId());
        return item;
    }

    /** GSI2's keys for a seat that will happen (ADR-MASTER section 3). */
    static Map<String, AttributeValue> dateIndex(String coachId, LocalDate date, LocalTime start) {
        return Map.of("GSI2PK", FamilyItems.s("DATE#" + date), "GSI2SK", FamilyItems.s("COACH#" + coachId + "#" + start));
    }

    /** GSI3's keys while a seat is unpaid; paying or waiving removes them, undoing a payment puts them back. */
    static Map<String, AttributeValue> unpaidIndex(String coachId, LocalDate date, String studentId) {
        return Map.of("GSI3PK", FamilyItems.s("COACH#" + coachId), "GSI3SK", FamilyItems.s("UNPAID#" + date + "#" + studentId));
    }

    /** GSI4, the sweep's index (ADR-MASTER section 3): sparse, every deadline under one key. */
    static final String DUE_PK = "GSI4PK";
    static final String DUE_SK = "GSI4SK";
    static final String DUE = "DUE";
    static final String EXPIRE = "EXPIRE";

    private static void putIf(Map<String, AttributeValue> item, String name, String value) {
        if (value != null) {
            item.put(name, FamilyItems.s(value));
        }
    }

    static Seat seat(Map<String, AttributeValue> item) {
        return new Seat(item.get("PK").s().substring("COACH#".length()), LocalDate.parse(FamilyItems.str(item, "lessonDate")),
                LocalTime.parse(FamilyItems.str(item, "startTime")), FamilyItems.str(item, "studentId"),
                FamilyItems.str(item, "clientId"),
                FamilyItems.str(item, "studentName"), Seat.Status.valueOf(FamilyItems.str(item, "seatStatus")),
                Instant.parse(FamilyItems.str(item, "startsAtUtc")), FamilyItems.str(item, "coachTz"),
                Integer.parseInt(item.get("durationMinutes").n()), Instant.parse(FamilyItems.str(item, "joinedAt")),
                FamilyItems.str(item, "idempotencyKey"), FamilyItems.str(item, "recurrenceId"),
                item.containsKey("bookedIntervalWeeks") ? Integer.parseInt(item.get("bookedIntervalWeeks").n()) : 0,
                new Seat.Share(FamilyItems.str(item, "inviteId"), FamilyItems.str(item, "invitedByClientId"), FamilyItems.str(item, "invitedByName"),
                        FamilyItems.str(item, "invitedStudentId"), FamilyItems.str(item, "invitedClientId"), FamilyItems.str(item, "partnerName"),
                        FamilyItems.str(item, "partnerStatus"),
                        item.containsKey("choiceAnswerBy") ? Instant.parse(FamilyItems.str(item, "choiceAnswerBy")) : null,
                        item.containsKey("freedPlace") && Boolean.TRUE.equals(item.get("freedPlace").bool())));
    }
}
