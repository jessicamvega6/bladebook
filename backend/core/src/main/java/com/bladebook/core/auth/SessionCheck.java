package com.bladebook.core.auth;

import java.util.Map;
import java.util.Objects;

/**
 * Whether a signed-in request's session is still live (ADR-023, amended 2026-11-25). Cognito can't say whether an ID
 * token has been revoked, only an access token, so the websites send the access token beside the ID token (in
 * {@link #HEADER}) and each API runs this after its ID-token rules:
 * <ul>
 *   <li>the access token's signature and expiry are already verified, against the same user pool's keys;</li>
 *   <li>it is an access token ({@code token_use = access}), issued to this API's app client ({@code client_id});</li>
 *   <li>it belongs to the same person as the ID token ({@code sub});</li>
 *   <li>Cognito still accepts it ({@link Sessions}).</li>
 * </ul>
 * A missing, mismatched or revoked access token is {@link Outcome#SIGNED_OUT}. If Cognito can't answer, the request
 * fails ({@link Outcome#UNAVAILABLE}) rather than skip the check.
 */
public final class SessionCheck {

    /** The request header that carries the access token. The websites' API client sends the same name. */
    public static final String HEADER = "X-BladeBook-Access";

    public enum Outcome { LIVE, SIGNED_OUT, UNAVAILABLE }

    /** Cognito's answer for one access token: {@code GetUser} in production, a fake in the tests. */
    @FunctionalInterface
    public interface Sessions {
        Outcome check(String accessToken);
    }

    private final String appClientId;
    private final Sessions sessions;

    public SessionCheck(String appClientId, Sessions sessions) {
        this.appClientId = Objects.requireNonNull(appClientId, "appClientId");
        this.sessions = Objects.requireNonNull(sessions, "sessions");
    }

    /**
     * @param accessClaims the access token's claims, its signature and expiry already verified
     * @param idTokenSub   the verified ID token's {@code sub}
     * @param accessToken  the access token as sent, for Cognito
     */
    public Outcome check(Map<String, Object> accessClaims, String idTokenSub, String accessToken) {
        if (accessClaims == null || idTokenSub == null || accessToken == null || accessToken.isBlank()
                || !"access".equals(accessClaims.get("token_use"))
                || !appClientId.equals(accessClaims.get("client_id"))
                || !idTokenSub.equals(accessClaims.get("sub"))) {
            return Outcome.SIGNED_OUT;
        }
        Outcome answer = sessions.check(accessToken);
        return answer == null ? Outcome.UNAVAILABLE : answer;
    }
}
