package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class LegalDocumentTest {

    @Test
    void eachDocumentHasItsNameInTheVersionsFile() {
        assertThat(LegalDocument.values()).extracting(LegalDocument::key).containsExactly("terms", "privacy-coach", "privacy-family");
    }
}
