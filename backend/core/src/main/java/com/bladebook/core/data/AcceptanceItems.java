package com.bladebook.core.data;

import com.bladebook.core.domain.Acceptance;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.Put;

import java.util.Map;

/**
 * {@code COACH#<sub> / ACCEPTANCE} and {@code CLIENT#<sub> / ACCEPTANCE}: what that side of the account agreed to at
 * sign-up. An item of its own, not fields on {@code PROFILE}: a profile save can't change it, and it can be kept after
 * the profile goes. Written once, in the sign-up's own transaction, and never overwritten.
 */
final class AcceptanceItems {

    static final String ACCEPTANCE = "ACCEPTANCE";

    private AcceptanceItems() {
    }

    static Put put(String table, String partitionKey, Acceptance acceptance) {
        return Put.builder().tableName(table).item(Map.of(
                "PK", AttributeValue.fromS(partitionKey),
                "SK", AttributeValue.fromS(ACCEPTANCE),
                "termsVersion", AttributeValue.fromS(acceptance.termsVersion()),
                "privacyVersion", AttributeValue.fromS(acceptance.privacyVersion()),
                "acceptedAt", AttributeValue.fromS(acceptance.acceptedAt().toString())))
                .conditionExpression("attribute_not_exists(PK)").build();
    }
}
