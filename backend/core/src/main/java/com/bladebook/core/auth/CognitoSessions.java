package com.bladebook.core.auth;

import software.amazon.awssdk.auth.credentials.AnonymousCredentialsProvider;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.cognitoidentityprovider.CognitoIdentityProviderClient;
import software.amazon.awssdk.services.cognitoidentityprovider.model.GetUserRequest;
import software.amazon.awssdk.services.cognitoidentityprovider.model.NotAuthorizedException;
import software.amazon.awssdk.services.cognitoidentityprovider.model.PasswordResetRequiredException;
import software.amazon.awssdk.services.cognitoidentityprovider.model.UserNotConfirmedException;
import software.amazon.awssdk.services.cognitoidentityprovider.model.UserNotFoundException;

import java.net.URI;
import java.time.Duration;
import java.util.Objects;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * {@link SessionCheck.Sessions} at Cognito: {@code GetUser} with the access token (ADR-023, amended 2026-11-25). The
 * access token itself authorizes the call, so it is sent unsigned and the API's role needs no Cognito permission.
 * <ul>
 *   <li>Cognito accepts the token: {@code LIVE}.</li>
 *   <li>Cognito refuses it (revoked by a sign-out, the user deleted, disabled or made to reset the password):
 *       {@code SIGNED_OUT}.</li>
 *   <li>Anything else (unreachable, a timeout, a rate limit, Cognito's own error): {@code UNAVAILABLE}, logged with
 *       {@link #UNAVAILABLE_LINE}, which the alarm counts (ADR-010).</li>
 * </ul>
 */
public final class CognitoSessions implements SessionCheck.Sessions {

    /** What is logged when Cognito can't answer. infra's alarm watches each API's log for it: keep the two the same. */
    public static final String UNAVAILABLE_LINE = "session check: Cognito unavailable";

    private static final Logger LOG = Logger.getLogger(CognitoSessions.class.getName());

    private final CognitoIdentityProviderClient cognito;

    public CognitoSessions(CognitoIdentityProviderClient cognito) {
        this.cognito = Objects.requireNonNull(cognito, "cognito");
    }

    /** The user pool's own region, read from its issuer URL ({@code https://cognito-idp.<region>.amazonaws.com/<pool>}). */
    public static CognitoSessions forIssuer(String issuer) {
        return new CognitoSessions(CognitoIdentityProviderClient.builder()
                .region(region(issuer))
                .credentialsProvider(AnonymousCredentialsProvider.create())
                .httpClient(UrlConnectionHttpClient.create())
                // A slow Cognito fails the request (fail closed) rather than holding it.
                .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofSeconds(3)))
                .build());
    }

    static Region region(String issuer) {
        String host = issuer == null ? null : URI.create(issuer).getHost();
        String[] parts = host == null ? new String[0] : host.split("\\.");
        if (parts.length < 3 || !"cognito-idp".equals(parts[0])) {
            throw new IllegalArgumentException("Not a Cognito user pool issuer: " + issuer);
        }
        return Region.of(parts[1]);
    }

    @Override
    public SessionCheck.Outcome check(String accessToken) {
        try {
            cognito.getUser(GetUserRequest.builder().accessToken(accessToken).build());
            return SessionCheck.Outcome.LIVE;
        } catch (NotAuthorizedException | UserNotFoundException | UserNotConfirmedException
                 | PasswordResetRequiredException error) {
            return SessionCheck.Outcome.SIGNED_OUT;
        } catch (SdkException error) {
            LOG.log(Level.WARNING, UNAVAILABLE_LINE + ": " + error.getClass().getSimpleName());
            return SessionCheck.Outcome.UNAVAILABLE;
        }
    }
}
