package com.bladebook.core.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Terms and policies in force since before any test's clock, and a sign-up that agreed to them. */
public final class AcceptanceFixtures {

    private static final List<LegalVersions.Version> FIRST = List.of(new LegalVersions.Version("1.0", LocalDate.parse("2026-01-01")));

    public static final LegalVersions VERSIONS = new LegalVersions(Map.of(
            LegalDocument.TERMS, FIRST, LegalDocument.PRIVACY_COACH, FIRST, LegalDocument.PRIVACY_FAMILY, FIRST));

    /** What the browser sends once the box is ticked. */
    public static final Acceptance.Request TICKED = new Acceptance.Request("1.0", "1.0");

    /** What is saved. */
    public static final Acceptance AGREED = new Acceptance("1.0", "1.0", Instant.parse("2026-11-09T15:00:00Z"));

    private AcceptanceFixtures() {
    }
}
