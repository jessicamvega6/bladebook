package com.bladebook.api.client;

import com.amazonaws.serverless.exceptions.ContainerInitializationException;
import com.amazonaws.serverless.proxy.model.AwsProxyRequest;
import com.amazonaws.serverless.proxy.model.AwsProxyResponse;
import com.amazonaws.serverless.proxy.spring.SpringBootLambdaContainerHandler;
import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.RequestStreamHandler;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Lambda entry point for api-client. API Gateway is a REST API (ADR-019), so requests
 * arrive in the AWS proxy format.
 */
public class StreamLambdaHandler implements RequestStreamHandler {

    private static final SpringBootLambdaContainerHandler<AwsProxyRequest, AwsProxyResponse> HANDLER;

    static {
        try {
            HANDLER = SpringBootLambdaContainerHandler.getAwsProxyHandler(ApiClientApplication.class);
            // Its own line per request held the caller's address, the user's ID, the page's address and the browser, with
            // no request ID; RequestIdFilter writes the request's line instead (owner, 2026-12-17; Batch 32b).
            HANDLER.setLogFormatter(null);
        } catch (ContainerInitializationException error) {
            throw new IllegalStateException("Could not start api-client", error);
        }
    }

    @Override
    public void handleRequest(InputStream input, OutputStream output, Context context) throws IOException {
        HANDLER.proxyStream(input, output, context);
    }
}
