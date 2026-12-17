package com.bladebook.api.client.exception;

import com.bladebook.core.accesslog.RequestIds;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Every error body the API writes (Batch 32b, ruling 4): {@code error}, {@code message}, {@code field} when one is to
 * blame, and the request's {@code requestId}, so a reference the website shows finds the request in the logs. The
 * exception handler returns {@link #of}; a filter that answers before any controller writes it with {@link #write}.
 */
public final class ErrorBody {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private ErrorBody() {
    }

    public static Map<String, String> of(String error, String message, String field) {
        Map<String, String> body = new LinkedHashMap<>();
        body.put("error", error);
        body.put("message", message);
        if (field != null) {
            body.put("field", field);
        }
        String requestId = RequestIds.current();
        if (requestId != null) {
            body.put("requestId", requestId);
        }
        return body;
    }

    public static void write(HttpServletResponse response, int status, String error, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.getWriter().write(JSON.writeValueAsString(of(error, message, null)));
    }
}
