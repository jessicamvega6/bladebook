package com.bladebook.core.logging;

import software.amazon.awssdk.awscore.exception.AwsErrorDetails;
import software.amazon.awssdk.awscore.exception.AwsServiceException;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.time.Instant;
import java.util.Map;
import java.util.TreeMap;

/**
 * The one JSON log format (ADR-010 d8, ADR-MASTER section 19, Batch 32b): time, level, function, {@code requestId}, event
 * type, internal IDs only, and the message, one line each. What isn't known is left out.
 *
 * <p>An error gives its type and where it was thrown, and its causes' too. <b>Its message only if BladeBook threw it</b>
 * (its first frame is in {@code com.bladebook}): those are written in our code, where {@code LogDenylistTest} reads them.
 * A library's message can hold personal data (SES's refusal names the address it refused), so it's left out; an AWS
 * error gives its service, error code, HTTP status and AWS request ID instead, which never do (owner, 2026-12-16).
 */
public final class LogLine {

    static final int MAX_FRAMES = 30;
    private static final int MAX_CAUSES = 5;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private LogLine() {
    }

    public static String json(Instant time, String level, String function, String requestId, String eventType,
                              Map<String, String> ids, String message, Throwable error) {
        ObjectNode n = JSON.createObjectNode();
        n.put("time", time.toString());
        n.put("level", level);
        putIfKnown(n, "function", function);
        putIfKnown(n, "requestId", requestId);
        putIfKnown(n, "eventType", eventType);
        if (ids != null && !ids.isEmpty()) {
            ObjectNode i = n.putObject("ids");
            new TreeMap<>(ids).forEach(i::put);
        }
        n.put("message", message == null ? "" : message);
        if (error != null) {
            n.set("error", error(error, 0));
        }
        return JSON.writeValueAsString(n);
    }

    /** Thrown by BladeBook's own code: the error was made in a {@code com.bladebook} class. */
    static boolean thrownByBladeBook(StackTraceElement[] frames) {
        return frames.length > 0 && frames[0].getClassName().startsWith("com.bladebook.");
    }

    private static void putIfKnown(ObjectNode n, String field, String value) {
        if (value != null && !value.isBlank()) {
            n.put(field, value);
        }
    }

    private static ObjectNode error(Throwable t, int depth) {
        ObjectNode e = JSON.createObjectNode();
        e.put("type", t.getClass().getName());
        StackTraceElement[] frames = t.getStackTrace();
        if (thrownByBladeBook(frames) && t.getMessage() != null) {
            e.put("message", t.getMessage());
        }
        if (t instanceof AwsServiceException a) {
            ObjectNode aws = e.putObject("aws");
            AwsErrorDetails d = a.awsErrorDetails();
            if (d != null) {
                putIfKnown(aws, "service", d.serviceName());
                putIfKnown(aws, "code", d.errorCode());
            }
            aws.put("status", a.statusCode());
            putIfKnown(aws, "requestId", a.requestId());
        }
        ArrayNode at = e.putArray("at");
        for (int i = 0; i < Math.min(frames.length, MAX_FRAMES); i++) {
            StackTraceElement f = frames[i];
            at.add(f.getClassName() + "." + f.getMethodName() + (f.getLineNumber() > 0 ? ":" + f.getLineNumber() : ""));
        }
        if (t.getCause() != null && t.getCause() != t && depth < MAX_CAUSES) {
            e.set("cause", error(t.getCause(), depth + 1));
        }
        return e;
    }
}
