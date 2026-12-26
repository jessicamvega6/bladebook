package com.bladebook.core.data;

import com.bladebook.core.domain.Acceptance;
import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.CoachName;
import com.bladebook.core.domain.CoachPayProfile;
import com.bladebook.core.domain.CoachPublicProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.FamilyAccount;
import com.bladebook.core.domain.FamilyEmails;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.FamilyStanding;
import com.bladebook.core.domain.PaymentTypes;
import com.bladebook.core.domain.PaymentTypes.Type;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.Update;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * A family's own partition, {@code CLIENT#<sub>}, and the {@code PENDING} records registration writes
 * into each coach's partition (ADR-MASTER sections 5 and 16).
 *
 * <p>Every method takes the caller's {@link ClientContext}. Reading a coach's partition takes a
 * {@link LinkedCoach} and is refused unless the family is {@code ACTIVE} with that coach: the
 * allowlist fails closed. Nothing here asks for return values or uses
 * {@code ReturnValuesOnConditionCheckFailure}.
 */
public final class FamilyRepository {

    private static final String ALREADY = "You’re already signed up. Log in to see your account.";

    private final TenantClients clients;
    private final String table;

    public FamilyRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    // ------------------------------------------------------------------ writes

    /**
     * Registration: the profile, what the family agreed to, the {@code SKATER#} items, and per skater per coach a link and a {@code PENDING}
     * {@code STUDENT#} record (ADR-MASTER section 5, step 6). One transaction per coach, each through that coach's own
     * session, the family's own items with the first (owner, 2026-11-20, I30).
     *
     * @param coaches each coach the records name, resolved from its code: its session's tag and its name for the links
     * @throws DomainException CONFLICT if the family already has a profile, or if a later coach's write failed: the
     *                         family is then registered with the earlier coaches and told to add the missed ones
     */
    public void register(ClientContext ctx, Acceptance acceptance, FamilyProfile profile, List<Skater> skaters, List<StudentRecord> students,
                         List<CodeRepository.Found> coaches) {
        if (!profile.clientId().equals(ctx.clientId())) {
            throw new IllegalArgumentException("profile does not belong to the caller");
        }
        List<TransactWriteItem> own = new ArrayList<>();
        own.add(put(FamilyItems.profileItem(profile)));
        own.add(TransactWriteItem.builder().put(AcceptanceItems.put(table, ctx.partitionKey(), acceptance)).build());
        for (Skater skater : skaters) {
            own.add(put(FamilyItems.skaterItem(ctx.clientId(), profile.relationship(), skater)));
        }
        perCoach(ctx, own, students, coaches, ALREADY, "You’re signed up");
    }

    /**
     * Profile → Add a skater (A9; item k): the {@code SKATER#} item, and a link and a {@code PENDING} record per coach
     * picked, one transaction per coach (I30). With no coach, only the skater: no coach is asked about someone they won't
     * teach.
     *
     * @param coaches the family's own approved coaches picked, from its links
     */
    public void addSkater(ClientContext ctx, ClientRelationship rel, Skater skater, List<StudentRecord> students,
                          List<CodeRepository.Found> coaches) {
        perCoach(ctx, List.of(put(FamilyItems.skaterItem(ctx.clientId(), rel, skater))), students, coaches,
                "That skater was just added. Reload the page.", skater.name() + " is added");
    }

    /** Add a coach: a link and a {@code PENDING} record per chosen skater, for one coach (item k). */
    public void addCoach(ClientContext ctx, List<StudentRecord> students, CodeRepository.Found coach) {
        perCoach(ctx, List.of(), students, List.of(coach), "One of those skaters was just sent to that coach. Reload the page.", "");
    }

    /**
     * {@code own} (the family's own items) with the first coach's records, then each further coach's, each through that
     * coach's session (I30). A conflict on the first is {@code conflict}; a failure on a later one leaves the
     * earlier writes standing and names the coaches it missed.
     */
    private void perCoach(ClientContext ctx, List<TransactWriteItem> own, List<StudentRecord> students,
                          List<CodeRepository.Found> coaches, String conflict, String done) {
        Map<String, CodeRepository.Found> byId = new LinkedHashMap<>();
        coaches.forEach(found -> byId.put(found.coachId(), found));
        Map<String, List<TransactWriteItem>> writes = new LinkedHashMap<>();
        for (StudentRecord student : students) {
            if (!student.clientId().equals(ctx.clientId()) || student.status() != StudentStatus.PENDING) {
                throw new IllegalArgumentException("a family writes only its own PENDING records");
            }
            CodeRepository.Found coach = byId.get(student.coachId());
            if (coach == null) {
                throw new IllegalArgumentException("a record names a coach that wasn't resolved");
            }
            List<TransactWriteItem> coachWrites = writes.computeIfAbsent(student.coachId(), ignored -> new ArrayList<>());
            coachWrites.add(put(FamilyItems.linkItem(student, coach.name())));
            coachWrites.add(put(FamilyItems.studentItem(student)));
        }
        if (writes.isEmpty()) {
            write(clients.clientFor(ctx), own, conflict);
            return;
        }
        List<String> missed = new ArrayList<>();
        boolean first = true;
        for (Map.Entry<String, List<TransactWriteItem>> entry : writes.entrySet()) {
            CodeRepository.Found coach = byId.get(entry.getKey());
            List<TransactWriteItem> items = new ArrayList<>(first ? own : List.of());
            items.addAll(entry.getValue());
            DynamoDbClient db = clients.clientFor(ctx, coach.coach());
            if (first) {
                write(db, items, conflict);
                first = false;
                continue;
            }
            try {
                write(db, items, conflict);
            } catch (RuntimeException ex) {
                missed.add("Coach " + coach.name().firstName());
            }
        }
        if (!missed.isEmpty()) {
            throw DomainException.conflict(done + ", but we couldn’t send your request to " + String.join(", ", missed)
                    + ". Add them again from Profile → Add a coach.");
        }
    }

    private static void write(DynamoDbClient db, List<TransactWriteItem> writes, String conflict) {
        try {
            db.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(writes).build());
        } catch (TransactionCanceledException error) {
            if (error.hasCancellationReasons() && error.cancellationReasons().stream().anyMatch(reason -> "ConditionalCheckFailed".equals(reason.code()))) {
                throw DomainException.conflict(conflict);
            }
            throw error;
        }
    }

    /** The family's own name and phone. The login email changes through Cognito, not here. */
    public void updateContact(ClientContext ctx, String firstName, String lastName, String phone) {
        try {
            clients.clientFor(ctx).transactWriteItems(TransactWriteItemsRequest.builder().transactItems(
                    TransactWriteItem.builder().update(Update.builder().tableName(table)
                            .key(FamilyItems.key(ctx.partitionKey(), FamilyItems.PROFILE))
                            .conditionExpression("attribute_exists(PK)")
                            .updateExpression("SET firstName = :f, lastName = :l, clientName = :n, clientPhone = :p")
                            .expressionAttributeValues(Map.of(":f", FamilyItems.dynamoString(firstName), ":l", FamilyItems.dynamoString(lastName),
                                    ":n", FamilyItems.dynamoString(firstName + " " + lastName), ":p", FamilyItems.dynamoString(phone)))
                            .build()).build()).build());
        } catch (TransactionCanceledException error) {
            throw DomainException.notFound("Finish signing up first.");
        }
    }

    /** The family's email switches (family Profile → Emails you get). */
    public void updateEmails(ClientContext ctx, FamilyEmails emails) {
        Map<String, AttributeValue> values = new HashMap<>();
        FamilyItems.emailSwitches(emails).forEach((name, value) -> values.put(":" + name, value));
        try {
            clients.clientFor(ctx).transactWriteItems(TransactWriteItemsRequest.builder().transactItems(
                    TransactWriteItem.builder().update(Update.builder().tableName(table)
                            .key(FamilyItems.key(ctx.partitionKey(), FamilyItems.PROFILE))
                            .conditionExpression("attribute_exists(PK)")
                            .updateExpression("SET dayOfEmailOff = :dayOfEmailOff, bookingConfirmationEmailOff = :bookingConfirmationEmailOff")
                            .expressionAttributeValues(values).build()).build()).build());
        } catch (TransactionCanceledException error) {
            throw DomainException.notFound("Finish signing up first.");
        }
    }

    // ------------------------------------------------------------------- reads

    public Optional<FamilyAccount> account(ClientContext ctx) {
        return FamilyItems.account(queryPartition(clients.clientFor(ctx), table, ctx.partitionKey()));
    }

    /** The coaches the family is linked to, with its standing with each, from its own link items. */
    public List<LinkedCoach> linkedCoaches(ClientContext ctx) {
        FamilyStanding standing = account(ctx).map(FamilyAccount::standing).orElse(FamilyStanding.of(List.of()));
        List<LinkedCoach> out = new ArrayList<>();
        for (String coachId : standing.coachIds()) {
            out.add(new LinkedCoach(coachId, standing.statusWith(coachId).orElseThrow()));
        }
        return out;
    }

    /**
     * The coach profile's public fields, only while the family is {@code ACTIVE} with that coach. A
     * waiting family reads nothing of the coach (ADR-MASTER section 16): this returns empty, as the
     * policy would refuse.
     */
    public Optional<CoachPublicProfile> coachProfile(ClientContext ctx, LinkedCoach coach) {
        if (!coach.active()) {
            return Optional.empty();
        }
        Map<String, AttributeValue> item = profileWithPayments(ctx, coach, List.of("firstName", "lastName", "phone", "businessEmail",
                "displayPhoneToClients", "displayEmailToClients"));
        if (item == null || item.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new CoachPublicProfile(FamilyItems.readString(item, "firstName"), FamilyItems.readString(item, "lastName"),
                FamilyItems.readString(item, "phone"), FamilyItems.readString(item, "businessEmail"),
                FamilyItems.readBoolean(item, "displayPhoneToClients"), FamilyItems.readBoolean(item, "displayEmailToClients"),
                paymentTypes(item)));
    }

    /** How to pay the coach, for the family's Payments page: as {@link #coachProfile}, only while {@code ACTIVE}. */
    public Optional<CoachPayProfile> payProfile(ClientContext ctx, LinkedCoach coach) {
        if (!coach.active()) {
            return Optional.empty();
        }
        Map<String, AttributeValue> item = profileWithPayments(ctx, coach, List.of("firstName", "lastName", "coachTimezone", "currency",
                "requiredNoticeHours", "paymentInstructions"));
        if (item == null || item.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(new CoachPayProfile(FamilyItems.readString(item, "firstName"), FamilyItems.readString(item, "lastName"),
                FamilyItems.readString(item, "coachTimezone"), FamilyItems.readString(item, "currency"),
                Integer.parseInt(item.get("requiredNoticeHours").n()), FamilyItems.readString(item, "paymentInstructions"),
                paymentTypes(item)));
    }

    /** The coach's profile: {@code fields}, the payment types' switches and their handles. */
    private Map<String, AttributeValue> profileWithPayments(ClientContext ctx, LinkedCoach coach, List<String> fields) {
        List<String> names = new ArrayList<>(fields);
        for (Type type : Type.values()) {
            names.add(type.switchField());
            if (type.hasHandle()) {
                names.add(type.handleField());
            }
        }
        return clients.clientFor(ctx, coach).getItem(GetItemRequest.builder().tableName(table)
                .key(FamilyItems.key("COACH#" + coach.coachId(), "PROFILE"))
                .projectionExpression(String.join(", ", names)).build()).item();
    }

    /** The types switched on, each with its handle; a type that's off gives nothing away. */
    private static PaymentTypes paymentTypes(Map<String, AttributeValue> item) {
        Set<Type> on = EnumSet.noneOf(Type.class);
        Map<Type, String> handles = new EnumMap<>(Type.class);
        for (Type type : Type.values()) {
            if (FamilyItems.readBoolean(item, type.switchField())) {
                on.add(type);
                if (type.hasHandle() && item.containsKey(type.handleField())) {
                    handles.put(type, FamilyItems.readString(item, type.handleField()));
                }
            }
        }
        return PaymentTypes.of(on, handles);
    }

    // ----------------------------------------------------------------- helpers

    private TransactWriteItem put(Map<String, AttributeValue> item) {
        return TransactWriteItem.builder().put(Put.builder().tableName(table).item(item)
                .conditionExpression("attribute_not_exists(PK)").build()).build();
    }

    /** Every item in one partition, consistently read. */
    static List<Map<String, AttributeValue>> queryPartition(DynamoDbClient db, String table, String pk) {
        List<Map<String, AttributeValue>> items = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db.query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(pk)))
                    .exclusiveStartKey(start).build());
            items.addAll(response.items());
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return items;
    }
}
