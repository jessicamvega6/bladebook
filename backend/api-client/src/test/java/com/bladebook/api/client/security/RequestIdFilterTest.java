package com.bladebook.api.client.security;

import com.amazonaws.serverless.proxy.RequestReader;
import com.amazonaws.serverless.proxy.model.AwsProxyRequestContext;
import com.bladebook.core.accesslog.RequestIds;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The request's correlation ID starts before anything else runs, so every error body can carry it (Batch 32b). */
class RequestIdFilterTest {

    private List<String> seenDuring(MockHttpServletRequest request) throws Exception {
        List<String> seen = new ArrayList<>();
        RequestIdFilter.filter().doFilter(request, new MockHttpServletResponse(), (req, res) -> seen.add(RequestIds.current()));
        return seen;
    }

    @Test
    void onAwsItIsApiGatewaysRequestIdForTheWholeRequest() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
        AwsProxyRequestContext context = new AwsProxyRequestContext();
        context.setRequestId("gw-req-1");
        request.setAttribute(RequestReader.API_GATEWAY_CONTEXT_PROPERTY, context);

        assertThat(seenDuring(request)).containsExactly("gw-req-1");
        assertThat(RequestIds.current()).isNull(); // ended with the request
    }

    @Test
    void locallyItIsANewOneEachRequest() throws Exception {
        List<String> first = seenDuring(new MockHttpServletRequest("GET", "/api/x"));
        List<String> second = seenDuring(new MockHttpServletRequest("GET", "/api/x"));
        assertThat(first.get(0)).startsWith("local-");
        assertThat(second.get(0)).startsWith("local-").isNotEqualTo(first.get(0));
    }
}
