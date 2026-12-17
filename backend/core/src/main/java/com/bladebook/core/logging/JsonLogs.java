package com.bladebook.core.logging;

import java.io.PrintStream;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogManager;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

/**
 * Makes a function's {@code java.util.logging} lines JSON (Batch 32b): the root logger's handlers are replaced by one that
 * writes each line, formatted by {@link JsonLogFormatter}, to standard output, which Lambda sends to the function's log
 * group. The event consumers and scheduled jobs call it once per container; the APIs format through Spring Boot instead.
 */
public final class JsonLogs {

    private JsonLogs() {
    }

    /** On Lambda: the function's name from its environment, standard output. */
    public static void install() {
        String function = System.getenv("AWS_LAMBDA_FUNCTION_NAME");
        install(function == null ? "local" : function, System.out);
    }

    static synchronized void install(String function, PrintStream out) {
        Logger root = LogManager.getLogManager().getLogger("");
        for (Handler handler : root.getHandlers()) {
            root.removeHandler(handler);
        }
        JsonLogFormatter formatter = new JsonLogFormatter(function);
        root.addHandler(new Handler() {
            @Override
            public void publish(LogRecord logRecord) {
                if (isLoggable(logRecord)) {
                    out.print(formatter.format(logRecord));
                    out.flush();
                }
            }

            @Override
            public void flush() {
                out.flush();
            }

            @Override
            public void close() {
                flush();
            }
        });
        root.setLevel(Level.INFO);
    }
}
