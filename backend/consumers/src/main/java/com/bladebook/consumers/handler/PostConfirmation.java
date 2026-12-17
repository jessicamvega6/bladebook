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
 * sign-in, and an error or a wait past 5 seconds fails that sign-in. Until the "add the other side" note is built, a
 * sign-in is handed straight back: it reads no settings and calls nothing, which is what dev's cold-start test measures.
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

    @Override
    public void handleRequest(InputStream in, OutputStream out, Context context) throws IOException {
        byte[] event = in.readAllBytes();
        String group = handle(JSON.readTree(event));
        LOG.info(group == null ? "not a sign-up confirmation: nothing to do" : "added to " + group);
        out.write(event); // Cognito wants its event back
    }

    /** The group added, or null if this wasn't a sign-up confirmation (a sign-in, or a confirmed password reset). */
    String handle(JsonNode event) {
        if (!"PostConfirmation_ConfirmSignUp".equals(event.path("triggerSource").asString())) {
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
