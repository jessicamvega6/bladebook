package com.bladebook.core.logging;

import org.junit.jupiter.api.Test;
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
        JsonNode n = parse(LogLine.json(AT, "INFO", "bladebook-dev-consumer-schedule-change", "api-req-7", "ScheduleChanged",
                Map.of("coachId", "c1"), "3 lessons cancelled", null));
        assertThat(n.get("time").asString()).isEqualTo("2026-12-16T14:02:07.112Z");
        assertThat(n.get("level").asString()).isEqualTo("INFO");
        assertThat(n.get("function").asString()).isEqualTo("bladebook-dev-consumer-schedule-change");
        assertThat(n.get("requestId").asString()).isEqualTo("api-req-7");
        assertThat(n.get("eventType").asString()).isEqualTo("ScheduleChanged");
        assertThat(n.get("ids").get("coachId").asString()).isEqualTo("c1");
        assertThat(n.get("message").asString()).isEqualTo("3 lessons cancelled");
        assertThat(n.has("error")).isFalse();
    }

    @Test
    void whatIsntKnownIsLeftOut() {
        JsonNode n = parse(LogLine.json(AT, "WARN", "api-coach", null, null, Map.of(), "hello", null));
        assertThat(n.has("requestId")).isFalse();
        assertThat(n.has("eventType")).isFalse();
        assertThat(n.has("ids")).isFalse();
    }

    @Test
    void aLineIsOneLineWhateverTheMessageHolds() {
        String line = LogLine.json(AT, "INFO", "f", null, null, Map.of(), "two\nlines \"quoted\"", new IllegalStateException("x"));
        assertThat(line).doesNotContain("\n");
        assertThat(parse(line).get("message").asString()).isEqualTo("two\nlines \"quoted\"");
    }

    @Test
    void anErrorGivesItsTypeAndWhereNeverItsMessageWhichCanHoldPersonalData() {
        Exception e = new IllegalStateException("Email address is not verified: grace@example.com",
                new RuntimeException("cause also mentions grace@example.com"));
        String line = LogLine.json(AT, "ERROR", "f", null, null, Map.of(), "email not accepted", e);

        assertThat(line).doesNotContain("grace@example.com");
        JsonNode error = parse(line).get("error");
        assertThat(error.get("type").asString()).isEqualTo("java.lang.IllegalStateException");
        assertThat(error.get("at").get(0).asString()).startsWith(LogLineTest.class.getName() + ".");
        assertThat(error.get("cause").get("type").asString()).isEqualTo("java.lang.RuntimeException");
    }

    @Test
    void anErrorsFramesAreCapped() {
        JsonNode error = parse(LogLine.json(AT, "ERROR", "f", null, null, Map.of(), "m", deep(200))).get("error");
        assertThat(error.get("at").size()).isEqualTo(LogLine.MAX_FRAMES);
    }

    private static RuntimeException deep(int n) {
        return n == 0 ? new RuntimeException("bottom") : deep(n - 1);
    }
}
