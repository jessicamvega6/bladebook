package com.bladebook.api.client.security;

import com.amazonaws.serverless.proxy.RequestReader;
import com.amazonaws.serverless.proxy.model.AwsProxyRequestContext;
import com.bladebook.core.accesslog.RequestIds;
import com.bladebook.core.logging.RequestLine;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.util.UUID;

/**
 * Starts the request's correlation ID (ADR-010 d8, Batch 32b) before anything else runs, so every item the request
 * writes, every log line and every error body carries it, {@link OriginCheck}'s refusal included.
 */
@Configuration
public class RequestIdFilter {

    private static final Logger LOG = LoggerFactory.getLogger(RequestIdFilter.class);

    @Bean
    FilterRegistrationBean<OncePerRequestFilter> requestIdFilterRegistration() {
        FilterRegistrationBean<OncePerRequestFilter> registration = new FilterRegistrationBean<>(filter());
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE); // first of all; OriginCheck, then AccessLogging, follow
        return registration;
    }

    static OncePerRequestFilter filter() {
        return new OncePerRequestFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                    throws ServletException, IOException {
                RequestIds.begin(requestId(request));
                long started = System.nanoTime();
                try {
                    chain.doFilter(request, response);
                } finally {
                    // The request's one line, with its ID (owner, 2026-12-17): StreamLambdaHandler turns the library's off.
                    LOG.info(RequestLine.message(request.getMethod(), route(request), response.getStatus(),
                            (System.nanoTime() - started) / 1_000_000));
                    RequestIds.end();
                }
            }
        };
    }

    /** The matched route's pattern, so no ID or code from the path is logged; else the path, never the query string. */
    static String route(HttpServletRequest request) {
        return request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE) instanceof String pattern
                ? pattern : request.getRequestURI();
    }

    /** API Gateway's request ID, as its own access log records it; locally a new one. */
    static String requestId(HttpServletRequest request) {
        if (request.getAttribute(RequestReader.API_GATEWAY_CONTEXT_PROPERTY) instanceof AwsProxyRequestContext context
                && context.getRequestId() != null) {
            return context.getRequestId();
        }
        return "local-" + UUID.randomUUID();
    }
}
