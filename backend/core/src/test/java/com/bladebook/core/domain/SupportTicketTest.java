package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BladeBook Support's form, checked for shape only (Batch 28b). */
class SupportTicketTest {

    private static final Instant NOW = Instant.parse("2026-12-07T19:05:00Z");

    private static SupportTicket.Form form(Integer count, String phone) {
        return new SupportTicket.Form(" Dana ", "Whitfield", "dana@example.com ", count, "Mia Chen", phone);
    }

    private static SupportTicket open(SupportTicket.Side side, SupportTicket.Form form) {
        return SupportTicket.open(side, form, "t-1", NOW);
    }

    @Test
    void aGoodFormIsTrimmedAndKept() {
        SupportTicket ticket = open(SupportTicket.Side.COACH, form(24, " 0142 "));
        assertThat(ticket.firstName()).isEqualTo("Dana");
        assertThat(ticket.loginEmail()).isEqualTo("dana@example.com");
        assertThat(ticket.memberCount()).isEqualTo(24);
        assertThat(ticket.phoneLast4()).isEqualTo("0142");
        assertThat(ticket.createdAt()).isEqualTo(NOW);
    }

    @Test
    void theCountIsOneOrMoreAndNamedForTheSide() {
        assertThatThrownBy(() -> open(SupportTicket.Side.COACH, form(0, "0142")))
                .hasMessage("Enter how many students you have.");
        assertThatThrownBy(() -> open(SupportTicket.Side.FAMILY, form(null, "0142")))
                .hasMessage("Enter how many skaters you have.");
        assertThatThrownBy(() -> open(SupportTicket.Side.FAMILY, form(SupportTicket.MAX_COUNT + 1, "0142")))
                .isInstanceOf(DomainException.class);
        assertThat(open(SupportTicket.Side.FAMILY, form(SupportTicket.MAX_COUNT, "0142")).memberCount())
                .isEqualTo(SupportTicket.MAX_COUNT);
    }

    @Test
    void thePhoneIsExactlyFourDigits() {
        for (String bad : new String[] {null, "", "142", "01420", "01a2", "555-0142"}) {
            assertThatThrownBy(() -> open(SupportTicket.Side.COACH, form(3, bad)))
                    .isInstanceOf(DomainException.class)
                    .satisfies(error -> assertThat(((DomainException) error).field()).isEqualTo("phoneLast4"));
        }
    }

    @Test
    void everyNameAndTheEmailAreNeeded() {
        assertThatThrownBy(() -> open(SupportTicket.Side.COACH,
                new SupportTicket.Form("", "Whitfield", "dana@example.com", 3, "Mia", "0142")))
                .satisfies(error -> assertThat(((DomainException) error).field()).isEqualTo("firstName"));
        assertThatThrownBy(() -> open(SupportTicket.Side.COACH,
                new SupportTicket.Form("Dana", "Whitfield", "not-an-email", 3, "Mia", "0142")))
                .satisfies(error -> assertThat(((DomainException) error).field()).isEqualTo("email"));
        assertThatThrownBy(() -> open(SupportTicket.Side.COACH,
                new SupportTicket.Form("Dana", "Whitfield", "dana@example.com", 3, " ", "0142")))
                .satisfies(error -> assertThat(((DomainException) error).field()).isEqualTo("memberName"));
    }
}
