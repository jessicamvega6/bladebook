package com.bladebook.consumers.handler;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.RequestStreamHandler;
import com.bladebook.core.logging.JsonLogs;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.providers.DefaultAwsRegionProviderChain;
import software.amazon.awssdk.services.cognitoidentityprovider.CognitoIdentityProviderClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * {@code auth-post-confirmation} (ADR-023 d10): once a new account's email is verified, adds {@code Coach} to an account
 * confirmed through the coach app client and {@code Client} to one confirmed through the family app client. The group
 * comes only from the app client ID in Cognito's event, never from anything the person typed. Cognito calls it
 * synchronously and waits 5 seconds. It confirms the account first, so a failure here leaves it confirmed with no group:
 * the call is held inside those 5 seconds (the SDK's own retries included), its errors page the owner, and the owner
 * adds the group by hand ({@code docs/runbooks/stuck-account.md}; I27).
 *
 * <p>Since Batch 33 it is also the pool's post-authentication trigger (owner, 2026-11-30, option A), so it runs on every
 * sign-in, and an error or a wait past 5 seconds fails that sign-in. A sign-in without the "add the other side" note
 * ({@code clientMetadata} {@code addOtherSide: "yes"}, sent only after the person answers Yes on the other website's
 * question) is handed straight back, reading no settings and calling nothing. With the note it adds the group of the
 * app client signed in through, by the same rule as a confirmation; it reads no groups, since adding one the account
 * already has changes nothing (owner, 2026-11-30). The note only says to act; it never chooses the group.
 */
public final class PostConfirmation implements RequestStreamHandler {

    /** Adds the user to the group; throws if it didn't. */
    @FunctionalInterface
    interface Groups {
        void add(String userPoolId, String userName, String group);
    }

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Logger LOG = Logger.getLogger(PostConfirmation.class.getName());

    static {
        JsonLogs.install(); // every line this function writes is JSON (Batch 32b)
    }
    private static volatile Groups cognito;

    private final Function<String, String> env;
    private final Groups groups;

    public PostConfirmation() {
        this(System::getenv, null);
    }

    PostConfirmation(Function<String, String> env, Groups groups) {
        this.env = env;
        this.groups = groups;
    }

    /** What a failed sign-in logs; {@code infra/lib/alarms.ts} pages on it. Keep the two the same. */
    static final String SIGN_IN_FAILED_LINE = "post-authentication failed, the sign-in was refused";
    /** What a failed sign-up confirmation logs: the account is confirmed with no group. Keep the two the same. */
    static final String CONFIRMATION_FAILED_LINE = "post-confirmation failed, the account has no group";

    @Override
    public void handleRequest(InputStream in, OutputStream out, Context context) throws IOException {
        byte[] event = in.readAllBytes();
        JsonNode parsed = JSON.readTree(event);
        String group;
        try {
            group = handle(parsed);
        } catch (RuntimeException failure) {
            // Each job's own line, so each pages through its own alarm (owner, 2026-11-30); Cognito still sees it fail.
            boolean signIn = SIGN_IN.equals(parsed.path("triggerSource").asString());
            LOG.log(Level.SEVERE, (signIn ? SIGN_IN_FAILED_LINE : CONFIRMATION_FAILED_LINE) + ": " + failure.getClass().getSimpleName(), failure);
            throw failure;
        }
        LOG.info(group == null ? "nothing to do" : "added to " + group);
        out.write(event); // Cognito wants its event back
    }

    static final String CONFIRM_SIGN_UP = "PostConfirmation_ConfirmSignUp";
    static final String SIGN_IN = "PostAuthentication_Authentication";
    /** The note's key and its one value (Batch 33); {@code web/src/shared/auth/cognito.ts} sends the same. */
    static final String NOTE_KEY = "addOtherSide";
    static final String NOTE_VALUE = "yes";

    /**
     * The group added, or null if there was nothing to do: a sign-in without the note, a confirmed password reset, or
     * any other trigger.
     */
    String handle(JsonNode event) {
        String trigger = event.path("triggerSource").asString();
        boolean confirmation = CONFIRM_SIGN_UP.equals(trigger);
        boolean signInWithNote = SIGN_IN.equals(trigger)
                && NOTE_VALUE.equals(event.path("request").path("clientMetadata").path(NOTE_KEY).asString(""));
        if (!confirmation && !signInWithNote) {
            return null; // e.g. a confirmed password reset: the account already has its group
        }
        String clientId = event.path("callerContext").path("clientId").asString();
        String group = groupFor(clientId, required("BLADEBOOK_COACHCLIENTID"), required("BLADEBOOK_FAMILYCLIENTID"));
        groups().add(event.path("userPoolId").asString(), event.path("userName").asString(), group);
        return group;
    }

    /** {@code Coach} or {@code Client} by the app client; any other client is refused, so confirmation fails. */
    static String groupFor(String clientId, String coachClient, String familyClient) {
        Map<String, String> byClient = Map.of(coachClient, "Coach", familyClient, "Client");
        String group = byClient.get(Objects.requireNonNullElse(clientId, ""));
        if (group == null) {
            throw new IllegalStateException("a sign-up through an unknown app client");
        }
        return group;
    }

    private String required(String name) {
        String v = env.apply(name);
        if (v == null || v.isBlank()) {
            throw new IllegalStateException(name + " is not set");
        }
        return v;
    }

    private Groups groups() {
        if (groups != null) {
            return groups;
        }
        Groups g = cognito;
        if (g == null) {
            synchronized (PostConfirmation.class) {
                if (cognito == null) {
                    CognitoIdentityProviderClient c = CognitoIdentityProviderClient.builder()
                            .httpClient(UrlConnectionHttpClient.create()).region(new DefaultAwsRegionProviderChain().getRegion())
                            // Every attempt, retries included, inside Cognito's 5 seconds (I27).
                            .overrideConfiguration(o -> o.apiCallTimeout(java.time.Duration.ofMillis(3500))
                                    .apiCallAttemptTimeout(java.time.Duration.ofMillis(1200)))
                            .build();
                    cognito = (pool, user, name) -> c.adminAddUserToGroup(r -> r.userPoolId(pool).username(user).groupName(name));
                }
                g = cognito;
            }
        }
        return g;
    }
}
