package com.bladebook.api.coach.security;

import com.bladebook.api.coach.security.CoachTokenRules.Outcome;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** ADR-MASTER section 15: the one shared check on every signed-in api-coach route. */
class CoachTokenRulesTest {

    private static final Instant NOW = Instant.parse("2026-11-08T15:00:00Z");
    private final CoachTokenRules rules = new CoachTokenRules("coach-app", Duration.ofMinutes(60));

    private static Map<String, Object> coachToken() {
        Map<String, Object> claims = new HashMap<>();
        claims.put("sub", "8f1c");
        claims.put("token_use", "id");
        claims.put("aud", List.of("coach-app"));
        claims.put("cognito:groups", List.of("Coach"));
        claims.put("email", "dana@gmail.com");
        claims.put("auth_time", NOW.minusSeconds(60));
        return claims;
    }

    @Test
    void aCoachTokenFromTheCoachAppClientPasses() {
        assertThat(rules.check(coachToken(), NOW)).isEqualTo(Outcome.OK);
    }

    @Test
    void aTokenWithoutTheCoachGroupIsForbidden() {
        Map<String, Object> claims = coachToken();
        claims.put("cognito:groups", List.of("Client"));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
        claims.remove("cognito:groups");
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void aTokenFromTheFamilyAppClientIsForbiddenEvenWithTheCoachGroup() {
        Map<String, Object> claims = coachToken();
        claims.put("aud", List.of("family-app"));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void aCoachWhoIsAlsoAParentGetsInSignedInOnTheCoachWebsiteButNotOnTheFamilyWebsite() {
        // Batch 33: a coach who is also a parent has one account in both groups, Coach and Client. Being in Coach
        // lets them in here, but only with a token from signing in on the coach website (aud = coach-app).
        Map<String, Object> claims = coachToken();
        claims.put("cognito:groups", List.of("Client", "Coach"));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.OK);
        claims.put("aud", List.of("family-app"));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void anAccessTokenIsForbidden() {
        Map<String, Object> claims = coachToken();
        claims.put("token_use", "access");
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void aTokenWithNoEmailIsForbidden() {
        Map<String, Object> claims = coachToken();
        claims.remove("email");
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }

    @Test
    void sixtyMinutesAfterThePasswordIsStillFineButOneSecondMoreIsNot() {
        Map<String, Object> claims = coachToken();
        claims.put("auth_time", NOW.minus(Duration.ofMinutes(60)));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.OK);
        claims.put("auth_time", NOW.minus(Duration.ofMinutes(60)).minusSeconds(1));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.SIGN_IN_AGAIN);
    }

    @Test
    void authTimeAsEpochSecondsIsRead() {
        Map<String, Object> claims = coachToken();
        claims.put("auth_time", NOW.minus(Duration.ofMinutes(90)).getEpochSecond());
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.SIGN_IN_AGAIN);
    }

    @Test
    void aTokenWithNoAuthTimeMustSignInAgain() {
        Map<String, Object> claims = coachToken();
        claims.remove("auth_time");
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.SIGN_IN_AGAIN);
    }

    @Test
    void theGroupAndClientChecksComeBeforeTheTimeCheck() {
        Map<String, Object> claims = coachToken();
        claims.put("cognito:groups", List.of("Client"));
        claims.put("auth_time", NOW.minus(Duration.ofHours(3)));
        assertThat(rules.check(claims, NOW)).isEqualTo(Outcome.FORBIDDEN);
    }
}
