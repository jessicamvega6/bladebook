package com.bladebook.core.data.local;

import com.bladebook.core.accesslog.RequestIds;
import com.bladebook.core.data.RequestIdStamp;
import com.bladebook.core.data.SupportRepository;
import software.amazon.awssdk.awscore.exception.AwsErrorDetails;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.DynamoDbException;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemResponse;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;

import java.util.Map;

/**
 * Local mode's stand-in for {@code support-ticket-writer}'s IAM policy (Batch 28b; {@code infra/lib/tenant-roles.ts}), so
 * a write AWS would refuse fails locally and in tests too: a {@code PutItem} in the {@code SUPPORT} partition, of
 * {@link SupportRepository#ATTRIBUTES} only (checked with its {@code requestId} added, as AWS sees it), returning nothing. Every other call, reads included, isn't overridden, so
 * the SDK's default refuses it.
 */
public final class LocalTicketWriterPolicy implements DynamoDbClient {

    private final DynamoDbClient db;

    public LocalTicketWriterPolicy(DynamoDbClient db) {
        this.db = db;
    }

    @Override
    public PutItemResponse putItem(PutItemRequest request) {
        // AWS checks the item as it arrives, requestId added (Batch 32b), so this checks the same.
        PutItemRequest stamped = (PutItemRequest) RequestIdStamp.stamp(request, RequestIds.current());
        Map<String, AttributeValue> item = stamped.item();
        AttributeValue pk = item.get("PK");
        if (pk == null || !SupportRepository.PARTITION.equals(pk.s())) {
            throw denied("PutItem outside " + SupportRepository.PARTITION);
        }
        if (!SupportRepository.ATTRIBUTES.containsAll(item.keySet())) {
            throw denied("PutItem of an attribute a ticket doesn't have");
        }
        if (stamped.returnValues() != null && stamped.returnValues() != ReturnValue.NONE) {
            throw denied("PutItem returning the old item");
        }
        return db.putItem(stamped);
    }

    private static DynamoDbException denied(String what) {
        String message = "Local mode refused what support-ticket-writer would refuse on AWS: " + what;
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
