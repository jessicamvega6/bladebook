package com.bladebook.core.logging;

import org.junit.jupiter.api.Test;
import software.amazon.awssdk.awscore.exception.AwsErrorDetails;
import software.amazon.awssdk.awscore.exception.AwsServiceException;
import software.amazon.awssdk.services.sesv2.model.MessageRejectedException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** One JSON log format for every function (ADR-010 d8, ADR-MASTER section 19, Batch 32b). */
class LogLineTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Instant AT = Instant.parse("2026-12-16T14:02:07.112Z");

    private static JsonNode parse(String line) {
        return JSON.readTree(line);
    }

    @Test
    void aLineHasTheTimeLevelFunctionRequestIdEventTypeIdsAndMessage() {
        JsonNode line = parse(LogLine.json(AT, "INFO", "bladebook-dev-consumer-schedule-change", "api-req-7", "ScheduleChanged",
                Map.of("coachId", "c1"), "3 lessons cancelled", null));
        assertThat(line.get("time").asString()).isEqualTo("2026-12-16T14:02:07.112Z");
        assertThat(line.get("level").asString()).isEqualTo("INFO");
        assertThat(line.get("function").asString()).isEqualTo("bladebook-dev-consumer-schedule-change");
        assertThat(line.get("requestId").asString()).isEqualTo("api-req-7");
        assertThat(line.get("eventType").asString()).isEqualTo("ScheduleChanged");
        assertThat(line.get("ids").get("coachId").asString()).isEqualTo("c1");
        assertThat(line.get("message").asString()).isEqualTo("3 lessons cancelled");
        assertThat(line.has("error")).isFalse();
    }

    @Test
    void whatIsntKnownIsLeftOut() {
        JsonNode line = parse(LogLine.json(AT, "WARN", "api-coach", null, null, Map.of(), "hello", null));
        assertThat(line.has("requestId")).isFalse();
        assertThat(line.has("eventType")).isFalse();
        assertThat(line.has("ids")).isFalse();
    }

    @Test
    void aLineIsOneLineWhateverTheMessageHolds() {
        String line = LogLine.json(AT, "INFO", "f", null, null, Map.of(), "two\nlines \"quoted\"", new IllegalStateException("x"));
        assertThat(line).doesNotContain("\n");
        assertThat(parse(line).get("message").asString()).isEqualTo("two\nlines \"quoted\"");
    }

    /** As a library would throw it: its first frame outside BladeBook. */
    static <T extends Throwable> T fromALibrary(T throwable) {
        throwable.setStackTrace(new StackTraceElement[]{new StackTraceElement("software.amazon.awssdk.Some", "call", "Some.java", 12)});
        return throwable;
    }

    @Test
    void aLibrarysErrorGivesItsTypeAndWhereNeverItsMessageWhichCanHoldPersonalData() {
        Exception thrown = fromALibrary(new IllegalStateException("Email address is not verified: grace@example.com",
                fromALibrary(new RuntimeException("cause also mentions grace@example.com"))));
        String line = LogLine.json(AT, "ERROR", "f", null, null, Map.of(), "email not accepted", thrown);

        assertThat(line).doesNotContain("grace@example.com");
        JsonNode error = parse(line).get("error");
        assertThat(error.get("type").asString()).isEqualTo("java.lang.IllegalStateException");
        assertThat(error.has("message")).isFalse();
        assertThat(error.get("at").get(0).asString()).isEqualTo("software.amazon.awssdk.Some.call:12");
        assertThat(error.get("cause").get("type").asString()).isEqualTo("java.lang.RuntimeException");
    }

    @Test
    void anErrorBladeBookThrewKeepsItsMessageWhichTheDenylistTestReads() {
        Exception thrown = new IllegalStateException("BLADEBOOK_TABLE is not set"); // thrown here, in com.bladebook
        JsonNode error = parse(LogLine.json(AT, "ERROR", "f", null, null, Map.of(), "m", thrown)).get("error");
        assertThat(error.get("message").asString()).isEqualTo("BLADEBOOK_TABLE is not set");
    }

    @Test
    void eachCauseIsJudgedOnItsOwn() {
        Exception thrown = new IllegalStateException("email not accepted: day-of-reminder",
                fromALibrary(new RuntimeException("to grace@example.com")));
        String line = LogLine.json(AT, "ERROR", "f", null, null, Map.of(), "m", thrown);
        assertThat(line).doesNotContain("grace@example.com").contains("email not accepted: day-of-reminder");
    }

    @Test
    void anAwsErrorGivesItsServiceCodeStatusAndRequestIdNotItsMessage() {
        AwsServiceException thrown = fromALibrary(MessageRejectedException.builder()
                .message("Email address is not verified: grace@example.com").statusCode(400).requestId("aws-req-1")
                .awsErrorDetails(AwsErrorDetails.builder().serviceName("SesV2").errorCode("MessageRejected")
                        .errorMessage("Email address is not verified: grace@example.com").build())
                .build());
        String line = LogLine.json(AT, "WARN", "f", null, null, Map.of(), "email refused by SES, not retried: x", thrown);

        assertThat(line).doesNotContain("grace@example.com");
        JsonNode aws = parse(line).get("error").get("aws");
        assertThat(aws.get("service").asString()).isEqualTo("SesV2");
        assertThat(aws.get("code").asString()).isEqualTo("MessageRejected");
        assertThat(aws.get("status").asInt()).isEqualTo(400);
        assertThat(aws.get("requestId").asString()).isEqualTo("aws-req-1");
    }

    @Test
    void anErrorsFramesAreCapped() {
        JsonNode error = parse(LogLine.json(AT, "ERROR", "f", null, null, Map.of(), "m", deep(200))).get("error");
        assertThat(error.get("at").size()).isEqualTo(LogLine.MAX_FRAMES);
    }

    private static RuntimeException deep(int depth) {
        return depth == 0 ? new RuntimeException("bottom") : deep(depth - 1);
    }
}
