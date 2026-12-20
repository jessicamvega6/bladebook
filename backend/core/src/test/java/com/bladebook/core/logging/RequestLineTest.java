package com.bladebook.core.logging;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** An API's one line per request: method, route, status and time taken, nothing else (owner, 2026-12-17). */
class RequestLineTest {

    @Test
    void itIsTheMethodRouteStatusAndTimeTaken() {
        assertThat(RequestLine.message("PUT", "/api/coach/schedule", 200, 87)).isEqualTo("PUT /api/coach/schedule 200 in 87 ms");
    }
}
