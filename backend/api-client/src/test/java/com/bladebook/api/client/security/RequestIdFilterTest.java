package com.bladebook.api.client.security;

import com.amazonaws.serverless.proxy.RequestReader;
import com.amazonaws.serverless.proxy.model.AwsProxyRequestContext;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.AppenderBase;
import com.bladebook.api.client.config.JsonLogFormat;
import com.bladebook.core.accesslog.RequestIds;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.slf4j.LoggerFactory;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerMapping;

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

    /** Each line as the function writes it, formatted as it's written, while the request's ID is still set. */
    private List<String> linesWrittenBy(MockHttpServletRequest request, int status) throws Exception {
        List<String> lines = new ArrayList<>();
        JsonLogFormat format = new JsonLogFormat();
        AppenderBase<ILoggingEvent> appender = new AppenderBase<>() {
            @Override
            protected void append(ILoggingEvent event) {
                lines.add(format.format(event));
            }
        };
        Logger logger = (Logger) LoggerFactory.getLogger(RequestIdFilter.class);
        appender.start();
        logger.addAppender(appender);
        try {
            RequestIdFilter.filter().doFilter(request, new MockHttpServletResponse(), (req, res) -> {
                ((MockHttpServletResponse) res).setStatus(status);
                req.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/client/coach-codes/{code}");
            });
        } finally {
            logger.detachAppender(appender);
        }
        return lines;
    }

    @Test
    void eachRequestWritesOneLineWithItsIdAndRouteAndNothingAboutThePerson() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/client/coach-codes/SKATE42");
        AwsProxyRequestContext context = new AwsProxyRequestContext();
        context.setRequestId("gw-req-2");
        request.setAttribute(RequestReader.API_GATEWAY_CONTEXT_PROPERTY, context);
        request.setRemoteAddr("203.0.113.7");
        request.addHeader("referer", "https://app.example/invite?code=SECRET");
        request.addHeader("user-agent", "Mozilla/5.0 (iPhone)");

        List<String> lines = linesWrittenBy(request, 404);

        assertThat(lines).hasSize(1);
        assertThat(lines.get(0))
                .contains("\"requestId\":\"gw-req-2\"")
                .contains("\"message\":\"GET /api/client/coach-codes/{code} 404 in ")
                .doesNotContain("SKATE42", "203.0.113.7", "SECRET", "invite", "iPhone");
    }

    @Test
    void aRequestNoRouteMatchedGivesItsPathButNeverItsQueryString() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/nowhere");
        request.setQueryString("email=someone@example.com");
        assertThat(RequestIdFilter.route(request)).isEqualTo("/api/nowhere");
    }
}
