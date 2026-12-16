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
        ObjectNode line = JSON.createObjectNode();
        line.put("time", time.toString());
        line.put("level", level);
        putIfKnown(line, "function", function);
        putIfKnown(line, "requestId", requestId);
        putIfKnown(line, "eventType", eventType);
        if (ids != null && !ids.isEmpty()) {
            ObjectNode idsNode = line.putObject("ids");
            new TreeMap<>(ids).forEach(idsNode::put);
        }
        line.put("message", message == null ? "" : message);
        if (error != null) {
            line.set("error", error(error, 0));
        }
        return JSON.writeValueAsString(line);
    }

    /** Thrown by BladeBook's own code: the error was made in a {@code com.bladebook} class. */
    static boolean thrownByBladeBook(StackTraceElement[] frames) {
        return frames.length > 0 && frames[0].getClassName().startsWith("com.bladebook.");
    }

    private static void putIfKnown(ObjectNode node, String field, String value) {
        if (value != null && !value.isBlank()) {
            node.put(field, value);
        }
    }

    private static ObjectNode error(Throwable throwable, int depth) {
        ObjectNode errorNode = JSON.createObjectNode();
        errorNode.put("type", throwable.getClass().getName());
        StackTraceElement[] frames = throwable.getStackTrace();
        if (thrownByBladeBook(frames) && throwable.getMessage() != null) {
            errorNode.put("message", throwable.getMessage());
        }
        if (throwable instanceof AwsServiceException awsError) {
            ObjectNode aws = errorNode.putObject("aws");
            AwsErrorDetails details = awsError.awsErrorDetails();
            if (details != null) {
                putIfKnown(aws, "service", details.serviceName());
                putIfKnown(aws, "code", details.errorCode());
            }
            aws.put("status", awsError.statusCode());
            putIfKnown(aws, "requestId", awsError.requestId());
        }
        ArrayNode at = errorNode.putArray("at");
        for (int frameIndex = 0; frameIndex < Math.min(frames.length, MAX_FRAMES); frameIndex++) {
            StackTraceElement frame = frames[frameIndex];
            String line = frame.getLineNumber() > 0 ? ":" + frame.getLineNumber() : "";
            at.add(frame.getClassName() + "." + frame.getMethodName() + line);
        }
        if (throwable.getCause() != null && throwable.getCause() != throwable && depth < MAX_CAUSES) {
            errorNode.set("cause", error(throwable.getCause(), depth + 1));
        }
        return errorNode;
    }
}
