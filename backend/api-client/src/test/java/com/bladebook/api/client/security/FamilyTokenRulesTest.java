package com.bladebook.api.client.security;

import com.bladebook.api.client.security.FamilyTokenRules.Outcome;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** ADR-MASTER section 15: the one shared check on every signed-in api-client route. */
class FamilyTokenRulesTest {

    private static final Instant NOW = Instant.parse("2026-11-09T15:00:00Z");
    private final FamilyTokenRules rules = new FamilyTokenRules("family-app", Duration.ofMinutes(60));

    private static Map<String, Object> familyToken() {
        Map<String, Object> claims = new HashMap<>();
        claims.put("sub", "5a2e");
        claims.put("token_use", "id");
        claims.put("aud", List.of("family-app"));
        claims.put("cognito:groups", List.of("Client"));
        claims.put("email", "sarah@example.com");
        claims.put("auth_time", NOW.minusSeconds(60));
        return claims;
    }

    @Test
    void aFamilyTokenFromTheFamilyAppClientPasses() {
        assertThat(rules.check(familyToken(), NOW)).isEqualTo(Outcome.OK);
    }

    @Test
    void aCoachsTokenIsForbidden() {
        Map<String, Object> claims = familyToken();
        claims.put("cognito:groups", List.of("Coach"));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void aCoachWhoIsAlsoAParentGetsInSignedInOnTheFamilyWebsiteButNotOnTheCoachWebsite() {
        // Batch 33: a coach who is also a parent has one account in both groups, Coach and Client. Being in Client
        // lets them in here, but only with a token from signing in on the family website (aud = family-app).
        Map<String, Object> claims = familyToken();
        claims.put("cognito:groups", List.of("Coach", "Client"));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.OK);
        claims.put("aud", "coach-app");
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void aTokenFromTheCoachAppClientIsForbidden() {
        Map<String, Object> claims = familyToken();
        claims.put("aud", "coach-app");
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void anAccessTokenOrNoEmailIsForbidden() {
        Map<String, Object> access = familyToken();
        access.put("token_use", "access");
        assertThat(rules.check(access, NOW)).isEqualTo(Outcome.FORBIDDEN);
        Map<String, Object> noEmail = familyToken();
        noEmail.remove("email");
        assertThat(rules.check(noEmail, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void sixtyMinutesAfterThePasswordTheFamilySignsInAgain() {
        Map<String, Object> claims = familyToken();
        claims.put("auth_time", NOW.minus(Duration.ofMinutes(61)).getEpochSecond());
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.SIGN_IN_AGAIN);
        claims.put("auth_time", NOW.minus(Duration.ofMinutes(59)).getEpochSecond());
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.OK);
        claims.remove("auth_time");
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.SIGN_IN_AGAIN);
    }
}
