package com.bladebook.core.logging;

/**
 * The one line each API writes per request (owner, 2026-12-17; Batch 32b), in place of aws-serverless-java-container's
 * Apache-format line. That one held the caller's address, the user's ID, the page's address ({@code Referer}, query string
 * and all) and the browser ({@code User-Agent}), and carried no {@code requestId}. This holds the method, the route, the
 * status and the time taken; the line around it carries the {@code requestId}.
 *
 * <p>The route is the matched pattern ({@code /api/client/coach-codes/{code}}), so no ID or code from the path is in it;
 * a request no route matched gives its path, never its query string.
 */
public final class RequestLine {

    private RequestLine() {
    }

    public static String message(String method, String route, int status, long millis) {
        return method + " " + route + " " + status + " in " + millis + " ms";
    }
}
