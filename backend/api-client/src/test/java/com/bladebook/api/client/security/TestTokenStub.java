package com.bladebook.api.client.security;

import com.bladebook.core.auth.SessionCheck;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.configuration.WebSecurityCustomizer;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.NoSuchAlgorithmException;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.UUID;

/**
 * <b>Test code only</b> (ruling I31; never in a Lambda package). Signs ID tokens shaped like Cognito's ({@code sub},
 * {@code email}, {@code cognito:groups}, {@code aud}, {@code token_use}, {@code auth_time}) with a key made fresh
 * at every start, so the real checks in {@link FamilyTokenRules} run against them. Active with the {@code stub-tokens}
 * profile: the API tests, and the seed generator, which starts the API from the test classpath ({@code TestApiClientApplication}).
 * Its {@code POST /api/client/local/token} route ({@link StubTokenController}) hands the seed generator a token by email.
 */
@Configuration
@Profile("stub-tokens")
public class TestTokenStub {

    static final String ISSUER = "http://localhost/local-family-token-stub";

    private final RSAKey key;
    private final NimbusJwtEncoder encoder;
    private final Clock clock;
    private final Map<String, String> subs;
    /** Each ID token's access token, so a test's helper sends the same one every time. */
    private final Map<String, String> accessFor = new ConcurrentHashMap<>();
    private final Set<String> revokedSubs = ConcurrentHashMap.newKeySet();
    private volatile boolean cognitoDown;
    private final String familyAppClientId;

    public TestTokenStub(Clock clock, @Value("${bladebook.auth.client-app-client-id}") String familyAppClientId,
                          @Value("${bladebook.local.subs-file:}") String subsFile) {
        this.subs = subs(subsFile);
        KeyPair pair = rsa();
        this.key = new RSAKey.Builder((RSAPublicKey) pair.getPublic()).privateKey((RSAPrivateKey) pair.getPrivate())
                .keyID(UUID.randomUUID().toString()).build();
        this.encoder = new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(key)));
        this.clock = clock;
        this.familyAppClientId = familyAppClientId;
    }

    @Bean
    JwtDecoder localJwtDecoder() throws Exception {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withPublicKey(key.toRSAPublicKey()).build();
        decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(ISSUER));
        return decoder;
    }

    /** The token route needs no token: it's how the seed generator gets one. */
    @Bean
    WebSecurityCustomizer stubTokenRouteOpen() {
        return web -> web.ignoring().requestMatchers(HttpMethod.POST, StubTokenController.PATH);
    }

    /** A family's ID token. The same email always gets the same {@code sub}, as one Cognito user would. */
    public String familyToken(String email) {
        return token(email, List.of("Client"), familyAppClientId, clock.instant());
    }

    /** Any shape of token, for tests of the checks. */
    public String token(String email, List<String> groups, String audience, Instant authTime) {
        Instant now = clock.instant();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(ISSUER)
                .subject(subFor(email))
                .audience(List.of(audience))
                .issuedAt(now)
                .expiresAt(now.plus(Duration.ofMinutes(60)))
                .claim("token_use", "id")
                .claim("email", email)
                .claim("email_verified", true)
                .claim("cognito:groups", groups)
                .claim("auth_time", authTime.getEpochSecond())
                .build();
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).keyId(key.getKeyID()).build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    /**
     * The access token issued with this ID token, shaped like Cognito's ({@code token_use = access}, {@code client_id},
     * the same {@code sub}), for {@link SessionCheck#HEADER}. The same ID token always gets the same one. Null if the
     * ID token can't be read (a test of a broken token): then no access token is sent.
     */
    public String accessToken(String idToken) {
        Jwt id;
        try {
            id = localJwtDecoder().decode(idToken);
        } catch (Exception error) {
            return null;
        }
        return accessFor.computeIfAbsent(idToken, ignored -> accessToken(id.getSubject(), id.getAudience().get(0), "access"));
    }

    /** Any shape of access token, for tests of the checks: another client, another person, or an ID token's use. */
    public String accessToken(String sub, String clientId, String tokenUse) {
        Instant now = clock.instant();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(ISSUER)
                .subject(sub)
                .issuedAt(now)
                .expiresAt(now.plus(Duration.ofMinutes(60)))
                .claim("token_use", tokenUse)
                .claim("client_id", clientId)
                .claim("scope", "aws.cognito.signin.user.admin")
                .claim("username", sub)
                .build();
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).keyId(key.getKeyID()).build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    /** Signs this email out everywhere, as a global sign-out at Cognito does: its access tokens are refused from now. */
    public void signOut(String email) {
        revokedSubs.add(subFor(email));
    }

    /** Signed in again: its access tokens are accepted again. */
    public void signIn(String email) {
        revokedSubs.remove(subFor(email));
    }

    /** Cognito unreachable (true) or back (false). */
    public void cognitoDown(boolean down) {
        cognitoDown = down;
    }

    /** Cognito's GetUser, faked: refused for a signed-out person, unavailable while down. */
    @Bean
    SessionCheck.Sessions fakeCognitoSessions() {
        return accessToken -> {
            if (cognitoDown) {
                return SessionCheck.Outcome.UNAVAILABLE;
            }
            String sub;
            try {
                sub = localJwtDecoder().decode(accessToken).getSubject();
            } catch (Exception error) {
                return SessionCheck.Outcome.SIGNED_OUT;
            }
            return revokedSubs.contains(sub) ? SessionCheck.Outcome.SIGNED_OUT : SessionCheck.Outcome.LIVE;
        };
    }

    /**
     * The token's {@code sub}: the one {@code bladebook.local.subs-file} gives for this email, else one made from the email.
     * Dev's seed generator gives the file, so the seed file's items belong to the real test accounts' Cognito {@code sub}s
     * (ADR-028 decision 4).
     */
    String subFor(String email) {
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        String sub = subs.get(normalized);
        return sub != null ? sub : UUID.nameUUIDFromBytes(normalized.getBytes(StandardCharsets.UTF_8)).toString();
    }

    /** {@code email=sub} lines. Blank: none. */
    static Map<String, String> subs(String file) {
        Map<String, String> out = new HashMap<>();
        if (file == null || file.isBlank()) {
            return out;
        }
        Properties properties = new Properties();
        try (Reader reader = Files.newBufferedReader(Path.of(file), StandardCharsets.UTF_8)) {
            properties.load(reader);
        } catch (IOException error) {
            throw new IllegalStateException("Can't read bladebook.local.subs-file " + file, error);
        }
        properties.forEach((emailKey, subValue) -> out.put(emailKey.toString().trim().toLowerCase(Locale.ROOT),
                subValue.toString().trim()));
        return Map.copyOf(out);
    }

    private static KeyPair rsa() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }
}
