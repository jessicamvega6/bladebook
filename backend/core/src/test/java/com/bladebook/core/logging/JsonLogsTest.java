package com.bladebook.core.logging;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.logging.Handler;
import java.util.logging.LogManager;
import java.util.logging.Logger;

import static org.assertj.core.api.Assertions.assertThat;

/** A consumer's or job's function writes core's lines as JSON, one per line, to standard output (Batch 32b). */
class JsonLogsTest {

    private final Logger root = LogManager.getLogManager().getLogger("");
    private final Handler[] before = root.getHandlers();

    @AfterEach
    void restore() {
        for (Handler handler : root.getHandlers()) {
            root.removeHandler(handler);
        }
        for (Handler handler : before) {
            root.addHandler(handler);
        }
    }

    @Test
    void afterInstallEachLineIsJsonOnTheGivenStreamAndNothingElseWritesIt() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        JsonLogs.install("bladebook-dev-consumer-invite", new PrintStream(out, true, StandardCharsets.UTF_8));
        JsonLogs.install("bladebook-dev-consumer-invite", new PrintStream(out, true, StandardCharsets.UTF_8)); // twice: one handler

        Logger.getLogger("com.bladebook.test").info("hello");

        String written = out.toString(StandardCharsets.UTF_8);
        assertThat(written.lines()).hasSize(1);
        assertThat(written).startsWith("{").contains("\"message\":\"hello\"")
                .contains("\"function\":\"bladebook-dev-consumer-invite\"");
        assertThat(root.getHandlers()).hasSize(1);
    }
}
