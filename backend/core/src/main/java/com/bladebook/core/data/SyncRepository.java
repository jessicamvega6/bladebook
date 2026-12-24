package com.bladebook.core.data;

import com.bladebook.core.domain.DisplayName;
import com.bladebook.core.domain.FamilyAccount;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.ShareCode;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.SkaterLink;
import com.bladebook.core.domain.StudentStatus;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.random.RandomGenerator;

/**
 * The writes of the two consumers that keep copies in step (ADR-MASTER sections 3 and 5):
 * <ul>
 *   <li>{@code consumer-student-link}: a coach's {@code STUDENT#} change reaches the family's link item;</li>
 *   <li>{@code consumer-family-sync}: a family's contact change reaches every coach's {@code STUDENT#}
 *       record of its skaters, and only records whose {@code clientId} is that family's.</li>
 * </ul>
 * On AWS these run as the consumers' own roles, from events. Locally they're called in-process after the
 * write (a listed shortcut).
 */
public final class SyncRepository {

    private final TenantClients clients;
    private final String table;

    public SyncRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** Sets the link's status. A link that's gone (the skater was declined meanwhile) stays gone. */
    public void setLinkStatus(String clientId, String coachId, String studentId, StudentStatus status) {
        try {
            clients.forConsumer().updateItem(UpdateItemRequest.builder().tableName(table)
                    .key(FamilyItems.linkKey(clientId, coachId, studentId))
                    .conditionExpression("attribute_exists(PK)")
                    .updateExpression("SET studentStatus = :s")
                    .expressionAttributeValues(Map.of(":s", FamilyItems.dynamoString(status.name()))).build());
        } catch (ConditionalCheckFailedException gone) {
            // nothing to update
        }
    }

    /**
     * Copies whether the skater's family is blocked from booking onto the family's link item, from the coach's record as it
     * is now, so a late or repeated event never puts back an older answer. The booking page shows the pause from it; the
     * booking itself checks the coach's record.
     */
    public void mirrorBlock(String coachId, String studentId) {
        Map<String, AttributeValue> student = clients.forConsumer().getItem(GetItemRequest.builder().tableName(table)
                .key(FamilyItems.studentKey(coachId, studentId)).consistentRead(true).build()).item();
        if (student == null || student.isEmpty()) {
            return;
        }
        AttributeValue blockedAt = student.get(BookingBlockRepository.BLOCKED_AT);
        UpdateItemRequest.Builder update = UpdateItemRequest.builder().tableName(table)
                .key(FamilyItems.linkKey(student.get("clientId").s(), coachId, studentId)).conditionExpression("attribute_exists(PK)");
        if (blockedAt == null) {
            update.updateExpression("REMOVE " + BookingBlockRepository.BLOCKED_AT);
        } else {
            update.updateExpression("SET " + BookingBlockRepository.BLOCKED_AT + " = :at").expressionAttributeValues(Map.of(":at", blockedAt));
        }
        try {
            clients.forConsumer().updateItem(update.build());
        } catch (ConditionalCheckFailedException gone) {
            // the link went with a decline: nothing to update
        }
    }

    /** The link is the declined record's: still there, with its {@code signedUpAt} (a link written before links carried it is taken as the same). */
    private static final String DECLINED_GENERATION = "attribute_exists(PK) AND (attribute_not_exists(signedUpAt) OR signedUpAt = :t)";

    /**
     * A claim on the decline email older than this belongs to a run that has stopped: {@code consumer-student-link} times
     * out after a minute (infra/lib/consumers.ts), so no live run holds one this old.
     */
    public static final Duration DECLINE_EMAIL_ABANDONED = Duration.ofMinutes(2);

    /** What a run does about a decline, from the family's link: the decline email's guard (ADR-MASTER section 19). */
    public enum DeclineStep {
        /** This run claimed the email: send it, then delete the link. */
        SEND,
        /** Another run is sending it: fail, so the event is retried, and look again. */
        WAIT,
        /** The email was claimed by a run that stopped (sent or not; never sent twice): only delete the link. */
        DELETE,
        /** The link is gone, or is a later sign-up's: nothing to do. */
        NOTHING
    }

    /**
     * Claims the decline email on the declined record's link ({@code declineEmailAt}), if no run has. The link stays until
     * the email has gone, so a retry after a send that wasn't accepted still finds it and sends.
     */
    public DeclineStep claimDeclineEmail(String clientId, String coachId, String studentId, Instant signedUpAt, Instant now) {
        try {
            clients.forConsumer().updateItem(UpdateItemRequest.builder().tableName(table)
                    .key(FamilyItems.linkKey(clientId, coachId, studentId))
                    .conditionExpression(DECLINED_GENERATION + " AND attribute_not_exists(declineEmailAt)")
                    .updateExpression("SET declineEmailAt = :now")
                    .expressionAttributeValues(Map.of(":t", FamilyItems.dynamoString(signedUpAt.toString()), ":now", FamilyItems.dynamoString(now.toString())))
                    .build());
            return DeclineStep.SEND;
        } catch (ConditionalCheckFailedException goneNewOrClaimed) {
            Map<String, AttributeValue> link = clients.forConsumer().getItem(GetItemRequest.builder().tableName(table)
                    .key(FamilyItems.linkKey(clientId, coachId, studentId)).consistentRead(true).build()).item();
            if (link == null || link.isEmpty() || link.containsKey("signedUpAt") && !link.get("signedUpAt").s().equals(signedUpAt.toString())
                    || !link.containsKey("declineEmailAt")) {
                return DeclineStep.NOTHING;
            }
            return Instant.parse(link.get("declineEmailAt").s()).isAfter(now.minus(DECLINE_EMAIL_ABANDONED))
                    ? DeclineStep.WAIT : DeclineStep.DELETE;
        }
    }

    /** Gives the decline email's claim back (SES didn't accept it), so the retry claims and sends it. */
    public void releaseDeclineEmail(String clientId, String coachId, String studentId, Instant signedUpAt) {
        try {
            clients.forConsumer().updateItem(UpdateItemRequest.builder().tableName(table)
                    .key(FamilyItems.linkKey(clientId, coachId, studentId))
                    .conditionExpression(DECLINED_GENERATION).updateExpression("REMOVE declineEmailAt")
                    .expressionAttributeValues(Map.of(":t", FamilyItems.dynamoString(signedUpAt.toString()))).build());
        } catch (ConditionalCheckFailedException gone) {
            // nothing to give back
        }
    }

    /**
     * Removes the link that went with a declined record: only if it's still there and has that record's {@code
     * signedUpAt}. A family that added the coach again meanwhile has a new record and a new link with a later time,
     * which a retried or repeated decline leaves alone.
     *
     * @return whether this call removed it; {@code false} if it was already gone or isn't the declined record's
     */
    public boolean deleteLink(String clientId, String coachId, String studentId, Instant signedUpAt) {
        try {
            clients.forConsumer().deleteItem(DeleteItemRequest.builder().tableName(table)
                    .key(FamilyItems.linkKey(clientId, coachId, studentId))
                    .conditionExpression(DECLINED_GENERATION)
                    .expressionAttributeValues(Map.of(":t", FamilyItems.dynamoString(signedUpAt.toString()))).build());
            return true;
        } catch (ConditionalCheckFailedException goneOrNew) {
            return false;
        }
    }

    /** The family's partition, read by the consumer from the event's {@code clientId}. */
    public Optional<FamilyAccount> account(String clientId) {
        return FamilyItems.account(FamilyRepository.queryPartition(clients.forConsumer(), table, "CLIENT#" + clientId));
    }

    /**
     * Copies the profile's contact details onto each coach's record of each linked skater.
     *
     * @return how many records were updated
     */
    public int copyContact(FamilyAccount account) {
        FamilyProfile profile = account.profile();
        int copied = 0;
        for (SkaterLink link : account.links()) {
            try {
                clients.forConsumer().updateItem(UpdateItemRequest.builder().tableName(table)
                        .key(FamilyItems.studentKey(link.coachId(), link.studentId()))
                        .conditionExpression("clientId = :c")
                        .updateExpression("SET clientName = :n, clientPhone = :p, clientEmail = :e")
                        .expressionAttributeValues(Map.of(":c", FamilyItems.dynamoString(profile.clientId()),
                                ":n", FamilyItems.dynamoString(profile.fullName()),
                                ":p", FamilyItems.dynamoString(profile.phone()), ":e", FamilyItems.dynamoString(profile.email()))).build());
                copied++;
            } catch (ConditionalCheckFailedException notTheirs) {
                // declined meanwhile, or never this family's record
            }
        }
        return copied;
    }

    private static final RandomGenerator RANDOM = new SecureRandom();

    /** @see com.bladebook.core.service.FamilySyncService#issueShareCodes */
    public int issueShareCodes(FamilyAccount account) {
        int issued = 0;
        for (Skater skater : account.skaters()) {
            if (skater.shareCode() == null && issue(account.profile().clientId(), skater)) {
                issued++;
            }
        }
        return issued;
    }

    private boolean issue(String clientId, Skater skater) {
        for (int attempt = 0; attempt < 20; attempt++) {
            String code = ShareCode.generate(skater.name(), RANDOM);
            Map<String, AttributeValue> item = new HashMap<>(FamilyItems.key(ShareRepository.SKATERCODE + code, "CODE"));
            item.put("studentId", FamilyItems.dynamoString(skater.studentId()));
            item.put("studentName", FamilyItems.dynamoString(DisplayName.of(skater.name())));
            try {
                clients.forConsumer().putItem(PutItemRequest.builder().tableName(table).item(item)
                        .conditionExpression("attribute_not_exists(PK)").build());
            } catch (ConditionalCheckFailedException taken) {
                continue;
            }
            try {
                clients.forConsumer().updateItem(UpdateItemRequest.builder().tableName(table)
                        .key(FamilyItems.key("CLIENT#" + clientId, FamilyItems.SKATER + skater.studentId()))
                        .conditionExpression("attribute_exists(PK) AND attribute_not_exists(shareCode)")
                        .updateExpression("SET shareCode = :c")
                        .expressionAttributeValues(Map.of(":c", FamilyItems.dynamoString(code))).build());
                return true;
            } catch (ConditionalCheckFailedException alreadyHasOne) {
                // Issued meanwhile by another run: this code is never handed out.
                clients.forConsumer().deleteItem(DeleteItemRequest.builder().tableName(table)
                        .key(FamilyItems.key(ShareRepository.SKATERCODE + code, "CODE")).build());
                return false;
            }
        }
        throw new IllegalStateException("No free share code after 20 tries");
    }
}
