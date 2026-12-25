package com.bladebook.core.data;

import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.CoachName;
import com.bladebook.core.domain.FamilyAccount;
import com.bladebook.core.domain.FamilyEmails;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.SkaterLink;
import com.bladebook.core.domain.SkatingOrg;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;
import com.bladebook.core.domain.DomainException;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * The family items and the coach's {@code STUDENT#} record as DynamoDB attributes (ADR-MASTER section 3):
 * <ul>
 *   <li>{@code CLIENT#<sub> / PROFILE}</li>
 *   <li>{@code CLIENT#<sub> / SKATER#<studentId>}</li>
 *   <li>{@code CLIENT#<sub> / STUDENT#<coachId>#<studentId>}, the link</li>
 *   <li>{@code COACH#<coachId> / STUDENT#<studentId>}</li>
 * </ul>
 */
final class FamilyItems {

    static final String PROFILE = "PROFILE";
    static final String SKATER = "SKATER#";
    static final String STUDENT = "STUDENT#";

    private static final Pattern SAFE_ID = Pattern.compile("^[A-Za-z0-9-]{1,128}$");

    private FamilyItems() {
    }

    /** A student ID from a request path, before it goes into a key. */
    static String safeStudentId(String id) {
        if (id == null || !SAFE_ID.matcher(id).matches()) {
            throw DomainException.invalid("studentId", "That skater couldn’t be found. Reload the page.");
        }
        return id;
    }

    static Map<String, AttributeValue> key(String pk, String sk) {
        return Map.of("PK", dynamoString(pk), "SK", dynamoString(sk));
    }

    static Map<String, AttributeValue> linkKey(String clientId, String coachId, String studentId) {
        return key("CLIENT#" + clientId, STUDENT + coachId + "#" + studentId);
    }

    static Map<String, AttributeValue> studentKey(String coachId, String studentId) {
        return key("COACH#" + coachId, STUDENT + studentId);
    }

    // ------------------------------------------------------------------ to items

    static Map<String, AttributeValue> profileItem(FamilyProfile profile) {
        Map<String, AttributeValue> item = new HashMap<>(key("CLIENT#" + profile.clientId(), PROFILE));
        item.put("firstName", dynamoString(profile.firstName()));
        item.put("lastName", dynamoString(profile.lastName()));
        item.put("clientName", dynamoString(profile.fullName()));
        item.put("clientEmail", dynamoString(profile.email()));
        item.put("clientPhone", dynamoString(profile.phone()));
        item.put("clientRelationship", dynamoString(profile.relationship().name()));
        item.put("createdAt", dynamoString(profile.createdAt().toString()));
        item.putAll(emailSwitches(profile.emails()));
        return item;
    }

    /**
     * Each switch is stored as what is off, so a profile saved before the switches existed, which has neither, has both
     * emails on.
     */
    static Map<String, AttributeValue> emailSwitches(FamilyEmails emails) {
        return Map.of("dayOfEmailOff", AttributeValue.fromBool(!emails.dayOf()),
                "bookingConfirmationEmailOff", AttributeValue.fromBool(!emails.bookingConfirmation()));
    }

    static Map<String, AttributeValue> skaterItem(String clientId, ClientRelationship rel, Skater skater) {
        Map<String, AttributeValue> item = new HashMap<>(key("CLIENT#" + clientId, SKATER + skater.studentId()));
        item.put("studentId", dynamoString(skater.studentId()));
        item.put("studentName", dynamoString(skater.name()));
        item.put("isMinor", AttributeValue.fromBool(skater.isMinor()));
        item.put("clientRelationship", dynamoString(rel.name()));
        item.put("skatingOrg", dynamoString(skater.skatingOrg().name()));
        item.put("registrationNumber", dynamoString(skater.registrationNumber()));
        return item;
    }

    static Map<String, AttributeValue> linkItem(StudentRecord student, CoachName coach) {
        Map<String, AttributeValue> item = new HashMap<>(linkKey(student.clientId(), student.coachId(), student.studentId()));
        item.put("coachId", dynamoString(student.coachId()));
        item.put("studentId", dynamoString(student.studentId()));
        item.put("studentName", dynamoString(student.studentName()));
        item.put("studentStatus", dynamoString(student.status().name()));
        item.put("coachFirstName", dynamoString(coach.firstName()));
        item.put("coachLastName", dynamoString(coach.lastName()));
        // The coach's record's own: a decline removes only the link that went with the record declined (SyncRepository).
        item.put("signedUpAt", dynamoString(student.signedUpAt().toString()));
        return item;
    }

    static Map<String, AttributeValue> studentItem(StudentRecord student) {
        Map<String, AttributeValue> item = new HashMap<>(studentKey(student.coachId(), student.studentId()));
        item.put("studentId", dynamoString(student.studentId()));
        item.put("clientId", dynamoString(student.clientId()));
        item.put("studentStatus", dynamoString(student.status().name()));
        item.put("studentName", dynamoString(student.studentName()));
        item.put("isMinor", AttributeValue.fromBool(student.isMinor()));
        item.put("clientRelationship", dynamoString(student.relationship().name()));
        item.put("clientName", dynamoString(student.clientName()));
        item.put("clientEmail", dynamoString(student.clientEmail()));
        item.put("clientPhone", dynamoString(student.clientPhone()));
        item.put("skatingOrg", dynamoString(student.skatingOrg().name()));
        item.put("registrationNumber", dynamoString(student.registrationNumber()));
        item.put("signedUpAt", dynamoString(student.signedUpAt().toString()));
        return item;
    }

    // ---------------------------------------------------------------- from items

    /** The items of one family partition, as a query returns them. */
    static Optional<FamilyAccount> account(List<Map<String, AttributeValue>> items) {
        FamilyProfile profile = null;
        List<Skater> skaters = new ArrayList<>();
        List<SkaterLink> links = new ArrayList<>();
        for (Map<String, AttributeValue> item : items) {
            String sk = item.get("SK").s();
            if (sk.equals(PROFILE)) {
                profile = profile(item);
            } else if (sk.startsWith(SKATER)) {
                skaters.add(skater(item));
            } else if (sk.startsWith(STUDENT)) {
                links.add(link(item));
            }
        }
        return profile == null ? Optional.empty() : Optional.of(new FamilyAccount(profile, skaters, links));
    }

    static FamilyProfile profile(Map<String, AttributeValue> item) {
        return new FamilyProfile(item.get("PK").s().substring("CLIENT#".length()), readString(item, "firstName"), readString(item, "lastName"),
                readString(item, "clientEmail"), readString(item, "clientPhone"), ClientRelationship.parse(readString(item, "clientRelationship")),
                Instant.parse(readString(item, "createdAt")),
                new FamilyEmails(!readBoolean(item, "dayOfEmailOff"), !readBoolean(item, "bookingConfirmationEmailOff")));
    }

    static Skater skater(Map<String, AttributeValue> item) {
        return new Skater(readString(item, "studentId"), readString(item, "studentName"), readBoolean(item, "isMinor"),
                SkatingOrg.parse(readString(item, "skatingOrg")), readString(item, "registrationNumber"), readString(item, "shareCode"));
    }

    static SkaterLink link(Map<String, AttributeValue> item) {
        return new SkaterLink(readString(item, "coachId"), readString(item, "studentId"), readString(item, "studentName"),
                StudentStatus.parse(readString(item, "studentStatus")), readString(item, "coachFirstName"), readString(item, "coachLastName"),
                item.containsKey(BookingBlockRepository.BLOCKED_AT));
    }

    static StudentRecord student(Map<String, AttributeValue> item) {
        return new StudentRecord(item.get("PK").s().substring("COACH#".length()), readString(item, "studentId"), readString(item, "clientId"),
                StudentStatus.parse(readString(item, "studentStatus")), readString(item, "studentName"), readBoolean(item, "isMinor"),
                ClientRelationship.parse(readString(item, "clientRelationship")), readString(item, "clientName"), readString(item, "clientEmail"),
                readString(item, "clientPhone"), SkatingOrg.parse(readString(item, "skatingOrg")), readString(item, "registrationNumber"),
                Instant.parse(readString(item, "signedUpAt")));
    }

    static AttributeValue dynamoString(String value) {
        return AttributeValue.fromS(value);
    }

    static String readString(Map<String, AttributeValue> item, String name) {
        AttributeValue value = item.get(name);
        return value == null ? null : value.s();
    }

    static boolean readBoolean(Map<String, AttributeValue> item, String name) {
        AttributeValue value = item.get(name);
        return value != null && Boolean.TRUE.equals(value.bool());
    }
}
