package com.bladebook.core.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * Every published version of each {@link LegalDocument}, and which one is in force on a day. A version takes effect at
 * the start of its effective date in Central time, the same day for everyone, wherever they are.
 */
public final class LegalVersions {

    /** The zone effective dates are in. The websites use the same one (web/src/shared/legal/versions.ts). */
    public static final ZoneId ZONE = ZoneId.of("America/Chicago");

    /** One published version of a document. */
    public record Version(String version, LocalDate effectiveDate) {
    }

    private final Map<LegalDocument, List<Version>> published = new EnumMap<>(LegalDocument.class);

    /** @throws IllegalArgumentException if a document has no version, or two with one name or one date */
    public LegalVersions(Map<LegalDocument, List<Version>> published) {
        for (LegalDocument document : LegalDocument.values()) {
            List<Version> versions = published.getOrDefault(document, List.of());
            if (versions.isEmpty()) {
                throw new IllegalArgumentException(document.key() + " has no published version");
            }
            if (versions.stream().map(Version::version).distinct().count() != versions.size()
                    || versions.stream().map(Version::effectiveDate).distinct().count() != versions.size()) {
                throw new IllegalArgumentException(document.key() + " has two versions with one name or one effective date");
            }
            this.published.put(document, versions.stream().sorted(Comparator.comparing(Version::effectiveDate)).toList());
        }
    }

    /** Oldest first. */
    public List<Version> of(LegalDocument document) {
        return published.get(document);
    }

    /** The version in force at {@code now}: the latest whose effective date has come. */
    public Version inForce(LegalDocument document, Instant now) {
        LocalDate today = now.atZone(ZONE).toLocalDate();
        return of(document).stream().filter(version -> !version.effectiveDate().isAfter(today))
                .reduce((earlier, later) -> later)
                .orElseThrow(() -> new IllegalStateException("No version of " + document.key() + " is in force on " + today));
    }
}
