package com.bladebook.core.data;

import com.bladebook.core.domain.SupportTicket;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Saves a BladeBook Support ticket (Batch 28b; {@code FeatureDecriptions/Support.md}): {@code SUPPORT /
 * TICKET#<createdAt>#<ticketId>}, one partition, so the open or closed ones are one Query for the owner. Tickets are in
 * a table of their own, apart from the main table and its backups (owner, 2026-12-07; Batch 28c). It goes through
 * {@code support-ticket-writer}, which may only put a new item in {@code SUPPORT} of that table holding these attributes,
 * and never read, change or delete one. Nothing in the app reads a ticket: the owner does, as {@code support-admin}.
 */
public final class SupportRepository {

    public static final String PARTITION = "SUPPORT";

    /**
     * Every attribute a ticket is written with, from {@code bladebook/support-ticket-attributes.json}: the writer role's
     * policy is built from the same file and allows these and no others.
     */
    public static final List<String> ATTRIBUTES = load();

    private final TenantClients clients;
    private final String table;

    /** {@code table} is the support table ({@code bladebook.support.table}), not the main one. */
    public SupportRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** Puts the ticket, as a new item only: an existing key is never overwritten. */
    public void save(SupportTicket ticket) {
        Map<String, AttributeValue> item = new LinkedHashMap<>();
        item.put("PK", dynamoString(PARTITION));
        item.put("SK", dynamoString("TICKET#" + ticket.createdAt() + "#" + ticket.ticketId()));
        item.put("ticketId", dynamoString(ticket.ticketId()));
        item.put("createdAt", dynamoString(ticket.createdAt().toString()));
        item.put("side", dynamoString(ticket.side().name()));
        item.put("firstName", dynamoString(ticket.firstName()));
        item.put("lastName", dynamoString(ticket.lastName()));
        item.put("loginEmail", dynamoString(ticket.loginEmail()));
        item.put("memberName", dynamoString(ticket.memberName()));
        item.put("memberCount", AttributeValue.fromN(Integer.toString(ticket.memberCount())));
        item.put("phoneLast4", dynamoString(ticket.phoneLast4()));
        item.put("ticketStatus", dynamoString("OPEN"));
        clients.forTicketWriter().putItem(PutItemRequest.builder()
                .tableName(table)
                .item(item)
                .conditionExpression("attribute_not_exists(PK)")
                .returnValues(ReturnValue.NONE)
                .build());
    }

    private static List<String> load() {
        try (InputStream in = SupportRepository.class.getResourceAsStream("/bladebook/support-ticket-attributes.json")) {
            if (in == null) {
                throw new IllegalStateException("bladebook/support-ticket-attributes.json is missing");
            }
            List<String> out = new ArrayList<>();
            JsonMapper.builder().build().readTree(in).get("attributes").forEach(attribute -> out.add(attribute.asString()));
            return List.copyOf(out);
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }

    private static AttributeValue dynamoString(String value) {
        return AttributeValue.fromS(value);
    }
}
