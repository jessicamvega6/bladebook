package com.bladebook.core.data;

import com.bladebook.core.accesslog.RequestIds;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Batch 32b, end to end against DynamoDB Local: an item written during a request carries that request's ID. */
class RequestIdOnItemsTest {

    private static final DynamoDbLocal.Fixture DB = DynamoDbLocal.freshTable();
    private static final Map<String, AttributeValue> KEY = Map.of("PK", text("COACH#c1"), "SK", text("PROFILE"));

    private static AttributeValue text(String value) {
        return AttributeValue.builder().s(value).build();
    }

    private final DynamoDbClient db = DB.clients.clientFor(new AccessContext("c1"));

    private Map<String, AttributeValue> read() {
        return db.getItem(builder -> builder.tableName(DB.table).key(KEY).consistentRead(true)).item();
    }

    @AfterEach
    void end() {
        RequestIds.end();
    }

    @Test
    void aPutThenAnUpdateEachLeaveTheirOwnRequestsId() {
        RequestIds.begin("req-put");
        db.putItem(builder -> builder.tableName(DB.table).item(Map.of("PK", text("COACH#c1"), "SK", text("PROFILE"), "fullName", text("Ann"))));
        assertThat(read()).containsEntry("requestId", text("req-put")).containsEntry("fullName", text("Ann"));

        RequestIds.begin("req-update");
        db.updateItem(builder -> builder.tableName(DB.table).key(KEY).updateExpression("REMOVE fullName"));
        assertThat(read()).containsEntry("requestId", text("req-update")).doesNotContainKey("fullName");
    }
}
