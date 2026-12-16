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
    public String format(LogRecord logRecord) {
        return LogLine.json(logRecord.getInstant(), level(logRecord.getLevel()), function, RequestIds.current(),
                LogContext.eventType(), LogContext.ids(), formatMessage(logRecord), logRecord.getThrown()) + "\n";
    }

    /** The same level names the APIs' lines use. */
    static String level(Level javaLevel) {
        int value = javaLevel.intValue();
        if (value >= Level.SEVERE.intValue()) {
            return "ERROR";
        }
        if (value >= Level.WARNING.intValue()) {
            return "WARN";
        }
        if (value >= Level.INFO.intValue()) {
            return "INFO";
        }
        return "DEBUG";
    }
}
