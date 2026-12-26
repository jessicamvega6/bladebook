package com.bladebook.core.domain;

import java.time.Instant;

/**
 * What an account agreed to at sign-up: which version of the Terms and Conditions, which version of its website's privacy
 * policy, and when, by the server's clock. The coach and family sides of one login each have their own.
 */
public record Acceptance(String termsVersion, String privacyVersion, Instant acceptedAt) {

    static final String FIELD = "acceptance";
    static final String NOT_TICKED = "Tick the box to agree to the Terms and Conditions and the Privacy Policy.";
    static final String OUT_OF_DATE = "The Terms and Conditions or the Privacy Policy changed while this page was open. "
            + "Reload the page to read the new version, then sign up again.";

    /** The versions the website showed beside the box, as the browser sends them. Null when the box wasn't ticked. */
    public record Request(String termsVersion, String privacyVersion) {
    }

    /**
     * @param privacy the policy of the website signing up: {@code PRIVACY_COACH} or {@code PRIVACY_FAMILY}
     * @throws DomainException INVALID if a version is missing, or isn't the one in force now
     */
    public static Acceptance check(Request request, LegalDocument privacy, LegalVersions versions, Instant now) {
        if (request == null || blank(request.termsVersion()) || blank(request.privacyVersion())) {
            throw DomainException.invalid(FIELD, NOT_TICKED);
        }
        String terms = versions.inForce(LegalDocument.TERMS, now).version();
        String policy = versions.inForce(privacy, now).version();
        if (!terms.equals(request.termsVersion()) || !policy.equals(request.privacyVersion())) {
            throw DomainException.invalid(FIELD, OUT_OF_DATE);
        }
        return new Acceptance(terms, policy, now);
    }

    private static boolean blank(String text) {
        return text == null || text.isBlank();
    }
}
