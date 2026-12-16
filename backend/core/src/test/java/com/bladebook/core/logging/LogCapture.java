package com.bladebook.core.logging;

import com.bladebook.core.accesslog.RequestIds;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

/** Test helper: what a logger's lines carry, noted as each is written. Close it after. */
public final class LogCapture extends Handler implements AutoCloseable {

    /** One line: its message and the request ID, event type and IDs it went out with. */
    public record Seen(String message, String requestId, String eventType, Map<String, String> ids) {
    }

    public final List<Seen> lines = new CopyOnWriteArrayList<>();
    private final Logger logger;

    private LogCapture(Logger logger) {
        this.logger = logger;
    }

    public static LogCapture on(Class<?> type) {
        LogCapture capture = new LogCapture(Logger.getLogger(type.getName()));
        capture.logger.addHandler(capture);
        return capture;
    }

    @Override
    public void publish(LogRecord logRecord) {
        lines.add(new Seen(new JsonLogFormatter("test").formatMessage(logRecord), RequestIds.current(), LogContext.eventType(),
                LogContext.ids()));
    }

    @Override
    public void flush() {
    }

    @Override
    public void close() {
        logger.removeHandler(this);
    }
}
