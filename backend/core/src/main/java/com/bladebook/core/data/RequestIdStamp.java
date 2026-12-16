package com.bladebook.core.data;

import com.bladebook.core.accesslog.RequestIds;
import software.amazon.awssdk.core.SdkRequest;
import software.amazon.awssdk.core.interceptor.Context;
import software.amazon.awssdk.core.interceptor.ExecutionAttributes;
import software.amazon.awssdk.core.interceptor.ExecutionInterceptor;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.BatchWriteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.PutRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;
import software.amazon.awssdk.services.dynamodb.model.WriteRequest;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Writes the current {@link RequestIds correlation ID} as {@code requestId} on every item a DynamoDB client puts or updates,
 * so the stream's new image carries it to the consumers (ADR-010 d8, Batch 32b). Added to every client {@link TenantClients}
 * builds, so no repository has to remember it. Deletes and condition checks write no item and are left alone; so is any
 * write made outside a request.
 */
public final class RequestIdStamp implements ExecutionInterceptor {

    /** The attribute each item carries the ID in. */
    public static final String ATTRIBUTE = "requestId";
    static final String NAME_PLACEHOLDER = "#bbRequestId";
    static final String VALUE_PLACEHOLDER = ":bbRequestId";

    @Override
    public SdkRequest modifyRequest(Context.ModifyRequest context, ExecutionAttributes attributes) {
        return stamp(context.request(), RequestIds.current());
    }

    /** {@code request} with {@code id} written on each item it puts or updates; the request itself if there's nothing to do. */
    public static SdkRequest stamp(SdkRequest request, String id) {
        if (id == null) {
            return request;
        }
        if (request instanceof PutItemRequest p) {
            return p.toBuilder().item(withId(p.item(), id)).build();
        }
        if (request instanceof UpdateItemRequest u) {
            return u.toBuilder()
                    .updateExpression(withSet(u.updateExpression()))
                    .expressionAttributeNames(withName(u.expressionAttributeNames()))
                    .expressionAttributeValues(withValue(u.expressionAttributeValues(), id))
                    .build();
        }
        if (request instanceof TransactWriteItemsRequest t) {
            List<TransactWriteItem> items = new ArrayList<>(t.transactItems().size());
            for (TransactWriteItem i : t.transactItems()) {
                items.add(stamp(i, id));
            }
            return t.toBuilder().transactItems(items).build();
        }
        if (request instanceof BatchWriteItemRequest b) {
            Map<String, List<WriteRequest>> tables = new LinkedHashMap<>();
            b.requestItems().forEach((table, writes) -> {
                List<WriteRequest> out = new ArrayList<>(writes.size());
                for (WriteRequest w : writes) {
                    out.add(w.putRequest() == null ? w : w.toBuilder()
                            .putRequest(PutRequest.builder().item(withId(w.putRequest().item(), id)).build()).build());
                }
                tables.put(table, out);
            });
            return b.toBuilder().requestItems(tables).build();
        }
        return request;
    }

    private static TransactWriteItem stamp(TransactWriteItem i, String id) {
        if (i.put() != null) {
            return i.toBuilder().put(i.put().toBuilder().item(withId(i.put().item(), id)).build()).build();
        }
        if (i.update() != null) {
            Update u = i.update();
            return i.toBuilder().update(u.toBuilder()
                    .updateExpression(withSet(u.updateExpression()))
                    .expressionAttributeNames(withName(u.expressionAttributeNames()))
                    .expressionAttributeValues(withValue(u.expressionAttributeValues(), id))
                    .build()).build();
        }
        return i;
    }

    private static Map<String, AttributeValue> withId(Map<String, AttributeValue> item, String id) {
        Map<String, AttributeValue> out = new HashMap<>(item);
        out.put(ATTRIBUTE, AttributeValue.builder().s(id).build());
        return out;
    }

    private static Map<String, String> withName(Map<String, String> names) {
        Map<String, String> out = new HashMap<>(names);
        out.put(NAME_PLACEHOLDER, ATTRIBUTE);
        return out;
    }

    private static Map<String, AttributeValue> withValue(Map<String, AttributeValue> values, String id) {
        Map<String, AttributeValue> out = new HashMap<>(values);
        out.put(VALUE_PLACEHOLDER, AttributeValue.builder().s(id).build());
        return out;
    }

    /**
     * The update expression with {@code requestId} set first in its {@code SET} clause, or a {@code SET} clause put in front
     * if it has none. A clause keyword stands alone between whitespace, which is how {@code #set} or {@code :reset} are told
     * apart from it.
     */
    static String withSet(String expression) {
        if (expression == null || expression.isBlank()) {
            throw new IllegalArgumentException("every update in BladeBook uses an update expression");
        }
        String assignment = NAME_PLACEHOLDER + " = " + VALUE_PLACEHOLDER;
        int at = setKeyword(expression);
        if (at < 0) {
            return "SET " + assignment + " " + expression;
        }
        return expression.substring(0, at + 3) + " " + assignment + "," + expression.substring(at + 3);
    }

    private static int setKeyword(String expression) {
        String upper = expression.toUpperCase(Locale.ROOT);
        for (int i = upper.indexOf("SET"); i >= 0; i = upper.indexOf("SET", i + 1)) {
            boolean startsWord = i == 0 || Character.isWhitespace(upper.charAt(i - 1));
            boolean endsWord = i + 3 < upper.length() && Character.isWhitespace(upper.charAt(i + 3));
            if (startsWord && endsWord) {
                return i;
            }
        }
        return -1;
    }
}
