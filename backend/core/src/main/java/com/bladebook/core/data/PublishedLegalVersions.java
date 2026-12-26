package com.bladebook.core.data;

import com.bladebook.core.domain.LegalDocument;
import com.bladebook.core.domain.LegalVersions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/** Reads {@code bladebook/legal-versions.json}, the one list of published versions, which the websites read too. */
public final class PublishedLegalVersions {

    private static final String FILE = "/bladebook/legal-versions.json";

    private PublishedLegalVersions() {
    }

    public static LegalVersions load() {
        try (InputStream in = PublishedLegalVersions.class.getResourceAsStream(FILE)) {
            if (in == null) {
                throw new IllegalStateException(FILE + " is missing");
            }
            JsonNode file = JsonMapper.builder().build().readTree(in);
            Map<LegalDocument, List<LegalVersions.Version>> published = new EnumMap<>(LegalDocument.class);
            for (LegalDocument document : LegalDocument.values()) {
                List<LegalVersions.Version> versions = new ArrayList<>();
                file.path(document.key()).forEach(entry -> versions.add(new LegalVersions.Version(
                        entry.get("version").asString(), LocalDate.parse(entry.get("effectiveDate").asString()))));
                published.put(document, versions);
            }
            return new LegalVersions(published);
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }
}
