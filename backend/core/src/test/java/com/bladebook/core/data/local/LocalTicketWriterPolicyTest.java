package com.bladebook.core.data.local;

import com.bladebook.core.accesslog.RequestIds;
import com.bladebook.core.data.SupportRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.DynamoDbException;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemResponse;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Local mode's stand-in for {@code support-ticket-writer}'s IAM policy (Batch 28b): a new ticket only. */
class LocalTicketWriterPolicyTest {

    /** Records each put it's handed. */
    private static final class Recorder implements DynamoDbClient {
        final List<PutItemRequest> puts = new ArrayList<>();

        @Override
        public PutItemResponse putItem(PutItemRequest request) {
            puts.add(request);
            return PutItemResponse.builder().build();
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
    private final LocalTicketWriterPolicy writer = new LocalTicketWriterPolicy(db);

    private static AttributeValue text(String value) {
        return AttributeValue.builder().s(value).build();
    }

    private static PutItemRequest ticket(Map<String, AttributeValue> item) {
        return PutItemRequest.builder().tableName("t").item(item).build();
    }

    private static final Map<String, AttributeValue> TICKET = Map.of("PK", text(SupportRepository.PARTITION), "SK", text("TICKET#1"));

    private static void assertDenied(Runnable call, String what) {
        assertThatThrownBy(call::run).isInstanceOf(DynamoDbException.class)
                .hasMessageContaining("support-ticket-writer").hasMessageContaining(what)
                .satisfies(error -> assertThat(((DynamoDbException) error).awsErrorDetails().errorCode()).isEqualTo("AccessDeniedException"));
    }

    @AfterEach
    void end() {
        RequestIds.end();
    }

    /** Batch 32b: AWS checks the ticket with its requestId already added, so the stand-in does too. */
    @Test
    void duringARequestTheTicketIsCheckedWithItsRequestId() {
        RequestIds.begin("req-1");
        writer.putItem(ticket(TICKET));
        assertThat(db.puts).hasSize(1);
        assertThat(db.puts.get(0).item()).containsEntry("requestId", text("req-1"));
    }

    @Test
    void aTicketInTheSupportPartitionIsWritten() {
        writer.putItem(ticket(TICKET));
        assertThat(db.puts).hasSize(1);
    }

    @Test
    void aPutOutsideTheSupportPartitionIsRefused() {
        assertDenied(() -> writer.putItem(ticket(Map.of("PK", text("COACH#c1"), "SK", text("PROFILE")))), "outside SUPPORT");
        assertDenied(() -> writer.putItem(ticket(Map.of("SK", text("TICKET#1")))), "outside SUPPORT");
        assertThat(db.puts).isEmpty();
    }

    @Test
    void anAttributeATicketDoesntHaveIsRefused() {
        assertDenied(() -> writer.putItem(ticket(Map.of("PK", text(SupportRepository.PARTITION), "SK", text("TICKET#1"),
                "notATicketField", text("x")))), "attribute a ticket doesn't have");
        assertThat(db.puts).isEmpty();
    }

    @Test
    void aPutAskingForTheOldItemIsRefusedButNoneIsAllowed() {
        assertDenied(() -> writer.putItem(ticket(TICKET).toBuilder().returnValues(ReturnValue.ALL_OLD).build()), "old item");
        writer.putItem(ticket(TICKET).toBuilder().returnValues(ReturnValue.NONE).build());
        assertThat(db.puts).hasSize(1);
    }

    @Test
    void anythingButAPutIsRefused() {
        assertThatThrownBy(() -> writer.getItem(GetItemRequest.builder().tableName("t").key(TICKET).build()))
                .isInstanceOf(UnsupportedOperationException.class);
    }
}
