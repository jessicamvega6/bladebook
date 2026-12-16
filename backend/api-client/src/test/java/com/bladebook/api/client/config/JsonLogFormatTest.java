package com.bladebook.api.client.config;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;
import com.bladebook.core.accesslog.RequestIds;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

/** api-client's lines in the one JSON format, with the request's correlation ID (Batch 32b). */
class JsonLogFormatTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final Logger logger = new LoggerContext().getLogger("com.bladebook.test");

    @AfterEach
    void end() {
        RequestIds.end();
    }

    private JsonNode format(LoggingEvent event) {
        String line = new JsonLogFormat().format(event);
        assertThat(line).endsWith("\n");
        assertThat(line.strip()).doesNotContain("\n");
        return JSON.readTree(line);
    }

    @Test
    void aLineCarriesTheRequestsIdLevelAndMessage() {
        RequestIds.begin("api-req-7");
        JsonNode line = format(new LoggingEvent("x", logger, Level.WARN, "Unhandled {}", null, new Object[]{"java.lang.Thing"}));
        assertThat(line.get("level").asString()).isEqualTo("WARN");
        assertThat(line.get("function").asString()).isEqualTo("api-client");
        assertThat(line.get("requestId").asString()).isEqualTo("api-req-7");
        assertThat(line.get("message").asString()).isEqualTo("Unhandled java.lang.Thing");
    }

    @Test
    void aLibrarysErrorKeepsItsTypeNotItsMessage() {
        IllegalStateException fromALibrary = new IllegalStateException("to grace@example.com");
        fromALibrary.setStackTrace(new StackTraceElement[]{new StackTraceElement("org.example.Lib", "call", "Lib.java", 3)});
        JsonNode line = format(new LoggingEvent("x", logger, Level.ERROR, "failed", fromALibrary, null));
        assertThat(line.toString()).doesNotContain("grace@example.com");
        assertThat(line.get("error").get("type").asString()).isEqualTo("java.lang.IllegalStateException");
        assertThat(line.has("requestId")).isFalse(); // outside a request
    }
}
