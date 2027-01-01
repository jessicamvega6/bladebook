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
| **Rinkside app** | *(not an acronym)* | The page a coach uses at the rink, `/rinkside/` on the coach website's host; also called the **check-in app** (`FeatureDecriptions/Coach App`). A web page in the phone's ordinary browser, reached from the coach's Today page and morning email, never from the home screen: today's lessons, check-in and no-show, guardian contacts on a tap, lesson cancellation; works offline. Uses the coach website's sign-in and `api-coach`. |
| **Client website** | *(not an acronym)* | The client's side of the website: sign-up with a coach code, booking, My Bookings, cancellation and recurrence management, profile. Calls `api-client`. |
| **Dev environment** | *(not an acronym)* | A full second stack built from production's infrastructure code when there is work for it and destroyed when done; production is the only long-running environment. Its table is loaded from one import file, seed data or a masked production subset (`build-dev --masked`), never both; built with `build-dev` or from a workflow. |
| **ADR** | Architecture Decision Record | A numbered document capturing one significant decision, why, and what it costs. The individual ADRs are retired to `docs/adr/retired/` and no longer maintained; **`docs/adr/ADR-MASTER.md`** is the live decision record. |
| **MVP** | Minimum Viable Product | Phase 1 in §10: the eighteen features that must ship before anything else. |
| **Issue IDs** | *(not acronyms)* | Short IDs such as I36, G-38, SC-3, B7, R2 or D1 are tracking IDs from the owner's review rounds; each points to where a ruling was made, while the rule itself is in ADR-MASTER or the feature file. `I` — an issue from the reviews of the ADRs, code and `infra/` (`AI/plan-history.md`); `G-` — a gap, and `SC-` a shortcut, in the root `README.md`'s *Gaps & shortcuts* tables; `A`, `S`, `B`, `R` — conflicts between the ADRs and the Harbor screens, by area (`AI/plan-history.md`); `P` — the shared-lesson questions in `FeatureDecriptions/Schedule lesson split`; `D` and other prefixes — a review-round item ID. |
| **`missedLessonFeeMinor`** | *(not an acronym)* | The fee for a **missed lesson** (a no-show, or a client's cancellation inside the notice period), in minor units. Set per block in the schedule builder and copied onto each lesson time when it is made, so a later policy change can't rewrite what a client agreed to. In a shared lesson a skater may be charged their share; `0` means no charge. |
| **Late-payment fee** | *(not an acronym)* | An optional coach-wide fee, charged once on a lesson still unpaid a coach-chosen number of days after it ends, added to its cost and waivable alone (`FeatureDecriptions/Late-Payment Fee.md`). Stored on the seat as `latePaymentFeeMinor`. Not the missed-lesson fee, nor the "late fee" in the weekly unpaid reminder (a charged late cancellation). |
| **`latePaymentFeeMinor`** | *(not an acronym)* | The late-payment fee on one seat or owed cancellation line, in minor units, copied from the coach's setting when added; the only amount stored on a seat. With `latePaymentFeeAddedAt`, and `latePaymentFeeWaivedAt` / `latePaymentFeeWaivedBy` when waived. |
| **`bookingBlockedAt`** | *(not an acronym)* | Set on every `STUDENT#` item (and the link item) of a family blocked from booking with a coach; every booking transaction checks it is absent. Cleared when the family's overdue balance reaches $0. |
| **`settleReminderSentOn`** | *(not an acronym)* | On a seat: the Monday the weekly unpaid reminder to the coach last listed this lesson, so a re-run that Monday doesn't list it twice. |
| **`expiresAt`** | *(not an acronym)* | The table's Time to Live (TTL) attribute, in seconds since 1970; absent means never. Set on **settlement**, not creation, for seats and chargeable cancellation lines, so an unpaid lesson never expires. |
| **`bookedIntervalWeeks`** | *(not an acronym)* | The recurrence interval a lesson was **booked under**, stamped at creation and never updated. Not the current frequency (that is on the `RECURRENCE#` header); read only to rebuild a missing header. |
| **`requiredNoticeHours`** | *(not an acronym)* | The notice below which a client's own cancellation is charged: a coach policy copied onto each lesson time beside `missedLessonFeeMinor`. Not **`noticeHours`**, the measured gap between `cancelledAt` and the lesson's start; a cancellation is late when `noticeHours < requiredNoticeHours`. |
| **Redrive** | *(not an acronym)* | Sending a dead-letter-queue message back to the function that failed on it, with `redrive-dlq --function <name> [--dry-run]`. Never used for the schedule-change consumer, whose recovery is **Reconcile**. |
| **Reconcile** | *(not an acronym)* | `reconcile-schedule --coach <id> [--dry-run]`: the operator's recovery for a failed or lost schedule change. Finishes unfinished change batches, then fixes any upcoming booking that doesn't match the schedule; safe to re-run. |
| **`WAIVED`** | *(not an acronym)* | A `paymentStatus` value: the coach forgave the charge, so no money is expected. **Not a refund**, which would return money already received and need a ledger BladeBook doesn't have. |
| **PENDING** | *(not an acronym)* | A lesson with no recorded outcome, shown as *Not recorded*; **not** a status value. Reported as unknown rather than as a no-show, so a phone that stops syncing is visible. |
| **Service worker** | *(not an acronym)* | A script the browser runs beside a page that can serve it from cache offline; it lets the rinkside page open with no signal. Scoped to `/rinkside/` only. |
| **Offline queue** | *(not an acronym)* | Attendance outcomes held on the device while offline and replayed when signal returns. The only BladeBook data that exists in one place, on a phone. |
| **Idempotent** | *(not an acronym)* | Safe to apply more than once with the same result. Attendance replay is, because its write requires the seat to still be `BOOKED`. |
| **IaC** | Infrastructure as Code | Defining cloud resources in code so they are reviewable and reproducible. BladeBook uses **CDK** (TypeScript). |
| **EIN** | Employer Identification Number | A United States tax identifier. Rejected as a coach sign-up gate (it can't be verified publicly, and Canadian businesses have a Business Number instead); not collected. |
| **Reply-To** | *(not an acronym)* | The email header naming where a reply goes. Set to the coach's `businessEmail` on every client-facing message so replies reach the coach. |
| **HCL** | HashiCorp Configuration Language | Terraform's language. Terraform was considered and not adopted. |
| **OIDC** | OpenID Connect | How a GitHub Actions run gets short-lived AWS credentials without stored keys: AWS trusts GitHub's signed token for runs from this repository and branch. |
| **Canary** | *(not an acronym)* | An automated check that does a real task on the live system as test accounts, on a schedule; in BladeBook only Phase 2's scheduled check. Not a canary release. Older docs also call the **post-deploy check** the canary. |
| **Post-deploy check** | *(not an acronym)* | The check the production deploy job runs right after release: test accounts book, cancel and receive email, and cross-coach reads must be refused; a failure fails the job. |
| **Up-check** | *(not an acronym)* | An always-on check that calls the home page and the API's `/health` about once a minute and pages if either stops answering. |
| **CI** | Continuous Integration | Automated build and test on push, on GitHub Actions; `cdk-nag` runs there as a build gate. |
| **UI / UX** | User Interface / User Experience | UX is used to frame cold start as a latency problem the user feels, not a cost problem. |
| **AI** | Artificial Intelligence | As in how well an AI coding assistant helps with a framework, a selection criterion for a solo developer. |
| **CSV** | Comma-Separated Values | The financial page's summary export: one row per month, no personal data. |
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
| **USFSA** | United States Figure Skating Association | The old, still common name of US Figure Skating, one of the three organisations whose number a skater can give in Phase 1; stored as `USFS`. |
| **S&P** | Stick and Puck | A hockey practice session; one of PCC's ice types. |
| **SOD / EOD** | Start of Day / End of Day | Schedule-builder fields: the first and last time a block's lessons may run. |
| **LL / LC** | Lesson Length / Lesson Cost | Schedule-builder fields: a block's lesson length in minutes and its price. |
| **MF** | Missed-lesson Fee | Schedule-builder field: a block's charge for a no-show or late cancellation. |
| **SD / ED** | Start Date / End Date | Schedule-builder fields for a special (temporary) schedule. |
| **USD / CAD** | US Dollar / Canadian Dollar | The two currencies a coach can choose; stamped onto every lesson time. |
| **DC** | District of Columbia | Counted as US for the sites' US-only visitor rule (ADR-MASTER §17). |
| **RFC** | Request for Comments | An internet standard; RFC 2606 reserves `example.com`, which masked emails use. |
| **HTML** | HyperText Markup Language | The format of the web pages and of BladeBook's emails. |
| **URL** | Uniform Resource Locator | A web address. |
| **PIT** | *(PITest, a tool name)* | The mutation-testing tool run on `core/`. Not PITR. |
| **CLI** | Command-Line Interface | A program run from a terminal, such as `reconcile-schedule` and `build-dev`. |
| **GB / MB** | Gigabyte / Megabyte | Units of data size. |

---

## AWS platform

| Term | Stands for | In BladeBook |
|---|---|---|
| **AWS** | Amazon Web Services | The only cloud provider in the design. |
| **TTL** | Time to Live | DynamoDB's per-item expiry: it deletes an item some days after the time in its `expiresAt`, at no write cost; items without it never expire. |
| **Deep Archive** | *(S3 Glacier Deep Archive — a storage class, not an acronym)* | S3's cheapest, slowest storage; reading needs a restore of up to 12 hours. Holds the archive of expired items, for the friction: archived children's data can't be read casually. |
| **IAM** | Identity and Access Management | AWS's permission system. One IAM role per Lambda, granted only what that function needs, no wildcards (§7). |
| **AWS Organization** | *(not an acronym)* | AWS's grouping of accounts under one owner. BladeBook has two: production and dev. |
| **App client** | *(not an acronym)* | A Cognito setting for one website's sign-in methods and token lifetimes. One user pool holds two, the coach website's and the family website's, each allowing only SRP sign-in and refresh; each API refuses the other's tokens. |
| **Post-authentication trigger** | *(not an acronym)* | A Lambda Cognito runs after each successful sign-in; if it fails, so does the sign-in. Used only to add the second group when a coach is also a family or vice versa (`FeatureDecriptions/Coach Who Is Also a Parent.md`); served by `auth-post-confirmation`. |
| **`triggerSource`** | *(not an acronym)* | The Cognito trigger-event field naming which trigger fired; `auth-post-confirmation` reads it to tell its two jobs apart. |
| **SRP** | Secure Remote Password | A sign-in method that proves the password without sending it; BladeBook's sign-in forms use it. |
| **Managed login** | *(not an acronym)* | Cognito's hosted sign-in pages. **Not used:** the websites have their own forms. |
| **Stack** | *(not an acronym)* | A group of AWS resources deployed together as one unit in one account (a CloudFormation stack); not a security boundary, which is the account. Production has an **application stack** and a **data-loading stack**; dev an **account stack** and a disposable application stack. |
| **IAM Identity Center** | *(not an acronym)* | AWS's single sign-in, with multi-factor authentication, across the Organization's accounts. |
| **DNS** | Domain Name System | Maps names to addresses. The domain's DNS is in Cloudflare, with subdomains delegated to Route 53 in each account. |
| **ARN** | Amazon Resource Name | The unique identifier for any AWS resource. |
| **VPC** | Virtual Private Cloud | A private network inside AWS. BladeBook uses **none**, which avoids a NAT Gateway. |
| **NAT** | Network Address Translation | A NAT Gateway (~$32/month, always on) lets VPC resources reach the internet; avoiding it is the biggest cost decision in §2. |
| **S3** | Simple Storage Service | Object storage: the React build, cancellation, report (Phase 2) and TTL archives, and the dev load's buckets. |
| **SES** | Simple Email Service | Email delivery; the primary notification channel. |
| **SHA-256** | Secure Hash Algorithm, 256-bit | A one-way hash. The business-email confirmation token is stored only as its hash. |
| **SNS** | Simple Notification Service | Sends opted-in SMS and the owner's pages. |
| **KMS** | Key Management Service | Encryption key management. The table and data buckets use AWS-managed keys (`aws/dynamodb`, `aws/s3`). |
| **CMK** | Customer Managed Key | A KMS key you create and control, versus an AWS-managed default. §7 allows either. |
| **SSE-KMS** | Server-Side Encryption with KMS | Encryption at rest for the data buckets, with `aws/s3`; the website buckets use SSE-S3 (see OAC). |
| **WAF** | Web Application Firewall | **In MVP**: one regional web ACL on the REST API stage and the Cognito user pool, with 10 rules (1 origin-header, 3 AWS managed, 6 rate-based), ~$15/month per environment plus $0.60 per million requests. Why the API is a REST API: WAF can't attach to an HTTP API. |
| **IP** | Internet Protocol | A device's network address; the firewall rate-limits per IP. |
| **CORS** | Cross-Origin Resource Sharing | The browser rule that a page may call an API on another domain only if the API allows it; needed because the site and the API are on different addresses. |
| **ACL** | Access Control List | Here, a WAF **web ACL**: the rule set on the API stage and the user pool. |
| **CDN** | Content Delivery Network | CloudFront, caching the static React site at edge locations. |
| **ACM** | AWS Certificate Manager | Issues the websites' HTTPS certificates, in `us-east-1` because CloudFront reads them only there (`infra/`). |
| **OAC** | Origin Access Control | How CloudFront reads a website's private S3 bucket. It can't use the `aws/s3` key, so website buckets use SSE-S3 (`infra/`). |
| **HSTS** | HTTP Strict Transport Security | A response header telling the browser to use only HTTPS for the site; both websites send it (`infra/`). |
| **DKIM** | DomainKeys Identified Mail | Signatures that let a receiving server check an email came from the domain it claims; SES publishes the records in the sending domain's zone. |
| **DMARC** | Domain-based Message Authentication, Reporting and Conformance | A DNS record telling receiving servers what to do with mail that fails DKIM (`p=none`, `quarantine` or `reject`). `bladebook.org` starts at `p=none` and tightens once reports show only SES sending (I34). |
| **MAIL FROM** | *(not an acronym — the SMTP envelope sender)* | The hidden return address bounces go to. BladeBook uses no custom MAIL FROM domain, since DKIM alone satisfies DMARC (I34). |
| **SPF** | Sender Policy Framework | A DNS record listing servers allowed to send for a domain, checked against MAIL FROM; not relied on, as DKIM satisfies DMARC (I34). |
| **CDK** | Cloud Development Kit | AWS's IaC framework; BladeBook uses the **TypeScript** binding. |
| **L2** | CDK "Level 2" construct | A high-level CDK class with sensible defaults. There is no `JavaFunction` L2, so Maven builds the JAR and `cdk.json` must invoke it, or CDK deploys a stale JAR. |
| **jsii** | JavaScript Interop Interface | Generates CDK's other-language bindings from the TypeScript source, which is why TypeScript is CDK's most mature language. |
| **cdk-nag** | *(not an acronym — a tool name)* | Rule packs that fail a CDK build on wildcard IAM actions, unencrypted buckets and the like; automates most of §7's checklist. |
| **Synth** | *(not an acronym — short for "synthesize")* | The CDK step that turns `infra/` into CloudFormation templates without touching AWS. Every synth runs `cdk-nag`, so `npm test` in `infra/` catches a least-privilege break. |
| **SAM** | Serverless Application Model | An AWS IaC alternative to CDK, not chosen. |
| **PITR** | Point-in-Time Recovery | DynamoDB's continuous backup, restorable to any second in the last 35 days, into a **new** table. On, with deletion protection. |
| **DLQ** | Dead-Letter Queue | Where a message goes after its retries run out; every asynchronous consumer has one except the TTL archiver, `sched-lesson-roller`, `sched-deadline-sweep`, `sched-year-close` and `sched-late-payment`, always with a depth alarm. |
| **Dead man's switch** | *(not an acronym)* | A check where **inaction produces the alarm**: a cron that fails to fire is detected by alarming when its `Invocations` heartbeat stops. |
| **Correlation ID** | *(not an acronym)* | One ID that follows a request through every log: API Gateway's request ID, stored as `requestId` on each item written; the coach website shows its first 8 characters as an error reference. |
| **`treatMissingData`** | *(CloudWatch alarm setting)* | How an alarm reads missing data. Must be **`breaching`** for a dead man's switch; the default `missing` makes an alarm that can never fire. |
| **RDS** | Relational Database Service | Managed Postgres/MySQL. Not used; DynamoDB replaced it. |
| **EC2** | Elastic Compute Cloud | Virtual machines; relevant only as Lambda Managed Instances' billing model, ruled out on budget. |
| **EFS** | Elastic File System | Network filesystem for Lambda. Not used. |
| **AZ** | Availability Zone | A separate data centre within an AWS region. |
| **STS** | Security Token Service | Issues temporary credentials; each API request assumes a tenant role through it. |
| **SLA** | Service Level Agreement | A published guarantee of service. |
| **`$LATEST`** | *(Lambda's reserved version name)* | A function's unpublished working version, the one BladeBook's functions run (no published versions or aliases yet). |
| **Alias** | *(not an acronym)* | A named pointer to a published Lambda version; recommended for rollback, not required (ADR-MASTER §1). Not used yet. |
| **λ** | *(symbol, not acronym)* | A Lambda function in the §3 architecture diagram. |

---

## Data layer

| Term | Stands for | In BladeBook |
|---|---|---|
| **DDB** | DynamoDB | Shorthand in diagrams. (DynamoDB itself is a product name, not an acronym.) |
| **PK** | Partition Key | First half of a DynamoDB primary key, deciding the partition. Ours is `COACH#<coachId>`, which isolates each coach's data. |
| **SK** | Sort Key | Second half, enabling range queries like `begins_with(SK, "STUDENT#")`. |
| **GSI** | Global Secondary Index | An alternate key layout over the same table, for queries the main keys can't serve. |
| **GSI1** | — | "By client": `GSI1PK = CLIENT#<clientId>`, indexing seats by `SEAT#<date>#<startTime>` for My bookings and Home, and chargeable cancellation lines by `CANCELLED#<date>#<startTime>` for the family's Payments page. |
| **GSI2** | — | "By date, global": `GSI2PK = DATE#<yyyy-mm-dd>`, one entry per seat, making "everyone with a lesson today" one query. |
| **GSI3** | Global Secondary Index 3 | "Unpaid", sparse: a seat, or a chargeable cancellation line, carries its keys only while `UNPAID`, so the outstanding-lessons view never grows with history. |
| **ID** | identifier | A value naming one record, such as `coachId`, `studentId` or `clientId`. |
| **GSI4** | — | "Deadlines", sparse: `GSI4PK = DUE`, `GSI4SK = <dueAtUtc>#<coachId>#<itemKey>`, holding records with a pending [`dueKind`](#duekind--which-deadline-a-record-is-waiting-on); read only by the hourly deadline sweep. |
| **CDC** | Change Data Capture | Deriving events from committed writes (DynamoDB Streams → EventBridge Pipe → bus), so a write can't succeed while its event is lost. |
| **`COACH#` / `STUDENT#` / `LESSON#` / `SEAT#` / `SEATEND#` / `CANCELLED#` / `REPRICED#` / `CHANGEBATCH#` / `RECURRENCE#` / `DATE#` / `SCHEDULE#` / `CLOSEDYEAR#` / `PAYCORRECTION#` / `BOOKED#` / `JOINED#` / `ENDED#` / `BOOKREQUEST#`** | *(key prefixes)* | Type tags on composite keys, letting one table hold many entity types: `LESSON#` a lesson time, `SEAT#` a seat, `SEATEND#` an ended invitation, `CANCELLED#` / `REPRICED#` one line per cancelled or re-priced seat, `CHANGEBATCH#` a change batch's header, `RECURRENCE#` a series header; `BOOKED#` the booking marker, `BOOKREQUEST#` a booking request's key with a hash of the request. |
| **Schedule-change lease** | *(not an acronym)* | The `SCHEDULE#APPLYING` item that lets one run of a coach's schedule change go at a time (ADR-MASTER §9). |
| **Closed year** | *(not an acronym)* | A coach's year's figures, saved each January as a `CLOSEDYEAR#` item so later changes don't rewrite them (ADR-MASTER §12). |
| **Payment correction** | *(not an acronym)* | A `PAYCORRECTION#` item recording an undone payment in a closed year (ADR-MASTER §12). |

---

## API & authentication

| Term | Stands for | In BladeBook |
|---|---|---|
| **API** | Application Programming Interface | The backend contract the React app calls. |
| **API GW / APIGW** | API Gateway | The AWS service fronting our Lambdas, as a **REST API** because only that can take a WAF. |
| **HTTP** | Hypertext Transfer Protocol | — |
| **REST** | Representational State Transfer | A web API style built on resources and HTTP methods; also API Gateway's REST API flavour. |
| **JSON** | JavaScript Object Notation | Wire format for the API and `report.json`. |
| **OpenAPI** | *(not an acronym)* | The standard format for describing an HTTP API. Each API's document is generated by springdoc-openapi in a test, committed in `docs/api/`, and read by ZAP. |
| **JWT** | JSON Web Token | Cognito's signed token. `coachId`/`clientId` comes from the **verified claim**, never the request body, which makes tenant isolation structural. |
| **OAuth** | Open Authorization | A standard for delegated sign-in; the app clients have no OAuth flows. |
| **Token stub** | *(not an acronym)* | `TestTokenStub`, test code only: signs ID tokens with Cognito's claims so the real checks run against them, for API tests and the seed generator (I31, I32). |
| **Tenant role** | — | An IAM role an API function assumes **per request**, tagged with the caller's identity, so DynamoDB itself refuses other partitions: `coach-tenant` and `client-tenant`. |
| **TLS** | Transport Layer Security | Encryption in transit; enforced on the reports bucket. |
| **MFA** | Multi-Factor Authentication | Optional for coaches and families, by authenticator app; the screens call it two-step sign-in. |
| **RW** | Read/Write | Permission shorthand in the IAM table. |
| **4xx / 5xx** | HTTP status classes | Client / server errors. The client retries idempotent GETs once on 5xx; 5xx bursts in production page the owner, 4xx never. |
| **401 / 408 / 409 / 500** | Specific status codes | Unauthorized / Request Timeout / Conflict / Internal Server Error. |

---

## Java & runtime

| Term | Stands for | In BladeBook |
|---|---|---|
| **JVM** | Java Virtual Machine | The Java runtime; its startup cost is why SnapStart, Quarkus and Micronaut were weighed (none adopted). |
| **JDK** | Java Development Kit | Compiler and tooling. BladeBook targets **Java 17**. |
| **AL2 / AL2023** | Amazon Linux 2 / Amazon Linux 2023 | The OS under Lambda's managed runtimes. BladeBook uses `java17.al2023`; AL2 reached end of life 2026-06-30. |
| **JAR** | Java ARchive | The deployable artifact: `api-coach.jar`, `api-client.jar`, `consumers.jar`. |
| **SDK** | Software Development Kit | Usually the AWS SDK v2 for Java, used to call DynamoDB, SES and SNS. |
| **DI** | Dependency Injection | A framework supplying a class's collaborators: Spring at runtime, Quarkus and Micronaut at compile time. |
| **SnapStart** | *(not an acronym)* | A free Lambda feature that snapshots a function's initialized memory and restores it on cold start. **Not used** (ADR-MASTER §1): cold start isn't a design constraint. |
| **CRaC** | Coordinated Restore at Checkpoint | The OpenJDK API under SnapStart. Not used: only relevant with SnapStart. |
| **Priming** | *(not an acronym)* | Doing real work before the snapshot. Not used: only relevant with SnapStart. |
| **AOT** | Ahead-Of-Time compilation | Doing at build time what a JVM normally does at startup; Micronaut's core technique. |
| **GraalVM** | *(product name)* | Compiles Java to a native binary; rejected because JVM CVE patching would move from AWS to us. |
| **Jakarta EE** | Jakarta Enterprise Edition | The renamed Java EE spec; version 11 ships with Spring Boot 4. |
| **LTS** | Long-Term Support | A release line with a published support window. |
| **EOL** | End of Life | No more security patches. Micronaut's lack of a published EOL policy eliminated it. |
| **CVE** | Common Vulnerabilities and Exposures | The public vulnerability catalogue. |
| **OSS** | Open Source Software | As in "Spring Boot 3.x lost OSS support at end of 2025." |
| **al2023** | Amazon Linux 2023 | The OS behind Lambda runtimes; `provided.al2023` is a custom runtime, patched by you. |
| **arm64** | *(architecture, not acronym)* | AWS Graviton processors; cheaper than x86 and our build target. |
| **UUID** | Universally Unique Identifier | Must be generated **inside the handler**, never at init. |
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
| **UTC** | Coordinated Universal Time | `startsAtUtc` on the lesson time, the unambiguous instant stored beside local-date keys. |
| **DST** | Daylight Saving Time | Handled by EventBridge Scheduler's IANA support, not our own arithmetic. |
| **ISO-8601** | *(ISO standard 8601)* | The date/time format standard — `2026-07-29T14:30:00Z`. |
| **cron** | *(from "chronos")* | Recurring schedule syntax, driving BladeBook's scheduled jobs (ADR-MASTER §14). |
| **Lesson time** | *(not an acronym)* | One bookable time on a coach's calendar, stored ahead from the schedule: `OPEN`, `BOOKED` or `HELD`, carrying the lesson's total price (`priceMinor`), length, notice period, ice type, capacity, `shareCount`, `joinOrder` and any **pending leave**. Each skater in it has a **seat**. |
| **Held lesson time** | *(not an acronym)* | A lesson time the coach kept closed after cancelling: no seats, shown to families as taken. |
| **Seat** | *(not an acronym)* | One skater's place in a lesson time, holding their attendance and payment. Their share isn't stored but worked out as `priceMinor ÷ shareCount`. An invited seat belongs to the inviting family until accepted, carrying `invitedClientId` meanwhile. |
| **Freed place** | *(not an acronym)* | A shared lesson whose other skater left in time, leaving the staying family's lesson private at the full price; only it can be offered to a new skater, for that one lesson (ADR-MASTER §8). |
| **Remaining dates** | *(not an acronym)* | The dates a staying family still has to answer for after the other skater left a shared series in time, shown on one keep-or-cancel card per series. |
| **Answer-by** | *(not an acronym)* | When the staying family's keep-or-cancel question closes: the start of the notice period or 7 days after the leave, whichever is first. Stored as `answerBy` on the **pending leave**; no answer keeps the lesson (I36). |
| **Pending leave** | *(not an acronym)* | What a lesson time records when one skater leaves a shared lesson in time: who left, who stays, `answerBy`. The leave makes the staying skater's lesson private at the full price; the staying family's keep or cancel clears it, and no answer keeps the lesson (I36). |
| **Share count** | *(not an acronym)* | `shareCount` on a lesson time: how many skaters split the price. Rises when a skater joins, set to the remaining skaters by an in-time leave, unchanged by a late one (ADR-MASTER §8). |
| **Join order** | *(not an acronym)* | `joinOrder` on a lesson time: the sharing skaters, earliest first; odd cents go to the earliest. |
| **choiceAnswerBy** | *(not an acronym)* | A read-only copy of the pending leave's `answerBy` on the staying family's seat, written by `consumer-invite`, so their screens can ask *Keep or cancel?*. |
| **invitedClientId** | *(not an acronym)* | A read-only copy on an invited seat naming the invited family, so the invitation shows to them before they accept; not ownership. |
| **Hourly deadline sweep** | *(not an acronym)* | `sched-deadline-sweep`: hourly, it reads due records from GSI4, re-checks each and, in MVP, only expires invitations whose lesson has started (I36). Sends no email itself. |
| **Share code** | *(not an acronym)* | A permanent per-skater code used to invite them to a shared lesson, such as `MIA-4K7QX`; a lookup shows only the display name (ADR-MASTER §5). |
| **`SKATERCODE#`** | *(not an acronym)* | The item storing a share code with the skater's `studentId` and display name, readable only by a signed-in family's session; not the coach code's `CODE#` item (ADR-MASTER §16). |
| **Share-check** | *(not an acronym)* | `POST /api/client/share-check`: given a share code and coach, returns the display name and whether the skater is `ACTIVE` with that coach; advisory, the booking transaction decides. |
| **Consent link** | *(not an acronym)* | Phase 2: a shared-lesson invitation that also adds a skater new to the coach as `PENDING`. |
| **Lesson-time roller** | *(not an acronym)* | `sched-lesson-roller`, the nightly job keeping lesson times stored about 15 months ahead; creates only missing ones, so it's safe to re-run. |
| **Lesson-record window** | *(not an acronym)* | How long a settled lesson or payment record is kept before TTL deletes it: **16 months**. Not the three-month **booking window**. |
| **Date-override window** | *(not an acronym)* | How long schedule records with no booking in them are kept after their date: **30 days**. |

---

## Privacy, security & compliance

| Term | Stands for | In BladeBook |
|---|---|---|
| **PII** | Personally Identifiable Information | Names, emails, phone numbers; §7 collects only what scheduling, contact and the skater's registration number need. |
| **PCI** | Payment Card Industry (Data Security Standard) | The card-data standard; out of scope, as BladeBook takes no card payments. |
| **TIN** | Taxpayer Identification Number | A United States tax identifier, of which the EIN is one kind. Not collected. |
| **COPPA** | Children's Online Privacy Protection Act | US law on data about children under 13; applies where `isMinor = true`, and is flagged for legal review before launch (§7). |
| **SQLi** | SQL injection | An attack class covered by the WAF managed rules, though largely moot for DynamoDB. |
| **SQL** | Structured Query Language | Relational query language. Not used. |
| **XSS** | Cross-Site Scripting | Injecting script into a page another user views; covered by WAF managed rules. |
| **SAST** | Static Application Security Testing | Scanning source for security flaws: GitHub **CodeQL** on every pull request and merge; high or critical findings block. |
| **DAST** | Dynamic Application Security Testing | Attacking the running app from outside; run **against dev only**, with ZAP. |
| **OSV** | Open Source Vulnerabilities | The public database of known vulnerabilities in open-source libraries. OSV-Scanner checks every library against it in the pull-request checks' `dependencies` job. |
| **OWASP** | Open Worldwide Application Security Project | A non-profit publishing web-security guidance and tools, ZAP among them. |
| **ZAP** | Zed Attack Proxy | OWASP's free DAST scanner, run against dev before launch and security-relevant releases. |

---

## Messaging

| Term | Stands for | In BladeBook |
|---|---|---|
| **SMS** | Short Message Service | Text messages via SNS, **opt-in per phone number**. In MVP the only text is the coach's late-cancellation alert; texts to clients are Phase 2. |
| **10DLC** | 10-Digit Long Code | The US registration required before application-to-person SMS can send; ~$2/mo plus a one-time fee. |
| **A2P** | Application-to-Person | Messages sent by software, the category 10DLC governs. |
| **TCPA** | Telephone Consumer Protection Act | US law on consent for automated texts and calls. |
| **CTIA** | Cellular Telecommunications Industry Association | The industry body whose messaging guidelines carriers enforce. |
| **RCS** | Rich Communication Services | A possible SMS successor. Not used; a revisit trigger for the SMS message rules. |
| **GSM-7** | GSM 03.38 7-bit alphabet | The default SMS character set, **160 characters per segment**, every BladeBook SMS's budget; extension characters (`[ ] { } \ ~ ^ \|` `€`) count double. |
| **UCS-2** | Universal Coded Character Set, 2-byte | The encoding any non-GSM-7 character forces, cutting a segment to **70** characters; why BladeBook SMS is restricted to GSM-7. |
| **Segment** | *(not an acronym)* | One billable SMS unit; each message is allowed exactly one. |
| **MX** | Mail Exchange | The DNS record naming a domain's mail server; `e2e.dev.bladebook.org`'s points at SES so end-to-end test email lands in S3. |
| **IMAP** | Internet Message Access Protocol | How a program reads a mailbox; rejected for end-to-end tests, as its password would open the owner's whole inbox. |

---

## Enumerated values

The model's enums, value by value. Where two enums sit on the same item and are easily
confused, the distinction is stated rather than left to be inferred.

### `CLIENT.clientRelationship` — who the client is to the student

A **client** books, is billed, and is notified. This records why they hold that role.

| Value | Meaning |
|---|---|
| `SELF` | An adult booking for themselves; the `client*` fields hold their own details. |
| `GUARDIAN` | Books for a minor student: a parent or anyone else responsible for them. |

> Only `isMinor` gates the child-data obligations in §7, never `clientRelationship`.

### `STUDENT.studentStatus` — whether this student may book

| Value | Meaning |
|---|---|
| `PENDING` | Created by a client who entered the coach's `coachCode`, not yet confirmed by the coach. **Cannot book.** |
| `ACTIVE` | Confirmed by the coach. Can book. |

> Also copied onto the `CLIENT#…/STUDENT#…` link item.

### `LESSON.lessonStatus` — whether a lesson time is free

| Value | Meaning |
|---|---|
| `OPEN` | Free; families can book it. |
| `BOOKED` | At least one seat taken. |
| `HELD` | Kept closed by the coach after cancelling; no seats. |

### `SEAT.seatStatus` — where one skater's place in a lesson stands

| Value | Meaning |
|---|---|
| `INVITED` | Invited by another family; the place is held, and the skater pays nothing yet. |
| `BOOKED` | In the lesson, paying their share. |
| `CHECKED_IN` | Marked present by the coach. |
| `NO_SHOW` | Marked absent by the coach, never inferred. Charged `missedLessonFeeMinor` like a late cancellation (`0` in MVP), and stays `UNPAID` until paid or waived. |

Phase 2 adds `AWAITING_COACH`.

### `SEATEND.seatOutcome` — how an invitation ended

On a `SEATEND#` record, written when an invited seat ends without joining.

| Value | Meaning |
|---|---|
| `DECLINED` | The invited family said no. |
| `WITHDRAWN` | The inviting family withdrew it, or cancelled their own seat, while it was still `INVITED`. |
| `EXPIRED` | The lesson started while it was still `INVITED`; ended by the sweep. |

`endedBy`: the family or `SWEEP`; the coach too from Phase 2 (ADR-MASTER §8).

### `dueKind` — which deadline a record is waiting on

On a record in GSI4, beside `dueAt`; the hourly deadline sweep acts on it when due.

| Value | Meaning |
|---|---|
| `EXPIRE` | An invitation still `INVITED` at the lesson's start; on the invited seat. |
| `ANSWER` | Older records only, no longer written (I36); the sweep clears it. |

Phase 2 adds `WARN` and `INVITER_LEFT`.

### `SEAT.paymentStatus` — whether the money arrived

On each seat, so each skater in a shared lesson pays separately.

| Value | Meaning |
|---|---|
| `UNPAID` | At creation; carries the GSI3 keys, so it shows as outstanding. |
| `PAID` | Marked paid by the coach; the GSI3 keys are removed. |
| `WAIVED` | Forgiven by the coach; the GSI3 keys are removed. |

> Not `paymentReminderSent` / `paymentReminderCount`, which record that we **asked**.

### `SEAT.paidVia` — how the client paid

Optionally set by the coach when marking a lesson paid, from the payment types on their profile plus `OTHER`.

| Value | Meaning |
|---|---|
| `CASH` | Cash; offered only if the coach accepts cash (`acceptsCash`). |
| `CASHAPP` | The coach's Cashapp handle. |
| `VENMO` | The coach's Venmo handle. |
| `PAYPAL` | The coach's PayPal handle. |
| `OTHER` | Any other way, including a payment type since removed. |

### `RECURRENCE.recurrenceStatus` — whether a series is still running

On the `RECURRENCE#` header; the application never deletes a header.

| Value | Meaning |
|---|---|
| `ACTIVE` | The series is running. |
| `ENDED` | The series has ended. |

### `STUDENT.bookingBlockAnswer` — the coach's answer to a booking block

On the `STUDENT#` items of a family blocked from booking; kept when the block is lifted.

| Value | Meaning |
|---|---|
| `KEEP` | Keep the family's upcoming lessons. |
| `CANCEL` | Cancel the family's upcoming lessons and series. |

### `SKATER.skatingOrg` — which organisation issued the skater's number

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
| `UNPAID_BALANCE` | The coach cancelled a booking-blocked family's upcoming lessons and series. Never chargeable. |
| `NO_ANSWER` | Older records only, no longer written (I36): cancelled because a staying family didn't answer. Never chargeable. |

### `CHANGE_BATCH.batchSource` — *what kind* of action produced the batch

A change batch holds cancelled and re-priced lines. `cancelledBy` says who acted,
`batchSource` what they did: one coach-cancelled lesson is `COACH` + `LESSON`.

| Value | Meaning |
|---|---|
| `DEFAULT` | A change to the coach's default weekly pattern. |
| `DATE_OVERRIDE` | A change to specific dates: a camp, a blackout, a temporary schedule. |
| `LESSON` | One lesson cancelled on its own, by the coach or a client. |
| `DAY` | The coach cancelled everything remaining on one day. |
| `WEEK` | The coach cancelled a whole Sun–Sat week. |
| `UNPAID_BALANCE` | The coach cancelled a booking-blocked family's lessons. |
| `RECURRENCE` | A client shortened, thinned or ended a recurrence; plays no part in whether a line is charged. |

### `executionStatus` — whether the cancellation has been carried out

On the `CHANGEBATCH#` header and each `CANCELLED#` and `REPRICED#` line. Not `notificationStatus`, which asks whether anyone was told.

| Value | Meaning |
|---|---|
| `PLANNED` | In the plan; not yet carried out. |
| `EXECUTED` | On a line, carried out; on the header, every line `EXECUTED` or `SKIPPED`, which triggers the notifier. |
| `SKIPPED` | Lines only: no longer applied when re-checked (see `skippedReason`). |

### `CHANGE_BATCH.planStatus` — whether the plan is fully written

| Value | Meaning |
|---|---|
| `WRITING` | Plan records are being written; nothing is changed yet. |
| `COMPLETE` | The plan is fully written; carrying it out may begin. |

### `skippedReason` — why a planned record was not carried out

On `CANCELLED#` and `REPRICED#` lines marked `SKIPPED`.

| Value | Meaning |
|---|---|
| `BOOKING_GONE` | The booking no longer exists, usually cancelled by the family. |
| `NO_LONGER_NEEDED` | The coach's current schedule no longer calls for the change. |
| `LESSON_PASSED` | The lesson passed first; for a cancellation the family was never told, so the coach is. |
| `CHECKED_IN` | Someone in the lesson is checked in or a no-show, so the lesson is kept; shown on the coach's save status. |

### `REPRICED_LESSON.direction` — which way the price moved

| Value | Meaning |
|---|---|
| `INCREASE` | Price or fee up; applied only to lessons beyond `requiredNoticeHours`. |
| `DECREASE` | Price or fee down; applied to every upcoming lesson. |

### `CANCELLED_LESSON.notificationStatus` — whether the person was told

Also on `REPRICED_LESSON` lines. Recorded per lesson, though one message goes per client per batch.

| Value | Meaning |
|---|---|
| `PENDING` | Recorded; the notifier hasn't run or is retrying. |
| `SENT` | SES (and SNS where opted in) **accepted** the message; not proof of delivery. |
| `FAILED` | SES refused the message (`MessageRejected`) or the number isn't registered. BladeBook doesn't see per-message bounces. |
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

The retired ADRs (`docs/adr/retired/`) still use these names.

- **coach app** — retired; now **Coach website** (desk) or **Rinkside app** (rink).
- **staging environment** — retired; now **dev environment**.
- **canary** (the check after each deploy) — renamed; now **post-deploy check**.
- **`lateFeeMinor`** — renamed; now **`missedLessonFeeMinor`**.
- **`lateCancellationHours`** — renamed; now **`requiredNoticeHours`**.
- **booking** (the `BOOKING` item) — retired; now a **lesson time** and its **seats**.
- **`SLOT#` / `BOOKING#`** — retired; now **`LESSON#`** and **`SEAT#`**.
- **`BOOKING.bookingStatus`** — retired; now **`SEAT.seatStatus`** and **`LESSON.lessonStatus`**.
- **`BOOKING.paymentStatus` / `BOOKING.paidVia`** — moved; now **`SEAT.paymentStatus`** / **`SEAT.paidVia`**.
- **`COACH_HELD`** — retired; now a **held lesson time** (`HELD`).
- **`INVITATION.inviteStatus`** — retired; now the invited seat's **`seatStatus`**, ending as **`SEATEND.seatOutcome`**.
- **`YOUR_CHOICE`** — retired; now the lesson time's **pending leave**.
- **`amountMinor`** (on a seat) — retired; no replacement.
- **The shared-lesson nightly sweep** — retired; now the **hourly deadline sweep**.
- **`CANCELLATION_BATCH` / `CANCELBATCH#`** — renamed; now **`CHANGE_BATCH`** / **`CHANGEBATCH#`**.
- **`PARENT`** — retired; now **`GUARDIAN`**.
- **`checkin-tenant`** — retired; now **`coach-tenant`**.
