package com.bladebook.core.data;

import com.bladebook.core.data.local.LocalFamilyPolicy;
import com.bladebook.core.data.local.LocalRolePolicy;
import com.bladebook.core.data.local.LocalStream;
import com.bladebook.core.data.local.LocalTicketWriterPolicy;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.client.config.ClientOverrideConfiguration;
import software.amazon.awssdk.http.SdkHttpClient;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.regions.providers.DefaultAwsRegionProviderChain;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.sts.StsClient;
import software.amazon.awssdk.services.sts.auth.StsAssumeRoleCredentialsProvider;
import software.amazon.awssdk.services.sts.model.AssumeRoleRequest;
import software.amazon.awssdk.services.sts.model.Tag;

import java.net.URI;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Supplier;

/**
 * The only place a request-path DynamoDB client is made (ADR-MASTER section 16, {@code clientFor}).
 *
 * <p><b>On AWS</b> ({@link #aws}) the API functions' own roles hold no DynamoDB actions. Each client here is a session of a
 * tenant role, assumed with the caller's tags: {@code coach-tenant} tagged {@code coachId}; {@code client-tenant} tagged
 * {@code clientId}, and for a request about one coach also {@code coachId} and {@code linkStatus}; {@code code-lookup}
 * untagged, before sign-in; {@code support-ticket-writer} untagged, for a support ticket (Batch 28b). Every session has the person's {@code sub} as its source identity and lasts an hour. Sessions
 * are cached per tags in the container and renewed five minutes before they expire.
 *
 * <p><b>Local mode</b> ({@link #local}) plays the family roles' policies ({@link LocalFamilyPolicy}), so a read AWS would
 * refuse fails locally too, and the attribute lists that hold coach-side writes ({@link LocalRolePolicy}); otherwise it
 * returns one unscoped client and refuses to start unless the endpoint is localhost, so
 * it can never point at a real table.
 */
public final class TenantClients {

    private static final Set<String> LOCAL_HOSTS = Set.of("localhost", "127.0.0.1", "[::1]", "::1");

    /** Every client writes the correlation ID on each item it puts or updates (Batch 32b). */
    private static final ClientOverrideConfiguration STAMP =
            ClientOverrideConfiguration.builder().addExecutionInterceptor(new RequestIdStamp()).build();

    /** Sessions kept per container. A Lambda container serves one request at a time, so this is ample. */
    static final int MAX_SESSIONS = 256;
    static final Duration SESSION = Duration.ofHours(1);
    static final Duration RENEW_BEFORE = Duration.ofMinutes(5);

    /** The tenant roles' ARNs, from the function's environment. A function that doesn't use a role leaves it null. */
    public record Roles(String coachTenant, String clientTenant, String codeLookup, String supportTicketWriter) {

        /** A function with no signed-out support route. */
        public Roles(String coachTenant, String clientTenant, String codeLookup) {
            this(coachTenant, clientTenant, codeLookup, null);
        }
    }

    private final LocalStream local;
    /** Local mode: {@link #local} as the coach's requests, the consumers and the jobs use it, under their write lists. */
    private final DynamoDbClient coachSide;
    private final Sessions sessions;
    /** An event consumer's or job's: every coach's partition through the function's own role (section 2). */
    private final boolean consumer;

    private TenantClients(LocalStream local, Sessions sessions) {
        this(local, sessions, false);
    }

    private TenantClients(LocalStream local, Sessions sessions, boolean consumer) {
        this.local = local;
        this.coachSide = local == null ? null : new LocalRolePolicy(local);
        this.sessions = sessions;
        this.consumer = consumer;
    }

    /** DynamoDB Local. Throws unless {@code endpoint} is localhost. */
    public static TenantClients local(URI endpoint) {
        if (endpoint == null || endpoint.getHost() == null || !LOCAL_HOSTS.contains(endpoint.getHost())) {
            throw new IllegalStateException("Local mode needs a localhost DynamoDB endpoint.");
        }
        DynamoDbClient client = DynamoDbClient.builder()
                .endpointOverride(endpoint)
                .region(Region.US_EAST_1)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("local", "local")))
                .httpClient(UrlConnectionHttpClient.create())
                .overrideConfiguration(STAMP)
                .build();
        return new TenantClients(new LocalStream(client), null);
    }

    /** On AWS: the region and the function's own credentials come from the Lambda environment. */
    public static TenantClients aws(Roles roles) {
        SdkHttpClient http = UrlConnectionHttpClient.create();
        Region region = new DefaultAwsRegionProviderChain().getRegion();
        return new TenantClients(null, new Sessions(roles, StsClient.builder().region(region).httpClient(http).build(), http, region));
    }

    /**
     * On AWS, for an event consumer or scheduled job: no tenant roles. A coach's work ({@link #clientFor(AccessContext)})
     * goes through the function's own role, which IAM limits per function (ADR-MASTER section 2); a family's session
     * can't be had at all.
     */
    public static TenantClients consumer() {
        SdkHttpClient http = UrlConnectionHttpClient.create();
        Region region = new DefaultAwsRegionProviderChain().getRegion();
        return consumer(new Sessions(new Roles(null, null, null), StsClient.builder().region(region).httpClient(http).build(),
                http, region));
    }

    /** For tests: consumer mode with a given STS client. */
    static TenantClients consumer(StsClient sts) {
        return consumer(new Sessions(new Roles(null, null, null), sts, UrlConnectionHttpClient.create(), Region.US_EAST_1));
    }

    private static TenantClients consumer(Sessions sessions) {
        return new TenantClients(null, sessions, true);
    }

    /** The AWS-mode sessions; null in local mode. For tests. */
    Sessions sessions() {
        return sessions;
    }

    /** For tests: AWS mode with a given STS client. */
    static TenantClients aws(Roles roles, StsClient sts) {
        return new TenantClients(null, new Sessions(roles, sts, UrlConnectionHttpClient.create(), Region.US_EAST_1));
    }

    /** The local stand-in for the table's stream (SC-20): off until the API switches it on. Local mode only. */
    public LocalStream localStream() {
        if (local == null) {
            throw new IllegalStateException("The local stream exists only in local mode.");
        }
        return local;
    }

    /** The client for one coach's request: {@code coach-tenant}, tagged {@code coachId}. */
    public DynamoDbClient clientFor(AccessContext ctx) {
        Objects.requireNonNull(ctx, "ctx");
        if (local != null) {
            return coachSide;
        }
        if (consumer) {
            return sessions.own();
        }
        return sessions.get(sessions.roles.coachTenant(), "coach-" + ctx.coachId(), ctx.coachId(),
                List.of(tag("coachId", ctx.coachId())));
    }

    /**
     * The client for a family's request: the first {@code client-tenant} session, tagged only {@code clientId}, which reads
     * the family's own partition and {@code CODE#} (ADR-MASTER section 16).
     */
    public DynamoDbClient clientFor(ClientContext ctx) {
        Objects.requireNonNull(ctx, "ctx");
        if (local != null) {
            return LocalFamilyPolicy.family(local, ctx.clientId());
        }
        refuseInConsumer();
        return sessions.get(sessions.roles.clientTenant(), "client-" + ctx.clientId(), ctx.clientId(),
                List.of(tag("clientId", ctx.clientId())));
    }

    /**
     * The client for a family's request about one coach: the second {@code client-tenant} session, tagged {@code clientId},
     * {@code coachId} and {@code linkStatus}. Takes a {@link LinkedCoach}, which only core.data makes from the family's own
     * links.
     */
    public DynamoDbClient clientFor(ClientContext ctx, LinkedCoach coach) {
        Objects.requireNonNull(ctx, "ctx");
        Objects.requireNonNull(coach, "coach");
        if (local != null) {
            return LocalFamilyPolicy.familyWithCoach(local, ctx.clientId(), coach.coachId(), coach.active());
        }
        refuseInConsumer();
        return sessions.get(sessions.roles.clientTenant(), "client-" + ctx.clientId(), ctx.clientId(), List.of(
                tag("clientId", ctx.clientId()),
                tag("coachId", coach.coachId()),
                tag("linkStatus", coach.active() ? "ACTIVE" : "PENDING")));
    }

    /** Before sign-in: {@code code-lookup}, untagged, which can only read a {@code CODE#} item's name fields. */
    public DynamoDbClient forCodeLookup() {
        if (local != null) {
            return LocalFamilyPolicy.codeLookup(local);
        }
        refuseInConsumer();
        return sessions.get(sessions.roles.codeLookup(), "code-lookup", null, List.of());
    }

    /**
     * Before sign-in, for a BladeBook Support ticket (Batch 28b): {@code support-ticket-writer}, untagged, which can only
     * put a new item in the {@code SUPPORT} partition.
     */
    public DynamoDbClient forTicketWriter() {
        if (local != null) {
            return new LocalTicketWriterPolicy(local);
        }
        refuseInConsumer();
        return sessions.get(sessions.roles.supportTicketWriter(), "support-ticket-writer", null, List.of());
    }

    /** The event consumers and scheduled jobs: their own execution roles, which IAM limits per function (section 2). */
    public DynamoDbClient forConsumer() {
        if (local != null) {
            return coachSide;
        }
        return sessions.own();
    }

    /** Creating the local table, and test setup. Local mode only; never used on a request path. */
    public DynamoDbClient forSetup() {
        if (local == null) {
            throw new IllegalStateException("Setup runs only against DynamoDB Local; on AWS the table is built by the stack.");
        }
        return local;
    }

    /** A consumer or job never acts as a family (section 2). */
    private void refuseInConsumer() {
        if (consumer) {
            throw new IllegalStateException("An event consumer or job has no family session.");
        }
    }

    private static Tag tag(String key, String value) {
        return Tag.builder().key(key).value(value).build();
    }

    /** The cached tenant sessions, one DynamoDB client each, sharing one HTTP client. */
    static final class Sessions {

        final Roles roles;
        private final StsClient sts;
        private final SdkHttpClient http;
        private final Region region;
        private final Map<String, Session> cache = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Session> eldest) {
                if (size() > MAX_SESSIONS) {
                    eldest.getValue().close();
                    return true;
                }
                return false;
            }
        };
        private volatile DynamoDbClient own;

        Sessions(Roles roles, StsClient sts, SdkHttpClient http, Region region) {
            this.roles = Objects.requireNonNull(roles, "roles");
            this.sts = sts;
            this.http = http;
            this.region = region;
        }

        synchronized DynamoDbClient get(String roleArn, String sessionName, String sourceIdentity, List<Tag> tags) {
            if (roleArn == null || roleArn.isBlank()) {
                throw new IllegalStateException("This function has no role for " + sessionName.replaceAll("-.*", "") + " requests.");
            }
            String key = roleArn + "|" + tags;
            Session session = cache.get(key);
            if (session == null) {
                AssumeRoleRequest request = request(roleArn, sessionName, sourceIdentity, tags);
                session = new Session(request, provider(request), http, region);
                cache.put(key, session);
            }
            return session.db;
        }

        AssumeRoleRequest request(String roleArn, String sessionName, String sourceIdentity, List<Tag> tags) {
            if (sessionName.length() > 64) {
                throw new IllegalArgumentException("A session name is at most 64 characters.");
            }
            AssumeRoleRequest.Builder builder = AssumeRoleRequest.builder()
                    .roleArn(roleArn)
                    .roleSessionName(sessionName)
                    .durationSeconds((int) SESSION.toSeconds());
            if (!tags.isEmpty()) {
                builder.tags(tags);
            }
            if (sourceIdentity != null) {
                builder.sourceIdentity(sourceIdentity);
            }
            return builder.build();
        }

        private StsAssumeRoleCredentialsProvider provider(AssumeRoleRequest request) {
            Supplier<AssumeRoleRequest> same = () -> request;
            return StsAssumeRoleCredentialsProvider.builder()
                    .stsClient(sts)
                    .refreshRequest(same)
                    .staleTime(RENEW_BEFORE)
                    // No background refresh: a Lambda container is frozen between requests.
                    .asyncCredentialUpdateEnabled(false)
                    .build();
        }

        DynamoDbClient own() {
            DynamoDbClient client = own;
            if (client == null) {
                synchronized (this) {
                    if (own == null) {
                        own = DynamoDbClient.builder().region(region).httpClient(http).overrideConfiguration(STAMP).build();
                    }
                    client = own;
                }
            }
            return client;
        }

        /** The cached sessions' requests, least recently used first. For tests. */
        synchronized List<AssumeRoleRequest> requests() {
            return cache.values().stream().map(session -> session.request).toList();
        }

        /** Resolves the credentials of the session {@code db} belongs to, which calls STS. For tests. */
        synchronized void resolve(DynamoDbClient db) {
            cache.values().stream().filter(session -> session.db == db).findFirst().orElseThrow().credentials.resolveCredentials();
        }
    }

    private static final class Session {
        final AssumeRoleRequest request;
        final StsAssumeRoleCredentialsProvider credentials;
        final DynamoDbClient db;

        Session(AssumeRoleRequest request, StsAssumeRoleCredentialsProvider credentials, SdkHttpClient http, Region region) {
            this.request = request;
            this.credentials = credentials;
            // The shared HTTP client isn't closed with this client: the SDK leaves a client it was given open.
            this.db = DynamoDbClient.builder().region(region).httpClient(http).credentialsProvider(credentials)
                    .overrideConfiguration(STAMP).build();
        }

        void close() {
            db.close();
            credentials.close();
        }
    }
}
