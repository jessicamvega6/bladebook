package com.bladebook.core.service;

import com.bladebook.core.data.SupportRepository;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.SupportTicket;
import java.time.Clock;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.function.Supplier;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * BladeBook Support's form (Batch 28b; {@code FeatureDecriptions/Support.md}): saves the ticket, then emails it, with its
 * full details, to the support mailbox (owner, 2026-12-07) as the SES template {@code support-ticket}.
 *
 * <p>The answer is the same whether or not the email has an account: nothing here looks one up, so the form can't be used
 * to learn which emails are registered. A ticket is saved even if its email isn't sent; the failure is logged and the
 * person still gets the same answer, so they don't send it again.
 */
public final class SupportService {

    /** The template's name in {@code design/harbor/email/templates.mjs}. */
    public static final String TEMPLATE = "support-ticket";

    private static final Logger LOG = Logger.getLogger(SupportService.class.getName());
    private static final DateTimeFormatter SENT =
            DateTimeFormatter.ofPattern("EEE, MMM d, uuuu 'at' h:mm a 'UTC'", Locale.US).withZone(ZoneOffset.UTC);

    private final SupportRepository tickets;
    private final Mailer mailer;
    /** The support mailbox: a deploy-time setting, never in the repository. Blank: tickets are saved but not emailed. */
    private final String mailbox;
    private final Clock clock;
    private final Supplier<String> ids;

    public SupportService(SupportRepository tickets, Mailer mailer, String mailbox, Clock clock, Supplier<String> ids) {
        this.tickets = Objects.requireNonNull(tickets, "tickets");
        this.mailer = Objects.requireNonNull(mailer, "mailer");
        this.mailbox = mailbox == null ? "" : mailbox.trim();
        this.clock = Objects.requireNonNull(clock, "clock");
        this.ids = Objects.requireNonNull(ids, "ids");
    }

    /** Checks the form, saves the ticket and emails it. Throws a {@code DomainException} for a field that isn't right. */
    public SupportTicket open(SupportTicket.Side side, SupportTicket.Form form) {
        SupportTicket t = SupportTicket.open(side, form, ids.get(), clock.instant());
        tickets.save(t);
        if (mailbox.isEmpty()) {
            LOG.warning(() -> "Support ticket " + t.ticketId() + " saved; no support mailbox is set, so it wasn't emailed");
            return t;
        }
        try {
            mailer.send(email(t, mailbox));
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, e, () -> "Support ticket " + t.ticketId() + " saved, but its email wasn't sent");
        }
        return t;
    }

    static Email email(SupportTicket t, String mailbox) {
        boolean coach = t.side() == SupportTicket.Side.COACH;
        return new Email(TEMPLATE, mailbox, "BladeBook Support", null, Map.of(
                "side", coach ? "coach" : "family",
                "ticketId", t.ticketId(),
                "sentAt", SENT.format(t.createdAt()),
                "name", t.firstName() + " " + t.lastName(),
                "email", t.loginEmail(),
                "memberLabel", coach ? "One student" : "One skater",
                "memberName", t.memberName(),
                "countLabel", coach ? "How many students" : "How many skaters",
                "count", Integer.toString(t.memberCount()),
                "phoneLast4", t.phoneLast4()));
    }
}
