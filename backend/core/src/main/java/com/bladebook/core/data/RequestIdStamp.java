package com.bladebook.core.data;

import com.bladebook.core.accesslog.RequestIds;
import software.amazon.awssdk.core.SdkRequest;
import software.amazon.awssdk.core.interceptor.Context;
import software.amazon.awssdk.core.interceptor.ExecutionAttributes;
import software.amazon.awssdk.core.interceptor.ExecutionInterceptor;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.BatchWriteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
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
        if (request instanceof PutItemRequest put) {
            return put.toBuilder().item(withId(put.item(), id)).build();
        }
        if (request instanceof UpdateItemRequest update) {
            return update.toBuilder()
                    .updateExpression(withSet(update.updateExpression()))
                    .expressionAttributeNames(withName(update.expressionAttributeNames()))
                    .expressionAttributeValues(withValue(update.expressionAttributeValues(), id))
                    .build();
        }
        if (request instanceof TransactWriteItemsRequest transaction) {
            List<TransactWriteItem> items = new ArrayList<>(transaction.transactItems().size());
            for (TransactWriteItem transactItem : transaction.transactItems()) {
                items.add(stamp(transactItem, id));
            }
            return transaction.toBuilder().transactItems(items).build();
        }
        if (request instanceof BatchWriteItemRequest batch) {
            Map<String, List<WriteRequest>> tables = new LinkedHashMap<>();
            batch.requestItems().forEach((table, writes) -> {
                List<WriteRequest> out = new ArrayList<>(writes.size());
                for (WriteRequest write : writes) {
                    out.add(write.putRequest() == null ? write : write.toBuilder()
                            .putRequest(PutRequest.builder().item(withId(write.putRequest().item(), id)).build()).build());
                }
                tables.put(table, out);
            });
            return batch.toBuilder().requestItems(tables).build();
        }
        return request;
    }

    private static TransactWriteItem stamp(TransactWriteItem transactItem, String id) {
        if (transactItem.put() != null) {
            Put put = transactItem.put();
            return transactItem.toBuilder().put(put.toBuilder().item(withId(put.item(), id)).build()).build();
        }
        if (transactItem.update() != null) {
            Update update = transactItem.update();
            return transactItem.toBuilder().update(update.toBuilder()
                    .updateExpression(withSet(update.updateExpression()))
                    .expressionAttributeNames(withName(update.expressionAttributeNames()))
                    .expressionAttributeValues(withValue(update.expressionAttributeValues(), id))
                    .build()).build();
        }
        return transactItem;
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
        for (int index = upper.indexOf("SET"); index >= 0; index = upper.indexOf("SET", index + 1)) {
            boolean startsWord = index == 0 || Character.isWhitespace(upper.charAt(index - 1));
            boolean endsWord = index + 3 < upper.length() && Character.isWhitespace(upper.charAt(index + 3));
            if (startsWord && endsWord) {
                return index;
            }
        }
        return -1;
    }
}
