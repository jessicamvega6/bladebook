package com.bladebook.api.client.controller;

import com.bladebook.core.data.PublishedLegalVersions;
import com.bladebook.core.domain.LegalDocument;

import java.time.Instant;

/** The ticked box, with the versions in force today, as the family website's JSON sends it. */
final class SignupAcceptance {

    private SignupAcceptance() {
    }

    static String json() {
        return "{\"termsVersion\":\"" + inForce(LegalDocument.TERMS) + "\",\"privacyVersion\":\"" + inForce(LegalDocument.PRIVACY_FAMILY) + "\"}";
    }

    private static String inForce(LegalDocument document) {
        return PublishedLegalVersions.load().inForce(document, Instant.now()).version();
    }
}
