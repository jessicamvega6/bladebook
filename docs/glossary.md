# BladeBook — Glossary

Every acronym and abbreviation used in `architecture.md` and `adr/`. Where a term
carries a project-specific meaning, the third column says what it means *here*
rather than in general.

For domain terms that are **not** acronyms — student, client, `clientRelationship`,
`isMinor` — see §0 of [architecture.md](architecture.md). The **individual values** of the
model's enumerations are defined here, in [Enumerated values](#enumerated-values).

---

## Project & document conventions

| Term | Stands for | In BladeBook |
|---|---|---|
| **Coach website** | *(not an acronym)* | The coach's side of the website, used at a desk: schedule editor, week and month views, roster and `PENDING` approvals, payments, lesson list, profile. Calls `api-coach`. **Use this term, not "coach app".** |
| **Rinkside app** | *(not an acronym)* | The page a coach uses at the rink, `/rinkside/` on the coach website's host (ADR-023); also called the **check-in app** (`FeatureDecriptions/Coach App`). A web page in the phone's ordinary browser, reached from the coach's Today page and morning email, never from the home screen: today's lessons, check-in and no-show, guardian contacts on a tap, lesson cancellation; works offline (ADR-014). Uses the coach website's sign-in and `api-coach`. |
| **Client website** | *(not an acronym)* | The client's side of the website: sign-up with a coach code, booking, My Bookings, cancellation and recurrence management, profile. Calls `api-client`. |
| **Dev environment** | *(not an acronym)* | A full second stack built from production's infrastructure code when there is work for it and destroyed when done; production is the only long-running environment (ADR-027). Its table is loaded from one import file, seed data or a masked production subset (`build-dev --masked`), never both (ADR-028); built with `build-dev` or from a workflow (ADR-032). |
| **ADR** | Architecture Decision Record | A numbered document capturing one significant decision, why, and what it costs, in `docs/adr/`. Append-only: a changed decision gets a new ADR marking the old one "Superseded". **`ADR-MASTER.md`** merges every decision still in force into one current statement; the individual ADRs stay authoritative. |
| **MVP** | Minimum Viable Product | Phase 1 in §10: the seventeen features that must ship before anything else. |
| **`missedLessonFeeMinor`** | *(not an acronym)* | The fee for a **missed lesson** (a no-show, or a client's cancellation inside the notice period), in minor units. Set per block in the schedule builder and copied onto each lesson time when it is made, so a later policy change can't rewrite what a client agreed to (ADR-015, ADR-031). In a shared lesson a skater may be charged their share; `0` means no charge. |
| **Late-payment fee** | *(not an acronym)* | An optional coach-wide fee, charged once on a lesson still unpaid a coach-chosen number of days after it ends, added to its cost and waivable alone (`FeatureDecriptions/Late-Payment Fee.md`; ADR-035). Stored on the seat as `latePaymentFeeMinor`. Not the missed-lesson fee, nor the "late fee" in the weekly unpaid reminder (a charged late cancellation). |
| **`latePaymentFeeMinor`** | *(not an acronym)* | The late-payment fee on one seat or owed cancellation line, in minor units, copied from the coach's setting when added (ADR-035 d1); the only amount stored on a seat. With `latePaymentFeeAddedAt`, and `latePaymentFeeWaivedAt` / `latePaymentFeeWaivedBy` when waived. |
| **`bookingBlockedAt`** | *(not an acronym)* | Set on every `STUDENT#` item (and the link item) of a family blocked from booking with a coach; every booking transaction checks it is absent. Cleared when the family's overdue balance reaches $0 (ADR-035 d4). |
| **`settleReminderSentOn`** | *(not an acronym)* | On a seat: the Monday the weekly unpaid reminder to the coach last listed this lesson, so a re-run that Monday doesn't list it twice (ADR-018). |
| **`expiresAt`** | *(not an acronym)* | The table's Time to Live (TTL) attribute, in seconds since 1970; absent means never. Set on **settlement**, not creation, for seats and chargeable cancellation lines, so an unpaid lesson never expires (ADR-017 d2). |
| **`bookedIntervalWeeks`** | *(not an acronym)* | The recurrence interval a lesson was **booked under**, stamped at creation and never updated (ADR-006 d4b). Not the current frequency (that is on the `RECURRENCE#` header); read only to rebuild a missing header. |
| **`requiredNoticeHours`** | *(not an acronym)* | The notice below which a client's own cancellation is charged: a coach policy copied onto each lesson time beside `missedLessonFeeMinor` (ADR-015 d1a, d3; ADR-031). Not **`noticeHours`**, the measured gap between `cancelledAt` and the lesson's start; a cancellation is late when `noticeHours < requiredNoticeHours`. |
| **Redrive** | *(not an acronym)* | Sending a dead-letter-queue message back to the function that failed on it, with `redrive-dlq --function <name> [--dry-run]` (ADR-010 d2a). Never used for the schedule-change consumer, whose recovery is **Reconcile**. |
| **Reconcile** | *(not an acronym)* | `reconcile-schedule --coach <id> [--dry-run]`: the operator's recovery for a failed or lost schedule change. Finishes unfinished change batches, then fixes any upcoming booking that doesn't match the schedule; safe to re-run (ADR-010 d5j). |
| **`WAIVED`** | *(not an acronym)* | A `paymentStatus` value: the coach forgave the charge, so no money is expected (ADR-003). **Not a refund**, which would return money already received and need a ledger BladeBook doesn't have. |
| **PENDING** | *(not an acronym)* | A lesson with no recorded outcome, shown as *Not recorded*; **not** a status value. Reported as unknown rather than as a no-show, so a phone that stops syncing is visible (ADR-014 d7). |
| **Service worker** | *(not an acronym)* | A script the browser runs beside a page that can serve it from cache offline; it lets the rinkside page open with no signal. Scoped to `/rinkside/` only (ADR-014 d5). |
| **Offline queue** | *(not an acronym)* | Attendance outcomes held on the device while offline and replayed when signal returns (ADR-014 d1). The only BladeBook data that exists in one place, on a phone. |
| **Idempotent** | *(not an acronym)* | Safe to apply more than once with the same result. Attendance replay is, because its write requires the seat to still be `BOOKED` (ADR-014 d3). |
| **IaC** | Infrastructure as Code | Defining cloud resources in code so they are reviewable and reproducible. BladeBook uses **CDK** (TypeScript) (ADR-001 A4). |
| **EIN** | Employer Identification Number | A United States tax identifier. Rejected as a coach sign-up gate (it can't be verified publicly, and Canadian businesses have a Business Number instead); not collected (ADR-016 d1). |
| **Reply-To** | *(not an acronym)* | The email header naming where a reply goes. Set to the coach's `businessEmail` on every client-facing message so replies reach the coach (ADR-016 d8). |
| **HCL** | HashiCorp Configuration Language | Terraform's language. Terraform was considered and not adopted (ADR-001 A4). |
| **OIDC** | OpenID Connect | How a GitHub Actions run gets short-lived AWS credentials without stored keys: AWS trusts GitHub's signed token for runs from this repository and branch (ADR-032). |
| **Canary** | *(not an acronym)* | An automated check that does a real task on the live system as test accounts, on a schedule; in BladeBook only Phase 2's scheduled check (ADR-027). Not a canary release. Older docs also call the **post-deploy check** the canary. |
| **Post-deploy check** | *(not an acronym)* | The check the production deploy job runs right after release: test accounts book, cancel and receive email, and cross-coach reads must be refused; a failure fails the job (ADR-027 d7; ADR-032). |
| **Up-check** | *(not an acronym)* | An always-on check that calls the home page and the API's `/health` about once a minute and pages if either stops answering (ADR-027). |
| **CI** | Continuous Integration | Automated build and test on push, on GitHub Actions (ADR-032); `cdk-nag` runs there as a build gate. |
| **UI / UX** | User Interface / User Experience | UX is used to frame cold start as a latency problem the user feels, not a cost problem. |
| **AI** | Artificial Intelligence | As in how well an AI coding assistant helps with a framework, a selection criterion for a solo developer. |
| **CSV** | Comma-Separated Values | The financial page's summary export: one row per month, no personal data (ADR-030 d7). |
| **CSP** | Content Security Policy | A response header limiting where a page may load from and send data to; BladeBook's allows only its own site plus Cognito (ADR-MASTER §1; I17). |
| **CSS** | Cascading Style Sheets | The browser's styling language. Harbor's look is `design/harbor/harbor.css`, copied into `web/src/shared/styles/`. |
| **TDD** | Test-Driven Development | Write a failing test first, then the least code that passes. Required for `backend/core/` by the implementation plan. |
| **TLA+** | Temporal Logic of Actions | A language for modelling a system's states and steps so a tool can check rules against every ordering. `docs/tla/` models BladeBook's state machines. |
| **TLC** | *(not an acronym — TLA+'s model checker)* | Runs a TLA+ model through every reachable state; `docs/tla/check-all.sh` runs it on every model. |
| **YTD** | Year to Date | The financial page's calendar-year totals: gross received (MVP feature 16); rink fees join in Phase 2 (`Q_Rink-Fees.md`). |
| **PCC** | Pelham Civic Center | The one rink in Phase 1; rink selection is Phase 2. |
| **FAQ** | Frequently Asked Questions | The Support page: sign-in help ending in the support form (`FeatureDecriptions/Support.md`). |
| **FS** | Figure Skating | Used beside hockey where the two are priced differently, as in rink fees (`Q_Rink-Fees.md`). |
| **BFSC** | Birmingham Figure Skating Club | The club whose freestyle ice is one of PCC's ice types. |
| **Booking marker** | *(not an acronym)* | A `BOOKED#…` record written after a booking request's lessons; its write is the `LessonBooked` event, so a family gets one email per booking, not per lesson. Accepting an invitation writes a **joined marker** (`JOINED#…`), declining or withdrawing an **ended marker** (`ENDED#…`), for the same reason. Removed after 30 days (ADR-MASTER §3). |
| **USFSA** | United States Figure Skating Association | The old, still common name of US Figure Skating, one of the three organisations whose number a skater can give in Phase 1; stored as `USFS` (ADR-029). |
| **S&P** | Stick and Puck | A hockey practice session; one of PCC's ice types. |
| **SOD / EOD** | Start of Day / End of Day | Schedule-builder fields: the first and last time a block's lessons may run (ADR-008). |
| **LL / LC** | Lesson Length / Lesson Cost | Schedule-builder fields: a block's lesson length in minutes and its price (ADR-008). |
| **MF** | Missed-lesson Fee | Schedule-builder field: a block's charge for a no-show or late cancellation (ADR-008, ADR-015). |
| **SD / ED** | Start Date / End Date | Schedule-builder fields for a special (temporary) schedule (ADR-008). |
| **USD / CAD** | US Dollar / Canadian Dollar | The two currencies a coach can choose; stamped onto every lesson time (ADR-031). |
| **RFC** | Request for Comments | An internet standard; RFC 2606 reserves `example.com`, which masked emails use. |
| **HTML** | HyperText Markup Language | The format of the web pages and of BladeBook's emails. |
| **URL** | Uniform Resource Locator | A web address. |
| **PIT** | *(PITest, a tool name)* | The mutation-testing tool run on `core/` (ADR-013). Not PITR. |
| **CLI** | Command-Line Interface | A program run from a terminal, such as `reconcile-schedule` and `build-dev`. |
| **GB / MB** | Gigabyte / Megabyte | Units of data size. |

---

## AWS platform

| Term | Stands for | In BladeBook |
|---|---|---|
| **AWS** | Amazon Web Services | The only cloud provider in the design. |
| **TTL** | Time to Live | DynamoDB's per-item expiry: it deletes an item some days after the time in its `expiresAt`, at no write cost; items without it never expire (ADR-017). |
| **Deep Archive** | *(S3 Glacier Deep Archive — a storage class, not an acronym)* | S3's cheapest, slowest storage; reading needs a restore of up to 12 hours. Holds the archive of expired items, for the friction: archived children's data can't be read casually (ADR-017 d6). |
| **IAM** | Identity and Access Management | AWS's permission system. One IAM role per Lambda, granted only what that function needs, no wildcards (§7). |
| **AWS Organization** | *(not an acronym)* | AWS's grouping of accounts under one owner. BladeBook has two: production and dev (ADR-027 d8). |
| **App client** | *(not an acronym)* | A Cognito setting for one website's sign-in methods and token lifetimes. One user pool holds two, the coach website's and the family website's, each allowing only SRP sign-in and refresh; each API refuses the other's tokens (ADR-023 d9, d11). |
| **Post-authentication trigger** | *(not an acronym)* | A Lambda Cognito runs after each successful sign-in; if it fails, so does the sign-in. Used only to add the second group when a coach is also a family or vice versa (`FeatureDecriptions/Coach Who Is Also a Parent.md`); served by `auth-post-confirmation`. |
| **`triggerSource`** | *(not an acronym)* | The Cognito trigger-event field naming which trigger fired; `auth-post-confirmation` reads it to tell its two jobs apart. |
| **SRP** | Secure Remote Password | A sign-in method that proves the password without sending it; BladeBook's sign-in forms use it (ADR-023 d11). |
| **Managed login** | *(not an acronym)* | Cognito's hosted sign-in pages. **Not used:** the websites have their own forms (ADR-023 d11). |
| **Stack** | *(not an acronym)* | A group of AWS resources deployed together as one unit in one account (a CloudFormation stack); not a security boundary, which is the account. Production has an **application stack** and a **data-loading stack** (ADR-027 d9); dev an **account stack** and a disposable application stack (ADR-028). |
| **IAM Identity Center** | *(not an acronym)* | AWS's single sign-in, with multi-factor authentication, across the Organization's accounts (ADR-027 d8). |
| **DNS** | Domain Name System | Maps names to addresses. The domain's DNS is in Cloudflare, with subdomains delegated to Route 53 in each account (ADR-027 d8). |
| **ARN** | Amazon Resource Name | The unique identifier for any AWS resource. Invoking a Lambda's *unqualified* ARN silently bypasses SnapStart, so always use the alias. |
| **VPC** | Virtual Private Cloud | A private network inside AWS. BladeBook uses **none**, which avoids a NAT Gateway. |
| **NAT** | Network Address Translation | A NAT Gateway (~$32/month, always on) lets VPC resources reach the internet; avoiding it is the biggest cost decision in §2. |
| **S3** | Simple Storage Service | Object storage: the React build, cancellation, report (Phase 2) and TTL archives (ADR-017), and the dev load's buckets (ADR-027). |
| **SES** | Simple Email Service | Email delivery; the primary notification channel. |
| **SHA-256** | Secure Hash Algorithm, 256-bit | A one-way hash. The business-email confirmation token is stored only as its hash (ADR-016). |
| **SNS** | Simple Notification Service | Sends opted-in SMS (ADR-007 d8a) and the owner's pages (ADR-010 d4). |
| **KMS** | Key Management Service | Encryption key management. The table and data buckets use AWS-managed keys (`aws/dynamodb`, `aws/s3`). |
| **CMK** | Customer Managed Key | A KMS key you create and control, versus an AWS-managed default. §7 allows either. |
| **SSE-KMS** | Server-Side Encryption with KMS | Encryption at rest for the data buckets, with `aws/s3`; the website buckets use SSE-S3 (see OAC). |
| **WAF** | Web Application Firewall | **In MVP**: one web ACL on the REST API stage and the Cognito user pool, with AWS managed rules and rate limits, ~$12/mo per environment (ADR-019). Why the API is a REST API: WAF can't attach to an HTTP API. |
| **IP** | Internet Protocol | A device's network address; the firewall rate-limits per IP (ADR-019). |
| **CORS** | Cross-Origin Resource Sharing | The browser rule that a page may call an API on another domain only if the API allows it; needed because the site and the API are on different addresses (ADR-019). |
| **ACL** | Access Control List | Here, a WAF **web ACL**: the rule set on the API stage and the user pool (ADR-019). |
| **CDN** | Content Delivery Network | CloudFront, caching the static React site at edge locations. |
| **ACM** | AWS Certificate Manager | Issues the websites' HTTPS certificates, in `us-east-1` because CloudFront reads them only there (`infra/`). |
| **OAC** | Origin Access Control | How CloudFront reads a website's private S3 bucket. It can't use the `aws/s3` key, so website buckets use SSE-S3 (`infra/`). |
| **HSTS** | HTTP Strict Transport Security | A response header telling the browser to use only HTTPS for the site; both websites send it (`infra/`). |
| **DKIM** | DomainKeys Identified Mail | Signatures that let a receiving server check an email came from the domain it claims; SES publishes the records in the sending domain's zone. |
| **DMARC** | Domain-based Message Authentication, Reporting and Conformance | A DNS record telling receiving servers what to do with mail that fails DKIM (`p=none`, `quarantine` or `reject`). `bladebook.org` starts at `p=none` and tightens once reports show only SES sending (I34). |
| **MAIL FROM** | *(not an acronym — the SMTP envelope sender)* | The hidden return address bounces go to. BladeBook uses no custom MAIL FROM domain, since DKIM alone satisfies DMARC (I34). |
| **SPF** | Sender Policy Framework | A DNS record listing servers allowed to send for a domain, checked against MAIL FROM; not relied on, as DKIM satisfies DMARC (I34). |
| **CDK** | Cloud Development Kit | AWS's IaC framework; BladeBook uses the **TypeScript** binding (ADR-001 A4). |
| **L2** | CDK "Level 2" construct | A high-level CDK class with sensible defaults. There is no `JavaFunction` L2, so Maven builds the JAR and `cdk.json` must invoke it, or CDK deploys a stale JAR. |
| **jsii** | JavaScript Interop Interface | Generates CDK's other-language bindings from the TypeScript source, which is why TypeScript is CDK's most mature language. |
| **cdk-nag** | *(not an acronym — a tool name)* | Rule packs that fail a CDK build on wildcard IAM actions, unencrypted buckets and the like; automates most of §7's checklist. |
| **Synth** | *(not an acronym — short for "synthesize")* | The CDK step that turns `infra/` into CloudFormation templates without touching AWS. Every synth runs `cdk-nag`, so `npm test` in `infra/` catches a least-privilege break (ADR-001 A4, ADR-032). |
| **SAM** | Serverless Application Model | An AWS IaC alternative to CDK, not chosen. |
| **SSM** | AWS Systems Manager | Parameter Store, holding the default coach timezone for onboarding. |
| **PITR** | Point-in-Time Recovery | DynamoDB's continuous backup, restorable to any second in the last 35 days, into a **new** table. On, with deletion protection (ADR-010 d7). |
| **DLQ** | Dead-Letter Queue | Where a message goes after its retries run out; every asynchronous consumer has one except the TTL archiver, `sched-lesson-roller`, `sched-deadline-sweep` and `sched-late-payment`, always with a depth alarm (ADR-010). |
| **Dead man's switch** | *(not an acronym)* | A check where **inaction produces the alarm**: ADR-010 detects a cron that fails to fire by alarming when its `Invocations` heartbeat stops. |
| **Correlation ID** | *(not an acronym)* | One ID that follows a request through every log: API Gateway's request ID, stored as `requestId` on each item written; the coach website shows its first 8 characters as an error reference (ADR-010 d8). |
| **`treatMissingData`** | *(CloudWatch alarm setting)* | How an alarm reads missing data. Must be **`breaching`** for a dead man's switch; the default `missing` makes an alarm that can never fire. |
| **RDS** | Relational Database Service | Managed Postgres/MySQL. Not used; DynamoDB replaced it. |
| **EC2** | Elastic Compute Cloud | Virtual machines; relevant only as Lambda Managed Instances' billing model, ruled out on budget. |
| **EFS** | Elastic File System | Network filesystem for Lambda. Foreclosed by SnapStart. |
| **AZ** | Availability Zone | A separate data centre within an AWS region (ADR-010). |
| **STS** | Security Token Service | Issues temporary credentials; each API request assumes a tenant role through it (ADR-021, ADR-022). |
| **SLA** | Service Level Agreement | A published guarantee; AWS gives none for how often a SnapStart snapshot can be invalidated. |
| **`$LATEST`** | *(Lambda's reserved version name)* | A function's unpublished working version. **SnapStart silently doesn't apply to it**, so `[$LATEST]` in logs means the alias wiring broke. |
| **Alias** | *(not an acronym)* | A named pointer (`live`) to a published Lambda version. API Gateway must call the alias, which makes SnapStart apply. |
| **λ** | *(symbol, not acronym)* | A Lambda function in the §3 architecture diagram. |

---

## Data layer

| Term | Stands for | In BladeBook |
|---|---|---|
| **DDB** | DynamoDB | Shorthand in diagrams. (DynamoDB itself is a product name, not an acronym.) |
| **PK** | Partition Key | First half of a DynamoDB primary key, deciding the partition. Ours is `COACH#<coachId>`, which isolates each coach's data. |
| **SK** | Sort Key | Second half, enabling range queries like `begins_with(SK, "STUDENT#")`. |
| **GSI** | Global Secondary Index | An alternate key layout over the same table, for queries the main keys can't serve. |
| **GSI1** | — | "By client": `GSI1PK = CLIENT#<clientId>` (ADR-022), indexing seats by `SEAT#<date>#<startTime>` for My bookings and Home (ADR-031). |
| **GSI2** | — | "By date, global": `GSI2PK = DATE#<yyyy-mm-dd>`, one entry per seat, making "everyone with a lesson today" one query (ADR-031). |
| **GSI3** | Global Secondary Index 3 | "Unpaid", sparse: a seat carries its keys only while `UNPAID`, so the outstanding-lessons view never grows with history. |
| **ID** | identifier | A value naming one record, such as `coachId`, `studentId` or `clientId`. |
| **GSI4** | — | "Deadlines", sparse: `GSI4PK = DUE`, `GSI4SK = <dueAtUtc>#<coachId>#<itemKey>`, holding records with a pending [`dueKind`](#duekind--which-deadline-a-record-is-waiting-on-adr-031-decision-12); read only by the hourly deadline sweep (ADR-031 d12). |
| **CDC** | Change Data Capture | Deriving events from committed writes (DynamoDB Streams → EventBridge Pipe → bus), so a write can't succeed while its event is lost. |
| **`COACH#` / `STUDENT#` / `LESSON#` / `SEAT#` / `SEATEND#` / `CANCELLED#` / `REPRICED#` / `CHANGEBATCH#` / `RECURRENCE#` / `DATE#` / `SCHEDULE#` / `CLOSEDYEAR#` / `PAYCORRECTION#` / `BOOKED#` / `JOINED#` / `ENDED#`** | *(key prefixes)* | Type tags on composite keys, letting one table hold many entity types: `LESSON#` a lesson time, `SEAT#` a seat, `SEATEND#` an ended invitation, `CANCELLED#` / `REPRICED#` one line per cancelled or re-priced seat, `CHANGEBATCH#` a change batch's header, `RECURRENCE#` a series header (ADR-031); `BOOKED#` the booking marker. |
| **Schedule-change lease** | *(not an acronym)* | The `SCHEDULE#APPLYING` item that lets one run of a coach's schedule change go at a time (ADR-MASTER §9). |
| **Closed year** | *(not an acronym)* | A coach's year's figures, saved each January as a `CLOSEDYEAR#` item so later changes don't rewrite them (ADR-MASTER §12). |
| **Payment correction** | *(not an acronym)* | A `PAYCORRECTION#` item recording an undone payment in a closed year (ADR-MASTER §12). |

---

## API & authentication

| Term | Stands for | In BladeBook |
|---|---|---|
| **API** | Application Programming Interface | The backend contract the React app calls. |
| **API GW / APIGW** | API Gateway | The AWS service fronting our Lambdas, as a **REST API** because only that can take a WAF (ADR-019, ADR-001 A7). |
| **HTTP** | Hypertext Transfer Protocol | — |
| **REST** | Representational State Transfer | A web API style built on resources and HTTP methods; also API Gateway's REST API flavour (ADR-001 A7). |
| **JSON** | JavaScript Object Notation | Wire format for the API and `report.json`. |
| **OpenAPI** | *(not an acronym)* | The standard format for describing an HTTP API. Each API's document is generated by springdoc-openapi in a test, committed in `docs/api/`, and read by ZAP (ADR-013). |
| **JWT** | JSON Web Token | Cognito's signed token. `coachId`/`clientId` comes from the **verified claim**, never the request body, which makes tenant isolation structural. |
| **Token stub** | *(not an acronym)* | `TestTokenStub`, test code only: signs ID tokens with Cognito's claims so the real checks run against them, for API tests and the seed generator (I31, I32). |
| **Tenant role** | — | An IAM role an API function assumes **per request**, tagged with the caller's identity, so DynamoDB itself refuses other partitions: `coach-tenant` (ADR-021) and `client-tenant` (ADR-022). |
| **TLS** | Transport Layer Security | Encryption in transit; enforced on the reports bucket. |
| **MFA** | Multi-Factor Authentication | Optional for coaches and families, by authenticator app; the screens call it two-step sign-in. |
| **RW** | Read/Write | Permission shorthand in the IAM table. |
| **4xx / 5xx** | HTTP status classes | Client / server errors. The client retries idempotent GETs once on 5xx; 5xx bursts in production page the owner, 4xx never (ADR-010). |
| **401 / 408 / 409 / 500** | Specific status codes | Unauthorized / Request Timeout / Conflict / Internal Server Error; each maps to a SnapStart failure mode in ADR-001. |

---

## Java & runtime

| Term | Stands for | In BladeBook |
|---|---|---|
| **JVM** | Java Virtual Machine | The Java runtime; its startup cost is why SnapStart, Quarkus and Micronaut were weighed. |
| **JDK** | Java Development Kit | Compiler and tooling. BladeBook targets **Java 17** (ADR-001 A10). |
| **AL2 / AL2023** | Amazon Linux 2 / Amazon Linux 2023 | The OS under Lambda's managed runtimes. BladeBook uses `java17.al2023`; AL2 reached end of life 2026-06-30 (ADR-001 A10). |
| **JAR** | Java ARchive | The deployable artifact: `api-coach.jar`, `api-client.jar`, `consumers.jar`. |
| **SDK** | Software Development Kit | Usually the AWS SDK v2 for Java, used to call DynamoDB, SES and SNS. |
| **DI** | Dependency Injection | A framework supplying a class's collaborators: Spring at runtime, Quarkus and Micronaut at compile time, an advantage SnapStart largely removes. |
| **SnapStart** | *(not an acronym)* | A free Lambda feature that snapshots a function's initialized memory and restores it on cold start (ADR-001). |
| **CRaC** | Coordinated Restore at Checkpoint | The OpenJDK API under SnapStart: `beforeCheckpoint` (where priming goes) and `afterRestore` (10-second limit). |
| **Priming** | *(not an acronym)* | Doing real work before the snapshot; BladeBook primes with a real DynamoDB query on an empty partition, never with a faked authenticated call. |
| **AOT** | Ahead-Of-Time compilation | Doing at build time what a JVM normally does at startup; Micronaut's core technique. |
| **GraalVM** | *(product name)* | Compiles Java to a native binary; rejected because JVM CVE patching would move from AWS to us. |
| **Jakarta EE** | Jakarta Enterprise Edition | The renamed Java EE spec; version 11 ships with Spring Boot 4. |
| **LTS** | Long-Term Support | A release line with a published support window. |
| **EOL** | End of Life | No more security patches. Micronaut's lack of a published EOL policy eliminated it. |
| **CVE** | Common Vulnerabilities and Exposures | The public vulnerability catalogue. |
| **OSS** | Open Source Software | As in "Spring Boot 3.x lost OSS support at end of 2025." |
| **al2023** | Amazon Linux 2023 | The OS behind Lambda runtimes; `provided.al2023` is a custom runtime, patched by you. |
| **arm64** | *(architecture, not acronym)* | AWS Graviton processors; cheaper than x86 and our build target. |
| **UUID** | Universally Unique Identifier | Must be generated **inside the handler**, never at init, since a snapshot is cloned across environments. |
| **npm** | node package manager | JavaScript dependency tool; `web/` and `infra/` are npm workspaces. |
| **TS** | TypeScript | Frontend language and the CDK binding. |
| **DOM** | Document Object Model | The browser API surface; why `web/` and `infra/` need separate `tsconfig.json` files. |

---

## Performance & measurement

| Term | Stands for | In BladeBook |
|---|---|---|
| **p50 / p99** | 50th / 99th percentile | Median and near-worst latency; the spike gate is in p99 because the unlucky booking matters. |
| **Cold start** | *(not an acronym)* | The delay when a request reaches a Lambda with no warm environment; constant at BladeBook's traffic. |
| **ms** | milliseconds | — |
| **KB** | kilobyte | 1,024 bytes; DynamoDB items are limited to 400 KB. |
| **req/s** | requests per second | ~9 req/s sustained is when Lambda Managed Instances would be worth revisiting. |

---

## Time & scheduling

| Term | Stands for | In BladeBook |
|---|---|---|
| **tz** | timezone | Stored per coach as a required IANA identifier. |
| **IANA** | Internet Assigned Numbers Authority | Publisher of the timezone database (`America/New_York`, not `EST`); its identifiers survive DST. |
| **UTC** | Coordinated Universal Time | `startsAtUtc` on the lesson time, the unambiguous instant stored beside local-date keys (ADR-031). |
| **DST** | Daylight Saving Time | Handled by EventBridge Scheduler's IANA support, not our own arithmetic. |
| **ISO-8601** | *(ISO standard 8601)* | The date/time format standard — `2026-07-29T14:30:00Z`. |
| **cron** | *(from "chronos")* | Recurring schedule syntax, driving BladeBook's scheduled jobs (ADR-MASTER §14). |
| **Lesson time** | *(not an acronym)* | One bookable time on a coach's calendar, stored ahead from the schedule (ADR-031 d1): `OPEN`, `BOOKED` or `HELD`, carrying the lesson's total price (`priceMinor`), length, notice period, ice type, capacity, `shareCount`, `joinOrder` and any **pending leave**. Each skater in it has a **seat**. |
| **Held lesson time** | *(not an acronym)* | A lesson time the coach kept closed after cancelling: no seats, shown to families as taken (ADR-009 d5; ADR-031 d1). |
| **Seat** | *(not an acronym)* | One skater's place in a lesson time, holding their attendance and payment (ADR-031 d2). Their share isn't stored but worked out as `priceMinor ÷ shareCount` (ADR-031 d7). An invited seat belongs to the inviting family until accepted, carrying `invitedClientId` meanwhile. |
| **Freed place** | *(not an acronym)* | A shared lesson whose other skater left in time, leaving the staying family's lesson private at the full price; only it can be offered to a new skater, for that one lesson (ADR-031 d10; ADR-MASTER §8). |
| **Remaining dates** | *(not an acronym)* | The dates a staying family still has to answer for after the other skater left a shared series in time, shown on one keep-or-cancel card per series (ADR-031 d9). |
| **Answer-by** | *(not an acronym)* | When the staying family's keep-or-cancel question closes: the start of the notice period or 7 days after the leave, whichever is first (ADR-031 d8). Stored as `answerBy` on the **pending leave**; no answer keeps the lesson (I36). |
| **Pending leave** | *(not an acronym)* | What a lesson time records when one skater leaves a shared lesson in time: who left, who stays, `answerBy` (ADR-031 d8). The leave makes the staying skater's lesson private at the full price; the staying family's keep or cancel clears it, and no answer keeps the lesson (I36). |
| **Share count** | *(not an acronym)* | `shareCount` on a lesson time: how many skaters split the price. Rises when a skater joins, set to the remaining skaters by an in-time leave, unchanged by a late one (ADR-031 d7; ADR-MASTER §8). |
| **Join order** | *(not an acronym)* | `joinOrder` on a lesson time: the sharing skaters, earliest first; odd cents go to the earliest (ADR-031 d1, d7). |
| **choiceAnswerBy** | *(not an acronym)* | A read-only copy of the pending leave's `answerBy` on the staying family's seat, written by `consumer-invite`, so their screens can ask *Keep or cancel?* (ADR-031 d6). |
| **invitedClientId** | *(not an acronym)* | A read-only copy on an invited seat naming the invited family, so the invitation shows to them before they accept; not ownership (ADR-031 d6). |
| **Hourly deadline sweep** | *(not an acronym)* | `sched-deadline-sweep`: hourly, it reads due records from GSI4, re-checks each and, in MVP, only expires invitations whose lesson has started (ADR-031 d12; ADR-033 d5; I36). Sends no email itself. |
| **Share code** | *(not an acronym)* | A permanent per-skater code used to invite them to a shared lesson, such as `MIA-4K7QX`; a lookup shows only the display name (ADR-MASTER §5; ADR-026). |
| **`SKATERCODE#`** | *(not an acronym)* | The item storing a share code with the skater's `studentId` and display name, readable only by a signed-in family's session; not the coach code's `CODE#` item (ADR-022; ADR-MASTER §16). |
| **Share-check** | *(not an acronym)* | `POST /api/client/share-check`: given a share code and coach, returns the display name and whether the skater is `ACTIVE` with that coach; advisory, the booking transaction decides (ADR-033 d2a). |
| **Consent link** | *(not an acronym)* | Phase 2 (ADR-033): a shared-lesson invitation that also adds a skater new to the coach as `PENDING` (ADR-026 d5). |
| **Lesson-time roller** | *(not an acronym)* | `sched-lesson-roller`, the nightly job keeping lesson times stored about 15 months ahead; creates only missing ones, so it's safe to re-run (ADR-031 d1, d12). |
| **Lesson-record window** | *(not an acronym)* | How long a settled lesson or payment record is kept before TTL deletes it: **16 months** (ADR-017). Not the three-month **booking window**. |
| **Date-override window** | *(not an acronym)* | How long schedule records with no booking in them are kept after their date: **30 days** (ADR-017). |

---

## Privacy, security & compliance

| Term | Stands for | In BladeBook |
|---|---|---|
| **PII** | Personally Identifiable Information | Names, emails, phone numbers; §7 collects only what scheduling, contact and the skater's registration number (ADR-029) need. |
| **PCI** | Payment Card Industry (Data Security Standard) | The card-data standard; out of scope, as BladeBook takes no card payments (ADR-003). |
| **TIN** | Taxpayer Identification Number | A United States tax identifier, of which the EIN is one kind. Not collected (ADR-016). |
| **COPPA** | Children's Online Privacy Protection Act | US law on data about children under 13; applies where `isMinor = true`, and is flagged for legal review before launch (§7). |
| **SQLi** | SQL injection | An attack class covered by the WAF managed rules, though largely moot for DynamoDB. |
| **SQL** | Structured Query Language | Relational query language. Not used. |
| **XSS** | Cross-Site Scripting | Injecting script into a page another user views; covered by WAF managed rules. |
| **SAST** | Static Application Security Testing | Scanning source for security flaws: GitHub **CodeQL** on every pull request and merge; high or critical findings block (ADR-032). |
| **DAST** | Dynamic Application Security Testing | Attacking the running app from outside; run **against dev only**, with ZAP (ADR-032). |
| **OWASP** | Open Worldwide Application Security Project | A non-profit publishing web-security guidance and tools, ZAP among them. |
| **ZAP** | Zed Attack Proxy | OWASP's free DAST scanner, run against dev before launch and security-relevant releases (ADR-032). |

---

## Messaging

| Term | Stands for | In BladeBook |
|---|---|---|
| **SMS** | Short Message Service | Text messages via SNS, **opt-in per phone number** (ADR-007 d8a). In MVP the only text is the coach's late-cancellation alert; texts to clients are Phase 2 (ADR-007). |
| **10DLC** | 10-Digit Long Code | The US registration required before application-to-person SMS can send; ~$2/mo plus a one-time fee. |
| **A2P** | Application-to-Person | Messages sent by software, the category 10DLC governs. |
| **TCPA** | Telephone Consumer Protection Act | US law on consent for automated texts and calls (ADR-007). |
| **CTIA** | Cellular Telecommunications Industry Association | The industry body whose messaging guidelines carriers enforce (ADR-007). |
| **RCS** | Rich Communication Services | A possible SMS successor. Not used; a revisit trigger for ADR-007. |
| **GSM-7** | GSM 03.38 7-bit alphabet | The default SMS character set, **160 characters per segment**, every BladeBook SMS's budget; extension characters (`[ ] { } \ ~ ^ \|` `€`) count double (ADR-007). |
| **UCS-2** | Universal Coded Character Set, 2-byte | The encoding any non-GSM-7 character forces, cutting a segment to **70** characters; why ADR-007 restricts the character set. |
| **Segment** | *(not an acronym)* | One billable SMS unit; ADR-007 allows exactly one per message. |
| **MX** | Mail Exchange | The DNS record naming a domain's mail server; `e2e.dev.bladebook.org`'s points at SES so end-to-end test email lands in S3 (ADR-027). |
| **IMAP** | Internet Message Access Protocol | How a program reads a mailbox; rejected for end-to-end tests, as its password would open the owner's whole inbox (ADR-027). |

---

## Enumerated values

The model's enums, value by value. Where two enums sit on the same item and are easily
confused, the distinction is stated rather than left to be inferred.

### `CLIENT.clientRelationship` — who the client is to the student

A **client** books, is billed, and is notified. This records why they hold that role.

| Value | Meaning |
|---|---|
| `SELF` | An adult booking for themselves; the `client*` fields hold their own details. |
| `GUARDIAN` | Books for a minor student: a parent or anyone else responsible for them (ADR-002). |

> Only `isMinor` gates the child-data obligations in §7, never `clientRelationship`.

### `STUDENT.studentStatus` — whether this student may book

| Value | Meaning |
|---|---|
| `PENDING` | Created by a client who entered the coach's `coachCode`, not yet confirmed by the coach. **Cannot book.** |
| `ACTIVE` | Confirmed by the coach. Can book. |

> Also copied onto the `CLIENT#…/STUDENT#…` link item.

### `LESSON.lessonStatus` — whether a lesson time is free (ADR-031 decision 1)

| Value | Meaning |
|---|---|
| `OPEN` | Free; families can book it. |
| `BOOKED` | At least one seat taken. |
| `HELD` | Kept closed by the coach after cancelling; no seats. |

### `SEAT.seatStatus` — where one skater's place in a lesson stands (ADR-031 decision 2)

| Value | Meaning |
|---|---|
| `INVITED` | Invited by another family; the place is held, and the skater pays nothing yet. |
| `BOOKED` | In the lesson, paying their share. |
| `CHECKED_IN` | Marked present by the coach. |
| `NO_SHOW` | Marked absent by the coach, never inferred (ADR-014 d6). Charged `missedLessonFeeMinor` like a late cancellation (`0` in MVP), and stays `UNPAID` until paid or waived (ADR-015). |

Phase 2 adds `AWAITING_COACH` (ADR-033).

### `SEATEND.seatOutcome` — how an invitation ended (ADR-031 decision 14)

On a `SEATEND#` record, written when an invited seat ends without joining.

| Value | Meaning |
|---|---|
| `DECLINED` | The invited family said no. |
| `WITHDRAWN` | The inviting family withdrew it, or cancelled their own seat, while it was still `INVITED` (ADR-033 d4). |
| `EXPIRED` | The lesson started while it was still `INVITED`; ended by the sweep. |

`endedBy`: the family or `SWEEP`; the coach too from Phase 2 (ADR-033 d7; ADR-MASTER §8).

### `dueKind` — which deadline a record is waiting on (ADR-031 decision 12)

On a record in GSI4, beside `dueAt`; the hourly deadline sweep acts on it when due.

| Value | Meaning |
|---|---|
| `EXPIRE` | An invitation still `INVITED` at the lesson's start; on the invited seat. |
| `ANSWER` | Older records only, no longer written (I36); the sweep clears it. |

Phase 2 adds `WARN` and `INVITER_LEFT` (ADR-033).

### `SEAT.paymentStatus` — whether the money arrived

On each seat, so each skater in a shared lesson pays separately (ADR-031).

| Value | Meaning |
|---|---|
| `UNPAID` | At creation; carries the GSI3 keys, so it shows as outstanding. |
| `PAID` | Marked paid by the coach; the GSI3 keys are removed. |
| `WAIVED` | Forgiven by the coach (ADR-003); the GSI3 keys are removed. |

> Not `paymentReminderSent` / `paymentReminderCount`, which record that we **asked**.

### `SEAT.paidVia` — how the client paid

Optionally set by the coach when marking a lesson paid, from the payment types on their profile plus `OTHER` (ADR-003 d4).

| Value | Meaning |
|---|---|
| `CASH` | Cash; offered only if the coach accepts cash (`acceptsCash`). |
| `CASHAPP` | The coach's Cashapp handle. |
| `VENMO` | The coach's Venmo handle. |
| `PAYPAL` | The coach's PayPal handle. |
| `OTHER` | Any other way, including a payment type since removed. |

### `SKATER.skatingOrg` — which organisation issued the skater's number (ADR-029)

| Value | Meaning |
|---|---|
| `USFS` | US Figure Skating (formerly USFSA): a member number. |
| `USA_HOCKEY` | USA Hockey: a 14-character number, new every season. |
| `LEARN_TO_SKATE_USA` | Learn to Skate USA, for beginners; number format not yet known. |

Phase 2 adds `SKATE_CANADA` and `HOCKEY_CANADA`.

### `CHANGE_BATCH.cancelledBy` — *who* cancelled

| Value | Meaning |
|---|---|
| `CLIENT` | A client cancelled their own booking, or shortened or ended a recurrence. |
| `COACH` | The coach cancelled. |
| `SCHEDULE_CHANGE` | A schedule save made the lessons impossible. |
| `UNPAID_BALANCE` | The coach cancelled a booking-blocked family's upcoming lessons and series. Never chargeable (ADR-035 d4a). |
| `NO_ANSWER` | Older records only, no longer written (I36): cancelled because a staying family didn't answer. Never chargeable. |

### `CHANGE_BATCH.batchSource` — *what kind* of action produced the batch

A change batch holds cancelled and re-priced lines (ADR-020). `cancelledBy` says who acted,
`batchSource` what they did: one coach-cancelled lesson is `COACH` + `LESSON`.

| Value | Meaning |
|---|---|
| `DEFAULT` | A change to the coach's default weekly pattern. |
| `DATE_OVERRIDE` | A change to specific dates: a camp, a blackout, a temporary schedule. |
| `LESSON` | One lesson cancelled on its own, by the coach or a client. |
| `DAY` | The coach cancelled everything remaining on one day. |
| `WEEK` | The coach cancelled a whole Sun–Sat week. |
| `UNPAID_BALANCE` | The coach cancelled a booking-blocked family's lessons (ADR-035 d4a). |
| `RECURRENCE` | A client shortened, thinned or ended a recurrence; plays no part in whether a line is charged (ADR-015 d1a). |

### `executionStatus` — whether the cancellation has been carried out

On the `CHANGEBATCH#` header and each `CANCELLED#` and `REPRICED#` line (ADR-010 d5f, ADR-020). Not `notificationStatus`, which asks whether anyone was told.

| Value | Meaning |
|---|---|
| `PLANNED` | In the plan; not yet carried out (ADR-010 d5c). |
| `EXECUTED` | On a line, carried out; on the header, every line `EXECUTED` or `SKIPPED`, which triggers the notifier. |
| `SKIPPED` | Lines only: no longer applied when re-checked (see `skippedReason`). |

### `CHANGE_BATCH.planStatus` — whether the plan is fully written (ADR-010 decision 5h)

| Value | Meaning |
|---|---|
| `WRITING` | Plan records are being written; nothing is changed yet. |
| `COMPLETE` | The plan is fully written; carrying it out may begin. |

### `skippedReason` — why a planned record was not carried out (ADR-010 decision 5i)

On `CANCELLED#` and `REPRICED#` lines marked `SKIPPED`.

| Value | Meaning |
|---|---|
| `BOOKING_GONE` | The booking no longer exists, usually cancelled by the family. |
| `NO_LONGER_NEEDED` | The coach's current schedule no longer calls for the change. |
| `LESSON_PASSED` | The lesson passed first; for a cancellation the family was never told, so the coach is. |
| `CHECKED_IN` | Someone in the lesson is checked in or a no-show, so the lesson is kept; shown on the coach's save status. |

### `REPRICED_LESSON.direction` — which way the price moved (ADR-020)

| Value | Meaning |
|---|---|
| `INCREASE` | Price or fee up; applied only to lessons beyond `requiredNoticeHours`. |
| `DECREASE` | Price or fee down; applied to every upcoming lesson. |

### `CANCELLED_LESSON.notificationStatus` — whether the person was told

Also on `REPRICED_LESSON` lines (ADR-020). Recorded per lesson, though one message goes per client per batch.

| Value | Meaning |
|---|---|
| `PENDING` | Recorded; the notifier hasn't run or is retrying. |
| `SENT` | SES (and SNS where opted in) **accepted** the message; not proof of delivery. |
| `FAILED` | Tried and couldn't reach them: a bounce or an unregistered number. |
| `SUPPRESSED` | **Not permitted** to try: the client texted `STOP`. |

---

## Names that look like acronyms but aren't

**DynamoDB**, **CloudFront**, **Cognito**, **EventBridge**, **Lambda**, **Quarkus**,
**Micronaut**, **Spring Boot**, **Maven**, **Vite**, **React**, **Jest**, **JUnit**,
**Glacier**, **Athena**, **Stripe**, **SnapStart**, **GraalVM** — product or project
names. Expanding them is a category error.

**S3** is genuinely "Simple Storage Service" (three S-words → S3), and **EC2** is
"Elastic Compute Cloud" by the same trick. **SES** and **SNS** follow the same
pattern and do expand.

---

## Retired terms

Older ADRs are append-only and still use these names.

- **coach app** — retired (ADR-023); now **Coach website** (desk) or **Rinkside app** (rink).
- **staging environment** — retired (ADR-027); now **dev environment**.
- **canary** (the check after each deploy) — renamed (ADR-027); now **post-deploy check**.
- **`lateFeeMinor`** — renamed (ADR-015); now **`missedLessonFeeMinor`**.
- **`lateCancellationHours`** — renamed (ADR-015); now **`requiredNoticeHours`**.
- **booking** (the `BOOKING` item) — retired (ADR-031); now a **lesson time** and its **seats**.
- **`SLOT#` / `BOOKING#`** — retired (ADR-031); now **`LESSON#`** and **`SEAT#`**.
- **`BOOKING.bookingStatus`** — retired (ADR-031); now **`SEAT.seatStatus`** and **`LESSON.lessonStatus`**.
- **`BOOKING.paymentStatus` / `BOOKING.paidVia`** — moved (ADR-031); now **`SEAT.paymentStatus`** / **`SEAT.paidVia`**.
- **`COACH_HELD`** — retired (ADR-031); now a **held lesson time** (`HELD`).
- **`INVITATION.inviteStatus`** — retired (ADR-031); now the invited seat's **`seatStatus`**, ending as **`SEATEND.seatOutcome`**.
- **`YOUR_CHOICE`** — retired (ADR-031); now the lesson time's **pending leave**.
- **`amountMinor`** (on a seat) — retired (ADR-031 d7); no replacement.
- **ADR-026's nightly sweep** — retired (ADR-031); now the **hourly deadline sweep**.
- **`CANCELLATION_BATCH` / `CANCELBATCH#`** — renamed (ADR-020); now **`CHANGE_BATCH`** / **`CHANGEBATCH#`**.
- **`PARENT`** — retired (ADR-002); now **`GUARDIAN`**.
- **`checkin-tenant`** — retired (ADR-023); now **`coach-tenant`**.
