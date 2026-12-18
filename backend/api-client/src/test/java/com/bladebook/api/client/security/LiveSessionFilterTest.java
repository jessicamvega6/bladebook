package com.bladebook.api.client.security;

import com.bladebook.api.client.LocalDynamo;
import com.bladebook.core.auth.SessionCheck;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ADR-023, amended 2026-11-25 (G-34): a signed-out session stops working at once. A revoked access token gets 401 on
 * every route; another person's, another app client's, an ID token in its place, or none gets 401; Cognito
 * unavailable gets 503, never a pass.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"local", "stub-tokens"})
class LiveSessionFilterTest {

    @DynamicPropertySource
    static void dynamo(DynamicPropertyRegistry registry) {
        LocalDynamo.register(registry);
    }

    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String SOME_ROUTE = "/api/client/me";
    /** Open without a token: the health check, the coach-code lookup before sign-up, and the tests' own token route. */
    private static final Set<String> OPEN = Set.of("/api/client/health", "/api/client/coach-codes/{code}", StubTokenController.PATH);

    @LocalServerPort
    int port;

    @Autowired
    TestTokenStub stub;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    record Res(int status, String body) {
    }

    @AfterEach
    void cognitoBack() {
        stub.cognitoDown(false);
    }

    private Res call(String method, String path, String idToken, String accessToken) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .method(method, HttpRequest.BodyPublishers.noBody());
        if (idToken != null) {
            b.header("Authorization", "Bearer " + idToken);
        }
        if (accessToken != null) {
            b.header(SessionCheck.HEADER, accessToken);
        }
        HttpResponse<String> r = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
        return new Res(r.statusCode(), r.body());
    }

    private static String newEmail() {
        return "family-" + UUID.randomUUID() + "@example.com";
    }

    /** Every route this API serves, as "METHOD path", with each path variable filled in. */
    private Set<String> routes() {
        Set<String> out = new TreeSet<>();
        for (RequestMappingInfo info : mappings.getHandlerMethods().keySet()) {
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            for (String pattern : info.getPatternValues()) {
                if (OPEN.contains(pattern)) {
                    continue;
                }
                String path = pattern.replaceAll("\\{[^}]+}", "x");
                for (RequestMethod m : methods.isEmpty() ? Set.of(RequestMethod.GET) : methods) {
                    out.add(m.name() + " " + path);
                }
            }
        }
        return out;
    }

    @Test
    void aLiveSessionPasses() throws Exception {
        String id = stub.familyToken(newEmail());
        Res r = call("GET", SOME_ROUTE, id, stub.accessToken(id));
        assertThat(r.status()).isEqualTo(404); // no profile yet: past both checks
    }

    @Test
    void aSignedOutSessionGets401OnEveryRoute() throws Exception {
        String email = newEmail();
        String id = stub.familyToken(email);
        String access = stub.accessToken(id);
        assertThat(call("GET", SOME_ROUTE, id, access).status()).isEqualTo(404);

        stub.signOut(email);
        Set<String> routes = routes();
        assertThat(routes).hasSizeGreaterThan(20);
        List<String> passed = new ArrayList<>();
        for (String route : routes) {
            String[] mp = route.split(" ", 2);
            Res r = call(mp[0], mp[1], id, access);
            if (r.status() != 401 || !r.body().contains("\"SIGNED_OUT\"")) {
                passed.add(route + " -> " + r.status());
            }
        }
        assertThat(passed).as("routes a signed-out session still reached").isEmpty();
    }

    @Value("${bladebook.auth.client-app-client-id}")
    String ownAppClient;

    /** Each route's answer to the same ID token and its access token, as "METHOD path -> status". */
    private List<String> answers(String id) throws Exception {
        String access = stub.accessToken(id);
        List<String> out = new ArrayList<>();
        for (String route : routes()) {
            String[] mp = route.split(" ", 2);
            Res r = call(mp[0], mp[1], id, access);
            out.add(route + " -> " + r.status() + (r.body().contains("This sign-in can't use the family website.") ? " refused" : ""));
        }
        return out;
    }

    @Test
    void aCoachWhoIsAlsoAParentSignedInOnTheFamilyWebsiteGetsPastTheGateOnEveryRoute() throws Exception {
        // Batch 33: a coach who is also a parent (Coach and Client) signed in on the family website. No route turns them
        // away for holding the other group; what each route then answers is its own business.
        String id = stub.token(newEmail(), List.of("Coach", "Client"), ownAppClient, Instant.now());
        List<String> answers = answers(id);
        assertThat(answers).hasSizeGreaterThan(5);
        assertThat(answers).filteredOn(answer -> answer.contains(" -> 401") || answer.contains(" refused"))
                .as("routes that turned away a token holding both groups").isEmpty();
    }

    @Test
    void anAccountWithOnlyTheOtherGroupIsRefusedOnEveryRoute() throws Exception {
        // The account Batch 33's question is asked of, before it says Yes. Also proves the check above can see a refusal.
        String id = stub.token(newEmail(), List.of("Coach"), ownAppClient, Instant.now());
        assertThat(answers(id)).allSatisfy(answer -> assertThat(answer).endsWith(" -> 403 refused"));
    }

    @Test
    void aCoachWhoIsAlsoAParentSignedInOnTheCoachWebsiteIsRefusedOnEveryRoute() throws Exception {
        // A coach who is also a parent signs in on the coach website and takes that token to the family API.
        // Every route on the family API must turn it away, even though the account is in the Client group.
        // Both groups don't make the other website's token good here: the app client still decides (ADR-023 d9).
        String id = stub.token(newEmail(), List.of("Coach", "Client"), "coach-app-client", Instant.now());
        assertThat(answers(id)).allSatisfy(answer -> assertThat(answer).matches(".* -> (401|403)( refused)?"));
    }

    @Test
    void signingInAgainWorksAgain() throws Exception {
        String email = newEmail();
        String id = stub.familyToken(email);
        stub.signOut(email);
        assertThat(call("GET", SOME_ROUTE, id, stub.accessToken(id)).status()).isEqualTo(401);
        stub.signIn(email);
        assertThat(call("GET", SOME_ROUTE, id, stub.accessToken(id)).status()).isEqualTo(404);
    }

    @Test
    void noAccessTokenGets401() throws Exception {
        Res response = call("GET", SOME_ROUTE, stub.familyToken(newEmail()), null);
        assertThat(response.status()).isEqualTo(401);
        assertThat(response.body()).contains("\"SIGNED_OUT\"");
        assertThat(response.body()).contains("\"requestId\":\"local-"); // Batch 32b
    }

    @Test
    void anotherPersonsAccessTokenGets401() throws Exception {
        String mine = stub.familyToken(newEmail());
        String theirs = stub.familyToken(newEmail());
        assertThat(call("GET", SOME_ROUTE, mine, stub.accessToken(theirs)).status()).isEqualTo(401);
    }

    @Test
    void theOtherWebsitesAccessTokenGets401() throws Exception {
        String email = newEmail();
        String id = stub.familyToken(email);
        // The same person's access token from another app client (the coach website's).
        String other = stub.accessToken(stub.token(email, List.of("Client"), "coach-app-client", Instant.now()));
        assertThat(call("GET", SOME_ROUTE, id, other).status()).isEqualTo(401);
    }

    @Test
    void anIdTokenInItsPlaceGets401() throws Exception {
        String id = stub.familyToken(newEmail());
        assertThat(call("GET", SOME_ROUTE, id, id).status()).isEqualTo(401);
    }

    @Test
    void aForgedAccessTokenGets401() throws Exception {
        String id = stub.familyToken(newEmail());
        assertThat(call("GET", SOME_ROUTE, id, "not-a-token").status()).isEqualTo(401);
    }

    @Test
    void cognitoUnavailableGets503NeverAPass() throws Exception {
        String id = stub.familyToken(newEmail());
        stub.cognitoDown(true);
        Res get = call("GET", SOME_ROUTE, id, stub.accessToken(id));
        assertThat(get.status()).isEqualTo(503);
        assertThat(get.body()).contains("\"UNAVAILABLE\"");
        assertThat(call("POST", "/api/client/registration", id, stub.accessToken(id)).status()).isEqualTo(503);
    }

    @Test
    void theHealthCheckNeedsNoSession() throws Exception {
        assertThat(call("GET", "/api/client/health", null, null).status()).isEqualTo(200);
    }

    @Test
    void theCoachCodeLookupBeforeSignUpNeedsNoSession() throws Exception {
        assertThat(call("GET", "/api/client/coach-codes/MIA-4K7QX", null, null).status()).isEqualTo(404);
    }
}
