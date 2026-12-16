package com.bladebook.api.client.security;

import com.amazonaws.serverless.proxy.RequestReader;
import com.amazonaws.serverless.proxy.model.AwsProxyRequestContext;
import com.bladebook.core.accesslog.RequestIds;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;

/**
 * Starts the request's correlation ID (ADR-010 d8, Batch 32b) before anything else runs, so every item the request
 * writes, every log line and every error body carries it, {@link OriginCheck}'s refusal included.
 */
@Configuration
public class RequestIdFilter {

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
                try {
                    chain.doFilter(request, response);
                } finally {
                    RequestIds.end();
                }
            }
        };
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
