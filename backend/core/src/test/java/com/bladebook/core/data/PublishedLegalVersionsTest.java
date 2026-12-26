package com.bladebook.core.data;

import com.bladebook.core.domain.LegalDocument;
import com.bladebook.core.domain.LegalVersions;
import com.bladebook.core.domain.LegalVersions.Version;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

class PublishedLegalVersionsTest {

    private static final Path TEXTS = Path.of("../../docs/legal/published");

    /** The file and the texts are kept by hand, so each version must have its text, saying the same version and date. */
    @Test
    void everyVersionHasItsTextAndEveryTextItsVersion() throws IOException {
        LegalVersions versions = PublishedLegalVersions.load();
        for (LegalDocument document : LegalDocument.values()) {
            List<Version> published = versions.of(document);
            for (Version version : published) {
                String text = Files.readString(TEXTS.resolve(document.key()).resolve(version.version() + ".md"));
                String date = version.effectiveDate().format(DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.US));
                assertThat(text).contains("**Version:** " + version.version() + "\n").contains("**Effective date:** " + date + "\\\n")
                        .doesNotContain("Before publishing");
            }
            try (Stream<Path> files = Files.list(TEXTS.resolve(document.key()))) {
                assertThat(files.map(file -> file.getFileName().toString()))
                        .containsExactlyInAnyOrderElementsOf(published.stream().map(version -> version.version() + ".md").toList());
            }
        }
    }
}
