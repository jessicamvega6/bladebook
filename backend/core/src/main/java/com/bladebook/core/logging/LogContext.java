package com.bladebook.core.logging;

import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * What a consumer run's log lines carry besides the request's ID (ADR-MASTER section 19, Batch 32b): its event type and the
 * internal IDs of what it's about. Internal IDs only: anything else is refused, so a name or an address can't get in here.
 */
public final class LogContext {

    /** The kinds of ID a log line may carry: random identifiers, never personal data. */
    public static final Set<String> INTERNAL_IDS = Set.of("coachId", "clientId", "studentId", "seatId", "batchId", "lessonId",
            "seriesId", "ticketId");

    private record Context(String eventType, Map<String, String> ids) {
    }

    private static final ThreadLocal<Context> CURRENT = new ThreadLocal<>();

    private LogContext() {
    }

    /** Starts a run's context. Pair with {@link #end()} in a {@code finally}. */
    public static void begin(String eventType, Map<String, String> ids) {
        for (String kind : ids.keySet()) {
            if (!INTERNAL_IDS.contains(kind)) {
                throw new IllegalArgumentException(kind + " isn't an internal ID; a log line can't carry it");
            }
        }
        CURRENT.set(new Context(eventType, Map.copyOf(new TreeMap<>(ids))));
    }

    public static String eventType() {
        Context context = CURRENT.get();
        return context == null ? null : context.eventType();
    }

    public static Map<String, String> ids() {
        Context context = CURRENT.get();
        return context == null ? Map.of() : context.ids();
    }

    public static void end() {
        CURRENT.remove();
    }
}
