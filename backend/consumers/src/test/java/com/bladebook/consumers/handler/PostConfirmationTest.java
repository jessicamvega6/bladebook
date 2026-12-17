package com.bladebook.consumers.handler;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** {@code auth-post-confirmation} (ADR-023 d10): the group comes only from the app client in Cognito's event. */
class PostConfirmationTest {

    private final List<String> added = new ArrayList<>();
    private final PostConfirmation handler = new PostConfirmation(
            Map.of("BLADEBOOK_COACHCLIENTID", "coach-client", "BLADEBOOK_FAMILYCLIENTID", "family-client")::get,
            (pool, user, group) -> added.add(pool + "/" + user + "/" + group));

    private static tools.jackson.databind.JsonNode event(String trigger, String clientId) {
        return event(trigger, clientId, "{}");
    }

    /** {@code clientMetadata} is the JSON object the website sent with the sign-in (Batch 33's note). */
    private static tools.jackson.databind.JsonNode event(String trigger, String clientId, String clientMetadata) {
        return JsonMapper.builder().build().readTree( "{\"triggerSource\":\"" + trigger + "\",\"userPoolId\":\"us-east-1_P\",\"userName\":\"u1\","
                + "\"callerContext\":{\"clientId\":\"" + clientId + "\"},"
                + "\"request\":{\"userAttributes\":{\"custom:role\":\"Coach\",\"email\":\"a@example.com\"},"
                + "\"clientMetadata\":" + clientMetadata + "}}");
    }

    private static final String SIGN_IN = "PostAuthentication_Authentication";
    private static final String NOTE = "{\"addOtherSide\":\"yes\"}";

    @Test
    void theCoachClientMakesACoachAndTheFamilyClientAFamily() {
        assertThat(handler.handle(event("PostConfirmation_ConfirmSignUp", "coach-client"))).isEqualTo("Coach");
        assertThat(handler.handle(event("PostConfirmation_ConfirmSignUp", "family-client"))).isEqualTo("Client");
        assertThat(added).containsExactly("us-east-1_P/u1/Coach", "us-east-1_P/u1/Client");
    }

    @Test
    void whatThePersonTypedNeverChoosesTheGroup() {
        // The event carries an attribute claiming Coach; through the family client it's still Client.
        assertThat(handler.handle(event("PostConfirmation_ConfirmSignUp", "family-client"))).isEqualTo("Client");
    }

    @Test
    void anUnknownClientFailsTheConfirmationAndAPasswordResetDoesNothing() {
        assertThatThrownBy(() -> handler.handle(event("PostConfirmation_ConfirmSignUp", "someone-else")))
                .hasMessageContaining("unknown app client");
        assertThat(handler.handle(event("PostConfirmation_ConfirmForgotPassword", "coach-client"))).isNull();
        assertThat(added).isEmpty();
    }

    @Test
    void aSignInIsHandedStraightBackWithNothingThatCanFail() {
        // Batch 33's cold-start test: the post-authentication slot runs on every sign-in, and an error there fails
        // the sign-in. Until the note is built, a sign-in reads no settings and calls nothing, on any app client.
        PostConfirmation bare = new PostConfirmation(
                name -> { throw new AssertionError("a sign-in read " + name); },
                (pool, user, group) -> { throw new AssertionError("a sign-in added " + group); });
        for (String client : List.of("coach-client", "family-client", "someone-else", "")) {
            assertThat(bare.handle(event(SIGN_IN, client))).isNull();
        }
    }

    @Test
    void aSignInWithTheNoteAddsTheGroupOfTheWebsiteSignedInThrough() {
        // A coach saying Yes on the family website gets Client; a family saying Yes on the coach website gets Coach.
        assertThat(handler.handle(event(SIGN_IN, "family-client", NOTE))).isEqualTo("Client");
        assertThat(handler.handle(event(SIGN_IN, "coach-client", NOTE))).isEqualTo("Coach");
        assertThat(added).containsExactly("us-east-1_P/u1/Client", "us-east-1_P/u1/Coach");
    }

    @Test
    void theNoteNeverChoosesTheGroup() {
        // Anything else the website sends is ignored: the group is the app client's, whatever the metadata says.
        assertThat(handler.handle(event(SIGN_IN, "family-client",
                "{\"addOtherSide\":\"yes\",\"group\":\"Coach\"}"))).isEqualTo("Client");
        assertThat(added).containsExactly("us-east-1_P/u1/Client");
    }

    @Test
    void onlyTheExactNoteCounts() {
        for (String metadata : List.of("{}", "{\"addOtherSide\":\"no\"}", "{\"addOtherSide\":\"Yes\"}",
                "{\"addOtherSide\":\"\"}", "{\"addotherside\":\"yes\"}", "null")) {
            assertThat(handler.handle(event(SIGN_IN, "family-client", metadata))).as(metadata).isNull();
        }
        assertThat(added).isEmpty();
    }

    @Test
    void theNoteThroughAnUnknownAppClientFailsTheSignIn() {
        assertThatThrownBy(() -> handler.handle(event(SIGN_IN, "someone-else", NOTE)))
                .hasMessageContaining("unknown app client");
        assertThat(added).isEmpty();
    }

    @Test
    void theNoteOnASignUpConfirmationChangesNothing() {
        // Confirmation's own rule still decides: the app client's group, the same as without the note.
        assertThat(handler.handle(event("PostConfirmation_ConfirmSignUp", "coach-client", NOTE))).isEqualTo("Coach");
        assertThat(added).containsExactly("us-east-1_P/u1/Coach");
    }

    @Test
    void addingAGroupTheAccountAlreadyHasIsNotAnError() {
        // The trigger reads no groups (owner, 2026-11-30): Cognito's AdminAddUserToGroup succeeds for a group the
        // account is already in, so a second Yes simply adds it again.
        assertThat(handler.handle(event(SIGN_IN, "family-client", NOTE))).isEqualTo("Client");
        assertThat(handler.handle(event(SIGN_IN, "family-client", NOTE))).isEqualTo("Client");
        assertThat(added).hasSize(2);
    }

    @Test
    void eachJobLogsItsOwnFailureLineForItsOwnAlarm() {
        // One function, two emergencies (owner, 2026-11-30): a failed sign-in and an account left with no group each
        // page through their own alarm, which watches for its own line (infra/lib/alarms.ts).
        PostConfirmation failing = new PostConfirmation(
                Map.of("BLADEBOOK_COACHCLIENTID", "coach-client", "BLADEBOOK_FAMILYCLIENTID", "family-client")::get,
                (pool, user, group) -> { throw new IllegalStateException("Cognito said no"); });
        assertThat(failureLines(failing, "{\"triggerSource\":\"" + SIGN_IN + "\",\"callerContext\":{\"clientId\":\"family-client\"},"
                + "\"request\":{\"clientMetadata\":" + NOTE + "}}"))
                .singleElement().satisfies(line -> assertThat(line).startsWith(PostConfirmation.SIGN_IN_FAILED_LINE));
        assertThat(failureLines(failing, "{\"triggerSource\":\"PostConfirmation_ConfirmSignUp\",\"callerContext\":{\"clientId\":\"coach-client\"}}"))
                .singleElement().satisfies(line -> assertThat(line).startsWith(PostConfirmation.CONFIRMATION_FAILED_LINE));
    }

    /** Runs the event through the Lambda entry point, which must still fail; returns the SEVERE lines it logged. */
    private static List<String> failureLines(PostConfirmation function, String event) {
        List<String> lines = new ArrayList<>();
        Handler capture = new Handler() {
            @Override
            public void publish(LogRecord logRecord) {
                if (logRecord.getLevel() == Level.SEVERE) {
                    lines.add(logRecord.getMessage());
                }
            }

            @Override
            public void flush() {
            }

            @Override
            public void close() {
            }
        };
        Logger logger = Logger.getLogger(PostConfirmation.class.getName());
        logger.addHandler(capture);
        try {
            assertThatThrownBy(() -> function.handleRequest(
                    new ByteArrayInputStream(event.getBytes(StandardCharsets.UTF_8)), new ByteArrayOutputStream(), null))
                    .isInstanceOf(IllegalStateException.class); // Cognito still sees the failure
        } finally {
            logger.removeHandler(capture);
        }
        return lines;
    }
}
