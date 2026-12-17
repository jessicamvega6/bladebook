package com.bladebook.core.domain;

import com.bladebook.core.domain.BusinessEmails.Link;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The coach's business-email list: what can be added, resent, removed, chosen and confirmed (ADR-016, 2026-11-12). */
class BusinessEmailsTest {

    private static final String LOGIN = "dana@gmail.com";
    private static final Instant NOW = Instant.parse("2026-11-16T14:00:00Z");
    private static final String HASH = LinkToken.hash("token-one");

    private static BusinessEmails newCoach() {
        return new BusinessEmails(LOGIN, null, List.of(), Map.of());
    }

    private static BusinessEmails confirmedLogin() {
        return new BusinessEmails(LOGIN, LOGIN, List.of(), Map.of());
    }

    private static Link link(String hash, Instant sentAt) {
        return Link.sentAt(hash, sentAt);
    }

    // ---- links ----

    @Test
    void aLinkLastsThreeDaysFromWhenItWasSent() {
        Link link = link(HASH, NOW);
        assertThat(link.expiresAt()).isEqualTo(NOW.plus(Duration.ofDays(3)));
        assertThat(link.sentAt()).isEqualTo(NOW);
        assertThat(link.expired(NOW.plus(Duration.ofDays(3)).minusSeconds(1))).isFalse();
        assertThat(link.expired(NOW.plus(Duration.ofDays(3)))).isTrue();
    }

    @Test
    void aLinkFromBeforeBatch14HasNoTokenAndIsAlwaysExpired() {
        Link legacy = Link.none();
        assertThat(legacy.tokenHash()).isNull();
        assertThat(legacy.expired(Instant.EPOCH)).isTrue();
        assertThat(legacy.matches(LinkToken.hash("anything"))).isFalse();
    }

    // ---- add ----

    @Test
    void aNewAddressWaitsForItsLink() {
        BusinessEmails next = confirmedLogin().add("lessons@dana.com", link(HASH, NOW));
        assertThat(next.pending()).containsOnlyKeys("lessons@dana.com");
        assertThat(next.current()).isEqualTo(LOGIN); // families keep the current address until it's confirmed
        assertThat(next.confirmed()).isEmpty();
    }

    @Test
    void anAddressAlreadyOnTheListIsRefusedWhateverItsCase() {
        BusinessEmails emails = confirmedLogin().add("lessons@dana.com", link(HASH, NOW));
        for (String again : List.of("Lessons@Dana.com", "DANA@gmail.com")) {
            assertThatThrownBy(() -> emails.add(again, link(HASH, NOW)))
                    .isInstanceOf(DomainException.class)
                    .hasMessage("That address is already on your list.")
                    .extracting("field").isEqualTo("address");
        }
        BusinessEmails withConfirmed = new BusinessEmails(LOGIN, "club@dana.com", List.of("club@dana.com"), Map.of());
        assertThatThrownBy(() -> withConfirmed.add("CLUB@dana.com", link(HASH, NOW))).isInstanceOf(DomainException.class);
    }

    @Test
    void theListHoldsTenAddressesBesidesTheLoginEmail() {
        BusinessEmails emails = confirmedLogin();
        for (int index = 0; index < BusinessEmails.MAX_ADDRESSES; index++) {
            emails = emails.add("a" + index + "@dana.com", link(HASH, NOW));
        }
        BusinessEmails full = emails;
        assertThatThrownBy(() -> full.add("one-more@dana.com", link(HASH, NOW)))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("up to 10");
    }

    // ---- resend ----

    @Test
    void resendReplacesTheLinkSoTheOldOneStopsWorking() {
        BusinessEmails emails = confirmedLogin().add("lessons@dana.com", link(HASH, NOW));
        String newHash = LinkToken.hash("token-two");
        BusinessEmails next = emails.resend("LESSONS@dana.com", link(newHash, NOW.plusSeconds(120)), NOW.plusSeconds(120));

        assertThat(next.pending().get("lessons@dana.com").tokenHash()).isEqualTo(newHash);
        assertThat(next.find(HASH, NOW.plusSeconds(120))).isEmpty();
        assertThat(next.find(newHash, NOW.plusSeconds(120))).contains("lessons@dana.com");
    }

    @Test
    void resendWithinAMinuteIsRefused() {
        BusinessEmails emails = confirmedLogin().add("lessons@dana.com", link(HASH, NOW));
        assertThatThrownBy(() -> emails.resend("lessons@dana.com", link(HASH, NOW.plusSeconds(59)), NOW.plusSeconds(59)))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("a moment ago");
        assertThat(emails.resend("lessons@dana.com", link(HASH, NOW.plusSeconds(60)), NOW.plusSeconds(60)).pending()).hasSize(1);
    }

    @Test
    void onlyAnAddressWaitingForItsLinkCanBeResent() {
        assertThatThrownBy(() -> confirmedLogin().resend(LOGIN, link(HASH, NOW), NOW))
                .isInstanceOf(DomainException.class)
                .extracting("reason").isEqualTo(DomainException.Reason.CONFLICT);
    }

    // ---- confirm ----

    @Test
    void aNewCoachsConfirmedAddressBecomesTheBusinessEmail() {
        BusinessEmails emails = newCoach().add("lessons@dana.com", link(HASH, NOW));
        BusinessEmails next = emails.confirm(HASH, NOW.plus(Duration.ofDays(2)));

        assertThat(next.current()).isEqualTo("lessons@dana.com");
        assertThat(next.pending()).isEmpty();
        assertThat(next.confirmed()).containsExactly("lessons@dana.com");
    }

    @Test
    void onTheProfileTheConfirmedAddressTakesOverAndTheOldOneStaysOnTheList() {
        BusinessEmails emails = new BusinessEmails(LOGIN, "old@dana.com", List.of("old@dana.com"), Map.of())
                .add("new@dana.com", link(HASH, NOW));
        BusinessEmails next = emails.confirm(HASH, NOW.plusSeconds(10));

        assertThat(next.current()).isEqualTo("new@dana.com");
        assertThat(next.confirmed()).containsExactly("old@dana.com", "new@dana.com");
    }

    @Test
    void anExpiredUsedOrUnknownLinkIsRefused() {
        BusinessEmails emails = newCoach().add("lessons@dana.com", link(HASH, NOW));
        assertThatThrownBy(() -> emails.confirm(HASH, NOW.plus(Duration.ofDays(3))))
                .isInstanceOf(DomainException.class)
                .hasMessage(BusinessEmails.LINK_DOESNT_WORK);
        assertThatThrownBy(() -> emails.confirm(LinkToken.hash("someone else's"), NOW))
                .isInstanceOf(DomainException.class)
                .hasMessage(BusinessEmails.LINK_DOESNT_WORK);
        BusinessEmails used = emails.confirm(HASH, NOW);
        assertThatThrownBy(() -> used.confirm(HASH, NOW)).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
    }

    @Test
    void findLooksALinkUpWithoutUsingIt() {
        BusinessEmails emails = newCoach().add("lessons@dana.com", link(HASH, NOW));
        assertThat(emails.find(HASH, NOW)).contains("lessons@dana.com");
        assertThat(emails.find(HASH, NOW)).contains("lessons@dana.com");
        assertThat(emails.find(HASH, NOW.plus(Duration.ofDays(4)))).isEmpty();
        assertThat(emails.find(null, NOW)).isEmpty();
    }

    // ---- choose ----

    @Test
    void anyConfirmedAddressOrTheLoginEmailCanBeChosen() {
        BusinessEmails emails = new BusinessEmails(LOGIN, "club@dana.com", List.of("club@dana.com"), Map.of());
        assertThat(emails.choose("DANA@gmail.com").current()).isEqualTo(LOGIN);
        assertThat(emails.choose(LOGIN).choose("club@dana.com").current()).isEqualTo("club@dana.com");
    }

    @Test
    void anAddressWaitingForItsLinkCantBeChosen() {
        BusinessEmails emails = confirmedLogin().add("lessons@dana.com", link(HASH, NOW));
        assertThatThrownBy(() -> emails.choose("lessons@dana.com"))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("confirm")
                .extracting("field").isEqualTo("address");
        assertThatThrownBy(() -> emails.choose("stranger@x.com")).isInstanceOf(DomainException.class);
    }

    // ---- remove ----

    @Test
    void aWaitingOrSpareConfirmedAddressCanBeRemoved() {
        BusinessEmails emails = new BusinessEmails(LOGIN, LOGIN, List.of("spare@dana.com"), Map.of())
                .add("lessons@dana.com", link(HASH, NOW));
        BusinessEmails next = emails.remove("Lessons@dana.com").remove("spare@dana.com");
        assertThat(next.pending()).isEmpty();
        assertThat(next.confirmed()).isEmpty();
        assertThat(next.find(HASH, NOW)).isEmpty(); // removing the address kills its link
    }

    @Test
    void theCurrentAddressAndTheLoginEmailStay() {
        BusinessEmails emails = new BusinessEmails(LOGIN, "club@dana.com", List.of("club@dana.com"), Map.of());
        assertThatThrownBy(() -> emails.remove("club@dana.com")).isInstanceOf(DomainException.class)
                .hasMessageContaining("Choose another");
        assertThatThrownBy(() -> emails.remove(LOGIN)).isInstanceOf(DomainException.class).hasMessageContaining("login email");
        assertThatThrownBy(() -> emails.remove("never@x.com")).isInstanceOf(DomainException.class);
    }

    // ---- order ----

    @Test
    void theNewestWaitingAddressIsTheOneMostRecentlySent() {
        Map<String, Link> pending = new LinkedHashMap<>();
        pending.put("b@dana.com", link(HASH, NOW.plusSeconds(60)));
        pending.put("a@dana.com", link(HASH, NOW));
        BusinessEmails emails = new BusinessEmails(LOGIN, null, List.of(), pending);
        assertThat(emails.newestPending()).contains("b@dana.com");
        assertThat(newCoach().newestPending()).isEmpty();
    }
}
