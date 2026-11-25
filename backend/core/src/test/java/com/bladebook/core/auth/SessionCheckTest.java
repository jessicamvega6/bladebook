package com.bladebook.core.auth;

import com.bladebook.core.auth.SessionCheck.Outcome;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** ADR-023, amended 2026-11-25: the access token must be this API's, the same person's, and live at Cognito. */
class SessionCheckTest {

    private static final String CLIENT = "coach-client";
    private static final String SUB = "sub-1";
    private static final String TOKEN = "access-token";

    private final List<String> asked = new ArrayList<>();

    private SessionCheck check(Outcome cognitoSays) {
        return new SessionCheck(CLIENT, t -> {
            asked.add(t);
            return cognitoSays;
        });
    }

    private static Map<String, Object> claims() {
        Map<String, Object> c = new HashMap<>();
        c.put("token_use", "access");
        c.put("client_id", CLIENT);
        c.put("sub", SUB);
        return c;
    }

    @Test
    void aLiveAccessTokenForThisClientAndPersonIsLive() {
        assertThat(check(Outcome.LIVE).check(claims(), SUB, TOKEN)).isEqualTo(Outcome.LIVE);
        assertThat(asked).containsExactly(TOKEN);
    }

    @Test
    void aRevokedTokenIsSignedOut() {
        assertThat(check(Outcome.SIGNED_OUT).check(claims(), SUB, TOKEN)).isEqualTo(Outcome.SIGNED_OUT);
    }

    @Test
    void cognitoUnavailableFailsClosed() {
        assertThat(check(Outcome.UNAVAILABLE).check(claims(), SUB, TOKEN)).isEqualTo(Outcome.UNAVAILABLE);
        assertThat(check(null).check(claims(), SUB, TOKEN)).isEqualTo(Outcome.UNAVAILABLE);
    }

    @Test
    void anIdTokenInItsPlaceIsSignedOutWithoutAskingCognito() {
        Map<String, Object> c = claims();
        c.put("token_use", "id");
        assertThat(check(Outcome.LIVE).check(c, SUB, TOKEN)).isEqualTo(Outcome.SIGNED_OUT);
        assertThat(asked).isEmpty();
    }

    @Test
    void theOtherWebsitesAccessTokenIsSignedOut() {
        Map<String, Object> c = claims();
        c.put("client_id", "family-client");
        assertThat(check(Outcome.LIVE).check(c, SUB, TOKEN)).isEqualTo(Outcome.SIGNED_OUT);
        assertThat(asked).isEmpty();
    }

    @Test
    void anotherPersonsAccessTokenIsSignedOut() {
        Map<String, Object> c = claims();
        c.put("sub", "sub-2");
        assertThat(check(Outcome.LIVE).check(c, SUB, TOKEN)).isEqualTo(Outcome.SIGNED_OUT);
        assertThat(asked).isEmpty();
    }

    @Test
    void noAccessTokenIsSignedOut() {
        assertThat(check(Outcome.LIVE).check(null, SUB, null)).isEqualTo(Outcome.SIGNED_OUT);
        assertThat(check(Outcome.LIVE).check(claims(), SUB, " ")).isEqualTo(Outcome.SIGNED_OUT);
        assertThat(check(Outcome.LIVE).check(claims(), null, TOKEN)).isEqualTo(Outcome.SIGNED_OUT);
        assertThat(asked).isEmpty();
    }

    @Test
    void needsAClientAndCognito() {
        assertThatThrownBy(() -> new SessionCheck(null, t -> Outcome.LIVE)).isInstanceOf(NullPointerException.class);
        assertThatThrownBy(() -> new SessionCheck(CLIENT, null)).isInstanceOf(NullPointerException.class);
    }

    @Test
    void theHeaderIsTheOneTheWebsitesSend() {
        assertThat(SessionCheck.HEADER).isEqualTo("X-BladeBook-Access");
    }
}
