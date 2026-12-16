package com.bladebook.core.data;

import com.bladebook.core.accesslog.RequestIds;
import com.bladebook.core.domain.SupportTicket;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.DynamoDbException;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;

import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A support ticket is saved through support-ticket-writer, which may only put a new SUPPORT item (Batch 28b). */
class SupportRepositoryTest {

    private static final Instant NOW = Instant.parse("2026-12-07T19:05:00Z");

    private DynamoDbLocal.Fixture f;
    private SupportRepository tickets;

    @BeforeEach
    void setUp() {
        f = DynamoDbLocal.freshTable();
        tickets = new SupportRepository(f.clients, f.supportTable);
    }

    private static SupportTicket ticket(String id) {
        return SupportTicket.open(SupportTicket.Side.FAMILY,
                new SupportTicket.Form("Grace", "Chen", "grace@example.com", 2, "Mia Chen", "0110"), id, NOW);
    }

    @Test
    void aTicketIsSavedOpenWithWhatWasTyped() {
        RequestIds.begin("req-1"); // a ticket is always saved during a request (Batch 32b)
        try {
            tickets.save(ticket("t-1"));
        } finally {
            RequestIds.end();
        }

        Map<String, AttributeValue> item = f.clients.forSetup().getItem(GetItemRequest.builder().tableName(f.supportTable)
                .key(Map.of("PK", AttributeValue.fromS("SUPPORT"), "SK", AttributeValue.fromS("TICKET#2026-12-07T19:05:00Z#t-1")))
                .build()).item();
        assertThat(item.get("ticketStatus").s()).isEqualTo("OPEN");
        assertThat(item.get("side").s()).isEqualTo("FAMILY");
        assertThat(item.get("loginEmail").s()).isEqualTo("grace@example.com");
        assertThat(item.get("memberName").s()).isEqualTo("Mia Chen");
        assertThat(item.get("memberCount").n()).isEqualTo("2");
        assertThat(item.get("phoneLast4").s()).isEqualTo("0110");
        assertThat(item.get("requestId").s()).isEqualTo("req-1");
        assertThat(item.keySet()).containsExactlyInAnyOrderElementsOf(SupportRepository.ATTRIBUTES);
        assertThat(item).doesNotContainKey("expiresAt"); // a ticket has no expiry (ADR-017)
    }

    @Test
    void theTicketIsInTheSupportTableAndNotTheMainOne() { // its own table, apart from the main table's backups (Batch 28c)
        tickets.save(ticket("t-1"));

        QueryRequest.Builder support = QueryRequest.builder().keyConditionExpression("PK = :p")
                .expressionAttributeValues(Map.of(":p", AttributeValue.fromS("SUPPORT")));
        assertThat(f.clients.forSetup().query(support.tableName(f.supportTable).build()).items()).hasSize(1);
        assertThat(f.clients.forSetup().query(support.tableName(f.table).build()).items()).isEmpty();
    }

    @Test
    void anExistingTicketIsNeverOverwritten() {
        tickets.save(ticket("t-1"));
        assertThatThrownBy(() -> tickets.save(ticket("t-1"))).isInstanceOf(ConditionalCheckFailedException.class);
    }

    @Test
    void theWriterCanPutNothingOutsideSupport() {
        DynamoDbClient writer = f.clients.forTicketWriter();
        assertThatThrownBy(() -> writer.putItem(PutItemRequest.builder().tableName(f.supportTable)
                .item(Map.of("PK", AttributeValue.fromS("COACH#x"), "SK", AttributeValue.fromS("PROFILE"))).build()))
                .isInstanceOf(DynamoDbException.class).hasMessageContaining("support-ticket-writer");
    }

    @Test
    void theWriterCanPutNoOtherAttributeAndGetNothingBack() {
        DynamoDbClient writer = f.clients.forTicketWriter();
        assertThatThrownBy(() -> writer.putItem(PutItemRequest.builder().tableName(f.supportTable)
                .item(Map.of("PK", AttributeValue.fromS("SUPPORT"), "SK", AttributeValue.fromS("TICKET#x"),
                        "ticketStatus", AttributeValue.fromS("CLOSED"), "outcome", AttributeValue.fromS("TURNED_OFF"))).build()))
                .isInstanceOf(DynamoDbException.class);
        assertThatThrownBy(() -> writer.putItem(PutItemRequest.builder().tableName(f.supportTable)
                .item(Map.of("PK", AttributeValue.fromS("SUPPORT"), "SK", AttributeValue.fromS("TICKET#x")))
                .returnValues(ReturnValue.ALL_OLD).build()))
                .isInstanceOf(DynamoDbException.class);
    }

    @Test
    void theWriterCanReadNothing() {
        tickets.save(ticket("t-1"));
        DynamoDbClient writer = f.clients.forTicketWriter();
        assertThatThrownBy(() -> writer.query(QueryRequest.builder().tableName(f.supportTable)
                .keyConditionExpression("PK = :p").expressionAttributeValues(Map.of(":p", AttributeValue.fromS("SUPPORT")))
                .build())).isInstanceOf(UnsupportedOperationException.class);
        assertThatThrownBy(() -> writer.getItem(GetItemRequest.builder().tableName(f.supportTable)
                .key(Map.of("PK", AttributeValue.fromS("SUPPORT"), "SK", AttributeValue.fromS("TICKET#x"))).build()))
                .isInstanceOf(UnsupportedOperationException.class);
    }
}
