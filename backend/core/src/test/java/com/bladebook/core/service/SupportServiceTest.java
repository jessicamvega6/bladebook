package com.bladebook.core.service;

import com.bladebook.core.data.DynamoDbLocal;
import com.bladebook.core.data.SupportRepository;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.SupportTicket;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BladeBook Support's form: saved, then emailed with its details to the support mailbox (Batch 28b). */
class SupportServiceTest {

    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-07T19:05:00Z"), ZoneOffset.UTC);
    private static final SupportTicket.Form COACH_FORM =
            new SupportTicket.Form("Dana", "Whitfield", "dana@example.com", 24, "Mia Chen", "0142");

    private DynamoDbLocal.Fixture f;
    private SupportRepository repo;
    private final List<Email> sent = new ArrayList<>();

    @BeforeEach
    void setUp() {
        f = DynamoDbLocal.freshTable();
        repo = new SupportRepository(f.clients, f.supportTable);
    }

    private SupportService service(Mailer mailer, String mailbox) {
        return new SupportService(repo, mailer, mailbox, CLOCK, () -> "t-1");
    }

    private int saved() {
        return f.clients.forSetup().query(QueryRequest.builder().tableName(f.supportTable).keyConditionExpression("PK = :p")
                .expressionAttributeValues(Map.of(":p", AttributeValue.fromS("SUPPORT"))).build()).count();
    }

    @Test
    void aCoachsTicketIsSavedAndEmailedWithItsDetails() {
        service(sent::add, "support@example.org").open(SupportTicket.Side.COACH, COACH_FORM);

        assertThat(saved()).isEqualTo(1);
        assertThat(sent).hasSize(1);
        Email email = sent.get(0);
        assertThat(email.template()).isEqualTo("support-ticket");
        assertThat(email.to()).isEqualTo("support@example.org");
        assertThat(email.fromName()).isEqualTo("BladeBook Support");
        assertThat(email.replyTo()).isNull();
        assertThat(email.data()).containsEntry("side", "coach").containsEntry("ticketId", "t-1")
                .containsEntry("sentAt", "Mon, Dec 7, 2026 at 7:05 PM UTC").containsEntry("name", "Dana Whitfield")
                .containsEntry("email", "dana@example.com").containsEntry("memberLabel", "One student")
                .containsEntry("memberName", "Mia Chen").containsEntry("countLabel", "How many students")
                .containsEntry("count", "24").containsEntry("phoneLast4", "0142");
    }

    @Test
    void aFamilysTicketNamesSkaters() {
        service(sent::add, "support@example.org").open(SupportTicket.Side.FAMILY, COACH_FORM);
        assertThat(sent.get(0).data()).containsEntry("side", "family").containsEntry("memberLabel", "One skater")
                .containsEntry("countLabel", "How many skaters");
    }

    @Test
    void withNoMailboxTheTicketIsSavedAndNotEmailed() {
        service(sent::add, " ").open(SupportTicket.Side.COACH, COACH_FORM);
        assertThat(saved()).isEqualTo(1);
        assertThat(sent).isEmpty();
    }

    @Test
    void anEmailThatFailsStillLeavesTheTicketAndTheSameAnswer() {
        SupportTicket ticket = service(Mailer.none("test"), "support@example.org").open(SupportTicket.Side.COACH, COACH_FORM);
        assertThat(ticket.ticketId()).isEqualTo("t-1");
        assertThat(saved()).isEqualTo(1);
    }

    @Test
    void aBadFormSavesAndSendsNothing() {
        SupportTicket.Form bad = new SupportTicket.Form("Dana", "Whitfield", "dana@example.com", 24, "Mia Chen", "12");
        assertThatThrownBy(() -> service(sent::add, "support@example.org").open(SupportTicket.Side.COACH, bad))
                .isInstanceOf(DomainException.class);
        assertThat(saved()).isZero();
        assertThat(sent).isEmpty();
    }
}
