package com.bladebook.core.data.local;

import com.bladebook.core.data.RequestIdStamp;
import software.amazon.awssdk.awscore.exception.AwsErrorDetails;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.BatchGetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.BatchGetItemResponse;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemResponse;
import software.amazon.awssdk.services.dynamodb.model.DynamoDbException;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.GetItemResponse;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemResponse;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;
import software.amazon.awssdk.services.dynamodb.model.ScanRequest;
import software.amazon.awssdk.services.dynamodb.model.ScanResponse;
import software.amazon.awssdk.services.dynamodb.model.Select;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsResponse;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemResponse;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Local mode's stand-in for the IAM rules that hold a coach-side write to a list of attributes, so a write AWS would
 * refuse fails locally and in tests too, with the same {@code AccessDeniedException}. It wraps the client the coach's
 * requests, the event consumers and the jobs share locally, and plays what {@code infra/lib} builds from
 * {@code bladebook/write-attribute-lists.json}:
 * <ul>
 *   <li>{@code coach-tenant}'s {@code CoachCodeWrite}: a write to a {@code CODE#} item names only the {@code coachCode}
 *       list's attributes, and returns nothing;</li>
 *   <li>{@code consumer-invite}, while {@link #asConsumerInvite} runs: every write is an {@code UpdateItem} in a
 *       {@code COACH#} partition naming only the {@code consumerInvite} list's attributes;</li>
 *   <li>{@code sched-late-payment}, while {@link #asLatePayment} runs: the same, with the {@code latePayment} list, and a
 *       {@code ConditionCheckItem} there too, which writes nothing;</li>
 *   <li>the jobs' one base-table {@code Scan} (the list of coaches, for the lesson roller and the late-payment run): the keys only.</li>
 * </ul>
 * Each write is checked as AWS sees it, with the {@code requestId} core stamps on every put and update (Batch 32b) added
 * even when no request is running, so a list without it fails here (found in dev, 2026-12-17). Everything else passes
 * through: the other rules have no attribute lists, so a new attribute can't be refused there.
 */
public final class LocalRolePolicy implements DynamoDbClient {

    /** The attribute lists, from the same file the policies are built from. */
    public record Lists(Set<String> coachCode, Set<String> consumerInvite, Set<String> latePayment) {

        public static final Lists LOADED = load();

        private static Lists load() {
            try (InputStream in = LocalRolePolicy.class.getResourceAsStream("/bladebook/write-attribute-lists.json")) {
                if (in == null) {
                    throw new IllegalStateException("bladebook/write-attribute-lists.json is missing");
                }
                JsonNode lists = JsonMapper.builder().build().readTree(in);
                return new Lists(set(lists, "coachCode"), set(lists, "consumerInvite"), set(lists, "latePayment"));
            } catch (IOException error) {
                throw new UncheckedIOException(error);
            }
        }

        private static Set<String> set(JsonNode lists, String name) {
            Set<String> out = new LinkedHashSet<>();
            lists.get(name).forEach(attribute -> out.add(attribute.asString()));
            return Set.copyOf(out);
        }
    }

    /** What the check stamps when no request is running: AWS never sees a write without one. */
    static final String CHECK_REQUEST_ID = "local-check";

    private static final Set<String> KEYS_ONLY = Set.of("PK", "SK");
    private static final Set<String> UPDATE_CLAUSES = Set.of("SET", "REMOVE", "ADD", "DELETE");
    /** A top-level name or {@code #alias} in an update expression: not a value, a path's later part or a function. */
    private static final Pattern NAME = Pattern.compile("(?<![\\w:#.\\]])(#?[A-Za-z_]\\w*+)(?!\\s*\\()");

    /** A function whose own role may only update a coach's items, naming only {@code allowed}. */
    private record Limited(String role, String list, Set<String> allowed, Set<String> actions) {
    }

    private static final ThreadLocal<Limited> LIMITED = new ThreadLocal<>();

    private final DynamoDbClient db;

    public LocalRolePolicy(DynamoDbClient db) {
        this.db = db;
    }

    /**
     * Runs {@code work} as {@code consumer-invite}: its writes are held to that role's rule here. Outside local mode it
     * only runs {@code work}: the role itself holds the function on AWS.
     */
    public static <T> T asConsumerInvite(Supplier<T> work) {
        return as(new Limited("consumer-invite", "consumerInvite", Lists.LOADED.consumerInvite(), Set.of("UpdateItem")), work);
    }

    /** Runs {@code work} as {@code sched-late-payment}, the same way (Batch 38). */
    public static <T> T asLatePayment(Supplier<T> work) {
        return as(new Limited("sched-late-payment", "latePayment", Lists.LOADED.latePayment(),
                Set.of("UpdateItem", "ConditionCheckItem")), work);
    }

    private static <T> T as(Limited role, Supplier<T> work) {
        Limited outer = LIMITED.get();
        LIMITED.set(role);
        try {
            return work.get();
        } finally {
            LIMITED.set(outer);
        }
    }

    // ------------------------------------------------------------------ writes

    @Override
    public PutItemResponse putItem(PutItemRequest request) {
        PutItemRequest stamped = (PutItemRequest) RequestIdStamp.stamp(request, CHECK_REQUEST_ID);
        check("PutItem", stamped.item(), stamped.item().keySet(), stamped.returnValues());
        return db.putItem(request);
    }

    @Override
    public UpdateItemResponse updateItem(UpdateItemRequest request) {
        UpdateItemRequest stamped = (UpdateItemRequest) RequestIdStamp.stamp(request, CHECK_REQUEST_ID);
        check("UpdateItem", stamped.key(), updated(stamped.key(), stamped.updateExpression(), stamped.expressionAttributeNames()),
                stamped.returnValues());
        return db.updateItem(request);
    }

    @Override
    public DeleteItemResponse deleteItem(DeleteItemRequest request) {
        check("DeleteItem", request.key(), request.key().keySet(), request.returnValues());
        return db.deleteItem(request);
    }

    @Override
    public TransactWriteItemsResponse transactWriteItems(TransactWriteItemsRequest request) {
        TransactWriteItemsRequest stamped = (TransactWriteItemsRequest) RequestIdStamp.stamp(request, CHECK_REQUEST_ID);
        // A transaction's writes are checked as their item actions, each on its own.
        for (TransactWriteItem write : stamped.transactItems()) {
            if (write.put() != null) {
                check("PutItem", write.put().item(), write.put().item().keySet(), null);
            } else if (write.update() != null) {
                check("UpdateItem", write.update().key(),
                        updated(write.update().key(), write.update().updateExpression(), write.update().expressionAttributeNames()), null);
            } else if (write.delete() != null) {
                check("DeleteItem", write.delete().key(), write.delete().key().keySet(), null);
            } else if (write.conditionCheck() != null) {
                check("ConditionCheckItem", write.conditionCheck().key(), write.conditionCheck().key().keySet(), null);
            }
        }
        return db.transactWriteItems(request);
    }

    private void check(String action, Map<String, AttributeValue> key, Set<String> names, ReturnValue returns) {
        String partition = partition(key);
        Limited limited = LIMITED.get();
        if (limited != null) {
            if (!limited.actions().contains(action) || !partition.startsWith("COACH#")) {
                throw denied(limited.role(), action + " in " + partition + ": it may only update a coach's items");
            }
            if (!limited.allowed().containsAll(names)) {
                throw denied(limited.role(), action + " of " + outside(names, limited.allowed())
                        + ", not in write-attribute-lists.json's " + limited.list());
            }
        }
        if (partition.startsWith("CODE#")) {
            if (!Lists.LOADED.coachCode().containsAll(names)) {
                throw denied("coach-tenant", action + " of " + outside(names, Lists.LOADED.coachCode())
                        + " on a CODE# item, not in write-attribute-lists.json's coachCode");
            }
            if (returns != null && returns != ReturnValue.NONE) {
                throw denied("coach-tenant", action + " on a CODE# item returning " + returns);
            }
        }
    }

    /** The top-level attributes an update names, as {@code dynamodb:Attributes} sees them: its key and its expression's. */
    static Set<String> updated(Map<String, AttributeValue> key, String expression, Map<String, String> aliases) {
        Set<String> out = new LinkedHashSet<>(key.keySet());
        if (expression == null) {
            return out;
        }
        Matcher matcher = NAME.matcher(expression);
        while (matcher.find()) {
            String name = matcher.group(1);
            if (UPDATE_CLAUSES.contains(name.toUpperCase(java.util.Locale.ROOT))) {
                continue;
            }
            out.add(name.startsWith("#") && aliases != null ? aliases.getOrDefault(name, name) : name);
        }
        return out;
    }

    private static Set<String> outside(Set<String> names, Set<String> allowed) {
        Set<String> out = new LinkedHashSet<>(names);
        out.removeAll(allowed);
        return out;
    }

    // ------------------------------------------------------------------ reads

    @Override
    public ScanResponse scan(ScanRequest request) {
        // The only base-table Scan any role holds is the list of coaches: keys only (infra/lib/jobs.ts).
        if (request.indexName() == null) {
            Set<String> names = LocalFamilyPolicy.named(request.projectionExpression(), request.expressionAttributeNames(),
                    request.attributesToGet());
            if (request.select() != Select.SPECIFIC_ATTRIBUTES || names == null || !KEYS_ONLY.containsAll(names)) {
                throw denied("sched-lesson-roller", "Scan of the table naming " + (names == null ? "every attribute" : names)
                        + ": keys only (PK, SK, SPECIFIC_ATTRIBUTES)");
            }
        }
        return db.scan(request);
    }

    @Override
    public GetItemResponse getItem(GetItemRequest request) {
        return db.getItem(request);
    }

    @Override
    public QueryResponse query(QueryRequest request) {
        return db.query(request);
    }

    @Override
    public BatchGetItemResponse batchGetItem(BatchGetItemRequest request) {
        return db.batchGetItem(request);
    }

    // ------------------------------------------------------------------ the rest

    private static String partition(Map<String, AttributeValue> key) {
        AttributeValue value = key == null ? null : key.get("PK");
        return value == null || value.s() == null ? "" : value.s();
    }

    private static DynamoDbException denied(String role, String what) {
        String message = "Local mode refused what " + role + " would refuse on AWS: " + what;
        return (DynamoDbException) DynamoDbException.builder().message(message).statusCode(400)
                .awsErrorDetails(AwsErrorDetails.builder().errorCode("AccessDeniedException").errorMessage(message)
                        .serviceName("DynamoDb").build())
                .build();
    }

    @Override
    public String serviceName() {
        return db.serviceName();
    }

    @Override
    public void close() {
        // The local client is shared; it isn't closed here.
    }
}
