package com.bladebook.core.accesslog;

/**
 * The correlation ID of the work this thread is doing (ADR-010 d8, ADR-MASTER section 19, Batch 32b): API Gateway's request
 * ID for an API request; the triggering record's {@code requestId} for an event consumer; {@code <function>:<Lambda request
 * ID>} for a scheduled job. {@link RequestIdStamp} writes it as {@code requestId} on every item, so the stream carries it on.
 *
 * <p>A Lambda container serves one request at a time; locally the API serves many on its own threads, hence a thread local.
 */
public final class RequestIds {

    private static final ThreadLocal<String> CURRENT = new ThreadLocal<>();

    private RequestIds() {
    }

    /** Starts work under {@code id}. Pair with {@link #end()} in a {@code finally}. */
    public static void begin(String id) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("a request ID is needed");
        }
        CURRENT.set(id);
    }

    /** The ID begun on this thread, or null outside any request. */
    public static String current() {
        return CURRENT.get();
    }

    public static void end() {
        CURRENT.remove();
    }

    /** A scheduled job's ID: its function name, a colon, then its Lambda request ID ({@code sched-drift-check:<id>}). */
    public static String forJob(String function, String lambdaRequestId) {
        return function + ":" + lambdaRequestId;
    }
}
