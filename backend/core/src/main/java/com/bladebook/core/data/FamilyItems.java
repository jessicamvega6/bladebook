package com.bladebook.core.data;

import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.CoachName;
import com.bladebook.core.domain.FamilyAccount;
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
        return Map.of("PK", s(pk), "SK", s(sk));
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
        item.put("firstName", s(profile.firstName()));
        item.put("lastName", s(profile.lastName()));
        item.put("clientName", s(profile.fullName()));
        item.put("clientEmail", s(profile.email()));
        item.put("clientPhone", s(profile.phone()));
        item.put("clientRelationship", s(profile.relationship().name()));
        item.put("createdAt", s(profile.createdAt().toString()));
        return item;
    }

    static Map<String, AttributeValue> skaterItem(String clientId, ClientRelationship rel, Skater skater) {
        Map<String, AttributeValue> item = new HashMap<>(key("CLIENT#" + clientId, SKATER + skater.studentId()));
        item.put("studentId", s(skater.studentId()));
        item.put("studentName", s(skater.name()));
        item.put("isMinor", AttributeValue.fromBool(skater.isMinor()));
        item.put("clientRelationship", s(rel.name()));
        item.put("skatingOrg", s(skater.skatingOrg().name()));
        item.put("registrationNumber", s(skater.registrationNumber()));
        return item;
    }

    static Map<String, AttributeValue> linkItem(StudentRecord student, CoachName coach) {
        Map<String, AttributeValue> item = new HashMap<>(linkKey(student.clientId(), student.coachId(), student.studentId()));
        item.put("coachId", s(student.coachId()));
        item.put("studentId", s(student.studentId()));
        item.put("studentName", s(student.studentName()));
        item.put("studentStatus", s(student.status().name()));
        item.put("coachFirstName", s(coach.firstName()));
        item.put("coachLastName", s(coach.lastName()));
        // The coach's record's own: a decline removes only the link that went with the record declined (SyncRepository).
        item.put("signedUpAt", s(student.signedUpAt().toString()));
        return item;
    }

    static Map<String, AttributeValue> studentItem(StudentRecord student) {
        Map<String, AttributeValue> item = new HashMap<>(studentKey(student.coachId(), student.studentId()));
        item.put("studentId", s(student.studentId()));
        item.put("clientId", s(student.clientId()));
        item.put("studentStatus", s(student.status().name()));
        item.put("studentName", s(student.studentName()));
        item.put("isMinor", AttributeValue.fromBool(student.isMinor()));
        item.put("clientRelationship", s(student.relationship().name()));
        item.put("clientName", s(student.clientName()));
        item.put("clientEmail", s(student.clientEmail()));
        item.put("clientPhone", s(student.clientPhone()));
        item.put("skatingOrg", s(student.skatingOrg().name()));
        item.put("registrationNumber", s(student.registrationNumber()));
        item.put("signedUpAt", s(student.signedUpAt().toString()));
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
        return new FamilyProfile(item.get("PK").s().substring("CLIENT#".length()), str(item, "firstName"), str(item, "lastName"),
                str(item, "clientEmail"), str(item, "clientPhone"), ClientRelationship.parse(str(item, "clientRelationship")),
                Instant.parse(str(item, "createdAt")));
    }

    static Skater skater(Map<String, AttributeValue> item) {
        return new Skater(str(item, "studentId"), str(item, "studentName"), bool(item, "isMinor"),
                SkatingOrg.parse(str(item, "skatingOrg")), str(item, "registrationNumber"), str(item, "shareCode"));
    }

    static SkaterLink link(Map<String, AttributeValue> item) {
        return new SkaterLink(str(item, "coachId"), str(item, "studentId"), str(item, "studentName"),
                StudentStatus.parse(str(item, "studentStatus")), str(item, "coachFirstName"), str(item, "coachLastName"));
    }

    static StudentRecord student(Map<String, AttributeValue> item) {
        return new StudentRecord(item.get("PK").s().substring("COACH#".length()), str(item, "studentId"), str(item, "clientId"),
                StudentStatus.parse(str(item, "studentStatus")), str(item, "studentName"), bool(item, "isMinor"),
                ClientRelationship.parse(str(item, "clientRelationship")), str(item, "clientName"), str(item, "clientEmail"),
                str(item, "clientPhone"), SkatingOrg.parse(str(item, "skatingOrg")), str(item, "registrationNumber"),
                Instant.parse(str(item, "signedUpAt")));
    }

    static AttributeValue s(String value) {
        return AttributeValue.fromS(value);
    }

    static String str(Map<String, AttributeValue> item, String name) {
        AttributeValue value = item.get(name);
        return value == null ? null : value.s();
    }

    static boolean bool(Map<String, AttributeValue> item, String name) {
        AttributeValue value = item.get(name);
        return value != null && Boolean.TRUE.equals(value.bool());
    }
}
