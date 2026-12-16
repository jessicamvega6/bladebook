package com.bladebook.core.auth;

import com.bladebook.core.auth.SessionCheck.Outcome;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.core.exception.SdkClientException;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.cognitoidentityprovider.CognitoIdentityProviderClient;
import software.amazon.awssdk.services.cognitoidentityprovider.model.GetUserRequest;
import software.amazon.awssdk.services.cognitoidentityprovider.model.GetUserResponse;
import software.amazon.awssdk.services.cognitoidentityprovider.model.InternalErrorException;
import software.amazon.awssdk.services.cognitoidentityprovider.model.NotAuthorizedException;
import software.amazon.awssdk.services.cognitoidentityprovider.model.PasswordResetRequiredException;
import software.amazon.awssdk.services.cognitoidentityprovider.model.TooManyRequestsException;
import software.amazon.awssdk.services.cognitoidentityprovider.model.UserNotFoundException;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** GetUser's answers, mapped to a session's state (ADR-023, amended 2026-11-25). */
class CognitoSessionsTest {

    /** A Cognito client whose GetUser answers with {@code answer}: a response, or a thrown exception. */
    private static CognitoIdentityProviderClient cognito(List<String> asked, Supplier<GetUserResponse> answer) {
        return new CognitoIdentityProviderClient() {
            @Override
            public GetUserResponse getUser(GetUserRequest request) {
                asked.add(request.accessToken());
                return answer.get();
            }

            @Override
            public String serviceName() {
                return "cognito-idp";
            }

            @Override
            public void close() {
            }
        };
    }

    private static Outcome answer(Supplier<GetUserResponse> answer) {
        return new CognitoSessions(cognito(new ArrayList<>(), answer)).check("tok");
    }

    @Test
    void aTokenCognitoAcceptsIsLive() {
        List<String> asked = new ArrayList<>();
        assertThat(new CognitoSessions(cognito(asked, () -> GetUserResponse.builder().username("u").build())).check("tok"))
                .isEqualTo(Outcome.LIVE);
        assertThat(asked).containsExactly("tok");
    }

    @Test
    void aRevokedTokenIsSignedOut() {
        assertThat(answer(() -> {
            throw NotAuthorizedException.builder().message("Access Token has been revoked").build();
        })).isEqualTo(Outcome.SIGNED_OUT);
    }

    @Test
    void aDeletedOrResetUserIsSignedOut() {
        assertThat(answer(() -> {
            throw UserNotFoundException.builder().message("gone").build();
        })).isEqualTo(Outcome.SIGNED_OUT);
        assertThat(answer(() -> {
            throw PasswordResetRequiredException.builder().message("reset").build();
        })).isEqualTo(Outcome.SIGNED_OUT);
    }

    @Test
    void aThrottleAnOutageOrNoConnectionIsUnavailableAndLogged() {
        List<String> lines = new ArrayList<>();
        Logger log = Logger.getLogger(CognitoSessions.class.getName());
        Handler handler = new Handler() {
            @Override
            public void publish(LogRecord logRecord) {
                lines.add(logRecord.getMessage());
            }

            @Override
            public void flush() {
            }

            @Override
            public void close() {
            }
        };
        log.addHandler(handler);
        try {
            assertThat(answer(() -> {
                throw TooManyRequestsException.builder().message("slow down").build();
            })).isEqualTo(Outcome.UNAVAILABLE);
            assertThat(answer(() -> {
                throw InternalErrorException.builder().message("oops").build();
            })).isEqualTo(Outcome.UNAVAILABLE);
            assertThat(answer(() -> {
                throw SdkClientException.create("no route to host");
            })).isEqualTo(Outcome.UNAVAILABLE);
        } finally {
            log.removeHandler(handler);
        }
        assertThat(lines).hasSize(3).allMatch(line -> line.startsWith(CognitoSessions.UNAVAILABLE_LINE + ": "));
        assertThat(lines).noneMatch(line -> line.contains("tok")); // never the token
    }

    @Test
    void theRegionIsTheUserPoolsOwn() {
        assertThat(CognitoSessions.region("https://cognito-idp.us-east-2.amazonaws.com/us-east-2_AbC123"))
                .isEqualTo(Region.US_EAST_2);
        assertThatThrownBy(() -> CognitoSessions.region("http://localhost/local-token-stub"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> CognitoSessions.region(null)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void forIssuerBuildsAClient() {
        assertThat(CognitoSessions.forIssuer("https://cognito-idp.us-east-1.amazonaws.com/us-east-1_X")).isNotNull();
    }

    @Test
    void needsACognitoClient() {
        assertThatThrownBy(() -> new CognitoSessions(null)).isInstanceOf(NullPointerException.class);
    }
}
