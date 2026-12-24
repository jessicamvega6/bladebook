package com.bladebook.core.data.local;

import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.Delete;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemResponse;
import software.amazon.awssdk.services.dynamodb.model.DynamoDbException;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemResponse;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;
import software.amazon.awssdk.services.dynamodb.model.ScanRequest;
import software.amazon.awssdk.services.dynamodb.model.ScanResponse;
import software.amazon.awssdk.services.dynamodb.model.Select;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsResponse;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemResponse;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Local mode's stand-in for the coach-side writes IAM holds to a list of attributes (2026-12-17). */
class LocalRolePolicyTest {

    /** Records each call it's handed. */
    private static final class Recorder implements DynamoDbClient {
        final List<Object> calls = new ArrayList<>();

        @Override
        public PutItemResponse putItem(PutItemRequest request) {
            calls.add(request);
            return PutItemResponse.builder().build();
        }

        @Override
        public UpdateItemResponse updateItem(UpdateItemRequest request) {
            calls.add(request);
            return UpdateItemResponse.builder().build();
        }

        @Override
        public DeleteItemResponse deleteItem(DeleteItemRequest request) {
            calls.add(request);
            return DeleteItemResponse.builder().build();
        }

        @Override
        public TransactWriteItemsResponse transactWriteItems(TransactWriteItemsRequest request) {
            calls.add(request);
            return TransactWriteItemsResponse.builder().build();
        }

        @Override
        public ScanResponse scan(ScanRequest request) {
            calls.add(request);
            return ScanResponse.builder().build();
        }

        @Override
        public String serviceName() {
            return "dynamodb";
        }

        @Override
        public void close() {
        }
    }

    private final Recorder db = new Recorder();
    private final LocalRolePolicy policy = new LocalRolePolicy(db);

    private static AttributeValue text(String value) {
        return AttributeValue.builder().s(value).build();
    }

    private static Map<String, AttributeValue> code(String... extra) {
        Map<String, AttributeValue> item = new java.util.HashMap<>(Map.of("PK", text("CODE#7K2QM9XT"), "SK", text("CODE"),
                "coachId", text("c1"), "coachFirstName", text("Dana"), "coachLastName", text("Lee")));
        for (String name : extra) {
            item.put(name, text("x"));
        }
        return item;
    }

    private static final Map<String, AttributeValue> PROFILE_KEY = Map.of("PK", text("COACH#c1"), "SK", text("PROFILE"));
    private static final Map<String, AttributeValue> SEAT_KEY = Map.of("PK", text("COACH#c1"), "SK", text("SEAT#2026-11-16#06:00#s1"));

    private static void assertDenied(Runnable call, String role, String what) {
        assertThatThrownBy(call::run).isInstanceOf(DynamoDbException.class)
                .hasMessageContaining(role).hasMessageContaining(what)
                .satisfies(error -> assertThat(((DynamoDbException) error).awsErrorDetails().errorCode()).isEqualTo("AccessDeniedException"));
    }

    // ------------------------------------------------------------------ the shared lists

    @Test
    void eachListAllowsTheStampedRequestId() {
        assertThat(LocalRolePolicy.Lists.LOADED.coachCode()).contains("requestId");
        assertThat(LocalRolePolicy.Lists.LOADED.consumerInvite()).contains("requestId");
    }

    // ------------------------------------------------------------------ coach-tenant's CODE# writes

    /** The bug found in dev on 2026-12-17: the check sees the requestId AWS sees, even with no request running. */
    @Test
    void aCodeItemIsCheckedWithItsRequestIdAndWritten() {
        policy.putItem(PutItemRequest.builder().tableName("t").item(code()).build());
        assertThat(db.calls).hasSize(1);
        assertThat(((PutItemRequest) db.calls.get(0)).item()).doesNotContainKey("requestId"); // the client's own stamp adds it
    }

    @Test
    void aCodeItemWithAnAttributeNotInTheListIsRefused() {
        assertDenied(() -> policy.putItem(PutItemRequest.builder().tableName("t").item(code("loginEmail")).build()),
                "coach-tenant", "[loginEmail]");
        assertThat(db.calls).isEmpty();
    }

    @Test
    void aRenameOfTheCodeNamesItsAttributesThroughAliasesToo() {
        policy.updateItem(UpdateItemRequest.builder().tableName("t").key(Map.of("PK", text("CODE#7K2QM9XT"), "SK", text("CODE")))
                .updateExpression("SET coachFirstName = :f, #l = :l").expressionAttributeNames(Map.of("#l", "coachLastName"))
                .conditionExpression("coachId = :id").build());
        assertDenied(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t")
                .key(Map.of("PK", text("CODE#7K2QM9XT"), "SK", text("CODE")))
                .updateExpression("SET #p = :p").expressionAttributeNames(Map.of("#p", "phone")).build()), "coach-tenant", "[phone]");
        assertThat(db.calls).hasSize(1);
    }

    @Test
    void aCodeWriteReturningTheOldItemIsRefused() {
        assertDenied(() -> policy.putItem(PutItemRequest.builder().tableName("t").item(code()).returnValues(ReturnValue.ALL_OLD).build()),
                "coach-tenant", "ALL_OLD");
    }

    @Test
    void inATransactionEachItemIsCheckedOnItsOwn() {
        Put profile = Put.builder().tableName("t").item(Map.of("PK", text("COACH#c1"), "SK", text("PROFILE"), "loginEmail", text("x")))
                .build();
        policy.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(TransactWriteItem.builder().put(profile).build(),
                TransactWriteItem.builder().put(Put.builder().tableName("t").item(code()).build()).build(),
                TransactWriteItem.builder().delete(Delete.builder().tableName("t")
                        .key(Map.of("PK", text("CODE#OLDCODE2"), "SK", text("CODE"))).build()).build()).build());
        assertDenied(() -> policy.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(
                TransactWriteItem.builder().put(profile).build(),
                TransactWriteItem.builder().put(Put.builder().tableName("t").item(code("phone")).build()).build()).build()),
                "coach-tenant", "[phone]");
        assertThat(db.calls).hasSize(1);
    }

    @Test
    void aCoachsOwnItemsHoldAnyAttribute() {
        policy.putItem(PutItemRequest.builder().tableName("t")
                .item(Map.of("PK", text("COACH#c1"), "SK", text("PROFILE"), "anythingNew", text("x"))).build());
        assertThat(db.calls).hasSize(1);
    }

    // ------------------------------------------------------------------ consumer-invite

    @Test
    void consumerInviteUpdatesItsCopiesAndGuardsOnACoachsSeat() {
        LocalRolePolicy.asConsumerInvite(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t").key(SEAT_KEY)
                .updateExpression("SET partnerName = :n, inviteEmailSent = :t REMOVE freedPlace").build()));
        assertThat(db.calls).hasSize(1);
    }

    @Test
    void consumerInviteNamingAnAttributeNotInItsListIsRefused() {
        assertDenied(() -> LocalRolePolicy.asConsumerInvite(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t")
                .key(SEAT_KEY).updateExpression("SET studentName = :n").build())), "consumer-invite", "[studentName]");
    }

    @Test
    void theLatePaymentRunAddsTheFeeAndCanNeverMarkALessonPaidByAnotherName() {
        LocalRolePolicy.asLatePayment(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t").key(SEAT_KEY)
                .updateExpression("SET latePaymentFeeMinor = :fee, latePaymentFeeAddedAt = :feeAt").build()));
        assertThat(db.calls).hasSize(1);
        assertDenied(() -> LocalRolePolicy.asLatePayment(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t")
                .key(SEAT_KEY).updateExpression("SET paidAt = :at").build())), "sched-late-payment", "[paidAt]");
    }

    @Test
    void theLatePaymentRunBlocksAFamilyButNeverApprovesASkater() {
        Map<String, AttributeValue> student = Map.of("PK", text("COACH#c1"), "SK", text("STUDENT#s1"));
        LocalRolePolicy.asLatePayment(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t").key(student)
                .updateExpression("SET bookingBlockedAt = :at, bookingBlockedDays = :d REMOVE bookingBlockAnswer").build()));
        assertThat(db.calls).hasSize(1);
        assertDenied(() -> LocalRolePolicy.asLatePayment(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t")
                .key(student).updateExpression("SET studentStatus = :a").build())), "sched-late-payment", "[studentStatus]");
    }

    @Test
    void consumerInviteNeverPutsDeletesOrWritesOutsideACoach() {
        assertDenied(() -> LocalRolePolicy.asConsumerInvite(() -> policy.putItem(PutItemRequest.builder().tableName("t")
                .item(SEAT_KEY).build())), "consumer-invite", "PutItem");
        assertDenied(() -> LocalRolePolicy.asConsumerInvite(() -> policy.deleteItem(DeleteItemRequest.builder().tableName("t")
                .key(SEAT_KEY).build())), "consumer-invite", "DeleteItem");
        assertDenied(() -> LocalRolePolicy.asConsumerInvite(() -> policy.updateItem(UpdateItemRequest.builder().tableName("t")
                .key(Map.of("PK", text("CLIENT#f1"), "SK", text("PROFILE"))).updateExpression("SET emailSent = :t").build())),
                "consumer-invite", "CLIENT#f1");
        assertThat(db.calls).isEmpty();
    }

    @Test
    void outsideConsumerInviteTheSameUpdateIsTheCoachsOwnAndPasses() {
        policy.updateItem(UpdateItemRequest.builder().tableName("t").key(SEAT_KEY).updateExpression("SET studentName = :n").build());
        assertThat(db.calls).hasSize(1);
    }

    // ------------------------------------------------------------------ the lesson roller's scan

    @Test
    void aTableScanReadsTheKeysOnly() {
        policy.scan(ScanRequest.builder().tableName("t").projectionExpression("PK, SK").select(Select.SPECIFIC_ATTRIBUTES).build());
        assertDenied(() -> policy.scan(ScanRequest.builder().tableName("t").build()), "sched-lesson-roller", "every attribute");
        assertDenied(() -> policy.scan(ScanRequest.builder().tableName("t").projectionExpression("PK, SK, firstName")
                .select(Select.SPECIFIC_ATTRIBUTES).build()), "sched-lesson-roller", "firstName");
        policy.scan(ScanRequest.builder().tableName("t").indexName("GSI3").build()); // an index scan has no attribute list
        assertThat(db.calls).hasSize(2);
    }

    // ------------------------------------------------------------------ reading an update

    @Test
    void anUpdateNamesItsKeyAndItsTopLevelAttributesButNotValuesPathsOrFunctions() {
        assertThat(LocalRolePolicy.updated(SEAT_KEY,
                "SET a = :a, b.inner = if_not_exists(c, :z), #d[0] = list_append(e, :l) REMOVE f ADD g :one DELETE h :set",
                Map.of("#d", "dee")))
                .containsExactlyInAnyOrder("PK", "SK", "a", "b", "c", "dee", "e", "f", "g", "h");
    }
}
