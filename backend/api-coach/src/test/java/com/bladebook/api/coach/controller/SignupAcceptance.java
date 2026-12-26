package com.bladebook.api.coach.controller;

import com.bladebook.core.data.PublishedLegalVersions;
import com.bladebook.core.domain.Acceptance;
import com.bladebook.core.domain.LegalDocument;

import java.time.Instant;

/** The ticked box, with the versions in force today, as each website sends it. */
final class SignupAcceptance {

    private SignupAcceptance() {
    }

    /** The coach website's, as its JSON body. */
    static String json() {
        return "{\"termsVersion\":\"" + inForce(LegalDocument.TERMS) + "\",\"privacyVersion\":\"" + inForce(LegalDocument.PRIVACY_COACH) + "\"}";
    }

    /** The family website's, for tests that register a family through core. */
    static Acceptance.Request family() {
        return new Acceptance.Request(inForce(LegalDocument.TERMS), inForce(LegalDocument.PRIVACY_FAMILY));
    }

    private static String inForce(LegalDocument document) {
        return PublishedLegalVersions.load().inForce(document, Instant.now()).version();
    }
}
