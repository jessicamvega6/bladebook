package com.bladebook.core.logging;

import com.bladebook.core.accesslog.RequestIds;

import java.util.logging.Formatter;
import java.util.logging.Level;
import java.util.logging.LogRecord;

/**
 * core's own lines ({@code java.util.logging}) in the one JSON format (Batch 32b), with the current request's ID and run
 * context. A handler formats on the thread that logged, so both are the logging thread's.
 */
public final class JsonLogFormatter extends Formatter {

    private final String function;

    public JsonLogFormatter(String function) {
        this.function = function;
    }

    @Override
    public String format(LogRecord r) {
        return LogLine.json(r.getInstant(), level(r.getLevel()), function, RequestIds.current(), LogContext.eventType(),
                LogContext.ids(), formatMessage(r), r.getThrown()) + "\n";
    }

    /** The same level names the APIs' lines use. */
    static String level(Level l) {
        int v = l.intValue();
        if (v >= Level.SEVERE.intValue()) {
            return "ERROR";
        }
        if (v >= Level.WARNING.intValue()) {
            return "WARN";
        }
        if (v >= Level.INFO.intValue()) {
            return "INFO";
        }
        return "DEBUG";
    }
}
