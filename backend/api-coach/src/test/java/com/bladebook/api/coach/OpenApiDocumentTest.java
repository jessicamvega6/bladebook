package com.bladebook.api.coach;

import com.bladebook.api.coach.security.TestTokenStub;
import com.bladebook.core.auth.SessionCheck;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import org.junit.jupiter.api.Test;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springdoc.core.customizers.OperationCustomizer;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;

/**
 * api-coach's OpenAPI document, generated from the code and committed as {@code docs/api/api-coach.openapi.yaml}
 * (ADR-013, amended 2026-11-25 and 2026-12-01). springdoc is a test dependency only, so no deployed API serves it. The
 * document is made deterministic: keys sorted, a fixed server, the local profile's routes left out, both sign-in parts
 * described (D1), the public routes marked as needing no sign-in (D2), and no generic error responses (D3).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "springdoc.api-docs.enabled=true",
        "springdoc.writer-with-order-by-keys=true",
        "springdoc.writer-with-default-pretty-printer=true",
        "springdoc.paths-to-exclude=/api/*/local/**",
        "springdoc.override-with-generic-response=false",
        "springdoc.default-produces-media-type=application/json",
})
@ActiveProfiles({"local", "stub-tokens"})
class OpenApiDocumentTest {

    /** The committed document, from this module's folder (Maven runs the tests there). */
    static final Path FILE = Path.of("..", "..", "docs", "api", "api-coach.openapi.yaml");

    /** The routes SecurityConfig opens without a sign-in, by method and path. */
    static final Set<String> PUBLIC = Set.of("GET /api/coach/health", "POST /api/coach/support-tickets");

    static final String DESCRIPTION = """
            BladeBook's coach API (api-coach), used by the coach website and its rinkside page. Generated from the code \
            by a test and committed (ADR-013); don't edit it by hand.

            **Signing in.** Every route needs both parts of the Cognito sign-in unless it says otherwise: the ID token \
            as a bearer token and the access token in `X-BladeBook-Access` (ADR-023). The ID token must carry the \
            `Coach` group and the coach website's app client.

            **Errors.** Each route lists only its success response. Every error has the same body: \
            `{"error": "<CODE>", "message": "<text for the person>"}`. A token that isn't a coach's is **403**. A \
            **401** with `SIGN_IN_AGAIN` means the password was entered more than 60 minutes ago (4 hours on \
            `/api/coach/rinkside/…`) or the session has been signed out; `SIGN_IN_TO_SAVE` means a schedule save needs \
            the password entered in the last 15 minutes (ADR-023 d4, d6). A rejected request is **400** and a clash \
            with the stored state **409**, each with its code.
            """;

    @DynamicPropertySource
    static void dynamo(DynamicPropertyRegistry registry) {
        LocalDynamo.register(registry);
    }

    @TestConfiguration
    static class Document {

        @Bean
        OpenAPI bladebookOpenApi() {
            return new OpenAPI()
                    .info(new Info().title("BladeBook api-coach").version("mvp").description(DESCRIPTION))
                    .servers(List.of(new Server().url("https://app.bladebook.org")
                            .description("The coach website's host; CloudFront sends /api/* to the API (ADR-019)")))
                    .components(new Components()
                            .addSecuritySchemes("idToken", new SecurityScheme().type(SecurityScheme.Type.HTTP)
                                    .scheme("bearer").bearerFormat("JWT").description("The Cognito ID token"))
                            .addSecuritySchemes("accessToken", new SecurityScheme().type(SecurityScheme.Type.APIKEY)
                                    .in(SecurityScheme.In.HEADER).name(SessionCheck.HEADER)
                                    .description("The Cognito access token from the same sign-in")))
                    .addSecurityItem(new SecurityRequirement().addList("idToken").addList("accessToken"));
        }

        /**
         * Each operation named after its controller and method ({@code schedule_cancel}), so two methods with one name
         * don't get springdoc's {@code _1} suffix in whatever order the controllers happen to be found on this machine.
         */
        @Bean
        OperationCustomizer operationIds() {
            return (op, handler) -> {
                String type = handler.getBeanType().getSimpleName().replaceFirst("Controller$", "");
                return op.operationId(Character.toLowerCase(type.charAt(0)) + type.substring(1) + "_" + handler.getMethod().getName());
            };
        }

        /** The public routes need no sign-in (D2). */
        @Bean
        OpenApiCustomizer publicRoutes() {
            return api -> api.getPaths().forEach((path, item) -> item.readOperationsMap().forEach((method, op) -> {
                if (PUBLIC.contains(method + " " + path)) {
                    op.setSecurity(List.of());
                }
            }));
        }
    }

    @LocalServerPort
    int port;

    @Autowired
    TestTokenStub stub;

    @Test
    void theCommittedDocumentMatchesTheCode() throws Exception {
        String token = stub.coachToken("openapi@example.com");
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/v3/api-docs.yaml"))
                .header("Authorization", "Bearer " + token)
                .header(SessionCheck.HEADER, stub.accessToken(token))
                .build();
        HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        String generated = response.body().replace("\r\n", "\n").stripTrailing() + "\n";

        if (Boolean.getBoolean("openapi.update")) {
            Files.createDirectories(FILE.getParent());
            Files.writeString(FILE, generated);
            return;
        }
        String committed = Files.exists(FILE) ? Files.readString(FILE) : "";
        if (!generated.equals(committed)) {
            fail(firstDifference(committed, generated));
        }
    }

    /** Names the first line that differs and how to update the file, rather than printing both documents. */
    static String firstDifference(String committed, String generated) {
        String[] committedLines = committed.split("\n", -1);
        String[] generatedLines = generated.split("\n", -1);
        int line = 0;
        while (line < committedLines.length && line < generatedLines.length
                && committedLines[line].equals(generatedLines[line])) {
            line++;
        }
        return "docs/api/api-coach.openapi.yaml doesn't match the code (ADR-013). First difference at line " + (line + 1)
                + ":\n  committed: " + (line < committedLines.length ? committedLines[line] : "<end of file>")
                + "\n  generated: " + (line < generatedLines.length ? generatedLines[line] : "<end of file>")
                + "\nUpdate it from backend/ with: ./mvnw verify -Dopenapi.update=true"
                + " (or just this test: ./mvnw -pl api-coach -am test -Dtest=OpenApiDocumentTest"
                + " -Dsurefire.failIfNoSpecifiedTests=false -Dopenapi.update=true), then commit the file.";
    }
}
