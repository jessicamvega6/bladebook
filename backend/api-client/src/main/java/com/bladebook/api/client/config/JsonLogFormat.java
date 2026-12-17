package com.bladebook.api.client.config;

import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxy;
import com.bladebook.core.accesslog.RequestIds;
import com.bladebook.core.logging.LogContext;
import com.bladebook.core.logging.LogLine;
import org.springframework.boot.logging.structured.StructuredLogFormatter;

/**
 * api-client's lines, Spring's and core's alike, in the one JSON format (ADR-010 d8, Batch 32b), with the request's correlation
 * ID: {@code logging.structured.format.console} in {@code application.properties} names this class. core's
 * {@code java.util.logging} lines reach it through Spring Boot's bridge. An error gives its type, never its message.
 */
public class JsonLogFormat implements StructuredLogFormatter<ILoggingEvent> {

    private static final String FUNCTION = function();

    private static String function() {
        String fn = System.getenv("AWS_LAMBDA_FUNCTION_NAME");
        return fn == null || fn.isBlank() ? "api-client" : fn;
    }

    @Override
    public String format(ILoggingEvent event) {
        Throwable error = event.getThrowableProxy() instanceof ThrowableProxy proxy ? proxy.getThrowable() : null;
        return LogLine.json(event.getInstant(), event.getLevel().toString(), FUNCTION, RequestIds.current(), LogContext.eventType(),
                LogContext.ids(), event.getFormattedMessage(), error) + "\n";
    }
}
