package com.bladebook.core.logging;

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
 * <p>An error gives its type and where it was thrown, its causes' too, but <b>never its message</b>: a message can hold
 * personal data (SES's refusal names the address it refused), and the denylist can't see inside it.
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

    private static void putIfKnown(ObjectNode n, String field, String value) {
        if (value != null && !value.isBlank()) {
            n.put(field, value);
        }
    }

    private static ObjectNode error(Throwable t, int depth) {
        ObjectNode e = JSON.createObjectNode();
        e.put("type", t.getClass().getName());
        ArrayNode at = e.putArray("at");
        StackTraceElement[] frames = t.getStackTrace();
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
