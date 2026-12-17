package com.bladebook.api.client.exception;

import com.bladebook.core.accesslog.RequestIds;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

/** Every error body the API writes carries the request's ID (ADR-010 d8, Batch 32b ruling 4). */
class ErrorBodyTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @AfterEach
    void end() {
        RequestIds.end();
    }

    @Test
    void aBodyCarriesTheRequestsId() {
        RequestIds.begin("gw-req-1");
        assertThat(ErrorBody.of("INVALID", "Check the name.", "firstName"))
                .containsEntry("error", "INVALID").containsEntry("message", "Check the name.")
                .containsEntry("field", "firstName").containsEntry("requestId", "gw-req-1");
        assertThat(ErrorBody.of("SERVER", "Something went wrong.", null)).doesNotContainKey("field");
    }

    @Test
    void outsideARequestThereIsNoIdToGive() {
        assertThat(ErrorBody.of("SERVER", "x", null)).doesNotContainKey("requestId");
    }

    @Test
    void aFilterWritesTheSameBodyAsJson() throws Exception {
        RequestIds.begin("gw-req-2");
        MockHttpServletResponse response = new MockHttpServletResponse();
        ErrorBody.write(response, 503, "UNAVAILABLE", "Can't say \"yes\" right now.");

        assertThat(response.getStatus()).isEqualTo(503);
        assertThat(response.getContentType()).startsWith("application/json");
        JsonNode body = JSON.readTree(response.getContentAsString());
        assertThat(body.get("error").asString()).isEqualTo("UNAVAILABLE");
        assertThat(body.get("message").asString()).isEqualTo("Can't say \"yes\" right now.");
        assertThat(body.get("requestId").asString()).isEqualTo("gw-req-2");
    }
}
