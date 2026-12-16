package com.bladebook.api.client.controller;

import com.bladebook.api.client.LocalDynamo;
import com.bladebook.core.data.TenantClients;
import com.bladebook.core.domain.Email;
import com.bladebook.core.service.LocalOutbox;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** BladeBook Support's form on the family website, signed out (Batch 28b). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles({"local", "stub-tokens"})
class SupportApiTest {

    @DynamicPropertySource
    static void dynamo(DynamicPropertyRegistry registry) {
        LocalDynamo.register(registry);
    }

    private static final HttpClient HTTP = HttpClient.newHttpClient();

    @LocalServerPort
    int port;

    @Autowired
    TenantClients clients;

    @Autowired
    LocalOutbox outbox;

    @Value("${bladebook.support.table}")
    String table;

    private HttpResponse<String> send(String json) throws Exception {
        return HTTP.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/client/support-tickets"))
                .POST(HttpRequest.BodyPublishers.ofString(json)).header("Content-Type", "application/json").build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private List<Map<String, AttributeValue>> ticketsFor(String email) {
        return clients.forSetup().query(QueryRequest.builder().tableName(table).keyConditionExpression("PK = :p")
                        .expressionAttributeValues(Map.of(":p", AttributeValue.fromS("SUPPORT"))).build())
                .items().stream().filter(i -> i.get("loginEmail").s().equals(email)).toList();
    }

    private List<Email> emailsAbout(String email) {
        return outbox.list().stream().map(LocalOutbox.Sent::email).filter(e -> email.equals(e.data().get("email"))).toList();
    }

    @Test
    void signedOutTheFormIsSavedAndEmailed() throws Exception {
        String email = "someone-" + UUID.randomUUID() + "@example.com";
        HttpResponse<String> r = send("""
                {"firstName":"Dana","lastName":"Whitfield","email":"%s","count":2,"memberName":"Mia Chen","phoneLast4":"0142"}
                """.formatted(email));

        assertThat(r.statusCode()).isEqualTo(202);
        assertThat(r.body()).isEqualTo("{\"status\":\"received\"}"); // the same answer whether or not the email has an account
        List<Map<String, AttributeValue>> saved = ticketsFor(email);
        assertThat(saved).hasSize(1);
        assertThat(saved.get(0).get("side").s()).isEqualTo("FAMILY");
        assertThat(saved.get(0).get("ticketStatus").s()).isEqualTo("OPEN");
        // Batch 32b: the request's correlation ID (locally a new one each request) is on what it wrote.
        assertThat(saved.get(0).get("requestId").s()).startsWith("local-");
        List<Email> sent = emailsAbout(email);
        assertThat(sent).hasSize(1);
        assertThat(sent.get(0).template()).isEqualTo("support-ticket");
        assertThat(sent.get(0).data()).containsEntry("side", "family");
    }

    @Test
    void aFieldThatIsntRightIsNamedAndNothingIsSaved() throws Exception {
        String email = "someone-" + UUID.randomUUID() + "@example.com";
        HttpResponse<String> response = send("""
                {"firstName":"Dana","lastName":"Whitfield","email":"%s","count":3,"memberName":"Mia Chen","phoneLast4":"12"}
                """.formatted(email));

        assertThat(response.statusCode()).isEqualTo(400);

        assertThat(response.body()).contains("\"requestId\":\"local-"); // Batch 32b
        assertThat(response.body()).contains("\"field\":\"phoneLast4\"");
        assertThat(ticketsFor(email)).isEmpty();
        assertThat(emailsAbout(email)).isEmpty();
    }
}
