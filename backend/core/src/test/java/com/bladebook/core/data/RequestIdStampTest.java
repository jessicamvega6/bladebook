package com.bladebook.core.data;

import com.bladebook.core.accesslog.RequestIds;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.core.SdkRequest;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.BatchWriteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.ConditionCheck;
import software.amazon.awssdk.services.dynamodb.model.Delete;
import software.amazon.awssdk.services.dynamodb.model.DeleteRequest;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;
import software.amazon.awssdk.services.dynamodb.model.WriteRequest;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The correlation ID on every item written (ADR-010 d8, Batch 32b). */
class RequestIdStampTest {

    private static final Map<String, AttributeValue> KEY = Map.of("PK", text("COACH#c1"), "SK", text("PROFILE"));
    private static final String NAME = RequestIdStamp.NAME_PLACEHOLDER;
    private static final String VALUE = RequestIdStamp.VALUE_PLACEHOLDER;

    private static AttributeValue text(String value) {
        return AttributeValue.builder().s(value).build();
    }

    private static UpdateItemRequest update(String expression) {
        return UpdateItemRequest.builder().tableName("t").key(KEY).updateExpression(expression)
                .expressionAttributeNames(Map.of("#n", "fullName"))
                .expressionAttributeValues(Map.of(":n", text("Ann"))).build();
    }

    private static UpdateItemRequest stampedUpdate(String expression) {
        return (UpdateItemRequest) RequestIdStamp.stamp(update(expression), "req-1");
    }

    @AfterEach
    void clear() {
        RequestIds.end();
    }

    // ---------------------------------------------------------------------------------------------------------- PutItem

    @Test
    void aPutCarriesTheRequestId() {
        PutItemRequest put = PutItemRequest.builder().tableName("t").item(Map.of("PK", text("COACH#c1"), "SK", text("PROFILE"))).build();
        PutItemRequest out = (PutItemRequest) RequestIdStamp.stamp(put, "req-1");
        assertThat(out.item()).containsEntry("requestId", text("req-1")).containsEntry("PK", text("COACH#c1"));
    }

    @Test
    void aPutAlreadyCarryingAnIdTakesTheCurrentOne() {
        PutItemRequest put = PutItemRequest.builder().tableName("t").item(Map.of("PK", text("p"), "requestId", text("old"))).build();
        assertThat(((PutItemRequest) RequestIdStamp.stamp(put, "req-2")).item()).containsEntry("requestId", text("req-2"));
    }

    @Test
    void withNoCurrentIdNothingChanges() {
        PutItemRequest put = PutItemRequest.builder().tableName("t").item(Map.of("PK", text("p"))).build();
        assertThat(RequestIdStamp.stamp(put, null)).isSameAs(put);
    }

    // ------------------------------------------------------------------------------------------------------- UpdateItem

    @Test
    void anUpdateWithASetClauseGainsTheIdInIt() {
        UpdateItemRequest out = stampedUpdate("SET #n = :n");
        assertThat(out.updateExpression()).isEqualTo("SET " + NAME + " = " + VALUE + ", #n = :n");
        assertThat(out.expressionAttributeNames()).containsEntry(NAME, "requestId").containsEntry("#n", "fullName");
        assertThat(out.expressionAttributeValues()).containsEntry(VALUE, text("req-1")).containsEntry(":n", text("Ann"));
    }

    @Test
    void anUpdateWithNoSetClauseGainsOne() {
        assertThat(stampedUpdate("REMOVE #n").updateExpression()).isEqualTo("SET " + NAME + " = " + VALUE + " REMOVE #n");
    }

    @Test
    void theSetKeywordIsFoundWhateverItsCaseAndPlace() {
        assertThat(stampedUpdate("remove #x set #n = :n").updateExpression())
                .isEqualTo("remove #x set " + NAME + " = " + VALUE + ", #n = :n");
        assertThat(stampedUpdate("ADD #c :one\n  SET #n = :n").updateExpression())
                .isEqualTo("ADD #c :one\n  SET " + NAME + " = " + VALUE + ", #n = :n");
    }

    @Test
    void placeholdersThatContainSetAreNotTheKeyword() {
        assertThat(stampedUpdate("REMOVE #set, #reset ADD #upset :set").updateExpression())
                .isEqualTo("SET " + NAME + " = " + VALUE + " REMOVE #set, #reset ADD #upset :set");
        assertThat(stampedUpdate("REMOVE #a SET #b = :set").updateExpression())
                .isEqualTo("REMOVE #a SET " + NAME + " = " + VALUE + ", #b = :set");
    }

    @Test
    void anUpdateWithNoNamesOrValuesGetsItsOwn() {
        UpdateItemRequest update = UpdateItemRequest.builder().tableName("t").key(KEY).updateExpression("REMOVE fullName").build();
        UpdateItemRequest out = (UpdateItemRequest) RequestIdStamp.stamp(update, "req-1");
        assertThat(out.expressionAttributeNames()).containsExactlyEntriesOf(Map.of(NAME, "requestId"));
        assertThat(out.expressionAttributeValues()).containsExactlyEntriesOf(Map.of(VALUE, text("req-1")));
    }

    @Test
    void anUpdateWithoutAnExpressionIsRefused() {
        UpdateItemRequest update = UpdateItemRequest.builder().tableName("t").key(KEY).build();
        assertThatThrownBy(() -> RequestIdStamp.stamp(update, "req-1")).isInstanceOf(IllegalArgumentException.class);
    }

    // ---------------------------------------------------------------------------------------------- TransactWriteItems

    @Test
    void aTransactionsPutsAndUpdatesCarryTheIdItsDeletesAndChecksDont() {
        TransactWriteItem put = TransactWriteItem.builder().put(Put.builder().tableName("t").item(Map.of("PK", text("a"))).build()).build();
        TransactWriteItem transactUpdate = TransactWriteItem.builder().update(Update.builder().tableName("t").key(KEY)
                .updateExpression("SET #n = :n").expressionAttributeNames(Map.of("#n", "x"))
                .expressionAttributeValues(Map.of(":n", text("y"))).build()).build();
        TransactWriteItem transactDelete = TransactWriteItem.builder().delete(Delete.builder().tableName("t").key(KEY).build()).build();
        TransactWriteItem transactCheck = TransactWriteItem.builder().conditionCheck(ConditionCheck.builder().tableName("t").key(KEY)
                .conditionExpression("attribute_exists(PK)").build()).build();

        TransactWriteItemsRequest out = (TransactWriteItemsRequest) RequestIdStamp.stamp(
                TransactWriteItemsRequest.builder().transactItems(put, transactUpdate, transactDelete, transactCheck).build(), "req-1");

        List<TransactWriteItem> items = out.transactItems();
        assertThat(items.get(0).put().item()).containsEntry("requestId", text("req-1"));
        assertThat(items.get(1).update().updateExpression()).isEqualTo("SET " + NAME + " = " + VALUE + ", #n = :n");
        assertThat(items.get(1).update().expressionAttributeValues()).containsEntry(VALUE, text("req-1"));
        assertThat(items.get(2)).isEqualTo(transactDelete);
        assertThat(items.get(3)).isEqualTo(transactCheck);
    }

    // -------------------------------------------------------------------------------------------------- BatchWriteItem

    @Test
    void aBatchsPutsCarryTheIdItsDeletesDont() {
        WriteRequest put = WriteRequest.builder().putRequest(PutRequest.builder().item(Map.of("PK", text("a"))).build()).build();
        WriteRequest transactDelete = WriteRequest.builder().deleteRequest(DeleteRequest.builder().key(KEY).build()).build();
        BatchWriteItemRequest out = (BatchWriteItemRequest) RequestIdStamp.stamp(
                BatchWriteItemRequest.builder().requestItems(Map.of("t", List.of(put, transactDelete))).build(), "req-1");

        assertThat(out.requestItems().get("t").get(0).putRequest().item()).containsEntry("requestId", text("req-1"));
        assertThat(out.requestItems().get("t").get(1)).isEqualTo(transactDelete);
    }

    // ------------------------------------------------------------------------------------------------------------ reads

    @Test
    void aReadIsLeftAlone() {
        GetItemRequest get = GetItemRequest.builder().tableName("t").key(KEY).build();
        assertThat(RequestIdStamp.stamp(get, "req-1")).isSameAs(get);
    }

    @Test
    void theInterceptorStampsWithTheCurrentId() {
        PutItemRequest put = PutItemRequest.builder().tableName("t").item(Map.of("PK", text("p"))).build();
        RequestIds.begin("req-9");
        SdkRequest out = new RequestIdStamp().modifyRequest(() -> put, null);
        assertThat(((PutItemRequest) out).item()).containsEntry("requestId", text("req-9"));
    }
}
