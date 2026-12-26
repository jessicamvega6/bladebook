package com.bladebook.core.domain;

import com.bladebook.core.domain.LegalVersions.Version;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class LegalVersionsTest {

    private static final Version FIRST = new Version("1.0", LocalDate.parse("2027-01-10"));
    private static final Version SECOND = new Version("1.1", LocalDate.parse("2027-03-01"));

    private static LegalVersions terms(Version... versions) {
        return new LegalVersions(Map.of(LegalDocument.TERMS, List.of(versions),
                LegalDocument.PRIVACY_COACH, List.of(FIRST), LegalDocument.PRIVACY_FAMILY, List.of(FIRST)));
    }

    @Test
    void aVersionTakesEffectAtMidnightCentralOnItsDate() {
        LegalVersions versions = terms(SECOND, FIRST); // any order in the file

        assertThat(versions.inForce(LegalDocument.TERMS, Instant.parse("2027-03-01T05:59:59Z"))).isEqualTo(FIRST);
        assertThat(versions.inForce(LegalDocument.TERMS, Instant.parse("2027-03-01T06:00:00Z"))).isEqualTo(SECOND);
        assertThat(versions.of(LegalDocument.TERMS)).containsExactly(FIRST, SECOND);
    }

    @Test
    void beforeTheFirstVersionNothingIsInForce() {
        LegalVersions versions = terms(FIRST);
        assertThatThrownBy(() -> versions.inForce(LegalDocument.TERMS, Instant.parse("2027-01-10T05:59:59Z")))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void aDocumentWithNoVersionOrTwoAlikeIsRefused() {
        assertThatThrownBy(() -> new LegalVersions(Map.of())).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> terms(FIRST, new Version("1.0", LocalDate.parse("2027-05-01")))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> terms(FIRST, new Version("1.1", FIRST.effectiveDate()))).isInstanceOf(IllegalArgumentException.class);
    }
}
