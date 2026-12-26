package com.bladebook.core.domain;

/** The documents a sign-up accepts: one set of terms for everyone, and a privacy policy for each website. */
public enum LegalDocument {
    TERMS("terms"),
    PRIVACY_COACH("privacy-coach"),
    PRIVACY_FAMILY("privacy-family");

    private final String key;

    LegalDocument(String key) {
        this.key = key;
    }

    /** Its name in {@code bladebook/legal-versions.json} and its folder in {@code docs/legal/published/}. */
    public String key() {
        return key;
    }
}
