package com.bladebook.core.logging;

import com.bladebook.core.accesslog.RequestIds;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.Map;
import java.util.logging.Level;
import java.util.logging.LogRecord;

import static org.assertj.core.api.Assertions.assertThat;

/** core's own lines (java.util.logging) in the one JSON format, with the request's ID and the run's context (Batch 32b). */
class JsonLogFormatterTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final JsonLogFormatter formatter = new JsonLogFormatter("bladebook-dev-consumer-change-notifier");

    @AfterEach
    void end() {
        RequestIds.end();
        LogContext.end();
    }

    private JsonNode format(LogRecord logRecord) {
        String line = formatter.format(logRecord);
        assertThat(line).endsWith("\n").doesNotContain("\n\n");
        return JSON.readTree(line);
    }

    @Test
    void aLineCarriesTheCurrentRequestIdAndRunContext() {
        RequestIds.begin("api-req-7");
        LogContext.begin("LessonsChanged", Map.of("coachId", "c1"));
        LogRecord logRecord = new LogRecord(Level.WARNING, "email not accepted, to be retried: {0}");
        logRecord.setParameters(new Object[]{"lesson-cancelled"});

        JsonNode line = format(logRecord);
        assertThat(line.get("level").asString()).isEqualTo("WARN");
        assertThat(line.get("function").asString()).isEqualTo("bladebook-dev-consumer-change-notifier");
        assertThat(line.get("requestId").asString()).isEqualTo("api-req-7");
        assertThat(line.get("eventType").asString()).isEqualTo("LessonsChanged");
        assertThat(line.get("ids").get("coachId").asString()).isEqualTo("c1");
        assertThat(line.get("message").asString()).isEqualTo("email not accepted, to be retried: lesson-cancelled");
    }

    @Test
    void levelsAreNamedTheSameWayAsTheApis() {
        assertThat(JsonLogFormatter.level(Level.SEVERE)).isEqualTo("ERROR");
        assertThat(JsonLogFormatter.level(Level.WARNING)).isEqualTo("WARN");
        assertThat(JsonLogFormatter.level(Level.INFO)).isEqualTo("INFO");
        assertThat(JsonLogFormatter.level(Level.FINE)).isEqualTo("DEBUG");
    }

    @Test
    void aLibrarysErrorKeepsItsTypeNotItsMessage() {
        LogRecord logRecord = new LogRecord(Level.WARNING, "email refused by SES, not retried: signup-declined");
        logRecord.setThrown(LogLineTest.fromALibrary(new IllegalStateException("Email address is not verified: grace@example.com")));
        JsonNode line = format(logRecord);
        assertThat(line.toString()).doesNotContain("grace@example.com");
        assertThat(line.get("error").get("type").asString()).isEqualTo("java.lang.IllegalStateException");
    }
}
