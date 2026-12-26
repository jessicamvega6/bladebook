package com.bladebook.core.domain;

import com.bladebook.core.domain.LegalVersions.Version;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AcceptanceTest {

    private static final Instant NOW = Instant.parse("2027-02-01T18:00:00Z");
    private static final LegalVersions VERSIONS = new LegalVersions(Map.of(
            LegalDocument.TERMS, List.of(new Version("1.0", LocalDate.parse("2027-01-01")), new Version("1.1", LocalDate.parse("2027-03-01"))),
            LegalDocument.PRIVACY_COACH, List.of(new Version("c1", LocalDate.parse("2027-01-01"))),
            LegalDocument.PRIVACY_FAMILY, List.of(new Version("f1", LocalDate.parse("2027-01-01")))));

    private static void refused(Acceptance.Request request, Instant now, String message) {
        assertThatThrownBy(() -> Acceptance.check(request, LegalDocument.PRIVACY_COACH, VERSIONS, now))
                .isInstanceOfSatisfying(DomainException.class, error -> {
                    assertThat(error.reason()).isEqualTo(DomainException.Reason.INVALID);
                    assertThat(error.field()).isEqualTo("acceptance");
                    assertThat(error.getMessage()).isEqualTo(message);
                });
    }

    @Test
    void theVersionsInForceAreAcceptedAtTheServersTime() {
        assertThat(Acceptance.check(new Acceptance.Request("1.0", "c1"), LegalDocument.PRIVACY_COACH, VERSIONS, NOW))
                .isEqualTo(new Acceptance("1.0", "c1", NOW));
        assertThat(Acceptance.check(new Acceptance.Request("1.0", "f1"), LegalDocument.PRIVACY_FAMILY, VERSIONS, NOW))
                .isEqualTo(new Acceptance("1.0", "f1", NOW));
    }

    @Test
    void aMissingVersionMeansTheBoxWasntTicked() {
        refused(null, NOW, Acceptance.NOT_TICKED);
        refused(new Acceptance.Request(null, "c1"), NOW, Acceptance.NOT_TICKED);
        refused(new Acceptance.Request("1.0", " "), NOW, Acceptance.NOT_TICKED);
    }

    @Test
    void anOldVersionOneNotYetInForceOrTheOtherWebsitesPolicyIsRefused() {
        refused(new Acceptance.Request("1.0", "c1"), Instant.parse("2027-03-01T18:00:00Z"), Acceptance.OUT_OF_DATE);
        refused(new Acceptance.Request("1.1", "c1"), NOW, Acceptance.OUT_OF_DATE);
        refused(new Acceptance.Request("1.0", "f1"), NOW, Acceptance.OUT_OF_DATE);
    }
}
