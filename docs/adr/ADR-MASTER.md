# BladeBook — Master Decision Record

**What this is.** Every decision in ADR-001 to ADR-035 (ADR-034 unused) that is still in force, merged into one
statement of what gets built. Superseded decisions, history, dates and rejected alternatives are
left out. Each section names the ADRs it comes from, for the reasoning.
Product content — screens, wording, user flows and product rules — lives in `FeatureDecriptions/`
(split out 2026-11-08); sections here point to the feature file instead of restating it.

**Current through:** ADR-035.

**Where this and an ADR disagree, the ADR wins**, and this file needs correcting. When an ADR is
added or amended, update the section it touches here.

**Words used here.** A **skater** (`student` in the model) is the person coached, any age. A
**family** (`client` in the model) is whoever books and is billed: the skater themselves when
an adult, or a guardian. A **lesson time** is a bookable time in a coach's schedule; a **seat**
is one skater's place in a lesson time. Acronyms are defined in [glossary.md](../glossary.md).

---

## Contents

1. [Stack and project layout](#1-stack-and-project-layout)
2. [Functions](#2-functions)
3. [Data model](#3-data-model)
4. [Coach sign-up and profile](#4-coach-sign-up-and-profile)
5. [Family registration, skaters and coaches](#5-family-registration-skaters-and-coaches)
6. [The schedule and the schedule editor](#6-the-schedule-and-the-schedule-editor)
7. [Lesson times, seats and booking](#7-lesson-times-seats-and-booking)
8. [Shared lessons](#8-shared-lessons)
9. [Schedule changes: preview, cancel and re-price](#9-schedule-changes-preview-cancel-and-re-price)
10. [Cancellation](#10-cancellation)
11. [Attendance and the rinkside page](#11-attendance-and-the-rinkside-page)
12. [Payments and the financial page](#12-payments-and-the-financial-page)
13. [Notifications](#13-notifications)
14. [Scheduled jobs](#14-scheduled-jobs)
15. [Sign-in and sessions](#15-sign-in-and-sessions)
16. [Data isolation](#16-data-isolation)
17. [Web Application Firewall](#17-web-application-firewall)
18. [Personal-data access logging](#18-personal-data-access-logging)
19. [Reliability and operations](#19-reliability-and-operations)
20. [Retention and archive](#20-retention-and-archive)
21. [Environments: production and dev](#21-environments-production-and-dev)
22. [Testing](#22-testing)
23. [Continuous integration and deployment](#23-continuous-integration-and-deployment)
24. [Not in MVP](#24-not-in-mvp)
25. [Still undecided](#25-still-undecided)
26. [Source map](#26-source-map)

---

## 1. Stack and project layout

*Sources: ADR-001 (A10 for the runtime), ADR-013, ADR-019, ADR-023.*

| Layer | Decision |
|---|---|
| Compute | AWS Lambda on the managed **`java17.al2023`** runtime (Java 17 on Amazon Linux 2023, deprecated 2029-06-30), **arm64**. No SnapStart. No language feature newer than Java 17. Not the plain `java17` runtime, which is on Amazon Linux 2. |
| API functions | **Spring Boot 4** through `aws-serverless-java-container` 3.x. Two functions, `api-coach` and `api-client`, split on the trust boundary (coach versus family). |
| Event and scheduled functions | Plain `RequestHandler` classes, no framework, all in one `consumers.jar` with one handler entry point per function. |
| Domain code | `backend/core/` is **framework-free**: plain Java and AWS SDK v2, no Spring annotations below the controller layer. |
| API | API Gateway **REST API** with the built-in **Cognito authorizer** on every protected route. Cross-origin resource sharing (CORS) set for the sites' domain. |
| Data | One DynamoDB table, on-demand. |
| Sign-in | One Cognito user pool. Groups `Coach` and `Client`. |
| Events | DynamoDB Streams → EventBridge Pipe → custom EventBridge bus; EventBridge Scheduler for timed jobs. |
| Email / SMS | SES for email; SNS for SMS. |
| Frontend | React + TypeScript + Vite, served from S3 through CloudFront. Theme: **Harbor** (`design/harbor/`). |
| Infrastructure as Code | **AWS CDK (TypeScript)** — decided by the owner 2026-11-12 (ADR-001 A4 resolved). It must (1) fail the build on least-privilege violations (`cdk-nag`), (2) never deploy a stale JAR, (3) build and destroy the dev stack from nothing, and (4) deploy into two AWS accounts through an OpenID Connect (OIDC) deploy role. |

**Repository** — one monorepo:

```
bladebook/
├── docs/                    # architecture.md, adr/, glossary.md, …
├── backend/                 # Maven multi-module, Java 17
│   ├── core/                # framework-free domain, DynamoDB access, events
│   ├── api-coach/           # Spring Boot 4 → api-coach
│   ├── api-client/          # Spring Boot 4 → api-client
│   └── consumers/           # every event and scheduled handler, one JAR
├── web/                     # React + TS + Vite (npm workspace)
├── infra/                   # IaC (CDK TypeScript)
└── <root>/fixtures.json     # shared test cases read by Java and TypeScript (§22)
```

- **`web/` builds two sites from one source tree:** the **coach website** and the **family
  website**. The **rinkside page** is a separate entry point inside the coach website at
  `/rinkside/` (`app.bladebook.org/rinkside/`; ADR-023, 2026-11-16; moved in the code 2026-11-17, I14), shipped with it. It loads only today's lessons, attendance, contact reveal
  and cancellation, never the schedule editor.
- **Locally**, `api-coach` runs on `:8080` and `api-client` on `:8081` as ordinary `main()`
  processes, and Vite proxies `/api/coach/*` and `/api/client/*` to them.
- **ArchUnit rule:** no class outside `com.bladebook.core.data` may reference `DynamoDbClient`.
- **Lambda aliases** for versioning and rollback are recommended, not required.
- **The web app retries once** on a server error: an idempotent GET as is, a booking with the
  same idempotency key (§7).
- **The websites load nothing from other sites** (owner, 2026-11-17, I17). The Figtree font is
  served from BladeBook's own files (`@font-face` in the shared stylesheet), not Google Fonts, so
  all three pages (coach, family, rinkside) show it. Both CloudFront sites send a **strict Content
  Security Policy**: `default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self';
  img-src 'self' data:; connect-src 'self' https://cognito-idp.<region>.amazonaws.com;
  frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`. Batch 17c adds
  it, runs it report-only in dev until a click-through of every page reports nothing, then enforces
  it. Anything new from another site needs the policy changed on purpose. *Built 2026-11-20 (17c), with
  `manifest-src`, `worker-src` and `frame-src 'none'` spelled out too (`infra/lib/website.ts`). Production
  enforces it; dev ran it report-only. The three sign-in screens reported nothing (2026-11-20), then every
  signed-in page of both websites and rinkside (2026-12-03, Batch 30c, G-49), and dev enforces it too. The font is
  `@fontsource/figtree` (pinned), imported by `web/src/shared/styles/fonts.css`.*
- **Scheduler rules** are one per job, pinned to the launch timezone (`America/Chicago`, Central; owner, 2026-11-17, I7) with
  Scheduler's IANA timezone support. A second timezone is one more rule per job; the data
  already carries each coach's timezone. Until then a Pacific coach's families get the 7am
  reminder at 5 AM their time, and a Mountain coach's at 6 AM (root `README.md`, G-33). Verify one rule across a daylight-saving boundary
  before relying on it.

---

## 2. Functions

*Sources: ADR-001 (A5, A6, A8, A9 and later amendments), ADR-010, ADR-017, ADR-018, ADR-021,
ADR-023 (d10), ADR-025, ADR-026, ADR-031, ADR-033, ADR-035.*

~~**Sixteen functions.**~~ **Seventeen functions** since ADR-035 (2026-12-14) added `sched-late-payment`. The end-of-day report, `sched-daily-report`, is Phase 2 (owner, 2026-11-11; §24).
*A coach who is also a parent (owner, 2026-11-30; ADR-023):* a Cognito post-authentication trigger adds
`Client`; `auth-post-confirmation` serves it too, telling the two apart by `triggerSource`, so still sixteen (owner, 2026-11-30; §15). *Seventeen since ADR-035's `sched-late-payment`.*
*Amended 2026-11-30 (owner): both directions; on a coach-website sign-in it adds `Coach` to a family's account the same way (§15).*

| Function | Trigger | Job |
|---|---|---|
| `api-coach` | API Gateway | Every coach-website and rinkside route. |
| `api-client` | API Gateway | Every family-website route, plus the coach-code lookup before sign-in. |
| `consumer-booking-confirmation` | `LessonBooked` | One confirmation email per booking request, listing its lessons; a series is one line with its start, how often and its end date (owner, 2026-11-25). |
| `consumer-payment-reminder` | `CheckInRecorded` | Payment-reminder email. |
| `consumer-schedule-change` | `ScheduleChanged` (and direct invocation by `reconcile-schedule` and `sched-drift-check`) | Adds, removes, cancels and re-prices lesson times (§9); finishes a stuck change batch, including a coach's multi-lesson cancel (§10, §19). |
| `consumer-change-notifier` | `LessonsChanged` | One message per family (or to the coach) per change batch; the coach's late-cancellation SMS. |
| `consumer-student-link` | `StudentChanged` | Keeps the family's link item in step with the coach's `STUDENT#` item, `bookingBlockedAt` included (ADR-035 d4); sends the decline email. |
| `consumer-family-sync` | `FamilyChanged` | Copies family and skater details to every coach's `STUDENT#` record and upcoming seats; issues share codes. |
| `consumer-invite` | Seat changes, lesson-time `pendingLeave` changes, and booking, joined and ended markers | Writes read-only copies on seats; sends shared-lesson emails (§8). A booking's invitation, an answer's "joined" emails, and "declined" and "withdrawn" are sent from their markers, once every date is written (owner, 2026-11-25). |
| `consumer-ttl-archiver` | DynamoDB Stream, Time to Live (TTL) removals only | Copies expired items to the archive bucket. |
| `sched-day-reminder` | Scheduler, ~7:00am | Day-of emails to families; the coach's morning email. |
| `sched-unpaid-reminder` | Scheduler, weekly | Long-unpaid lessons, to the coach. |
| `sched-drift-check` | Scheduler, nightly | Checks for unfinished or missing schedule changes; hands a stuck batch to `consumer-schedule-change` to finish (2026-11-17). Writes nothing to the table itself. |
| `sched-lesson-roller` | Scheduler, nightly; and January 1–7 (2026-11-16) | Keeps lesson times stored ~15 months ahead. Its second rule, `sched-year-close`, saves last year's figures for every coach (§12, §14). |
| `sched-deadline-sweep` | Scheduler, hourly | Acts on shared-lesson deadlines (GSI4). |
| `sched-late-payment` | Scheduler, daily 02:00 `America/Chicago` | Adds the late-payment fee to overdue owed lines, starts booking blocks and emails the coach the keep-or-cancel question, and clears blocks whose overdue balance is $0 (§14; ADR-035 d3). |
| `auth-post-confirmation` | Cognito post-confirmation, when a new account's email is verified; *and (owner, 2026-11-30, not built yet) Cognito post-authentication, on every sign-in* | Adds `Coach` or `Client`, chosen by the app client the person signed up through (ADR-023 d10). *On sign-in it does nothing unless the sign-in carries the "add the other side" note; then it adds this app client's group: `Client` through the family app client, `Coach` through the coach app client (a coach who is also a parent, and a family who starts coaching, `FeatureDecriptions/Coach Who Is Also a Parent.md`). A failure there fails the sign-in.* *(Amended 2026-11-30: it reads no groups; adding a group the account already has changes nothing.)* |

**Outside the count**, not in the request path: the
**dev scanner** (in dev's application stack); the **transform Lambda** (in the production
account's data-loading stack).

### Execution roles

IAM enforces the **actions**, **indexes** and **other services** below. It cannot tell item types
apart inside one partition (there is no sort-key condition), so which items a function touches is
held by code and tests. Inside `TransactWriteItems`, IAM checks each write as its own action
(`PutItem`, `UpdateItem`, `DeleteItem`, `ConditionCheckItem`), so a role's transactions can do only
what its single-item actions allow.

| Function | DynamoDB | Indexes | Other services |
|---|---|---|---|
| `api-coach` | **None on its own role.** Assumes `coach-tenant` per request (§16). | GSI3 only, via `coach-tenant` | `ses:SendEmail` for **one template only**, the business-email confirmation (`business-email-confirmation`, ADR-016), from the environment's sending address (`ses:FromAddress`). Written into the template's resource ARN where SES allows; 17b's infrastructure test checks that any other template is refused (owner, 2026-11-17, I9). `secretsmanager:GetSecretValue` on the origin secret only, to check CloudFront's header (ADR-019, I1; owner, 2026-11-17). *ADR-035 d6: through `coach-tenant`, its existing writes to seats and `STUDENT#` items now include the late-payment fee attributes and `bookingBlockedAt`/`bookingBlockAnswer`; it reads GSI3 filtered on `clientId` to lift a block (d5; §7, §12).* |
| `api-client` | **None on its own role.** Assumes `client-tenant` per request, and `code-lookup` before sign-in (§16). | GSI1 only, via `client-tenant` | `secretsmanager:GetSecretValue` on the origin secret only, to check CloudFront's header (ADR-019, I1; owner, 2026-11-17) |
| `consumer-booking-confirmation` | `GetItem`, `Query` on the coach's and family's partitions; `UpdateItem` on the coach's (its guard). *Query added (owner, 2026-11-18, I22)* | none | `ses:SendEmail` |
| `consumer-payment-reminder` | `GetItem`, `Query` on the coach's and family's partitions; `UpdateItem` on the coach's. *Query added, `TransactWriteItems` dropped (unused) (owner, 2026-11-18, I22)* | none | `ses:SendEmail` (SNS from Phase 2) |
| `consumer-change-notifier` | `GetItem`, `Query`, `UpdateItem`, `TransactWriteItems` | none | `ses:SendEmail`, `sns:Publish`, `sns:CheckIfPhoneNumberIsOptedOut` |
| `consumer-schedule-change` | `GetItem`, `Query`, `PutItem`, `UpdateItem`, `DeleteItem`, `TransactWriteItems` | none | none |
| `consumer-student-link` | `UpdateItem`, `DeleteItem` and `GetItem` on the family's link; `GetItem` on the coach profile and the family's profile (the decline email's address, (owner, 2026-11-18, I22)). *Its link writes also mirror `bookingBlockedAt` (ADR-035 d6).* | none | `ses:SendEmail` |
| `consumer-family-sync` | `Query` on the family's partition; `UpdateItem` on it and the coaches' partitions; `PutItem` and `DeleteItem` on `SKATERCODE#` items only (issuing share codes, (owner, 2026-11-18, I22)) | none | none |
| `consumer-invite` | Reads; `UpdateItem` limited by `dynamodb:Attributes` to the key fields, `partnerName`, `partnerStatus`, `invitedClientId`, `GSI1PK`, `GSI1SK`, `choiceAnswerBy`, and its own email guards `inviteEmailSent`, `joinedEmailSent`, `joinedHostEmailSent` (2026-11-23) and (on ended invitations) `emailSent` (owner, 2026-11-18, I22). **No `PutItem` or `DeleteItem.`** | **GSI1** (`Query`, the family's seats) | `ses:SendEmail`, `sns:Publish` |
| `consumer-ttl-archiver` | **None** — reads the stream only | none | `s3:PutObject`, `s3:PutObjectTagging` on the archive bucket |
| `sched-day-reminder` | `Query` on GSI2; `GetItem` on the coach's and family's profiles; `UpdateItem` on the coach's partition (its guards). *Family profile added, `TransactWriteItems` dropped (unused) (owner, 2026-11-18, I23)* | **GSI2** | `ses:SendEmail` (SNS from Phase 2) |
| `sched-unpaid-reminder` | `Scan` on GSI3; `GetItem`, `Query` and `UpdateItem` in the coach's partition (the `Query` lists a lesson's seats, for a shared lesson's split, (owner, 2026-11-18, I23)). Reads its threshold with `ssm:GetParameter` on that one parameter | **GSI3** (scanned) | `ses:SendEmail` |
| `sched-drift-check` | `Query` on GSI2 and the table, `GetItem` — **read-only** | **GSI2** | `lambda:InvokeFunction` on `consumer-schedule-change` only (to finish a stuck batch, 2026-11-17). ~~`sns:Publish` to the operator alert topic only;~~ CloudWatch metrics, written as log lines (no permission needed): it pages through the alarms on them, like every other job (owner, 2026-11-18, I25) |
| `sched-lesson-roller` (with `sched-year-close`, its second rule) | `Scan` of the table limited by `dynamodb:Attributes` to `PK` and `SK` (with `Select = SPECIFIC_ATTRIBUTES`), to list the coaches; `GetItem`, `Query` and `PutItem` on the table. **No `UpdateItem` or `DeleteItem`**: it only adds lesson times and saves `CLOSEDYEAR#` items, each under an `attribute_not_exists` condition. *Written 2026-11-17 (owner; Blocker 24).* | none | CloudWatch metrics (its completion metric) |
| `sched-late-payment` | `Scan` on GSI3; `GetItem` on the coach's `PROFILE`; `Query` on `STUDENT#` items by coach; `UpdateItem` on `SEAT#` and `CANCELLED#` items limited by `dynamodb:Attributes` to the late-payment fee attributes (§7), and on `STUDENT#` items limited to `bookingBlockedAt`, `bookingBlockEmailedAt`, and `bookingBlockAnswer` and `bookingBlockLiftedBy` (removed on a new block). *ADR-035 d6 (2026-12-14).* | **GSI3** (scanned) | `ses:SendEmail` to coaches (the keep-or-cancel email) |
| `sched-deadline-sweep` | `Query` on GSI4 only; `GetItem`, `PutItem`, `UpdateItem` and `DeleteItem` on the table. **No `Query` or `Scan` of the table itself.** It deletes an expired invited seat or the staying seat on a no-answer, writes `SEATEND#`, `CHANGEBATCH#` and `CANCELLED#` items, and updates the lesson time and the deadline. *Since I36 (2026-11-23) it deletes only expired invited seats and writes no `CHANGEBATCH#` or `CANCELLED#` items.* One of three functions whose execution role can delete in any coach's partition (with `consumer-schedule-change` and `consumer-student-link`). *Written 2026-11-17 (owner; Blocker 24).* | **GSI4** (only this function) | none: it sends no email; its emails come from `consumer-invite` and `consumer-change-notifier` (owner, 2026-10-20) |
| `auth-post-confirmation` | **None** | none | `cognito-idp:AdminAddUserToGroup` on this user pool only. Cognito calls it synchronously, so it has no dead-letter queue. ~~If it fails, confirmation fails and the person tries again (ADR-023 d10).~~ *Cognito confirms the account first, so a failure leaves it confirmed with no group, and the person can't retry (found in dev, 2026-11-18). Its errors page the owner, who adds the group by hand (`docs/runbooks/stuck-account.md`; owner, 2026-11-18, I27).* *Serves both triggers since 2026-11-30.* |

**Each role is held by `dynamodb:LeadingKeys` to the partitions it touches** (`COACH#`, `CLIENT#`,
`SKATERCODE#`), and was written from what its code calls (Batch 17b; owner, 2026-11-18, I22 for the
consumers, I23 for the scheduled jobs). Inside
`TransactWriteItems` each write is checked as its item action, so no role lists it.

**Every email is sent from a stored SES template**, so IAM sees each `ses:SendEmail` in this table as
`ses:SendTemplatedEmail`, and that is the action granted: a role can send nothing but templates (found
deploying `api-coach`'s, 2026-11-17).

Every function writes its own log group; those that read personal data also write the separate
access-log group (§18), with `logs:CreateLogStream` and `logs:PutLogEvents` on that group only. Every event consumer has a dead-letter queue (§19). Key-management
permissions follow the keys that encrypt the table and buckets.

**Cross-tenant indexes (GSI2, GSI3 scan, GSI4) are held only by scheduled jobs.** No function a
person can call holds one.

---

## 3. Data model

*Sources: ADR-001 d4, ADR-002, ADR-003, ADR-004, ADR-006, ADR-008, ADR-009, ADR-010, ADR-015,
ADR-016, ADR-017, ADR-020, ADR-022, ADR-025, ADR-026, ADR-029, ADR-031, ADR-033, ADR-035.*

### General rules

- **One table**, single-table design. Coach codes, profiles and everything else share it.
  *Except support tickets (owner, 2026-12-07; Batch 28c): they get a table of their own,
  `bladebook-<env>-support`, so the main table's backups leave them out entirely. It has its own point-in-time
  recovery, apart from the main table's (`FeatureDecriptions/Support.md`).*
- **Money is an integer in minor units** (cents), never a float. Formatted only at the edge.
- **Currency** is `USD` or `CAD`, chosen at coach sign-up, and stamped on every lesson time.
  Amounts in different currencies are never summed.
- **Timezone.** `coachTimezone` (IANA) is required on the coach profile from the first write.
  Every lesson time stores `startsAtUtc` and `coachTz`; seats copy them. Date keys
  (`LESSON#<date>`, `GSI2PK = DATE#<date>`) are the coach's **local** date.
- **Attribute names avoid DynamoDB reserved words** (hence `coachTimezone`, not `timezone`).
- **`expiresAt`** (seconds since 1970) is the table's TTL attribute (§20).
- **`requestId`** on every item written: the correlation ID of the request, job or command that wrote it, carried across the stream to the consumers (§19; owner, 2026-11-30).
- **The stream** carries old and new images. It has exactly two readers: the EventBridge Pipe and
  `consumer-ttl-archiver`. Further consumers go through the Pipe and bus.
- **Point-in-time recovery on, deletion protection on, `RemovalPolicy.RETAIN`** on the production
  table.

### Items

| Item | PK | SK | Key attributes |
|---|---|---|---|
| Coach profile | `COACH#<coachId>` | `PROFILE` | See §4. `coachId` is the Cognito `sub`. |
| Coach code | `CODE#<coachCode>` | `CODE` | `coachId`, `coachFirstName`, `coachLastName`, `profilePhotoKey` |
| Default schedule | `COACH#<coachId>` | `SCHEDULE#DEFAULT` | `days` (weekday → blocks), `scheduleName`, `scheduleVersion` |
| Temporary schedule header | `COACH#<coachId>` | `SCHEDULE#TEMP#<tempId>` | `scheduleName`, `startDate`, `endDate` |
| Date override | `COACH#<coachId>` | `SCHEDULE#DATE#<yyyy-mm-dd>` | `blocks`, `tempId` |
| Schedule-change lease | `COACH#<coachId>` | `SCHEDULE#APPLYING` | `holder`, `leasedAt`, `rerun`: one run of the schedule change at a time (§9, "Execution"; 2026-11-23). Present only while a run holds it |
| Coach's skater record | `COACH#<coachId>` | `STUDENT#<studentId>` | `clientId`, `studentStatus`, `studentName`, contact copies (`clientName`, `clientEmail`, `clientPhone`), `skatingOrg`, `registrationNumber`, `bookingBlockedAt` (the family is blocked from booking with this coach; set on every skater in the family) and `bookingBlockAnswer` (the coach's keep-or-cancel answer), `bookingBlockEmailedAt` (the coach has been emailed about this block) and `bookingBlockLiftedBy` (the line whose marking lifted it, for *Undo*) (ADR-035 d4) |
| Lesson time | `COACH#<coachId>` | `LESSON#<date>#<startTime>` | `lessonStatus`, `lessonDate`, `startTime`, `startsAtUtc`, `coachTz`, `durationMinutes`, `priceMinor`, `currency`, `missedLessonFeeMinor`, `requiredNoticeHours`, `maxSkaters`, `seatsTaken`, `shareCount`, `joinOrder`, `blockSeq`, `iceType`, `scheduleVersion`, `pendingLeave`, `dueAt`/`dueKind` |
| Seat | `COACH#<coachId>` | `SEAT#<date>#<startTime>#<studentId>` | See §7 |
| Ended invitation | `COACH#<coachId>` | `SEATEND#<date>#<startTime>#<studentId>#<isoTs>` | `seatOutcome`, `endedAt`, `endedBy` (the family or `SWEEP`; the coach from Phase 2), `studentId`, `studentName`, `clientId`, `inviteId` |
| Change batch | `COACH#<coachId>` | `CHANGEBATCH#<isoTs>#<batchId>` | `batchSource`, `cancelledBy`, acting identity, `affectedFrom`, `affectedTo`, `lessonCount`, `clientCount`, `planStatus`, `executionStatus` |
| Cancellation line | `COACH#<coachId>` | `CANCELLED#<isoTs>#<batchId>#<seatKey>` | `lessonDate`, `startTime`, `durationMinutes`, `priceMinor`, `studentId`, `studentName`, `clientId`, `recurrenceId`, `cancelledAt`, `noticeHours`, `executionStatus`, `skippedReason`, `notificationStatus`, `notifiedAt`, `channels`, `failureReason`, `claimedAt` (while `PENDING`, 2026-11-23); on owed lines, `latePaymentFeeMinor`, `latePaymentFeeAddedAt`, `latePaymentFeeWaivedAt`, `latePaymentFeeWaivedBy` (ADR-035 d1) |
| Re-price line | `COACH#<coachId>` | `REPRICED#<isoTs>#<batchId>#<seatKey>` | seat, skater, family, date and time, old and new price and fee, `direction`, `executionStatus`, `notificationStatus` |
| Closed year's figures | `COACH#<coachId>` | `CLOSEDYEAR#<year>` | `year`, `months` (each `month`, `hasLessons`, `paidLessons`, `gross`, `earlierLessons`, `earlierGross`, `undoneLessons`, `undoneGross`; amounts per currency), `savedAt`, `savedBy` (`JOB` \| `READ` \| `UNDO`). Written once (§12; 2026-11-16) |
| Payment correction | `COACH#<coachId>` | `PAYCORRECTION#<isoTs>#<seatKey>` | `undoneAt`, `lessonDate`, `startTime`, `studentId`, `amountMinor`, `currency`, `forYear`, `undoneBy`, `expiresAt` (lesson-record window, §20) (§12; 2026-11-16) |
| Family profile | `CLIENT#<sub>` | `PROFILE` | `clientName`, `clientEmail`, `clientPhone`, `smsOptIn` (Phase 2) |
| Skater | `CLIENT#<sub>` | `SKATER#<studentId>` | `studentName`, `isMinor`, `clientRelationship`, `shareCode`, `skatingOrg`, `registrationNumber` |
| Link (skater ↔ coach) | `CLIENT#<sub>` | `STUDENT#<coachId>#<studentId>` | `studentName`, status, the coach's name, `signedUpAt` (the coach's record's, so a decline deletes only the link it belonged to; 2026-11-21), `declineEmailAt` (the decline email's claim: the link goes only after the email, so a send SES doesn't accept is retried; 2026-11-23), `bookingBlockedAt` (mirrored from the coach's record by `consumer-student-link`, so the booking page can show the block; ADR-035 d4) |
| Recurrence header | `CLIENT#<sub>` | `RECURRENCE#<coachId>#<recurrenceId>` | `studentId`, `clientId`, `weekday`, `startTime`, `intervalWeeks`, `endDate`, `startedOn`, `recurrenceStatus`, `changingId` and `changingSince` (a change in progress: claimed before any lesson is cancelled, so a second window's change is refused; counts as abandoned after 5 minutes; 2026-11-21) |
| Share code | `SKATERCODE#<code>` | `CODE` | the skater's ID and display name |
| Booking marker | `COACH#<coachId>` | `BOOKED#<clientId>#<idempotencyKey>` | `clientId`, `seatKeys` (the seats the request booked), `bookedAt`, `expiresAt` (30 days). Written by `api-client` after a booking request's seats and series headers; it is what `LessonBooked` matches, so a request gets one confirmation, and `SharedLessonChanged` too, so a booking that invites another skater sends one invitation (owner, 2026-11-25) |
| Joined marker | `COACH#<coachId>` | `JOINED#<clientId>#<inviteId>` | As the booking marker: `clientId`, `seatKeys` (the dates the answer joined), `bookedAt`, `expiresAt` (30 days). Written by `api-client` after an accepted invitation's dates; `SharedLessonChanged` matches it, so each family gets one "joined" email per answer (owner, 2026-11-25) |
| Ended marker | `COACH#<coachId>` | `ENDED#<clientId>#<inviteId>#<DECLINED\|WITHDRAWN>` | `clientId`, `bookedAt`, `expiresAt` (30 days). Written by `api-client` after one family's decline, withdrawal, or cancel or series change that withdrew an invitation; `SharedLessonChanged` matches it, so that email goes once for every date (owner, 2026-11-25) |

The family profile is the **source of truth** for contact details, and the `SKATER#` item for who
the skater is. The coach's `STUDENT#` record holds copies.

### Indexes

| Index | Keys | Holds | Read by |
|---|---|---|---|
| **GSI1** | `GSI1PK = CLIENT#<clientId>`, `GSI1SK = SEAT#<date>#<startTime>` | A family's seats, across every coach | `api-client` |
| **GSI2** | `GSI2PK = DATE#<date>`, `GSI2SK = COACH#<coachId>#<startTime>` | Every `BOOKED`, `CHECKED_IN` or `NO_SHOW` seat by local date | `sched-day-reminder`, `sched-drift-check` (and `sched-daily-report` from Phase 2) |
| **GSI3** (sparse) | `GSI3PK = COACH#<coachId>`, `GSI3SK = UNPAID#<date>#<studentId>` | Seats (and, ~~from Phase 2~~ *since Batch 36, 2026-12-06*, chargeable cancellation lines) while `UNPAID` | `api-coach` (including, since ADR-035 d5, its read of a family's overdue balance to lift a booking block), `sched-unpaid-reminder`, `sched-late-payment` (nightly scan; ADR-035 d3) |
| **GSI4** (sparse) | `GSI4PK = DUE`, `GSI4SK = <dueAtUtc>#<coachId>#<itemKey>` | Records with a pending deadline | `sched-deadline-sweep` only |

**Every index projects all attributes** (`ALL`), as the local table does. The family reads its own
seats' details from GSI1 (§16), and the 7am job reads the seat's copies through GSI2.

Held lesson times and `INVITED` seats write no GSI2 keys. An invited seat gets
GSI1 keys only from `consumer-invite` (§8).

### Enumerations

| Attribute | Values |
|---|---|
| `clientRelationship` | `SELF` \| `GUARDIAN` |
| `studentStatus` | `PENDING` \| `ACTIVE` |
| `lessonStatus` | `OPEN` \| `BOOKED` \| `HELD` |
| `seatStatus` | `INVITED` \| `BOOKED` \| `CHECKED_IN` \| `NO_SHOW` |
| `seatOutcome` | `DECLINED` \| `WITHDRAWN` \| `EXPIRED` |
| `paymentStatus` | `UNPAID` \| `PAID` \| `WAIVED` |
| `paidVia` | `CASH` \| `CASHAPP` \| `VENMO` \| `PAYPAL` \| `OTHER` |
| `cancelledBy` | `CLIENT` \| `COACH` \| `SCHEDULE_CHANGE` \| `UNPAID_BALANCE` (never chargeable; ADR-035 d4a) \| `NO_ANSWER` (older records only; no longer written, 2026-11-23, I36) |
| `batchSource` | `DEFAULT` \| `DATE_OVERRIDE` \| `LESSON` \| `DAY` \| `WEEK` \| `RECURRENCE` \| `RECONCILE` \| `UNPAID_BALANCE` (the coach's *Cancel* for a blocked family; ADR-035 d4a) |
| `planStatus` | `WRITING` \| `COMPLETE` |
| `executionStatus` | `PLANNED` \| `EXECUTED` \| `SKIPPED` |
| `skippedReason` | `BOOKING_GONE` \| `NO_LONGER_NEEDED` \| `LESSON_PASSED` \| `CHECKED_IN` (2026-11-21) |
| `notificationStatus` | `PENDING` \| `SENT` \| `FAILED` \| `SUPPRESSED` |
| `dueKind` | `EXPIRE` (`ANSWER` only on records before 2026-11-23, I36; the sweep clears it) |
| `recurrenceStatus` | `ACTIVE` \| `ENDED` |
| `bookingBlockAnswer` | `KEEP` \| `CANCEL` (ADR-035 d4) |
| `skatingOrg` | `USFS` \| `USA_HOCKEY` \| `LEARN_TO_SKATE_USA` |

`SENT` means SES or SNS accepted the message, not that it was delivered. `SUPPRESSED` means the
number had opted out, so no SMS was attempted.

### Events

| Event | Source | Consumer |
|---|---|---|
| `LessonBooked` | A booking marker (`BOOKED#`) written: one per booking request, not per seat (owner, 2026-11-25; replaces ADR-031 d14's per-seat event) | `consumer-booking-confirmation` |
| `ScheduleChanged` | A schedule or date-override write | `consumer-schedule-change` |
| `LessonsChanged` | A `CHANGEBATCH#` header reaching `executionStatus = EXECUTED` (new image `EXECUTED`, old image absent or not `EXECUTED`) | `consumer-change-notifier` |
| `CheckInRecorded` | Attendance write, `CHECKED_IN` | `consumer-payment-reminder` |
| `NoShowRecorded` | Attendance write, `NO_SHOW` | Payment reminder — Phase 2 |
| `StudentChanged` | `STUDENT#` modified (`studentStatus`, `studentName`, and since ADR-035 `bookingBlockedAt`, mirrored to the link item) or removed | `consumer-student-link` |
| `FamilyChanged` | `CLIENT#` `PROFILE` or `SKATER#` created or modified (a new skater needs its share code, §5) | `consumer-family-sync` |
| `SharedLessonChanged` | A shared-lesson seat change, a lesson time's `pendingLeave` written or cleared, or a booking, joined or ended marker written (the booking's invitation, the answer's "joined" emails, "declined" or "withdrawn"; 2026-11-25) | `consumer-invite` |

**How a change becomes a named event** (owner, 2026-11-17, I6). **One Pipe** reads the stream and puts each
record on the bus **unchanged**: no enrichment function, no renaming. **Each event above is an EventBridge
rule** of that name, whose pattern matches the raw record: the key's prefix (`prefix` on the `SK`), the new
image's values and, for a transition, the old image's (`anything-but`, `exists: false`). For example,
`CheckInRecorded` matches an `SK` starting `SEAT#`, a new `seatStatus` of `CHECKED_IN` and an old one that is
absent or not `CHECKED_IN`. The event's name is the rule's name; the record on the bus is the stream record.
- **One Pipe, not one per event:** a stream should have at most two readers per shard, and the Pipe and
  `consumer-ttl-archiver` are those two.
- **Each rule's pattern is tested** in Batch 17b: sample stream records (each event's match and its near
  misses) are run against every pattern, so a pattern can't silently match too much or nothing.
- **Consumers read the raw record** through one shared reader in `core` that turns DynamoDB's typed
  attributes into the domain's types (`core.data.TableRecord`, Batch 17b). Each consumer's handler is one line: it hands
  the event to `core.events.EventConsumers`, which calls the same core service the API calls in-process locally.
  `consumer-student-link` acts on the coach's two answers to a `PENDING` skater only (approved, or the record
  removed), as locally.

**Scheduled jobs have no event.** EventBridge Scheduler invokes each `sched-*` function directly, so
nothing goes through the bus. Each schedule is **named after its function**: `sched-day-reminder`,
`sched-unpaid-reminder`, `sched-drift-check`, `sched-lesson-roller`, `sched-year-close`,
`sched-deadline-sweep` and `sched-late-payment` (ADR-035) (and `sched-daily-report` from Phase 2). The earlier `…Due` names are dropped.

The Pipe **drops TTL removals** (removals whose identity is the DynamoDB service); only the
archiver reads them.

---

## 4. Coach sign-up and profile

*Sources: ADR-002 d2a, ADR-003, ADR-007, ADR-009 d9, ADR-015, ADR-016, ADR-021 d5, ADR-022 d7, ADR-035 d2.*

*The sign-up steps, profile tabs, fields as the coach sees them and their wording are product: see
`FeatureDecriptions/Coach Sign Up` and `FeatureDecriptions/C_Coach Profile.md` (moved 2026-11-08).*

- **Sign-up is self-serve and ungated.** No invite, approval queue, identity check or business
  identifier (no Employer Identification Number).
- **A coach account is useless until a family enters its code**, and enrolment always needs that
  code handed over outside the site. **There is no public coach directory, searchable profile or
  open join link.**
- **Cognito owns credentials and recovery.** BladeBook's servers never see a password; recovery is
  Cognito's `ForgotPassword`. No recovery of BladeBook's own making. The forms where passwords and
  codes are typed are BladeBook's own pages, sending straight to Cognito (§15; ADR-023 d11,
  2026-11-09).
- **The login email must be verified** before the account can hold students.
- **Order:** create and verify the Cognito user, then write `COACH#<sub>/PROFILE` and the
  `CODE#` item. *The `CODE#` item waits for a confirmed business email (ADR-016, 2026-11-06).* **First sign-in completes sign-up** if the profile is missing.

### The profile

| Field | Rule |
|---|---|
| `firstName`, `lastName` | Required |
| `loginEmail` | The Cognito username |
| `businessEmail` | Optional; stored as `loginEmail` when blank. **A different address must be confirmed by a link** (BladeBook's own email, not Cognito's) before it is used; the link opens a page the coach confirms on, so a mail scanner can't confirm it. The link carries a random token that works once and lasts 3 days; Resend issues a new one and the old one stops working (owner, 2026-11-12). Each pending address is held on the profile in `pendingBusinessEmails` (address → `tokenHash`, the token's SHA-256 hash, and `expiresAt`); the coach signs in to confirm, through `api-coach` like every coach route (ADR-016, 2026-11-12). **The `CODE#` item is written only once the coach has a confirmed business email**, or at once if the coach uses the login email, so no family email is sent without a confirmed `Reply-To` (ADR-016, 2026-11-06). On a change, the current confirmed address stays in use until the new one is confirmed, and then becomes `businessEmail` (*amended 2026-11-16, Batch 14; the owner kept this over the design's "choose it and Save", G-41*). The other confirmed addresses are kept in `confirmedBusinessEmails`, and every change to the list is conditioned on `businessEmailsVersion`, so a link works once (ADR-016, 2026-11-16). The address list and what the coach is told are product (`FeatureDecriptions/Coach Sign Up` and `FeatureDecriptions/C_Coach Profile.md`, "Business email"). |
| `phone` | **Required** at sign-up and can't be cleared (owner, 2026-12-03; ADR-016). Shown to families only while `displayPhoneToClients` is on |
| `coachTimezone` | IANA, required |
| `currency` | `USD` \| `CAD`, default `USD`; not changeable in MVP |
| `requiredNoticeHours` | Default **24**; not on the sign-up form; not editable in MVP |
| `coachCode` | System-generated |
| `profilePhotoKey` | Never set in MVP (what screens show instead: `FeatureDecriptions/C_Coach Profile.md`, "Details") |
| `paymentInstructions` | Free text; HTML-escaped wherever rendered; treated as personal data |
| `cashappHandle`, `venmoHandle`, `paypalHandle` | Optional |
| `acceptsCash`, `acceptsCashapp`, `acceptsVenmo`, `acceptsPaypal` | False by default. A type with a handle can't be on while its handle is empty; turning a type off keeps its handle. The switches' behaviour is product (`FeatureDecriptions/C_Coach Profile.md`, "Payments"). |
| `displayPhoneToClients`, `displayEmailToClients` | Off by default |
| `smsCancellationAlerts` | Set on the profile only (ADR-016, 2026-11-06); false until the coach turns it on. Turning it on sends the one-off opt-in confirmation to `phone`. Its wording: `FeatureDecriptions/C_Coach Profile.md`, "Visibility & texts". |
| `latePaymentFeeOn`, `latePaymentFeeMinor`, `latePaymentFeeDays` | The late-payment fee's switch, amount (minor units, in the coach's `currency`) and days after the lesson ends (ADR-035 d2; product: `FeatureDecriptions/Late-Payment Fee.md`) |
| `bookingBlockOn`, `bookingBlockDays` | The booking block's switch (on by default) and days (ADR-035 d2; product: `FeatureDecriptions/Prevent Booking.md`). **Save rule** (`api-coach`): with both the fee and the block on, the two days must match; an amount or days of 0 or missing is refused; a switched-off setting stores no amount or days |
| `morningEmailSentOn` | Guard for the morning email (§13) |
| `themeId` | Harbor only in MVP |

### What families see

The phone, the business email and the payment types the coach has switched on are readable
**only by families the coach has confirmed** (never by a `PENDING` family, §16) and **never go in
an SMS** (§13). `paymentInstructions` always goes in the payment-reminder email. Where they appear
is product: `FeatureDecriptions/C_Coach Profile.md`, "Visibility & texts" (moved 2026-11-08).

### Coach code

- Generated at sign-up: **8 random characters** from `ABCDEFGHJKMNPQRTVWXYZ2346789`, shown as two
  groups of four (`7K2Q-M9XT`). Holds nothing of the coach's name.
- Written with `attribute_not_exists(PK)`; on a collision, regenerate.
- Typed in any case, with or without the dash.
- **Never expires.** Rotating retires the old `CODE#` item at once; families already signed up are
  unaffected. Where the coach sees, copies and rotates it is product
  (`FeatureDecriptions/C_Coach Profile.md`, "Details").
- The `CODE#` item's name and photo key are kept in step when the coach renames.

---

## 5. Family registration, skaters and coaches

*Sources: ADR-002, ADR-022, ADR-024, ADR-025, ADR-026 d4, ADR-029, ADR-033.*

*The sign-up steps, Home, the profile and the waiting pages — what families see and are told — are
product: see `FeatureDecriptions/Client Sign Up`, `FeatureDecriptions/ClientHomeView` and
`FeatureDecriptions/ClientProfileView` (moved 2026-11-08).*

### Registration

1. The family enters **one or more coach codes** before an account exists. Each is looked up
   under the `code-lookup` role (§16), which returns only the coach's name and photo key.
2. They create a Cognito account (email and password) and verify the email, on BladeBook's own
   sign-up steps; the browser sends both straight to Cognito (§15; ADR-023 d11, 2026-11-09).
3. Registration **resolves every code again** inside the signed-in session; coach IDs carried
   over from the browser are never trusted.
4. They register **themselves** (one skater, `isMinor = false`, `SELF`, contact copied from the
   account) or **their children**, one or more (`isMinor = true`, `GUARDIAN`).
5. For each skater they choose which of the entered coaches the skater joins, and give the
   skater's **registration number** (below).
6. Registration writes the `SKATER#` items, and one link and one `PENDING` `STUDENT#` record per
   skater per coach. The coach's name is copied onto each link item. *One transaction per coach, each
   through that coach's own session (ADR-022 d8), the profile and skaters with the first; if a later
   coach's write fails, the family is registered with the earlier coaches and told to add the missed one
   from Profile → Add a coach. The same for adding a skater (owner, 2026-11-20, I30).*

### Approval

- **Every new skater is `PENDING`** with each coach until that coach approves them — siblings
  added later too. Each coach approves independently.
- A `PENDING` skater **cannot be booked**.
- No reminder email for waiting approvals (product — `FeatureDecriptions/Client Sign Up`, "Coach
  approval").
- **No approval email in MVP** (Phase 2, §24); when it ships, `consumer-student-link` sends it
  (ADR-002, 2026-11-06). What the family sees instead: `FeatureDecriptions/Client Sign Up`,
  "Coach approval".
- **Declining deletes the skater record** (`STUDENT#` immediately; the link follows through
  `consumer-student-link`). Not archived. `consumer-student-link` emails the family from the
  removed item, so the removal's `StudentChanged` event must carry `clientEmail`. The family's
  account stays. *2026-11-23 (owner; `docs/tla/StudentLink.tla`):* the email goes **before** the
  link is deleted. The consumer claims it on the link (`declineEmailAt`), sends, and then deletes
  the link; if SES doesn't accept it, the claim is given back and the event fails with the link
  still there, so the retry sends it. A run that finds another's claim fails and is retried; a
  claim older than 2 minutes (the consumer times out after 1) is abandoned, and the run only
  deletes the link. Before this the link went first, so a retry found nothing and the email was
  lost. (The decline message: `FeatureDecriptions/Coach Dashboard on website.md`.)
- `api-coach` writes only the `STUDENT#` item; the link item follows about a second later.

### What a waiting family sees

- A family is **"waiting" with a coach** until that coach approves any of its skaters
  (`linkStatus` is per coach).
- While waiting with every coach, the family reads **only its own partition**: the
  `client-tenant` allowlist opens a coach's partition only when `linkStatus = ACTIVE` (§16), so
  nothing of a waiting coach's schedule, availability or profile is readable.
- What each page shows while waiting, and once one coach approves: `FeatureDecriptions/ClientHomeView`
  ("Waiting for approval", "Across coaches").

### Skaters and coaches

- **A skater has one `studentId` for life** and any number of coaches (sign-up takes 1 to 10;
  more can be added later). Each coach holds its own `STUDENT#` record with its own status.
- **A signed-in family can add a coach**: the code is resolved again and each chosen skater gets a
  new `PENDING` link (screens: `FeatureDecriptions/ClientProfileView`, "More than one coach").
- **A skater may have no coach** (ADR-025, 2026-11-06): a `SKATER#` item and a share code but no
  link or `STUDENT#` record. Such a skater can't be booked, invited or added as a sibling, and
  joins a coach through adding a coach. Sign-up still needs at least one coach per skater. (The
  "None of my coaches yet" choice: `FeatureDecriptions/ClientProfileView`, "Add a skater with no
  coach yet".)
- **Family edits write only the family's own partition.** `consumer-family-sync` copies contact
  and skater changes to every coach's `STUDENT#` record, and a skater's name change to their
  upcoming seats.
- **Each coach's details are read per coach**; a waiting coach's are not readable (§16). Home's
  coach cards are product (`FeatureDecriptions/ClientHomeView`).
- One coach removing a skater or cancelling their lessons doesn't affect the skater's lessons with
  other coaches.

### Registration number

- **Every skater gives one**, from one organisation: **US Figure Skating (`USFS`)**, **USA Hockey**
  or **Learn to Skate USA**. Required at sign-up and when a skater is added. It belongs to the
  skater, not the family.
- Stored on `SKATER#`; `consumer-family-sync` copies it to every coach's `STUDENT#` record.
- **Checked for shape only**, in `api-client` and again in the browser: trim, uppercase, match the
  organisation's pattern, cap the length, store the cleaned form. A rejection names only the
  expected shape, never a hint of a lookup (messages: `FeatureDecriptions/Client Sign Up`,
  "Registration number").
  - USA Hockey: 14 characters, 9 digits and 5 letters. The season's check digit is a **setting**.
  - US Figure Skating and Learn to Skate USA: letters and digits, 1 to 20 characters, until the
    formats are known (ADR-029, 2026-11-06).
- **Never a key** and never in an index.
- Nothing happens when a number lapses (product — `FeatureDecriptions/Client Sign Up`,
  "Registration number").
- **Coaches can download** a file of Student First Name, Student Last Name, Skater Number; the
  download is a logged personal-data read (§18). **Phase 2** (owner, 2026-11-09; §24). The one
  `studentName` is split into first and last name when the file is made. Its screen is product
  (`FeatureDecriptions/Coach Dashboard on website.md`, Student List).

### Share code

Every skater has one, for inviting them to a shared lesson (§8):

- **Shape:** the first 3 letters of the skater's first name (uppercased, accents dropped, non A–Z
  skipped, filled from the last name if the first is shorter), a dash, then **5 random characters**
  from the coach-code set: `MIA-4K7QX`. Typed ignoring case and the dash.
- Issued by `consumer-family-sync` when the `SKATER#` item is created, as a `SKATERCODE#` item
  with `attribute_not_exists(PK)`, copied onto `SKATER#`.
- **Never changes**, including on a rename (where the family sees it:
  `FeatureDecriptions/ClientProfileView`, "Share code").
- A lookup checks only that the skater exists. The server's read returns the skater's `studentId` and
  display name; the family sees **only the display name** (*"Mia R."*). The ID never leaves
  `api-client`, the browser sends only the code, and the booking resolves the code again itself.

---

## 6. The schedule and the schedule editor

*Sources: ADR-004 d3–5, ADR-006 d2–3, ADR-008, ADR-009, ADR-015 d2, ADR-020, ADR-023 d4,
ADR-026 d1, ADR-031 d13.*

### Shape

- **A schedule is a per-weekday list of blocks**, stored as one item. A day with no blocks has no
  lessons. **Breaks are the gaps between blocks.**
- **A block:** `{ seq, blockName?, startTime, endTime, lessonMinutes, priceMinor,
  missedLessonFeeMinor, maxSkaters, iceType }`. Times are local wall-clock in the coach's
  timezone.
- **Validation:** blocks in one day don't overlap (touching is fine); `endTime` after
  `startTime`.
- **Lesson generation per block:** back-to-back from `startTime`, `floor((end − start) /
  lessonMinutes)` lessons; any remainder is dropped.
- **`lessonMinutes`** is one of **30, 45, 60, 90, 120** (stored as an integer).
- **`maxSkaters`** defaults to **1**; the most a coach may choose is **2**, held as a setting.
  Families never see it.
- **`missedLessonFeeMinor`** is **0** on every block in MVP.
- **`iceType`** is required per block and never shown to families.
- *The editor's fields as the coach sees them (including the rink, fixed to Pelham Civic Center in
  MVP, and the hidden fee field) are product: `FeatureDecriptions/Schedule Creater.md`.*

### Which schedule applies to a date

```
if SCHEDULE#DATE#<D> exists → its blocks (an empty list means no lessons)
otherwise                   → SCHEDULE#DEFAULT.days[weekday(D)]
```

Deleting a date item restores the default; writing one with empty blocks means no lessons. The
editor keeps those apart.

### Temporary schedules

- Entered as a **date range plus a pattern**, stored as one `SCHEDULE#DATE#` item per date (each
  carrying `tempId`) plus a **header** `SCHEDULE#TEMP#<tempId>` with name, start and end.
- **Time off** is a temp with empty-block date items.
- **Date items are written first, the header last.** A temp longer than 99 days is chunked
  across transactions.
- Nothing on the booking path reads the header; it is for listing, naming, overlap checks and
  deleting as a unit.
- **A new temp overlapping an existing one is rejected**, never warned about and allowed. The
  message is product (`FeatureDecriptions/Schedule Creater.md`, "Checks before review").
- **Editing a temp** deletes every date item with its `tempId`, writes one per date of the new
  range, then updates the header. Per-date changes inside it are lost on save.
- **Deleting a temp** deletes its header and its date items.

### The editor

*The entry points, form fields, Blocks list, slot calendar, block-naming rules, overlap and odd-cents
messages are product: see `FeatureDecriptions/Schedule Creater.md`,
`FeatureDecriptions/C_Coach Schedule Hub.md` and `FeatureDecriptions/C_Coach Time Off.md`
(moved 2026-11-08).* What the build relies on:

- **Each block entry is a block template**: it produces one block per day it covers. **Every
  contiguous run of times left on becomes one block** (every time starts on; a time switched off
  is a break).
- **`seq`** is assigned once and never reused or renumbered (the next is one above the highest in
  that schedule). A block without a name is labelled *Block N* from `seq`. Names are coach-only,
  HTML-escaped and capped at 40 characters.
- **Next** runs validation, then the impact preview (§9), then needs the coach's acceptance.
- **Saving needs a sign-in from the last 15 minutes** (§15). The preview doesn't.
- The schedule `Name` is stored; applying a saved schedule is Phase 2.

### Calendars

- **Weeks run Sunday–Saturday in the coach's timezone.** The month marks every date with an
  override (one range query on `SCHEDULE#DATE#`).
- **Every lesson time is shown in the coach's timezone**, for every family.
- **A time is written "1:00 PM"**, hour, minutes and AM or PM, everywhere the coach and family websites show one,
  ranges as *"3:00 PM – 7:00 PM"* (*amended 2026-11-16, owner: "use '1:00 PM' everywhere"*; the designs' shorter
  *6:00* and *3pm* are retired).
- The family's calendar shows only free or taken (§7); the coach's shows who is booked.
- *The calendars' views, navigation and the empty-schedule state are product:
  `FeatureDecriptions/Coach Dashboard on website.md`, `FeatureDecriptions/C_Coach Schedule Hub.md`
  and `FeatureDecriptions/Bookings:`.*

---

## 7. Lesson times, seats and booking

*Sources: ADR-006 d4–4b, ADR-009 d5, ADR-022 d8, ADR-025, ADR-031, ADR-033, ADR-035 d1, d5.*

*The booking pages, pop-ups and their wording are product: see `FeatureDecriptions/Bookings:` and
`FeatureDecriptions/C_Client My Bookings.md` (moved 2026-11-08).*

### Lesson times

- **Every bookable time is stored** as a `LESSON#<date>#<startTime>` item in the coach's partition,
  made from the schedule. It is the lock: booking changes it from `OPEN` to `BOOKED`.
- **It carries every stamp:** price, currency, missed-lesson fee, notice period, `maxSkaters`,
  `iceType`, `scheduleVersion`. **`priceMinor` is the lesson's total price and the only place it
  is stored.** `maxSkaters` on a booked lesson time is never lowered.
- **`sched-lesson-roller`** keeps lesson times stored to the end of the booking window plus 12
  months (~15 months ahead), creating only those that don't exist. A schedule save adds and
  removes open ones (§9).
- **`HELD`** is a lesson time the coach cancelled and kept unbookable; it has no seats.
- **Availability is one range query on `LESSON#` items.** A family sees free (`OPEN`) or taken
  (`BOOKED` or `HELD`) and nothing else. Its read may include `priceMinor`, `shareCount` and
  `joinOrder`, never the pending leave. A lesson time holds no names.
- The lesson time goes back to `OPEN` when its last seat goes (a family's cancel, or a coach's
  cancel with release), or to `HELD` on a coach's hold.

### Seats

- **One `SEAT#<date>#<startTime>#<studentId>` per skater per lesson.** A private lesson has one
  seat, a shared lesson two.
- **A seat carries** `studentId`, `clientId`, `studentName` (display form), `seatStatus`, copies
  of `startsAtUtc`, `coachTz` and `durationMinutes`, `joinedAt`, `idempotencyKey`, `recurrenceId`,
  `bookedIntervalWeeks`, `inviteId`, `invitedByClientId`, `partnerName`, `partnerStatus`,
  `invitedClientId`, `choiceAnswerBy`, `confirmationSent`, `remindedOn`, `settleReminderSentOn`,
  `outcomeAt`, `recordedAt`, `paymentStatus`, `paidAt`, `markedPaidBy`, `paidVia`, `paidViaOther`, `waivedAt`,
  `waivedBy`, `paymentReminderSent`, and the deadline keys; and, once a late-payment fee is added,
  `latePaymentFeeMinor`, `latePaymentFeeAddedAt`, and if the fee alone is waived `latePaymentFeeWaivedAt` and
  `latePaymentFeeWaivedBy` (ADR-035 d1).
- **No amount is ever stored on a seat.** A skater's share is worked out from the lesson time
  wherever it is shown (§8). *Amended 2026-12-14 (ADR-035 d1): no share of the price is ever copied onto a
  seat; the late-payment fee, which can't be worked out, is stored on the seat when it's added (§12). Nothing
  else on a seat holds an amount.*
- **A seat that ends is moved, not kept**, in one transaction with its delete: cancelled → a
  `CANCELLED#` line; declined, withdrawn or expired → a `SEATEND#` record. Its key is then free
  for the same skater to book again. *MVP exception:* an unanswered invited seat on a lesson the
  coach cancels is deleted with no record (Ending an invitation, 2026-11-08).

### The booking window

Each picked time must fall **between today and the end of the month two months after this one**,
in the coach's timezone. A recurring series is checked on its first date only. A pick outside the
window refuses the **whole** request. The window only grows, so a retry is never refused by it.
(Example and message: `FeatureDecriptions/Bookings:`, the booking window.)

**The family's day view shows only days inside the window.** Previous and next stop at its
edges, so a day before today or past the window's end can't be opened (ADR-031 decision 3,
2026-11-08).

### Booking a time

**One transaction per date:**

- update the lesson time — `lessonStatus = OPEN` and `startsAtUtc` in the future → `BOOKED`;
  `seatsTaken` set; `shareCount` = number of `BOOKED` seats; `joinOrder` lists them;
- put the seat, `BOOKED`, if it doesn't exist;
- with a share code, also put the invited seat (§8);
- with a share code or a sibling, a `ConditionCheckItem` on `COACH#<coachId>/STUDENT#<studentId>`,
  `studentStatus = ACTIVE`, in the same transaction (ADR-033), *and since ADR-035 d5
  `attribute_not_exists(bookingBlockedAt)` too*;
- *(ADR-035 d5, 2026-12-14)* **always**, a `ConditionCheckItem` on the booking skater's own
  `COACH#<coachId>/STUDENT#<studentId>` item: `attribute_not_exists(bookingBlockedAt)`. The block is enforced
  here; the booking page only shows it (from the mirrored link item, §3), so a page left open or a direct call
  can't book, and a block that starts mid-booking still applies.

Checked before anything is written: the skater is linked and `ACTIVE` with that coach
(`requireActive`, §16), the invited skater or sibling is `ACTIVE` with the coach (the share-check's answer; the transaction's `ConditionCheckItem` stays the authority), each pick is
inside the window, a series' end date is no more than 12 months after its first pick.

**A failed block condition** (ADR-035 d5) is told apart by the transaction's cancellation reasons. On the
booking skater's own item the family is shown "Booking with Dana is paused until your balance is paid."; on an
invited skater's item, the general "Problem with booking for Mia R. Please have them reach out to
Coach Dana.", and, as ADR-033 d2 already does, nothing about the item. A repeating booking stays one
transaction per date; once blocked, every remaining date fails the same way and the family is shown the
blocked message. The share-check answers `bookable` (§8).

**A failed date is attributed by reading the family's own seat key** for that skater (strongly
consistent):

| Seat found | Reported as |
|---|---|
| exists, with this request's `idempotencyKey` | **booked** (a retry found its own write) |
| exists, from another request | **already booked for this skater** |
| none | **unavailable** |

The family never reads another family's seat. "Does not exist" and "taken by someone" are one
answer (wording: `FeatureDecriptions/Bookings:`).

### Recurring bookings

- A booking may be **recurring**: every **1, 2, 3 or 4 weeks**, default 1, with an **end date no
  more than 12 months** after the first lesson.
- **Every date is booked when the series is made**, each its own transaction, in parallel, with
  failures collected (never `BatchWriteItem`). **Partial success** is reported (wording:
  `FeatureDecriptions/Bookings:`).
- Every seat carries a shared **`recurrenceId`** and **`bookedIntervalWeeks`** (never updated).
- **A `RECURRENCE#` header** is written in the family's partition **after** the dates, only if at
  least one date booked. It records what was asked for (`endDate` is the requested end date).
  `recurrenceStatus` is `ACTIVE` or `ENDED`. **The application never deletes a header.**
- **The booking marker** `BOOKED#<clientId>#<idempotencyKey>` is written last, after the dates and any series header;
  `LessonBooked` matches it, so one request gets one confirmation (owner, 2026-11-25).
- **One recurrence per selected slot**: Monday 4pm and Wednesday 4pm are two series.
- **Idempotency.** Every request carries a client-generated **idempotency key**. `recurrenceId` is
  **derived from the key, weekday and start time**. A key seen with a different request body is
  rejected; the app makes a fresh key whenever the request changes. The app retries once on a
  server error with the same key.
- **Header repair.** Whenever a family's bookings load, any `recurrenceId` with at least one
  upcoming lesson and no header gets one rebuilt (from any seat: skater, family, weekday, start
  time; `intervalWeeks` from `bookedIntervalWeeks`; `startedOn` from the first; `endDate` from the
  last), written only if no header exists.
- **A resubmission that drops a slot** the failed attempt booked asks the family whether to keep
  those lessons; cancelling runs *cancel all future lessons* on that series (wording:
  `FeatureDecriptions/Bookings:`).

### Booking with more than one coach

- **One coach at a time.** The booking pages have a **Coach** dropdown of the selected skater's
  coaches; a coach still to approve that skater is listed but can't be picked. Switching coach
  keeps picks made with other coaches; switching skater clears them.
- *Your picks* groups by coach with a total per coach, never one total.
- **One Repeat and one Until** for the whole booking, applied to every pick.
- Both booking pages show the selected coach's cancellation notice period. **In MVP it is 24
  hours for every coach**, because `requiredNoticeHours` can't be edited yet (ADR-025 d,
  2026-11-08). *Phase 2*, once a coach can edit it: notice periods differ by coach, and with more
  than one coach the confirm pop-up says *"Coaches can have different cancellation notice
  periods."*
- **One request per coach.** The result page has one section per coach; a failed coach's section
  says nothing was booked with them and offers **Try again**, which resends only that coach's
  picks.
- **Clash warning, not refusal.** Any overlap in time with the skater's lessons with another coach
  is warned about, every clashing date for a series. Lessons that only touch don't clash. Read
  from the family's seats through GSI1 (which may miss a seat made a second earlier). Only the
  family is warned.
- *The coach dropdown, picks, Repeat/Until, notice-period lines, result page, clash wording and My
  bookings' coach filter are product: `FeatureDecriptions/Bookings:` ("Booking with more than one
  coach") and `FeatureDecriptions/C_Client My Bookings.md`.*

### Rescheduling

There is none. Moving a lesson is **book the new time, then cancel the old one** (product —
`FeatureDecriptions/cancelation.md`).

---

## 8. Shared lessons

*Sources: ADR-015, ADR-024, ADR-026, ADR-031, ADR-033, ADR-035 d5.*

*The share box, invitation and confirm pages, the staying family's card and their wording are
product: see `FeatureDecriptions/Schedule lesson split`, `FeatureDecriptions/cancelation.md` and
`FeatureDecriptions/C_Client My Bookings.md` (moved 2026-11-08).*

### Inviting

- Every booking starts private. Other families never see that a time could be shared or how
  many it takes. Sharing is offered only on times whose block allows 2 or more skaters.
- **The code is checked before the booking continues.**
- **Only a skater `ACTIVE` with the coach can be invited** (ADR-033). The share step asks
  `POST /api/client/share-check` on `api-client`, body `{ shareCode, coachId }` →
  `200 { displayName, onCoachRoster }`, or 404 if the code doesn't exist. The sender comes from
  the token; the caller must have a skater `ACTIVE` with that coach, else the ordinary 404.
  `api-client` resolves the code to the skater ID (never returned) and reads that coach's
  `STUDENT#<studentId>` projecting only `studentStatus`. `onCoachRoster` is true only for
  `ACTIVE`; `PENDING` and never-a-student both answer false. Covered by the firewall's code-lookup
  rule (§17); writes an access-log line (§18). It is advice for the screen: the booking
  transaction's `ConditionCheckItem` (§7) stays the authority.
  *Amended 2026-12-14 (ADR-035 d5): it reads `bookingBlockedAt` with `studentStatus`, by key only, and answers
  `{ displayName, onCoachRoster, bookable }`. `bookable: false` (the invited skater's family is blocked with
  this coach) shows the same general message as a refused booking, "Problem with booking for Mia R. Please
  have them reach out to Coach Dana.", so the inviting family learns it as soon as the code is entered, and
  nothing more.*
- **A refusal at the share step books nothing.** The site doesn't send the booking while a share
  code is entered until the share-check for that exact code and coach answers
  `onCoachRoster: true` (ADR-033 2a, amended 2026-10-20). The message and the Book control:
  `FeatureDecriptions/Schedule lesson split`, "Invitation".
- **The booking transaction puts the invited seat**: `INVITED`, the invited skater's `studentId`
  and display name, `inviteId`, `invitedByClientId`; **no `clientId`, no GSI1 keys**. It holds the
  place at once.
- One invitation covers a whole series: one invited seat per date, same `inviteId`.
- **A sibling** in the booking family is added directly, `BOOKED`, with no invitation; a sibling
  not yet `ACTIVE` with the coach can't be picked.
- **The booking family pays the full price until the invited skater joins.**

### The invited family

- `consumer-invite` **emails them at once** with the invitation.
- `consumer-invite` adds `invitedClientId` and the invited family's GSI1 keys to the invited seat,
  so the invitation shows on their pages before they answer.
- **The link opens a confirm page that needs sign-in**; opening it does nothing on its own. (What
  the page shows: `FeatureDecriptions/Schedule lesson split`.)
- **Accepting is the invited family's own write**, one transaction per date, after
  `requireActive` (§16), conditional on the seat having **no `clientId`**, being `INVITED`, and
  its `studentId` being the caller's skater. It sets `clientId`, `INVITED → BOOKED` if the lesson
  hasn't started, and `shareCount` goes up. A skater no longer `ACTIVE` with the coach gets the
  ordinary "no longer available".
- **Declining** (same condition as accepting) moves the seat to `SEATEND#` as `DECLINED`.
- **Answering twice** (a second window, after the first already accepted) changes nothing and says
  "This invitation was already answered. Reload to see where it stands." Any other answer that
  finds nothing to change (withdrawn, expired, cancelled, or declined in the other window) gets
  "no longer available". *Owner, 2026-11-23.*
- **A series joins lesson by lesson**; each date succeeds or fails alone.

### Ending an invitation

| Case | What happens |
|---|---|
| Invited family declines | `SEATEND#` `DECLINED` |
| Booking family withdraws | Allowed only while `INVITED` and `invitedByClientId` is the caller → `SEATEND#` `WITHDRAWN` |
| Booking family cancels their own seat, invited seat `INVITED` | Their cancel ends it `WITHDRAWN` in the same transaction |
| Booking family cancels their own seat after the invited family accepted | An ordinary leave of a shared lesson, in time or late |
| The lesson starts first | `EXPIRED` (the `EXPIRE` deadline). **No earlier cutoff.** The lesson goes ahead private |
| The coach cancels the lesson, invited seat still `INVITED` | **MVP:** the coach's cancel deletes the invited seat in the same transaction as the other seats, with **no `SEATEND#` record and no email**. A later accept or decline finds no seat and writes nothing; the family sees "no longer available". *Phase 2:* record the ending and tell the invited family (§24). *Owner, 2026-11-08* |

When an invitation ends, `seatsTaken` drops and the lesson stays private at the full price, or
reopens if no seat is left.

### Read-only copies

**`consumer-invite` writes them**, about a second after the change, never either family:

- `partnerName` and `partnerStatus` on each seat — the other skater's display name and status;
- `invitedClientId` and GSI1 keys on an invited seat;
- `choiceAnswerBy` on the staying seat while a pending leave waits, with `partnerStatus = LEFT`;
  cleared once answered;
- `freedPlace = true` on the staying seat as soon as a pending leave names it (2026-11-23, I36).

Each family reads only its own seats. The lesson time's pending leave is the authority.

### Price shares

- **Share = `priceMinor ÷ shareCount`**, odd cents one each to the earliest skaters in
  `joinOrder`. Worked out wherever it is shown: booking and cancel pop-ups, My bookings, the
  payment reminder, the coach's Payments page and unpaid list, the weekly unpaid reminder, the
  financial page.
- **`shareCount`** counts skaters splitting the price. It goes up when a skater joins or fills a
  freed place; is set to the remaining skaters **by an in-time leave itself** *(2026-11-23, I36;
  until then, when the staying family chose Keep)*; **doesn't change on a late leave**. `INVITED`
  seats don't count.
- **`joinOrder`** appends a joiner. After an in-time leave the leaver stays in it until the staying
  family answers or fills the place (so the email can say what the share was); Keep, or filling the
  freed place, sets it to the remaining skaters. A late leaver stays in it.

### Leaving

Either family, the same rules. One transaction per date.

- **In time** (outside the notice period): the leaver's seat → `CANCELLED#` line; `seatsTaken`
  drops; **`shareCount = 1`, so the staying skater's lesson is private at the full price at once**;
  the **lesson time** records a **`pendingLeave`** (`leaveId`, `leftStudentId`, `leftAt`,
  `stayingStudentId`, `answerBy`) for the staying family's question. *Amended 2026-11-23 (owner,
  I36): until then the staying share stood until they answered, and no answer cancelled.*
- **Late** (inside the notice period, or a no-show): the leaver's line records their share of the
  missed-lesson fee (charge is Phase 2). The staying skater keeps their share and isn't asked.

**`answerBy`** is whichever comes first: the start of that lesson's notice period, or **7 days
after the leave**.

**The staying family is told, and answers:** the lesson is already private at the full price.

- **Keep it** — their own write to the lesson time, conditional on the pending leave naming their
  skater as staying and `answerBy` not passed: clears it.
- **Cancel with no charge** — their seat → `CANCELLED#`, pending leave cleared.
- **No answer by `answerBy`** — **the lesson stays booked at the full price**. Nothing is due for
  the sweep; the card stops showing at `answerBy`, worked out from the clock, and the family's later
  cancels follow the ordinary rules. *Amended 2026-11-23 (owner, I36): until then the hourly sweep
  cancelled it with no charge (`cancelledBy = NO_ANSWER`). Why: a sweep that runs late could meet a
  lesson already started, and the price that applied then was undefined; and since `answerBy` is
  never later than the start of the notice period, an ordinary cancel is free until then anyway.*

The *"now private: keep or cancel"* email is always sent. *(The "cancelled, no answer" email is
gone, 2026-11-23.)*

### The staying family's card

- Built from the family's own seats: each with `choiceAnswerBy` is a date waiting for an answer;
  who left comes from `partnerName`, the full price from the lesson time. Grouped by
  `recurrenceId`, one card per series; earlier waiting dates from one-off cancels by the same
  skater merge into it.
- Answering several dates at once: each date is its own transaction, re-checked first; dates that
  started, were answered or were cancelled are skipped and reported. Cancelling all sends one
  email listing the dates; the coach isn't emailed.
- *The card's choices and wording: `FeatureDecriptions/cancelation.md` and
  `FeatureDecriptions/C_Client My Bookings.md`.*

### Freed places

As soon as the other skater leaves in time *(2026-11-23, I36; until then, after a Keep)*, the
staying family can invite a skater to **that one lesson only**, the same way as a booking-time
invitation (where: `FeatureDecriptions/Schedule lesson split`, "A freed place"). Doing so ends their
question.

### Changing a shared series

While **any future lesson in a series has another skater, joined or invited**, a family can only
**cancel one lesson** or **cancel the series**; moving the end date earlier and reducing the
frequency are not allowed until no future lesson is shared (product —
`FeatureDecriptions/cancelation.md`).

### Deadlines

| `dueKind` | On | When |
|---|---|---|
| `EXPIRE` | Invited seat still `INVITED` | The lesson's start |
| ~~`ANSWER`~~ | ~~Lesson time~~ | ~~The pending leave's `answerBy`~~ *Removed 2026-11-23 (I36): no answer keeps the lesson, so nothing is due; one left on an older record is cleared.* |

An invitation still unanswered at the lesson's start expires with the ordinary "no longer
available" email.

Screens work out *expired* ~~and *cancelled, no answer*~~ from the time itself, never waiting for the
sweep. *(2026-11-23, I36: past `answerBy` the staying family's card just stops showing.)*

### Who sends what

- `consumer-invite`: the invitation, and every outcome email — joined, declined, withdrawn,
  expired ("no longer available")~~, and "the other skater can't make it — keep or cancel"~~.
- `consumer-change-notifier`: every cancellation email, including *cancel all* ~~and *no answer*~~ *(gone 2026-11-23)*,
  *and (2026-11-13) "the other skater can't make it — keep or cancel" (2026-11-23: "now private — keep or cancel"), from the leaving family's
  `CLIENT` batch, so a series stopped in one go is one email.*
- **One email per invitation or answer, not per date** (owner, 2026-11-13, G-38). The invitation,
  joined, declined, withdrawn and no-longer-available emails each list every date of the
  invitation they cover, found by its `inviteId`; "keep or cancel" lists every date of one batch,
  each with its own answer-by time. Each date keeps its own guard, claimed before sending, so a
  date is never in two emails. "Joined" has one guard per family, `joinedEmailSent` for the family
  who joined and `joinedHostEmailSent` for the family whose lesson it is, so one that isn't
  accepted is retried without the other being sent again (2026-11-23); dates that reach the consumer later (the stream may split a
  request) go in an email of their own. *The invitation a booking request makes is no longer sent from its dates' own events:
  the request's booking marker sends it once every date is written, after copying the invited family onto each date, and a
  series is one line with its start, how often and its end date (owner, 2026-11-25). A freed place's one-date invitation is
  still sent from its seat's event. Likewise "joined": accepting writes a `JOINED#` marker after its dates, and both
  families' "joined" emails go from it, a series as one line (owner, 2026-11-25). "Declined" and "withdrawn" too: a decline, a
  withdrawal, or a cancel or series change that withdraws an invitation writes an `ENDED#` marker after its dates, and the
  email goes from it. "No longer available" (an expiry) still goes from each date, at that lesson's start (2026-11-25).*

### Coaches see every skater

Every coach view of a lesson shows every skater in it, each with their own attendance and payment
(product — `FeatureDecriptions/Schedule lesson split`). A coach cancelling a lesson cancels every
seat, and each family is told.

---

## 9. Schedule changes: preview, cancel and re-price

*Sources: ADR-006 d5–7, ADR-008 d8, ADR-010 d5, ADR-020, ADR-031 d11, d14.*

### One evaluator

**The preview and the background change share one evaluator in `core/`.** It compares the lesson
times the old and new schedules produce and sorts each into:

| Outcome | Execution |
|---|---|
| **Add** | Put a new `OPEN` lesson time with the new `scheduleVersion` |
| **Remove** | Delete an `OPEN` lesson time **only if still `OPEN`**; if a family booked it since the preview, it becomes a **cancel** in the same batch |
| **Cancel** | Move every seat to a `CANCELLED#` line and delete the lesson time, in one transaction |
| **Re-price** | Set the lesson time's new `priceMinor` (and fee); every share follows. A `REPRICED#` line per seat whose share changes |

A `HELD` lesson time the new schedule doesn't produce is removed; one it still produces stays
held. Adding and removing **open** lesson times are part of the save, not batch lines.

`scheduleVersion` lives on `SCHEDULE#DEFAULT` and goes up on every save. Each lesson time records
the version that made it, so a booking can never land on a time the save removed.

### Re-pricing rules

- **Which lesson times:** those the new schedule still produces with the same start and length,
  where the producing block's price differs. Dates under a temporary schedule follow its blocks.
- **Increases** reach only lessons starting **later than `requiredNoticeHours`** from when the
  change is carried out. **Decreases** reach every upcoming lesson.
- **Past lessons are never re-priced.**
- The missed-lesson fee follows the same rules (no effect in MVP; the fee is 0).

### The preview

Shown after validation, before anything is written, for default and temporary changes alike. It
comes from the evaluator: every lesson the change will **cancel**, every lesson it will
**re-price** (old and new amounts), and **which lessons an increase won't reach**. A price change
of **50% or more** of the old price, up or down, must be acknowledged before the coach can accept.
*What the review page shows, its wording and the warning's design are product:
`FeatureDecriptions/Schedule Creater.md` ("What the review page shows", "Big price change
warning") (moved 2026-11-08).*

**The preview is advisory.** A booking made after it that the save cancels is cancelled in the
batch, with the ordinary cancellation email. The save goes ahead without asking the coach again.
No booking counter. (Product rule — `FeatureDecriptions/Schedule Creater.md`, "A family books
during the review".)

### Execution

`api-coach` writes the schedule and nothing else. `ScheduleChanged` reaches
`consumer-schedule-change`, which:

1. **Derives every key from the stream record**: `batchId` from its event ID, the header timestamp
   from its creation time, line keys from those plus the seat key. A retry can only resume.
2. **Claims the batch** by writing the header with `attribute_not_exists(SK)`, `planStatus =
   WRITING`. A failed claim means resume.
3. **Writes the whole plan** — the header and every cancel and re-price line, `PLANNED` — then sets
   `planStatus = COMPLETE`. Nothing is carried out before that. A resume that finds `WRITING`
   re-runs the evaluator and writes only missing lines.
4. **Re-checks each line** against the current schedule and the current lesson time and seats
   before acting; if no longer needed, marks it `SKIPPED` with `BOOKING_GONE`,
   `NO_LONGER_NEEDED` or `LESSON_PASSED`; a lesson someone is checked in to or marked a no-show
   is kept and marked `CHECKED_IN` (a bulk action never cancels it, §10 "General"; 2026-11-21).
5. **Carries out each line in its own transaction**, marking it `EXECUTED` in the same
   transaction.
6. **Marks the header `EXECUTED` last.**
7. The header reaching `EXECUTED` raises `LessonsChanged`; the notifier sends **one message per
   family** covering everything in the batch.

*2026-11-23 (owner, after a code review; `docs/tla/ScheduleApply.tla`):* **one run at a time per
coach.** One save sets off a run for every date it writes, and runs at once could split a
family's lessons across two batches, so two emails. Each run first takes the coach's lease
(`SCHEDULE#APPLYING`: `holder`, `leasedAt`, `rerun`): free, its own (a retry of the same event, by
the EventBridge event's id), or left over 6 minutes (the consumer times out after 5). A run that
finds it held sets `rerun` and stops; the holder, before letting go, makes another pass from a
fresh read, which covers a save made meanwhile. A pass that fails lets the lease go, and its
retry reads afresh.

**`LESSON_PASSED`** lines are reported to the coach in the batch notification (wording:
`FeatureDecriptions/Email templates Needed:`). **`CHECKED_IN`** lines are shown on the save
status only, never emailed, and the review before saving lists them as kept (owner, 2026-11-21).

### The coach sees whether it finished

The schedule page reads the latest batch's header, refreshing while it applies, and shows whether
it is applying, emailing families, done, stuck for over an hour, or has `LESSON_PASSED` or `CHECKED_IN` lines. The
states' wording: `FeatureDecriptions/C_Coach Schedule Save Status.md` (moved 2026-11-08).

### Change-batch records

- **Every cancellation in the system** — client, coach, schedule change, sweep — writes a
  `CHANGEBATCH#` header and one line per seat. A single-lesson cancel is a batch of one, written
  in one transaction with header and line already `EXECUTED`.
- Batches and lines live in DynamoDB (the coach reads them); they may additionally be archived to
  the reports bucket under `coach=<coachId>/cancellations/<batchId>.json`.
- Cancelling occurrences of a series doesn't end the series; `recurrenceId` on the line lets the
  coach see "3 of this family's 24 Mondays".

---

## 10. Cancellation

*Sources: ADR-009, ADR-015 d1a, d6, ADR-031 d8–9, ADR-035 d4a.*

*The cancel buttons, confirmations, week view, rinkside cancel screens and their wording are
product: see `FeatureDecriptions/cancelation.md`, `FeatureDecriptions/C_Client My Bookings.md`,
`FeatureDecriptions/Coach App` and `FeatureDecriptions/C_Rinkside Cancel Several Lessons.md`
(moved 2026-11-08).*

### General

- **Cancelling never changes the schedule.**
- **Lessons already started, checked in or marked no-show are never cancelled** by any bulk
  action. Day and week scopes run from now forward.
- **A cancellation by the coach, a schedule change or the sweep is never charged.** A family's own
  late cancellation is charged from Phase 2 (§12).
- Every line records `cancelledAt` and `noticeHours` (the gap to the lesson's start).

### By the family

- A family cancels one lesson from My bookings. No fee is shown or charged in MVP.
- **Recurrence management** offers exactly three operations, all subtractive:
  - **move the end date earlier** — later dates cancelled as one batch;
  - **reduce the frequency** — `intervalWeeks` may only go up; dates off the new interval
    cancelled as one batch;
  - **cancel all future lessons** — marks the header `ENDED`.
- **"Future" excludes today's lesson.**
- **A frequency change anchors** on the first occurrence that is neither today's nor past; that
  occurrence always survives, and the new interval counts from it.
- **No extending** a series and no increasing its frequency; a family wanting more books another
  series.
- **Shared series:** only cancel one lesson or cancel the series (§8).
- The coach is notified of a family's cancellation **only when it is inside `requiredNoticeHours`**
  (§13).

### By the coach

- **The coach week view** lists the week by time: *Open*, the skater's name, or held.
- **A day or the rest of the week is time off** (owner, 2026-11-18, I24; replaces the per-lesson
  question for a day, and the hold for a week). Cancelling *this day* or *rest of week* writes a time
  off named **"Cancelled"** for those dates (§6: a temp with empty-block date items), and the
  schedule change cancels their booked lessons in one planned batch (§9), so a cancel that stops
  part-way is finished like any schedule change. There is **no release-or-hold question**: the times
  leave the booking page, as for any time off. The coach can rename or delete it like any time off.
  - **Inside a special schedule**, those dates in it become *no lessons* and the rest of it stays;
    dates already in a time off are already empty. A cancel never shows an overlap error.
  - ~~**Families get the *cancelled by the coach* email**, not the schedule-change one: the batch
    records `cancelledBy = COACH` with `batchSource` `DAY` or `WEEK`.~~ *Since 2026-11-21 (owner,
    I35): families get the **schedule-change email**, which reads like the cancel email ("Cancelled:
    Mia's lesson on …", "Coach Dana can't teach …", "Book another time") whenever it carries only
    cancellations. The batch records `cancelledBy = SCHEDULE_CHANGE` with `batchSource` `DAY` or
    `WEEK`. The time off's write also sets off `consumer-schedule-change`; whichever run cancels a
    lesson first, its family gets one email, and the coach is told the count read before saving.*
    *2026-11-23: the request's run and the consumer's take the coach's lease in turn (§9,
    "Execution"), so the first applies the whole cancel, one batch and one email per family; usually
    that's the request's, so the coach's page shows the lessons cancelled when it reloads.*
  - **Rest of the week starts now:** lessons that have started or finished keep their attendance and
    payment; the time off covers only what hasn't started.
- **Only *this lesson* asks release or hold** (seats move to `CANCELLED#`, and the lesson time
  reopens or becomes `HELD`), and it is one transaction, so it can't stop part-way.
- ~~**Scopes:** this lesson, this day, this week. For *this lesson* and *this day*, each lesson
  asks **release** … or **hold** … — **asked per lesson**, never once for a selection.~~ *Replaced by
  the two bullets above (I24).*
- **A hold is permanent.** There is no release action. Families see a held time as taken.
- **"This week"** (*Cancel rest of week*) is the Sunday–Saturday week on screen, from now on. A
  future week covers all of it. The weekly schedule isn't changed, so the next week is untouched.
  The button states the range and how many booked lessons it cancels (ADR-009, 2026-11-08). *Since
  I24 it closes the week as time off, not by holding each time.*
- ~~**More than one lesson is planned before it's carried out** (ADR-009, 2026-11-17): the
  change-batch header and a `PLANNED` line for every lesson … are written first.~~ *Since I24 a day
  or a week goes through the schedule change, whose batch is planned first already; a stuck one is
  finished by `sched-drift-check` through `consumer-schedule-change` (§19). One lesson is one
  transaction.*
- **Anything larger than one lesson** shows the affected lessons first, states that accepting
  emails families, and needs acceptance — the same preview component as schedule changes.
- **From the rinkside page**, two places: a **cancel section**, the Week tab (one lesson, a whole
  day, or the rest of the week; nothing in between, so lessons on different days are cancelled one
  by one — owner, 2026-11-16, ADR-009) and a **cancel action on each lesson in the check-in list**.
  - **A whole day and the whole week are time off**, as on the website (I24). One lesson and the
    check-in list ask release-or-hold.
  - **Disabled with no signal:** *"Cancelling needs a connection."* The Week tab shows no lessons
    offline: *"The week needs a connection. Cancelling needs signal too. Today's lessons are on the
    Today tab."* (R5, 2026-11-09)
  - **A cancel from the check-in list always confirms, even for one lesson.** The dialog names the
    lesson (skater, date, time), puts its confirm button away from where the original tap landed,
    keeps the lesson if dismissed, and holds the release-or-hold choice.
- Both surfaces write the same records: `cancelledBy = COACH` for one lesson, `SCHEDULE_CHANGE` for a day or the week (I35).
- **Cancel for a blocked family** (ADR-035 d4a, 2026-12-14; product: `FeatureDecriptions/Prevent Booking.md`
  d40). When the coach answers the keep-or-cancel question with *Cancel*, after a confirmation that says it
  can't be undone, `api-coach` cancels every lesson the family has with the coach that hasn't started yet, one
  later the same day included (unlike a family's own series cancel, which leaves today's), through one change
  batch: a `CHANGEBATCH#` header and one `CANCELLED#` line per seat, **`cancelledBy = UNPAID_BALANCE`**,
  **`batchSource = UNPAID_BALANCE`**. Such lines are **never chargeable**, whatever their notice. It writes nothing to the family's `RECURRENCE#` headers, since only the family's side touches them (ADR-022 d5). Every date of a series is booked when it's made, so cancelling every future seat ends it, and the series drops off the family's My bookings as one with no lessons left. The family gets one "Lessons
  cancelled for an unpaid balance" email (§13); the coach is sent nothing. In a shared lesson the blocked
  family's seat goes as an ordinary leave (ADR-031 d8); the other family keeps their place.

---

## 11. Attendance and the rinkside page

*Sources: ADR-014, ADR-023, ADR-031 d15.*

*The rinkside screens, links, banners and messages are product: see `FeatureDecriptions/Coach App`,
`FeatureDecriptions/C_Rinkside Offline.md`, `FeatureDecriptions/C_Rinkside Account.md` and
`FeatureDecriptions/Coach lesson list` (moved 2026-11-08).*

### The page

- **`app.bladebook.org/rinkside/`** (dev `app.dev.bladebook.org/rinkside/`; formerly `<domain>/coach/rinkside`), part of the coach website, signed in through the coach website's
  sign-in. Built and tested as an **ordinary browser tab**; nothing depends on Add to Home Screen.
- **Only a signed-in coach can use it** (ADR-023 d7). Until the coach signs in, the page shows only
  the sign-in screen. Every rinkside route needs a valid token **and** the `Coach` group; a family's
  token is refused with 403 (§15).
- The coach's morning email links to it (§13).
- **Offers:** today's lessons, check-in and no-show per seat, a guardian's contact details on a
  tap, and cancellation.
- **Session:** 4 hours from sign-in (§15).

### Offline

- **A service worker at `/rinkside/sw.js`, scoped to `/rinkside/`** (I14, 2026-11-17), caches the page and today's lessons (skater
  names and times, **no contact details**), fetched whenever the page opens with signal. No other
  part of either site has a service worker.
- **If the page opens with signal and finds its offline copy gone** (Safari can clear site data),
  it reloads it.
- **With no signal, attendance is captured on the phone** — the seat and the tap time.
- **Queued entries are sent** as soon as the page is open with signal; on Android and Chrome also
  through **Background Sync** when the page is closed. The queue survives a reload.
- **Only attendance is queued.** Cancelling and contact reveal need signal.
- **With no signal, the Week tab shows no lessons**, only that the week needs a connection, since
  the phone holds today's lessons only and cancelling needs signal. *Owner, 2026-11-09 (R5).*

### Recording attendance

- **Two outcomes per seat: present or absent.** Only `CHECKED_IN` raises `CheckInRecorded`;
  `NO_SHOW` raises `NoShowRecorded`.
- **The seat stores `outcomeAt`** (the phone's tap time) and **`recordedAt`** (server time).
  Views read `outcomeAt`.
- **`outcomeAt` is accepted whenever it arrives** if it falls **between one hour before the
  lesson's start and the end of that day** (coach's timezone) and **is not in the future** beyond
  a small clock-skew allowance.
- **Capture is a conditional write: the seat must still be `BOOKED`.** A replay of something
  already recorded fails the condition and is **dropped silently** as success. A replay onto a
  cancelled seat finds no seat.
- **A replay onto a lesson the family cancelled** is reported to the coach, then cleared. Other
  failures stay visible and queued.
- **Entries the server rejects** (time doesn't fit the lesson) stay listed on the phone until the
  coach is done with them or for **7 days**.

### Correction

**Capture is rinkside; correction is website-only**, on the coach lesson list, either way.
Correction overwrites deliberately and doesn't carry the capture condition, so a stale queued
replay arriving after it is dropped.

### Contact details

A tap on a skater fetches the guardian's contact details from `api-coach`, shown for that tap
only and never written to the phone. With no signal it is refused. Every reveal is logged when it
happens (§18).

---

## 12. Payments and the financial page

*Sources: ADR-003, ADR-015, ADR-018, ADR-020, ADR-030, ADR-031 d7, ADR-035 d1, d3, d5.*

*The payment dashboard, lesson list, financial page and their wording are product: see
`FeatureDecriptions/Coach Payment Section on Dashboard.md`, `FeatureDecriptions/Coach lesson list`,
`FeatureDecriptions/Coach Financial Page.md` and `FeatureDecriptions/C_Client Payments.md`
(moved 2026-11-08).*

### Model

- **BladeBook never moves money.** It tells families what they owe and lets the coach record that
  it arrived. No ledger, no balance, no credit, no partial payment.
- **Price is flat per lesson**, independent of length.
- **Payment is per seat.** A shared lesson's families pay and are marked separately.
- **The amount a seat owes is its share**, worked out from the lesson time (§8). In MVP every
  skater pays the schedule's price — no personal prices. *Amended 2026-12-14 (ADR-035 d1): what's owed
  for a line (a seat or an owed `CANCELLED#` line) is its share plus `latePaymentFeeMinor` unless
  `latePaymentFeeWaivedAt` is set. Every reader that shows an amount (Payments, the family's Pay page, the
  weekly unpaid reminder, the financial page) adds it the same way, through one shared `core/` function.*
- **The late-payment fee** (ADR-035 d1, d3; product: `FeatureDecriptions/Late-Payment Fee.md`) is added once
  to an owed line (`CHECKED_IN` or `NO_SHOW` seat, or owed `CANCELLED#` line) still `UNPAID` the coach's
  `latePaymentFeeDays` after the lesson ended: by the 02:00 Central Time run, `sched-late-payment` (§14),
  or at once in the same transaction when attendance is recorded on a line already past its days. The amount
  is copied from the coach's setting when added, so a later setting change never reaches it. One
  `paymentStatus` covers the line and its fee: paying or waiving the line covers both, and *Undo* returns it
  to `UNPAID` with its fee in place. **Waiving the fee alone** is its own conditional `UpdateItem`
  (`paymentStatus = UNPAID`, fee present and not waived), confirmed first, with no undo.
- **Lifting a booking block** (ADR-035 d5): when the coach marks a line paid or waived, `api-coach` works out
  the family's remaining **overdue** balance with the coach from GSI3 (filtered on `clientId`, leaving out the
  line just written). At $0 it clears `bookingBlockedAt` from the family's `STUDENT#` items, records the line in
  `bookingBlockLiftedBy` and keeps `bookingBlockAnswer`. Only *Undo* on that line sets `bookingBlockedAt` again,
  in the same transaction; any other *Undo* leaves it to the next run, as a new block. The 02:00 run's backstop
  corrects any lag by the next morning, silently, and can't be undone into a block.
- **`paymentStatus`:** `UNPAID` → `PAID` (**mark as paid**, records `paidAt`, `markedPaidBy`) or
  `WAIVED` (**mark as waived**, records `waivedAt`, `waivedBy`). Only the coach sets it. Waiving
  carries no amount.
- **`paidVia`** (how the client paid): one of the payment types the coach has switched on, or
  *Other*; optional, editable afterwards, readable only on the coach path. A waived lesson has
  none. Stored on the seat, so turning a type off later doesn't change past records.
- **`paidViaOther`** (ADR-003, amended 2026-11-12): with `paidVia` = `OTHER` only, the coach's
  optional note of what it was ("Zelle"). Free text, trimmed, at most 40 characters, no control
  characters. Removed whenever `paidVia` isn't `OTHER`, and on undo or waive. Coach-only on screen.
- **A lesson dated before January 1 of last year is view only** (owner, 2026-11-15 and
  2026-11-16; ADR-030 amended; Batch 27): it can't be marked paid, have `paidVia` changed or be
  undone, because the financial page reads only this year's and last year's lessons. The server
  refuses each (*"Lessons from before January 1, 2025 can be viewed but not changed."*), working
  the date out in the coach's time zone, and marks each row `viewOnly`. **An unpaid one can still
  be waived**, so an old debt can be settled and leave GSI3 and the weekly reminder.
- **GSI3** holds a seat while `UNPAID`; paying or waiving removes it. A skater's unpaid lessons
  for the coach: GSI3 filtered on `studentId`.
- **`paymentReminderSent`** guards the automatic reminder; it is not payment status.

### No-shows and late cancellations

- **A no-show keeps its seat**, `UNPAID`, until the coach marks it paid or waived. It is owed at
  its **share of the lesson price**.
- **The missed-lesson fee is 0 in MVP** ~~and nothing is charged for a late cancellation~~. *Amended 2026-12-06
  (owner; ADR-015): from Batch 36 a family's late cancellation may be charged at the skater's seat price, at the
  coach's discretion: it's unpaid on the coach's Payments page (and the family's, Batch 34) until marked paid or waived.
  The wording stays "may incur". In-time cancellations of any kind, and time off, are never charged. Every
  cancellation, late or not, is listed on the Lessons page's Cancelled tab, apart from its Attendance tab.*
- Chargeable ~~from Phase 2~~ *since Batch 36 (2026-12-06; ADR-015 amended), at the coach's discretion*: a line is charged only when `cancelledBy = CLIENT` **and**
  `noticeHours < requiredNoticeHours` **and** `missedLessonFeeMinor > 0`, from any screen; a
  no-show is charged too. In a shared lesson the leaver owes their share of the fee.

### The coach's screens

- Amounts are shown each in its own currency; never a total across currencies.
- Attendance correction is on the lesson list (§11).

### Weekly unpaid reminder

- `sched-unpaid-reminder` runs **weekly, Monday morning** in the launch timezone.
- It scans GSI3 for **past** seats still `UNPAID` and older than a **threshold held in Parameter
  Store**: **7 days** (owner, 2026-11-12). **No threshold set means it sends nothing.**
- **One email per coach**, to the **login email**, listing each such lesson (wording and content:
  `FeatureDecriptions/Email templates Needed:`, "Unpaid lessons").
- **A lesson is listed every Monday until it is marked paid or waived** (owner, 2026-11-12,
  replacing "listed once"). Each listed seat is stamped **`settleReminderSentOn`** with that
  Monday's date, so a re-run for the same Monday doesn't list it twice.

### Financial page

- **Year-to-date gross** for the **calendar year**, in the coach's currency. **Rink fees are
  Phase 2** (owner, 2026-11-12): working them out needs answers from outside BladeBook
  (`docs/Q_Rink-Fees.md`). Until then the page says rink fee calculation is coming.
- **Gross is money received:** seats marked paid, at their share, plus missed-lesson fees actually
  collected (in MVP, a no-show marked paid). Waived and unpaid are left out. *Since ADR-035 d1
  (2026-12-14) it also includes each paid line's late-payment fee, unless the fee was waived; the page has a
  "Late Payment fee" column summing `latePaymentFeeMinor` on lines marked paid in the period whose fee
  wasn't waived.* **A lesson counts in
  the year and month of its lesson date.**
- **A finished year is closed** at midnight starting January 1 in the coach's time zone; a late
  payment doesn't change it. ~~A lesson from it marked paid later counts in no year.~~ **A lesson
  from a closed year marked paid later counts in the year and month it was marked paid, flagged as
  for an earlier year:** the page labels it and the download gives it its own column (owner,
  2026-11-13; ADR-030 amended). The page reads this year's lessons and last year's.
- **A closed year's figures are saved once** (2026-11-16; ADR-030 d4 amended; Batch 26): its twelve
  months (paid lessons, gross, the part for earlier years' lessons and the part undone, per
  currency) on `CLOSEDYEAR#<year>`, written only if not there. `sched-year-close` saves them for
  every coach on January 1–7 once the coach's year has closed; a read of the closed year, or an undo
  of one of its payments, saves them first if the job hasn't. From then on the page and the
  download read the saved figures, so neither *Undo* nor old records being deleted (§20) changes a
  closed year.
- **A correction to a closed year counts in the year it's made** (2026-11-16): a payment undone after
  the year it counted in has closed writes a `PAYCORRECTION#` item with the seat, in one
  transaction. Its amount comes off the month it's undone, flagged as for an earlier year. *Owner,
  2026-11-16:* it lowers that month's count of paid lessons too, never below zero (the year's count
  is the sum of the months'), and the download shows it in a column of its own. Payments asks before
  *Undo* on a payment that counted in a closed year; the server marks those rows (`closedYear`).
- **From Phase 2, rink fees are calculated by BladeBook** from the rink's terms, which the
  developer sets. The coach can't edit terms, override a month or type in what they paid. How the
  fee is calculated is undecided (§25).
- **Download:** a CSV of monthly gross and paid-lesson counts for this year or last, with a column for the part paid for
  earlier years' lessons (2026-11-13) and, since 2026-11-16, one for the part taken off for earlier years' lessons
  marked unpaid. Five columns: *Month*, *Paid lessons*, *Gross received* (net of undos), *Of which for lessons in
  earlier years* (late payments only, never negative), *Taken off for earlier years' lessons marked unpaid* (positive).
  *Amended 2026-12-14 (ADR-035 d1): a sixth column, *Late Payment fee*, each month's paid late-payment fees,
  already included in *Gross received*.*
  **No names or personal data.**
  Reads live data only, filtered on `expiresAt`; a closed year's comes from its saved figures (2026-11-16).
- This year's figures are a range query on the coach's `SEAT#<date>` items (this year's and last
  year's) and `PAYCORRECTION#` items (made this year); a closed year's are one `GetItem`.

---

## 13. Notifications

*Sources: ADR-002 d7, ADR-003 d6–7, ADR-006 d6, ADR-007, ADR-009 d9, ADR-010 d3, ADR-016 d8,
ADR-018, ADR-021, ADR-023, ADR-026, ADR-031 d14, ADR-033, ADR-035 d3, d4a.*

*Each message's wording and content are product: see `FeatureDecriptions/Email templates Needed:`,
`FeatureDecriptions/C_Coach Email Templates.md` and `FeatureDecriptions/SMS Messages.md` (moved
2026-11-08).*

### Rules for every email

- **Every family gets email.** In MVP there is **no SMS to families**.
- **Every client-facing email sets `Reply-To: businessEmail`.** The sender stays the app's verified
  domain.
- **The sending addresses are settings, per environment** (owner, 2026-11-17): the From address
  (`lessons@<domain>`) and the Reply-To for emails to the coach (`no-reply@<domain>`). Dev uses
  `lessons@dev.bladebook.org` and `no-reply@dev.bladebook.org`. A family's email is from
  *"<Coach name> via BladeBook"*, a coach's from *"BladeBook"* (`design/harbor/email/templates.mjs`).
  Production's addresses wait on its email domain.
- **An email SES refuses (`MessageRejected`) is marked failed, not retried** (owner,
  2026-11-17), so a refused address never fills a dead-letter queue.
- **Emails to the coach about their own account and lessons go to `loginEmail`**: the morning email
  and the weekly unpaid reminder (and, from Phase 2, the daily report). *Exception (ADR-035 d3, 2026-12-14;
  Prevent Booking.md d38): the keep-or-cancel email goes to `businessEmail` if it's set, otherwise to
  `loginEmail`.*
- Coach-authored free text (`paymentInstructions`, block names, `paidViaOther`) is HTML-escaped.

### Per message

| Message | To | When | Rule |
|---|---|---|---|
| Booking confirmation | Family | A booking request's marker (one email for the request's seats; a series is one line: start, how often, end date; 2026-11-25) | Guard `confirmationSent` on each seat |
| Day-of reminder | Family | ~7:00am | ~~**One per lesson per skater**, no digest.~~ **One per family per coach per day**, listing each of that family's lessons with that coach (owner, 2026-11-13, G-37; per coach because each family email carries its coach's `Reply-To`). Guard `remindedOn` on every seat in it, keyed on (seat, date): all are claimed before sending and given back if it isn't accepted |
| Coach's morning email | Coach | ~7:00am, only if the coach has lessons that day | Lists the day's lessons and links to the rinkside page (a plain link, no sign-in token). Same job as the day-of reminder. Guard `morningEmailSentOn` keyed on (coach, date). No off switch in MVP |
| Payment reminder | Family | `CheckInRecorded` | The seat's amount and the coach's `paymentInstructions`. One per lesson |
| Cancellation or re-price | Family | Batch header `EXECUTED` | **One per family per batch**, listing every cancelled and re-priced lesson |
| Family cancelled | Coach | A family's cancellation **inside `requiredNoticeHours`** | One email per batch, listing every late lesson in it (G-38); and one SMS if `smsCancellationAlerts` is on |
| Decline | Family | Coach declines a `PENDING` skater | From `consumer-student-link` |
| Shared-lesson emails | Families | §8 | **One per invitation or answer, listing every date it covers**, not one per date (owner, 2026-11-13, G-38) |
| Weekly unpaid reminder | Coach | §12 | |
| Business-email confirmation link | Coach | New business email | |
| Booking paused: keep or cancel | Coach (`businessEmail` if set, else `loginEmail`) | A family's booking block starts (sent by `sched-late-payment`; ADR-035 d3) | One per new block, naming the family and their upcoming lessons; no amount. Sent again for every new block, not when *Undo* brings a block back. Wording: `FeatureDecriptions/Prevent Booking.md` d42 |
| Lessons cancelled for an unpaid balance | Family | Coach answers *Cancel* for a blocked family (§10; ADR-035 d4a) | **One per family**, listing every cancelled lesson; the coach is sent nothing. Wording: `FeatureDecriptions/Prevent Booking.md` d29, d42 |

**Routing by actor:** `COACH` and `SCHEDULE_CHANGE` batches go to each affected family; `CLIENT`
batches go to the coach (late ones only)~~; `NO_ANSWER` batches go to the staying family~~ *(no longer written, 2026-11-23, I36)*.
`UNPAID_BALANCE` batches go to the family as one "Lessons cancelled for an unpaid balance" email; nothing goes to
the coach (Prevent Booking.md d29, ADR-035 d4a).

**Notification state** on each line: `notificationStatus`, `notifiedAt`, `channels`,
`failureReason`. The notifier reads the batch's `EXECUTED` lines, groups by family, sends, stamps
that family's lines; families already `SENT` are skipped on a retry; `SKIPPED` lines aren't
notified. *2026-11-21 (state-machine review, `docs/tla/ChangeNotifier.tla`):* before sending, the
notifier claims the family's first line (`PENDING`, only if it has no status), so two deliveries
of the same event can't both send; a family whose first line has any status is skipped. `FAILED`
now means SES refused the message (`MessageRejected`), which is final; any other failure gives the
claim back and fails the event, so it is retried and, after that, replayed from the dead-letter
queue. The same rule holds for every email guard (`docs/tla/EmailGuard.tla`). *2026-11-23 (owner,
after a code review):* the claim carries `claimedAt`. A run that finds a claim under 2 minutes old
fails, so it is retried, since that run may still be sending; a claim older than that (the
notifier times out after 1) belongs to a run that stopped mid-send and is taken again. So a family
is never left untold, but a run that stopped after SES took the email can mean a second copy.
*Also 2026-11-23 (`docs/tla/EmailGuard.tla`):* **every other email guard works the same way.** The
seat guards (`confirmationSent`, `paymentReminderSent`, `inviteEmailSent`, `joinedEmailSent`,
`joinedHostEmailSent`), the dated ones (`remindedOn`, `settleReminderSentOn`, `morningEmailSentOn`),
an ended invitation's `emailSent` and `pendingLeave.emailSent` are claimed as
`PENDING@<scope>@<claimed at>` and take their sent value only once SES has taken the email. A fresh
`PENDING` claim fails the run so it's retried; one older than the claiming function's timeout (2
minutes for the consumers, 6 for the reminder jobs, which time out after 5) is taken again. Before
this, a run that stopped between its claim and SES's answer left the guard set and the email was
never sent.

### The coach's late-cancellation SMS (the only SMS in MVP)

- Sent only when `smsCancellationAlerts` is on; **one text per cancellation batch**.
- Its templates are product (`FeatureDecriptions/SMS Messages.md`, "Text to the coach").
- **Every SMS is one 160-character GSM-7 segment, checked in code before `sns:Publish`.**
  Transliterate to GSM-7 first (`’`→`'`, `—`→`-`, `é`→`e`), count extension-table characters
  (`[ ] { } \ ~ ^ |` `€`) as two, and refuse anything that still doesn't fit.
- **No free text in an SMS.** Variable fields have budgets and truncate with a single `.`.
- **The SMS is a pointer; the email is the record.**
- **The opt-in confirmation** goes once to the coach's `phone` when `smsCancellationAlerts` first
  turns on. It is the one message allowed two segments, and carries program identity, message
  frequency, rate disclosure, HELP and STOP.
- **Call `CheckIfPhoneNumberIsOptedOut` before publishing.** If opted out, don't send and record
  `SUPPRESSED`.
- **Consent belongs to the phone number.**
- One length-and-encoding unit test per template.

---

## 14. Scheduled jobs

*Sources: ADR-001 d4, ADR-010 d2a, d5k, ADR-014 d7, ADR-018, ADR-023, ADR-031 d1, d12, ADR-035 d3.*

| Job | When | What it does |
|---|---|---|
| `sched-day-reminder` | ~7:00am | Query `DATE#today` on GSI2; email each seat's family; email each coach with lessons their morning list. |
| `sched-unpaid-reminder` | Weekly, Monday morning | §12. Threshold 7 days; lists every Monday until settled. |
| `sched-drift-check` | Nightly | §19. Reads only; finishes a stuck batch through `consumer-schedule-change`. |
| `sched-lesson-roller` | Nightly | Creates missing lesson times up to the end of the booking window plus 12 months. |
| `sched-deadline-sweep` | **Hourly** | Queries GSI4 for what's due, **re-checks each record**, acts, sets the next deadline or removes it. ~~Its cancellations go through a change batch with `cancelledBy = NO_ANSWER`.~~ *Since 2026-11-23 (I36) it only expires invitations and cancels nothing.* |
| `sched-year-close` | **January 1–7**, 8:00am in the launch time zone (after midnight everywhere a coach can be) | §12, 2026-11-16. For every coach whose year has closed, saves last year's figures (`CLOSEDYEAR#<year>`) unless already saved. Safe to run twice. *Runs in `sched-lesson-roller`'s function, as a second Scheduler rule, so there are still sixteen functions (Batch 26; owner, 2026-11-16). Seventeen since ADR-035's `sched-late-payment`.* |
| `sched-late-payment` | **Daily, 02:00 `America/Chicago`**, for every coach whatever their time zone (ADR-035 d3, 2026-12-14) | Scans GSI3 grouped by coach, reading each coach's `PROFILE` once. **Fee:** adds the late-payment fee once to each owed line past the lesson end plus `latePaymentFeeDays`, with one conditional `UpdateItem` (`paymentStatus = UNPAID AND attribute_not_exists(latePaymentFeeMinor)`), so a repeat run or the coach marking it paid can't double it. **Block:** for each family with a line past `bookingBlockDays`, sets `bookingBlockedAt` on every skater's `STUDENT#` item with that coach if not already set, removes any earlier `bookingBlockAnswer`, and emails the coach the keep-or-cancel question (§13). **Backstop:** clears `bookingBlockedAt` from any family whose overdue balance with the coach is now $0. A failed line is logged and retried by the next run. |

- **The end-of-day report is Phase 2** (owner, 2026-11-11; §24). In MVP a lesson with no
  recorded outcome shows as *Not recorded* on Payments and the lesson list, and as "attendance
  not recorded" in the weekly unpaid reminder (§12). It is never shown as a no-show. No job
  reminds the coach about it each evening.
- **Reminders include only `BOOKED`, `CHECKED_IN` and `NO_SHOW` seats.**
- **Each Scheduler trigger carries the date it is for**; jobs never read the clock for it, so a
  replay or re-run works on that date.
- Jobs read the seat's `coachTz` and filter on it.
- The roller and sweep have **no dead-letter queue**: each is safe to run twice, and a completion
  metric drives its missed-run alarm (§19).

---

## 15. Sign-in and sessions

*Sources: ADR-016 d3–4 (amended 2026-11-06 and 2026-11-09), ADR-023 d2, d4–7, d9–11 (amended 2026-11-25: revocation).*

- **BladeBook's own sign-in forms, talking to Cognito directly** (ADR-023 d11, 2026-11-09). Every
  page that asks for an email, password or code is BladeBook's own: creating the account,
  verifying the email, logging in, forgot password, the password asked again, changing the
  password and a coach's multi-factor authentication (MFA) code. The browser calls Cognito itself
  (`SignUp`, `ConfirmSignUp`, `InitiateAuth`, `ForgotPassword` and the rest); **passwords and
  codes never reach the APIs, a log or the table.** Sign-in uses Secure Remote Password (SRP).
  Cognito's hosted sign-in pages aren't used, so there are no sign-in redirects. "Prevent user
  existence errors" is on.
- **Two Cognito app clients in one user pool:** one for the coach website, rinkside page
  included, and one for the family website (ADR-023 d9). Each has its own token settings. Both
  are public (no client secret), allow only SRP sign-in and refresh, and have no OAuth flows or
  return addresses (ADR-023 d11).
- **Each API checks which app client issued the token.** `api-coach` accepts only the coach app
  client's tokens and `api-client` only the family app client's, refusing others with 403 in the
  same shared check as the group check below. The REST API's Cognito authorizer can't tell app
  clients apart, so the check is in the API code (ADR-023 d9).
- **`api-coach` requires the `Coach` group** on every route, the rinkside routes included
  (ADR-023 d7). The Cognito authorizer only checks that a token is valid, and a family's token from
  the same pool is valid, so `api-coach` checks `cognito:groups` in one shared check and refuses a
  token without `Coach` with 403. The `coach-tenant` role then confines the request to that
  coach's partition (§16).
- **`api-client` requires the `Client` group** on every route, in the same kind of shared check,
  and refuses a token without it with 403 (ADR-023 d7). A token from the coach app client can't use
  the family website's routes.
- **A signed-out session stops working at once** (owner, 2026-11-25; ADR-023). The websites send the access token in
  `X-BladeBook-Access` beside the ID token. After the checks above, each API verifies it (signature, `token_use =
  access`, its own app client's `client_id`, the same `sub` as the ID token) and calls Cognito's `GetUser` with it: a
  revoked, missing or mismatched one gets **401**; Cognito unreachable or throttled gets **503**, never a pass. *Log
  out*, the three-wrong-passwords sign-out (I33) and Cognito's own global sign-outs all count. A *Log out* with no
  signal can't reach Cognito; that token lives until it expires.
- **These checks cover every route that needs a sign-in.** `api-client`'s coach-code lookup
  before sign-up and `/health` take no token (ADR-023 d7, amended 2026-10-24).
- **A new account gets its group when its email is confirmed** (ADR-023 d10): a Cognito
  post-confirmation trigger adds `Coach` for the coach app client and `Client` for the family
  app client, and the website refreshes its tokens before the first signed-in request.
- **A coach who is also a parent** (owner, 2026-11-26 and 2026-11-30; ADR-023): one account in both
  groups. Each website's sign-in opens its own side, and neither website links to the other. A coach
  signing in on the family website is asked whether they are also signing up as a skater; on Yes, a
  Cognito **post-authentication trigger** adds `Client`, only when the sign-in carries that note and came
  through the family app client. It runs on every sign-in,
  so it returns at once without the note; its errors page the owner (§19), and its cold start is
  measured on dev before it is built on. `auth-post-confirmation` takes this slot too and tells the two jobs apart by `triggerSource`
  (owner, 2026-11-30; `FeatureDecriptions/Coach Who Is Also a Parent.md`).
  *Amended 2026-11-30 (owner): it works in both directions.* A family signing in on the coach website is asked whether
  they are also signing up as a coach; on Yes the trigger adds `Coach`, and the coach sign-up's profile step opens
  (§4). The trigger no longer checks "has `Coach` and not `Client`": with the note it adds the group for the app client
  signed in through, the same rule as post-confirmation, so it keeps its one permission. Adding a group the account
  already has changes nothing, and either group is open to anyone who signs up. When coach sign-up gains its licence
  gate, this path must pass it too (ADR-016).
- **One code email for everything Cognito sends** (ADR-016, amended 2026-11-06): sign-up, forgot
  password and a changed email all get Cognito's built-in verification message. There is **no
  custom message trigger**, so the email names no coach or family and states no expiry.
  **Production's** user pool sends through SES; **dev's** uses Cognito's own sender, because dev's
  SES stays in the sandbox (`infra/README.md`, 2026-11-16).
- **Every limit is measured from `auth_time`** (when the password was last entered, not reset by a
  refresh):

| Where | Signed in for |
|---|---|
| Coach website | **60 minutes** |
| Family website | **60 minutes** |
| The rinkside page (`/rinkside/`): its API routes, `/api/coach/rinkside/…` | **4 hours** |
| Saving a schedule change | Sign-in within the last **15 minutes** |

- Cognito's refresh-token lifetime is **4 hours** on the coach app client and **60 minutes** on the
  family app client (ADR-023 d9). `api-coach` and `api-client` enforce the shorter
  limits on `auth_time`, returning a "sign in again" error the sites handle.
- **A schedule save past 15 minutes** is refused with a specific error; the website asks for the
  password (and multi-factor authentication (MFA) code if on) and retries the save. The window is
  configuration. **The third wrong password there signs the coach out**, unsaved changes lost; the box always warns
  that several wrong passwords do (owner, 2026-11-20, I33).
- **The coach website warns before 60 minutes run out** and keeps unsaved work, above all in the
  schedule editor.
- MFA is available to coaches. *Built in Batch 28, after a design (owner, 2026-11-20, I32); Batch 18 signs in without
  it.* *Built 2026-12-07 (Batch 28a): turning it on and off in Profile → Account, and the code at every log-in and
  sign-in again; turning it off asks for the password and a code (owner, 2026-12-07).* *Amended 2026-12-03 (owner): **families too**, optional as for coaches, by authenticator app. Built in Batch 35,
  after Batch 28, from the same setup and code steps; lost phones go through BladeBook Support.*
- **A family's login email can't be changed**, and a family changes its password through "Forgot/change password" on
  the log-in page; only the coach's Profile → Account has Change password (owner, 2026-11-20, I32).
- Queued rinkside check-ins wait across a sign-out and send after the next sign-in **by the same
  coach**. Each entry carries the coach's ID; another coach signing in on that phone leaves them
  waiting. Logging out with entries waiting warns first: they stay on the phone and send at the
  next log-in. *Confirmed by the owner 2026-11-09 (R2); ADR-023 decision 6.*

---

## 16. Data isolation

*Sources: ADR-002, ADR-021, ADR-022, ADR-024, ADR-025 d3, ADR-026 d4, ADR-031, ADR-033, ADR-035 d5–6.*

**Two gates everywhere a person's token reaches the table: code and database.** Identity
(`coachId`, `clientId`) always comes from the verified token, never the request body.

### Coaches — `coach-tenant`

- `api-coach`'s execution role holds **no DynamoDB actions**; it can only assume `coach-tenant`.
- **Per request**, after the token is verified, it assumes `coach-tenant` with **session tag
  `coachId = <sub>`**, **source identity `<sub>`**, **session name `coach-<sub>`**, for one hour.
  Credentials are cached per `coachId` per container and refreshed five minutes before expiry.
- **`coach-tenant` policy:** `GetItem`, `Query`, `PutItem`, `UpdateItem`, `DeleteItem`,
  `ConditionCheckItem` on the table and **GSI3**, where `dynamodb:LeadingKeys =
  COACH#${aws:PrincipalTag/coachId}`. Plus, on `CODE#*`: `PutItem`, `UpdateItem`, `DeleteItem`,
  `ConditionCheckItem`, attributes limited to `PK`, `SK`, `coachId`, `coachFirstName`,
  `coachLastName`, `profilePhotoKey`, `ReturnValues = NONE`, **no reads**.
- **Trust policy:** only `api-coach`'s execution role, only with exactly one tag key, `coachId`.
- **In code**, `core.data`'s `clientFor(AccessContext)` is the only place a coach-path client is
  made. **Local mode** returns an unscoped client and **refuses to start unless the endpoint is
  `localhost`**.
- `api-coach` writes only `STUDENT#` items for approval; `consumer-student-link` writes the
  family's link item. *Since ADR-035 (2026-12-14) `api-coach` also writes `bookingBlockedAt` and
  `bookingBlockAnswer` on `STUDENT#` items (§7, §12), and `consumer-student-link` mirrors `bookingBlockedAt`.*

### Families — `client-tenant` and `code-lookup`

- `api-client`'s execution role holds **no DynamoDB actions**.
- **Tags:** `clientId` (from the token); `coachId` (the coach the request is about, from the
  family's own link items or a just-resolved code); `linkStatus` (`ACTIVE` if any of the family's
  skaters is `ACTIVE` with that coach, else `PENDING`).
- **Two sessions per request, both cached:** the first, tagged only `clientId`, reads the family's
  own partition (and `CODE#`) to find `coachId` and `linkStatus`; the second carries all three
  tags and does the work. The method that assumes the second takes a **`LinkedCoach`**, which only
  `core.data` constructs from those reads.
- **`client-tenant` policy:**
  - **own partition** (`CLIENT#<clientId>`): full item access;
  - **GSI1**: same `LeadingKeys` condition on the index;
  - **coach's partition, reads**: `GetItem`/`BatchGetItem`/`Query` only with `Select = SPECIFIC_ATTRIBUTES`, only
    allowlisted attributes, **only when `linkStatus = ACTIVE`**. The allowlist (ADR-022 decision 3,
    written 2026-11-17) covers schedule items, the coach profile's public fields (the payment-type
    switches are `acceptsCash`, `acceptsCashapp`, `acceptsVenmo` and `acceptsPaypal`, ADR-022,
    2026-11-06), the lesson-time fields availability needs (`priceMinor`, `shareCount`, `joinOrder`,
    never `pendingLeave`), **a seat's `idempotencyKey` only** (the retry check), and `studentStatus`
    alone on `STUDENT#` items, by key, for the share-check (§8, ADR-033 d2a). *Amended 2026-12-14 (ADR-035
    d6): `bookingBlockedAt` joins `studentStatus` on `STUDENT#` items, by key only, for the share-check; the
    family's own link item carries it too. `client-tenant` gains no write.* **A family can list
    every key in the partition** (IAM can't hide `PK`/`SK`), so no listed attribute identifies a
    person on any item type, and **the family's own seat details are read from GSI1** (owner,
    2026-11-17).
    *Note 2026-11-30 (owner): the booking, joined and ended markers' keys hold a family's `clientId` (their Cognito
    user ID), so the family role could list other families' IDs if `api-client`'s own checks failed. A family that
    invited another could then match that family's ID through the `inviteId` and count its booking requests at the
    coach over 30 days, never their dates or names. Accepted: no route returns other families' keys, and moving the
    ID out of the key would change how the markers are matched.*
    **It fails closed.**
  - **coach's partition, writes**: `PutItem`, `UpdateItem`, `DeleteItem`, `ConditionCheckItem`,
    `ReturnValues` held to `NONE` — applies to `PENDING` sessions too. The booking's
    `ConditionCheckItem` on the invited skater's `STUDENT#` item (§7) needs no policy change, nor does
    ADR-035's `ConditionCheckItem` on the booking skater's own `STUDENT#` item
    (`attribute_not_exists(bookingBlockedAt)`, §7);
  - **`CODE#*`**: `GetItem` of `coachId` and the coach's name and photo key only;
  - **`SKATERCODE#*`**: `GetItem` of `studentId` and the display name only (the ID is never returned
    to the browser).
- **`code-lookup`** (before sign-in, untagged): `GetItem` on `CODE#*` for those attributes,
  `Select = SPECIFIC_ATTRIBUTES`, nothing else.
- **`ReturnValuesOnConditionCheckFailure` is never used on the client path** (an ArchUnit rule on
  `api-client`; the policy also refuses it).
- A `PENDING` family can't book: a code rule, since its writes into the coach's partition are
  allowed for registration and skater edits.

### The write link check

- **New writes take a `LinkedSkater`**, not a skater ID. It has a private constructor; the only
  source is **`ClientLinks.requireActive(caller, skaterId)`**, which reads the family's own links
  and returns one only for a linked, `ACTIVE` skater. Every repository method that writes into a
  coach's partition for a family takes one.
- **Writes to an existing item** add `clientId = :callerSub` to the condition, inside the
  repository method.
- **ArchUnit:** nothing outside `core.data` constructs a `LinkedSkater` (including through
  deserialisers or annotations); `api-client` reaches the coach's partition only through these
  methods.
- **Failures:**

| Why | Response | Logged |
|---|---|---|
| Linked, but not `ACTIVE` now | HTTP 409: *"Mia's lessons are no longer available to book. Contact Coach Dana."* | Ordinary event |
| Never this family's | HTTP 404 | **Security event** in the access-log group: family ID, the ID asked for, operation, request ID, source address, time — never values. Written by `core.data` |

- **Alarms (page):** one family with **3 or more** never-linked failures in **15 minutes**; **10
  or more** across everyone in a **day**. Thresholds and windows are configuration. The
  one-family count is a Contributor Insights rule on the access-log group (by family ID, fixed
  15-minute periods); the daily one a metric filter (I12, 2026-11-17; ADR-024).
- **No family's action writes another family's records**, except answering an invitation
  addressed to its own skater (§8).

### What only code enforces

Item types within a partition, and one family's writes against another family's items under the
same coach (held by `LinkedSkater` and the ownership condition).

---

## 17. Web Application Firewall

*Sources: ADR-019, ADR-027 (dev), ADR-033.*

- **One web access control list (ACL)**, attached to the **REST API's stage** and to the **Cognito
  user pool**. ~~CloudFront serves only the static site and has none.~~ CloudFront has no ACL; it
  serves the sites and the API under `/api/*` (owner, 2026-11-17, I1; ADR-019):
  - a **CloudFront Function** on `/api/*` writes the visitor's address into a BladeBook header,
    overwriting any sent value, and **the API's rate rules count by that header**;
  - **the API accepts only CloudFront**, by a secret origin header (in Secrets Manager) that the
    firewall and the API check;
  - the **IP reputation list** protects Cognito only (accepted; revisit with a CloudFront ACL when
    its cost is small beside the bill);
  - **both sites allow visitors from the United States only** (the 50 states and DC; the
    territories are refused, owner 2026-11-17), by a CloudFront Function on
    every request (not the built-in geographic restriction, whose 403 page would also replace
    the API's 403s): a plain-language page on the site paths, a short JSON error on `/api/*`;
  - **no country rule on Cognito's firewall for now** (owner, 2026-11-17): Cognito's address
    isn't behind CloudFront, so sign-up and sign-in can be reached from abroad, under Cognito's
    rate rules. Revisit if the logs show abuse from abroad.
- **Rules:**

| Rule | Limit |
|---|---|
| AWS managed core rule set | — |
| AWS managed known bad inputs | — |
| AWS managed IP reputation list | — |
| Rate, every request | **1,000 per 5 minutes** per address |
| Rate, client sign-up, coach-code lookup, share-code lookup and `/share-check` | **20 per 5 minutes** per address |
| Rate, Cognito sign-up and sign-in | **10 per 5 minutes** per address, scoped down to Cognito requests (e.g. on `x-amzn-cognito-operation-name`) |
| Rate, `/health` | Its own rule; number set when built |
| Rate, BladeBook Support's form (both APIs) | **10 per 10 minutes** per address, its own counter. *Owner, 2026-12-07: 5 per 5 minutes; AWS WAF can't count below 10, so built as the same rate over 10 minutes (Batch 28b).* |

- The account-takeover-prevention managed rule group is not used.
- **Production runs every rule in count mode for the first two weeks after launch**, then, after
  review, block.
- **Settings per environment:** `wafEnabled` (off deletes the ACL), `wafMode` (`count` |
  `block`), `wafLogging`. Production's firewall is never off.
- **Logs:** only requests a rule matched; the `Authorization` header redacted; **30 days**
  retention; log group named `aws-waf-logs-…`. Production logging on from launch.
- **Dev:** firewall off by default; switched on in block mode to rehearse before launch and before
  releases that change the API's routes or request shapes.

---

## 18. Personal-data access logging

*Sources: ADR-012, ADR-017, ADR-024, ADR-029, ADR-030, ADR-033.*

- **Application logging is the primary record.** Every read that returns personal data logs:
  actor and role, the record identifiers returned, **the names of the personal-data fields
  returned**, operation, time, request ID, source address. **Never the values.**
- **Enforced by the compiler:** every `core/` method returning personal data takes an
  **`AccessContext`** and logs before returning; there is no overload without it. Plus the
  `DynamoDbClient` ArchUnit rule (§1).
- **Not logged: a person reading their own details** (owner, 2026-11-17, I21): the coach's own
  profile and its saves, and the family's own contact and skaters. A response that also carries
  someone else's data is logged for that data only (the family's *My details* lists its coaches'
  phone, email and payment handles, so those are logged).
- **Not logged: the coach-code lookup before sign-in** (owner, 2026-11-17, I21). It returns only
  the name a coach shares with the code; the firewall's rate rule guards it. By the same reasoning,
  a coach's name on a family's pages isn't logged; the coach's phone, email and payment handles are.
- **How it's built** (Batch 17b): `core.accesslog.AccessLog` holds a request's lines; each API's
  `AccessLogging` opens them with API Gateway's request ID and CloudFront's
  `x-bladebook-viewer-ip`, and writes them before any response body. A line is JSON: time,
  request ID, source, role, actor, `relationship` when known, operation, the IDs by kind, and the
  field names. Security events (a family's never-linked ask) are lines too, `security:<what>`.
  *2026-12-16 (owner, Batch 32b):* a consumer's lines carry its run's correlation ID (§19), the
  `requestId` from the record's new image, not its Lambda request ID, and a scheduled job's line
  carries its run's (`<function>:<Lambda request ID>`), so one query finds a request's or run's
  access-log lines with the rest.
  *2026-11-23 (owner, after a code review):* a consumer or job run that fails part-way still writes
  its line, with the operation ending `:failed` (`StudentChanged:failed`): it may have read the
  fields it names before failing, or none of them. If the line itself can't be written, the run's
  own error is the one reported, carrying the logging error with it.
- **A family line carries `clientRelationship` when the request already read the family's
  account**, and leaves it out otherwise: no extra read to fill it (owner, 2026-11-17, I21).
- **Scheduled jobs log one aggregate line per run** (job, date, counts by type, field names once).
  The fields named are those the run's **output uses** (the emails it sends, the records it writes), as for
  the API and the consumers: the roller and the year close read profiles and skater records only to list
  coaches and work out figures, so they write no line (owner, 2026-11-18, I23).
  The event consumers do the same per event: role `consumer`, the function as actor, the event's name as
  the operation, the IDs the record names and the fields that consumer reads, written when the event's work is done
  (a failed write fails the event; the retry finds the guards set). Both are added with their functions (Batch 17b
  pieces 5 and 6; owner, 2026-11-17, I21).
- **Family reads are logged** with `clientRelationship`.
- **Also logged:** contact reveals on the rinkside page, the rink-number download, archive
  restores (who, which coach and skater, reason, when), the link-check security events, the
  share-code lookup and the share-check route, which return a skater's display name (ADR-012, ADR-033).
- **Not logged:** the financial page's summary export (no personal data).
- **Written straight to that group by `core.data`** (`PutLogEvents`), one write per request before
  the response; **if it fails, the request fails**. Nothing goes to the function's own log, and
  there is no aggregator function (I12, 2026-11-17; ADR-012).
- **Its own log group** with its own read policy. Only the owner's operator role can read it,
  through IAM Identity Center with MFA. Nothing logs reads of the access log.
- **CloudTrail data events** on the table and the reports, archive and access-log buckets, in
  production and dev. Tenant sessions make CloudTrail name the coach (`coach-<sub>`) or family
  (`client-<sub>`).
- **Retention:** **90 days** in CloudWatch; every line also streamed by a subscription filter
  through Amazon Data Firehose to its own S3 bucket (SSE-KMS, public access blocked, object-level
  data events), moved to **S3 Glacier Deep Archive** and **deleted after 2 years**. No Object Lock.

---

## 19. Reliability and operations

*Sources: ADR-010, ADR-011 d6c, ADR-017 d4, ADR-024, ADR-027, ADR-031 d12, ADR-035 d3.*

### Tolerances

| Path | Tolerance | Pages? |
|---|---|---|
| Cancellation notification | Minutes | Yes |
| Day-of reminder (7am) | Within the hour | Yes |
| Booking, schedule editing | Hours | No |
| Check-in | A day | No |

*Amended 2026-11-30:* one client's 500 still doesn't page, but sustained server errors across the API
(5 or more 5xx in each of 2 running 5-minute periods) now do — see "What pages" below (ADR-010 d4).

### Every event consumer

- **A dead-letter queue, a depth alarm and a redrive decision**, plus an **idempotency guard**:

| Consumer | Guard | When its queue fills |
|---|---|---|
| `consumer-change-notifier` | `notificationStatus` | Replay at once (pages) |
| `consumer-schedule-change` | Event-derived keys and the plan; the coach's lease (`SCHEDULE#APPLYING`, 2026-11-23) | **Reconcile, never replay** (pages) |
| `consumer-booking-confirmation` | `confirmationSent` | Replay |
| `consumer-payment-reminder` | `paymentReminderSent` | Replay |
| `consumer-student-link` | `declineEmailAt` on the family's link, which goes after the email (2026-11-23) | Replay |
| `consumer-family-sync`, `consumer-invite` | Idempotent by construction | Replay |
| `sched-day-reminder` | `remindedOn`, `morningEmailSentOn` | **Discard** once the date has passed |
| `sched-unpaid-reminder` | `settleReminderSentOn` | Discard |
| `sched-drift-check` | Read-only | Discard |
| `sched-lesson-roller`, `sched-deadline-sweep`, `sched-year-close` | Re-check / create-if-missing | No queue |
| `consumer-ttl-archiver` | Object key from item key | No queue; stream-age alarm, point-in-time recovery |

- **Operator commands:**
  - `redrive-dlq --function <name> [--dry-run]` — lists messages, then replays, discards or re-runs
    per the table. Refuses `consumer-schedule-change`.
  - `reconcile-schedule --coach <coachId> [--dry-run]` — invokes `consumer-schedule-change`
    directly: first **finishes every unfinished batch** for that coach, then compares the lesson
    times the current schedule produces with the stored ones and their seats, writing any
    difference as a new batch with `batchSource = RECONCILE`. Safe to run any time.

### Drift check

`sched-drift-check`, nightly, reading only: for every coach with lessons in the **next 30 days**
(found through GSI2), checks recent batch headers and the evaluator's verdict on stored lesson
times and seats in that window.

| Finding | Response |
|---|---|
| A batch unfinished for more than an hour | **Finish it:** invoke `consumer-schedule-change` for that batch and wait; **page only if that fails** (owner, 2026-11-17, ADR-010) |
| A lesson that should have been cancelled and wasn't | Page |
| Only re-prices outstanding | Dashboard |

**How it pages** (owner, 2026-11-18, I25): the drift check publishes nothing itself. Each run reports `DriftCheckCompleted`, `DriftReconcileFailed`, `DriftMissedCancellations` and `DriftOutstandingReprices` (namespace `BladeBook`, by `Function`); the alarms page on a failed finish or a missed cancellation above 0, and on no completed run for a night, and the re-prices go on the dashboard. The page is the alarm's wording; the run's log names the coach by ID.

*How it's built (Batch 17b):* finishing is the reconcile, never a replay. `consumer-schedule-change`, invoked with `{"reconcile": "<coachId>"}`, settles each batch stuck for over an hour (its lines still `PLANNED` are skipped as `NO_LONGER_NEEDED`; its header becomes `EXECUTED` with what was done, so the notifier tells only those families), then writes any difference left as a `RECONCILE` batch. A batch still running is left alone, so it's safe to run any time; `reconcile-schedule` uses the same entry. A coach's day or week cancel (I24) left part-way is finished the same way, so its remaining families get the schedule-change email.

### Alarms

- **Scheduled jobs:** a **dead man's switch** — `Invocations` `Sum < 1` over the window, with
  **`treatMissingData: breaching`**. The sweep and roller use their completion metrics
  (`DeadlineSweepCompleted`): the sweep pages after **2 hours** without a completed run; the
  roller shows on the dashboard after one missed night and pages after **3**. **`sched-year-close`**
  reports its own completion metric: a missed January morning shows on the dashboard (the next
  morning's run catches up, since it's safe to run twice). ~~It pages if no run has completed by
  **January 7**, its last day.~~ *It doesn't page: the dashboard shows each January morning's run, and a
  missed year close is run by hand, since it's safe to repeat (owner, 2026-11-18, I28).*
  **`sched-late-payment`** shows on the dashboard after one missed night and pages after **two** (ADR-035 d3,
  ADR-010). It has no dead-letter queue: the next night retries a failed line.
- **What pages:** SES bounce rate approaching 5% or complaint rate approaching 0.1%; *the first email SES refuses, or any email with no sending address (2026-11-21: either usually means every email is refused, and neither is a bounce)*; the
  notifier's and the schedule-change consumer's queue depth above 0; a batch the drift check
  couldn't finish (§19); a lesson that should have been cancelled and wasn't; the 7am reminder not firing; the
  sweep, roller or `sched-late-payment` as above; **an `auth-post-confirmation` error** (an account left with no group, I27); *(owner, 2026-11-30, not built yet) **a post-authentication error** in the same function, on an alarm of its own, since it means sign-ins are failing;* **DynamoDB Streams iterator age climbing** on the archiver, and
  on the Pipe its dead-letter queue and its failed runs (EventBridge Pipes publishes no iterator age; I28); the link-check alarms (§16); the up-check; *the API answering with server errors: 5 or more 5xx in each of 2 running 5-minute periods, a starting value (owner, 2026-11-30; ADR-010, amended; one 5xx and any 4xx don't page)*; a dev scanner finding.
- **Pages go by SNS to the owner's phone**, never email. *Until the account can send US texts (owner,
  2026-11-18, I26):* US texts need a registered toll-free sender number, which the owner registers when
  ready. Until it's approved, the paging topic **also emails** the owner; the email is removed once texts
  work. The phone number and the address are **deploy-time settings, never in the repo**, like the test
  mailbox.
- Everything else is a morning dashboard read. *The dashboard also shows the API's 4xx, 5xx and latency, and `api-coach`'s and `api-client`'s errors and throttles (2026-11-30, Batch 32). No X-Ray tracing for now (owner, 2026-11-30; ADR-010).*
- **Alarms live in production permanently.** In dev they are switched on only to prove they fire.

*How they're built (Batch 17b, piece 7):* `infra/lib/alarms.ts`. Two differences from the first draft of
this list, both accepted by the owner (2026-11-18, I28): **the Pipe has no iterator-age metric**
(EventBridge Pipes publishes none), so its stall is alarmed on its dead-letter queue and its failed runs;
a Pipe that stopped reading without failing would show only as the consumers' silence on the dashboard.
And **the year close doesn't page**: a CloudWatch alarm can't tell the date, and a date-aware check (the
drift check reporting a missing year close from January 7) was weighed and set aside for the dashboard.

### The event path

**The Pipe (Streams → bus) has its own failure destination**, ~~and its stream iterator age is
alarmed~~ *alarmed, with its failed runs (I28)*: if it stalls, no consumer runs and no consumer alarm fires.

### Following a request

*Owner, 2026-11-30 (ADR-010 d8; Batch 32).* No X-Ray. A **correlation ID** follows each request instead:
API Gateway's request ID, written as `requestId` on every item the API writes, so the stream's new image
carries it to the consumer. A scheduled job or operator command uses its Lambda request ID with its name in
front (`sched-drift-check:<id>`). A consumer writing items keeps the triggering record's ID. Every log line is
JSON: time, level, function, `requestId`, event type, internal IDs only (coach, family, seat, batch) and the
message, with the denylist kept (*amended 2026-11-30:* payment handles are on the denylist too, Open-Pending §9). Every error body carries the `requestId`; on a server or unexpected error
the coach website shows its first 8 characters as a reference; the family website doesn't. A repeated
identical save now produces a stream record, so a rule meant for a real change compares that field's old and
new images.

### Checks on production

- **Up-check, always on** *(production; in dev only when switched on to prove it fires — owner, 2026-11-18,
  I26)*. **It checks from US locations only**, so the US-only rule (§17) lets it in. Health checks call the website's home page and the API's **`/health`**
  route (no sign-in, reads no data, returns "OK") about once a minute, alarming through the paging
  route.
- **Post-deploy check:** the production deploy ends by running the **schedule-change-that-cancels
  Playwright flow once against production**, as a dedicated **test coach and test family**. A
  failure fails the deploy job.
- **The test accounts:** emails to a mailbox the owner controls; no SMS; a fictional skater;
  marked as test accounts and left out of anything counted across coaches; credentials in Secrets
  Manager; their cancellations are real records.

### Backups

- **Point-in-time recovery** on the table (35 days); **deletion protection**; **`RETAIN`**.
- **Monthly DynamoDB export to S3**, triggered by EventBridge Scheduler, stored in S3 Glacier
  Instant Retrieval, deleted after 12 months. *Production only; built with production, not in
  Batch 17b (owner, 2026-11-17).*
- **Restore** goes to a new table; recovery **copies data back by default** and repoints only for
  total loss. The runbook pauses notifications during a restore and, once erasure ships (Phase 2), re-applies the erased-ID list.

---

## 20. Retention and archive

*Sources: ADR-002 d2b, ADR-017, ADR-031 Consequences.*

- **TTL attribute `expiresAt`.** Each code path that creates or changes an item sets it from a
  **per-item-type window in configuration**. A type with no window gets no `expiresAt`. Changing a
  window needs a one-off backfill. Reads that must be exact filter `expiresAt > now`.

| Item | `expiresAt` set when | Window |
|---|---|---|
| Date override | Written | Its date + date-override window (30 days) |
| Temp header | Written or edited | Its `endDate` + date-override window |
| Held lesson time | Written | Its date + date-override window |
| Lesson time (`LESSON#`) | Created; **removed** when a seat is booked; **raised** when a seat settles and none is left unsettled (one transaction, conditioned on the other seats; I4, 2026-11-17) | Its date + date-override window (30 days) if never booked; otherwise **never earlier than its latest seat** (only ever raised while set) |
| Seat, `PAID` or `WAIVED` | **Settled** | Settlement + lesson-record window (16 months) |
| Seat, `UNPAID` | **Never** while unpaid | — |
| `SEATEND#` | Written | Cancellation window |
| Cancellation line (not chargeable) | Written | Cancellation window |
| Re-price line | Written | Cancellation window |
| Cancellation line (chargeable, Phase 2) | Settled | Settlement + cancellation window |
| Change batch header | With its lines | **Never earlier than its latest line** (only ever raised) |
| Closed year's figures (`CLOSEDYEAR#`) | Never | Account lifecycle (2026-11-16; Phase 2's past years read them) |
| Payment correction (`PAYCORRECTION#`) | Written | Lesson-record window (16 months). Once its year is saved, nothing reads it |
| Booking, joined and ended markers (`BOOKED#`, `JOINED#`, `ENDED#`) | Written | 30 days, then archived like any expired item: each records who booked, joined or ended what, and when (owner, 2026-11-30) |
| Recurrence header | Written, and when its end date moves | `endDate` + lesson-record window (16 months) |
| Rejected `PENDING` skater | — | **Deleted immediately** |
| Profiles, links, `SKATER#`, `CODE#`, default schedule | Never | Account lifecycle; erasure on request from Phase 2 |

- **Every window holding lesson or payment records is the lesson-record window, 16 months** (owner,
  2026-11-17), and never less. It is not the three-month booking window (§7). **The date-override
  window is 30 days.** The other windows (`SEATEND#`, cancellation and re-price lines) have no value
  until the legal review, so those items get no `expiresAt` and are kept. *Note 2026-11-30 (owner): the markers are
  the exception, with a fixed 30-day window from when they are written (2026-11-25); the archive keeps them.*
- **History screens say** lessons settled more than *N* months ago are archived and can be
  requested, *N* read from the retention setting.
- **`consumer-ttl-archiver`** reads the stream, matches **only TTL removals** (`REMOVE` by the
  DynamoDB service), and writes each old image to:

  ```
  s3://bladebook-archive/coach=<coachId>/student=<studentId|none>/type=<itemType>/<yyyy-mm-dd>/<itemKeyHash>.json
  ```

  One object per item. The bucket: **versioning off**, private, Block Public Access, SSE-KMS,
  TLS-only, CloudTrail data events.
- **Lifecycle:** to **S3 Glacier Deep Archive 30 days** after writing, with an **explicit minimum
  object size below 128 KB** so small objects transition; expiry after the archive window (at
  least 210 days), set by the legal review.
- **Erasure** on request is an explicit delete, never TTL, and must reach the table, the archive
  and every coach the skater had (design in `docs/deletion/`). *Phase 2 (owner, 2026-10-20).*

---

## 21. Environments: production and dev

*Sources: ADR-010 d7, ADR-011, ADR-012 d5, ADR-019 d4, ADR-027, ADR-028, ADR-032.*

### Accounts

- **Two AWS accounts in one Organization:** production and dev. Sign-in through **IAM Identity
  Center with MFA**.
- The domain's DNS is in **Cloudflare**, where it's registered. **`dev.<domain>` is delegated** to a hosted zone in the dev
  account, and **a production subdomain** (named when production is built) to a hosted zone in the production
  account, so CDK manages the records under each (ADR-027 d8, amended 2026-11-16). The management account is
  `307202557124`.
- **Production is the only long-running environment.**

### Dev

- **A full stack** from the same infrastructure code, **built when needed and destroyed after**.
  One at a time. ~~Domains `dev.<domain>` and `api.dev.<domain>`~~ Hosts `app.dev.bladebook.org` (coach)
  and `family.dev.bladebook.org` (family), each API under its own host's `/api/*` (ADR-027, amended
  2026-11-16), not indexed.
- **Built as two stacks:** the **account stack** (Cognito pools and test accounts:
  tagged addresses on **the owner's test mailbox**, `…+dev-coach-a@…`, `…+dev-client-1@…`;
  the address is a deploy-time setting, never in the repo; the stack sets each account's group
  and keeps the passwords in Secrets Manager; dev's SES verifies the mailbox's domain; owner,
  2026-11-17, ADR-027), and **the seed file's bucket** (ADR-028, 2026-11-17: the import reads it
  when the table is created, so it must exist first), then the **application stack**, whose table is
  **created by one import from one file**. The account stack **stays up between builds**; only
  the application stack is destroyed (owner, 2026-11-17, I16, ADR-028). Nothing is loaded into a dev table afterwards.
- **Two data sources, never mixed:**
  - `build-dev` — **seed data**; always before launch, the default after.
  - `build-dev --masked --coaches <id>,… [--clients <id>,…] [--as-of <timestamp>] --reason "…"` —
    a **masked subset of production**, only on request. Naming a client brings in all their
    coaches.
- **The build fails** if the import's item or error count differs from what the seed script or
  transform wrote; the application stack is then torn down. The transform also refuses duplicate
  keys.
- **Dev never leaves the SES sandbox** and **has no SMS number**. Firewall and alarms off by
  default.
- **Teardown deletes everything** in dev. Which retention settings apply is derived from the
  environment name in one place, and an infrastructure test asserts production's table and buckets
  are retained and protected. **No teardown while a scanner finding is open.**
- `build-dev` may run from the owner's machine or a workflow.

### Masked builds

Run by an **AWS Step Functions workflow** in a **data-loading stack in the production account**:

1. Export production (now, or `--as-of` within point-in-time recovery's 35 days) to an **export
   bucket** readable only by the transform, which **deletes its contents after a day**.
2. The **transform Lambda** filters to the named coaches' partitions, their families' `CLIENT#`
   partitions and their `CODE#` items; masks; remaps identities; and checks its own work.
3. It writes the masked file to a **masked bucket**, readable only by the dev account's import,
   which **deletes its contents after 24 hours**. A failed check writes no file.
4. The dev build imports it; **the dev scanner runs** as soon as the build finishes.

The workflow's run history and CloudTrail record who ran it, when, what and why. Dev's access logs
are written to a bucket in the data-loading stack, out of teardown's reach, kept as long as
production's.

### Masking rules

- **Masking happens in the pipeline, never in dev.** No unmasked row ever exists in a dev table.
- **Replaced wherever they appear:** skater and family names, emails and phones (on `STUDENT#`,
  `CLIENT#` profile and links, `SKATER#`, `CANCELLED#` lines); the coach's `firstName`, `lastName`,
  `loginEmail`, `businessEmail`, `phone`, `paymentInstructions` (replaced wholesale), payment
  handles and `coachCode`; the `CODE#` key, rewritten to the same masked code; registration
  numbers (a fake in the right shape for the skater's organization, ADR-028 amended 2026-10-20);
  names in reports.
- **Undeliverable by construction:** emails `<token>@example.com`; phones `+1 555 01XX`; names from
  a fixed word list. Masked coach codes are valid-looking.
- **Deterministic** within a build (same input, same output), with a **salt rotated every build and
  never stored**.
- **Structure is kept:** dates, times, prices, statuses, `isMinor`, block patterns, counts, key
  prefixes, `expiresAt`.
- **Identity remap:** each named coach and family is mapped, **by order**, onto the test accounts
  (first coach requested → `coach-a`, first client → `client-1`; requested clients first; overflow
  clients get a random identifier). A mapped account's emails are its test login. Every occurrence
  of a Cognito `sub` is rewritten (partition keys, `clientId`, GSI keys, `markedPaidBy`,
  `waivedBy`, `cancelledById`, link sort keys, `CODE#` `coachId`). More names than the pool holds
  stops the run. **No mapping is written anywhere.**
- **Profile photos** become one placeholder.
- **Transform self-checks, per item, before writing:** every masked field differs from its input;
  emails and phones match the masked patterns; **every string field is on an allowlist of
  non-personal fields or matches a masked pattern (deny by default)**; no production identifier
  survives. **Any failure aborts the whole run.**

### The dev scanner

A Lambda in dev's application stack applies the same deny-by-default rule to the dev table, the
reports bucket and the archive bucket; any object in photo storage other than the placeholder is a
finding. **Its role can't read production.** Runs after every masked build, on demand, and daily.
**Built with the first masked build**, after launch (owner, 2026-11-17, ADR-027): a dev built from
the seed file holds no real data, so until then dev has no scanner.

- **A finding:** page; automatically **disable dev's Cognito app clients**; log item key and field
  name, **never the value**; then triage (real or allowlist gap → scope → origin → who read it →
  purge and rebuild → reportability). Purge is a human action after triage.
- **An allowlist gap** is fixed by a reviewed commit adding the field, never a console edit.
- **The scanner not running** is a dead man's switch alarm, not an exposure.

### What dev is for

The bulk-cancellation consumer against realistic data before releases touching scheduling,
cancellation or payments; the Playwright flows; proving alarms; the firewall rehearsal; the
database-gate tests; reproducing an incident (masked build).

---

## 22. Testing

*Sources: ADR-013, ADR-021 d7, ADR-022 d9, ADR-023 d6–7, d9–10, ADR-024, ADR-025, ADR-026, ADR-033, ADR-035 d7.*

- **No feature ships without automated tests.** Integration tests against DynamoDB Local count.
- **Tooling:** JUnit with DynamoDB Local (`backend/`); **Vitest + React Testing Library**
  (`web/`); infrastructure tests with Jest and CDK `assertions`; **Playwright** for two flows.
- **Build gates:** an ArchUnit rule that **every public class in `core/` has a test class**;
  **mutation testing (PIT) on `core/` only**. **No coverage threshold.**
- **Logic in both Java and TypeScript** (slot expansion, price totals, week and date arithmetic) is
  tested on both sides **from one shared JSON fixture at the repo root**, with **expected outputs
  written by hand**.
- **Playwright, two flows only:** (1) book a lesson end to end; (2) save a schedule change that
  cancels bookings. Flow 2 is also the post-deploy check (§19).
- **Each API's OpenAPI document is generated and checked** (owner, 2026-11-25; ADR-013): springdoc-openapi 3.1.1 as
  a test dependency only (never in a Lambda package; CI checks), one committed file per API in `docs/api/`, keys
  sorted and local-profile routes left out. A test per API generates it and **fails the build if it differs from the
  committed file**; `-Dopenapi.update=true` rewrites it. Public, like the repository. ZAP reads it (§23).
- **Database-gate tests run against real AWS (dev)**, never DynamoDB Local (which ignores IAM),
  from `docs/runbooks/database-gate-tests.md`, **against dev's real table and tenant roles**
  (read from the stack's outputs), with the test records in the seed file and, in dev only, a
  gate-test role the tenant roles trust (owner, 2026-11-17, I11; ADR-021). They prove each tenant role reaches only its own
  partition, transactions spanning two tenants are refused whole, untagged sessions can't be
  made, execution roles hold no DynamoDB actions, pending families read nothing of the coach,
  the read allowlist holds, `ALL_OLD` is refused, the lookups return only their allowed
  attributes, a booking transaction whose invited seat names a skater not `ACTIVE` with the coach
  is refused whole, and a `GetItem` of a `STUDENT#` item projecting only `studentStatus` is allowed
  for an `ACTIVE` session but refused with any other attribute or for a `PENDING` session
  (ADR-033). *ADR-035 d7 (2026-12-14) adds: a booking for a blocked family's skater is refused at the
  database with the request sent straight to the API; a shared booking inviting a blocked skater is refused
  and returns nothing about the item; the share-check answers `bookable: false`; `client-tenant` can't write
  `bookingBlockedAt`; `sched-late-payment` adds a fee once when run twice; and its role can't write any other
  seat attribute.* **Rows for `LESSON#`, `SEAT#`, `SEATEND#` and GSI4 must be written and pass before
  building on them.** Any change to `client-tenant` re-runs the `ALL_OLD` row.
- **Required tests** (not exhaustive): cross-tenant isolation; the database gates; the link
  consumer (each outcome, delivered twice); the read allowlist against the model's attribute
  names; block expansion (daylight saving, uneven blocks, abutting blocks, mid-week overrides);
  the one schedule-change evaluator; recurrence partial success and retry attribution; one
  idempotency test per consumer (run twice, one effect); the masking transform; every SMS
  template's length and encoding; the access-log emitting function (right actor, fields);
  money arithmetic; `requireActive` outcomes, the ownership condition, the `LinkedSkater`
  ArchUnit rule, the security event's content; each session limit and that a refreshed token
  keeps `auth_time`; every `api-coach` route, rinkside included, refuses no token and a `Client`
  token (403), and every `api-client` route refuses a `Coach` token (403); each API refuses a token from the other website's app client (403), even with the right group (ADR-023 d9); `auth-post-confirmation` gives a confirmed account `Coach` only through the coach app client and `Client` only through the family app client, and nothing in the request changes it (ADR-023 d10); *its post-authentication job (not built) does the same only with the note, returns at once without it, and neither trigger's event can take the other's job (2026-11-30)*; a revoked access token gets 401 on every route, and Cognito unavailable gets 503, never a pass (ADR-023, 2026-11-25); the rinkside queue (survives reload, duplicate dropped, failed stays
  visible, future time rejected, both outcomes); no recorded outcome is never a no-show (Payments, the lesson list and the
  unpaid reminder); multi-coach (per-coach `linkStatus`, clash warning, one coach's failure, a
  contact change reaching every coach); shared lessons (a seat never in another family's
  availability, a family can't change another family's accepted seat, a share-code lookup
  returns only the name (to the family), a coach cancel covers every seat and notifies each family once, a
  `PENDING` skater is refused as a sibling or invitee, a booking naming a non-`ACTIVE` invitee is
  refused whole, a skater declined between invitation and answer can't accept, the inviting
  family's cancel after acceptance is an ordinary leave, the share-check answers false for a
  `PENDING` or unknown skater).
- An infrastructure test asserts `api-coach`'s and `api-client`'s execution roles hold no
  `dynamodb:` action, and production's table and buckets are retained and protected.

---

## 23. Continuous integration and deployment

*Sources: ADR-013 d2, ADR-027, ADR-032.*

- **GitHub Actions**, workflows in `.github/workflows/`.
- **Every merge into `main` builds, runs every test that needs no AWS** (Java, web, ArchUnit,
  mutation testing) **and tags a version.**
- **Production deploys only a tagged build** — the exact package from `main`, never a rebuild —
  **after the owner's approval**, then runs the post-deploy check. A failed check means the owner
  rolls back.
- The least-privilege infrastructure check (`cdk-nag`) runs as a build gate.
- *How it's built before production exists (owner, 2026-11-19, I29):* the merge's checks build the Lambda
  archives once; the tag's GitHub Release holds them with their SHA-256 sums. The deploy workflow is started by hand
  with a tag: dev deploys it; the production job refuses to run until production's account exists. Deploy-time
  settings are environment secrets, masked in the public run logs. The website upload comes with Batch 17c.
- **Before any workflow deploys to either account, all of these are in place:**
  1. every action pinned to a **full commit hash** (version in a comment); as few third-party
     actions as possible;
  2. AWS reached **only through OIDC**; no stored keys;
  3. the role trust policy checks `aud = sts.amazonaws.com` and `sub` exactly — for production,
     `repo:<owner>/<repo>:environment:production` (*in GitHub's immutable form, with the owner's and repository's
     ID numbers, 2026-11-20*); no wildcards;
  4. production deploys run in a GitHub environment `production` that **requires approval** and
     allows only `main`;
  5. `main` protected: no direct or force pushes; pull requests with the checks passing; the
     owning GitHub account uses two-factor authentication;
  6. workflow tokens read-only by default; `id-token: write` only on jobs that reach AWS; no
     `pull_request_target`; forks never get AWS credentials;
  7. separate least-privilege deploy roles per account. The production deploy role may read the
     one Secrets Manager secret with the test accounts' passwords. Deploy roles must not read the
     table's data or the access log: GitHub's role can't assume CDK's lookup role, and CDK's
     execution role and GitHub's role carry an explicit deny on reading or exporting table items,
     the access-log group and the data buckets (dev's seed bucket excepted, for the import)
     (owner, 2026-11-17, I13; ADR-032).
- **Building dev by hand** with `build-dev` and the owner's Identity Center sign-in is allowed
  before that setup exists.
- **Security scanning** (owner, 2026-11-25; ADR-032; Batch 30):
  1. **secret scanning with push protection** on the repository;
  2. **Dependabot alerts and security updates** for Maven, both npm projects and the pinned actions; its pull
     requests pass the usual checks and the owner merges them;
  3. **CodeQL (SAST)** in its default setup on every pull request and merge into `main`; `main`'s ruleset blocks a
     merge on a high or critical finding;
  4. **ZAP (DAST) against dev only, never production**: seed data only, never a masked build; signed in as the test
     coach and family and signed out; firewall off, then on once. Before launch and before any release that changes
     sign-in, the database gate, the firewall or a route's access checks. Run from the owner's machine; reports
     never committed or put in a public run log. High and critical findings are fixed before that release.

---

## 24. Not in MVP

**Phase 2**

*Product scope items point to the feature file that holds them (2026-11-08); the rest are
technical.*

- SMS to families: day-of and payment reminders, the cancellation digest, shared-lesson and
  price-change texts, the family's opt-in and its confirmation → `FeatureDecriptions/Client Sign Up`, `FeatureDecriptions/SMS Messages.md`.
- The *"just booked"* email for a booking cancelled by a save made after its preview → `FeatureDecriptions/Schedule Creater.md`.
- The **missed-lesson fee** (`missedLessonFeeMinor`): the MF field in the editor, a definite fee amount at
  booking and in confirmations, and the `NoShowRecorded` fee reminder. ~~Late-cancellation and no-show
  **charges**, chargeable `CANCELLED#` lines with payment fields and GSI3 entries~~ *(Changed 2026-12-16:
  a family's late cancellation is charged at the skater's seat price in MVP since Batch 36, 2026-12-06,
  ADR-015 amended, and a no-show already stays unpaid at the seat price. What the fee adds to those
  is open in `docs/specs/phase-2/missed-lesson-fee.md`.)*
- **An invitation ended by the coach's cancel:** record it (a `SEATEND#` line) and tell the
  invited family. In MVP the invited seat is deleted with no record or email (Ending an
  invitation, 2026-11-08).
- Editing `requiredNoticeHours`, so notice periods differ by coach, with the confirm pop-up's
  *"Coaches can have different cancellation notice periods."* (ADR-025 d, 2026-11-08).
- Personal prices (`priceMinorOverride`) and discounts.
- A manual *send payment reminder* action, with `paymentReminderCount` and `lastPaymentReminderAt`
  and a rate limit → `FeatureDecriptions/Coach Payment Section on Dashboard.md`.
- ~~The coach's view of cancellations after the fact (owner, 2026-11-12; gap G-29), alongside the family's below.~~
  *(MVP since Batch 36, 2026-12-06: the Cancelled tab on the coach's Lessons page; ADR-015 amended.)*
- Families seeing their own ~~unpaid history and~~ cancellation history → ~~`FeatureDecriptions/C_Client Payments.md`,~~
  `FeatureDecriptions/cancelation.md`. *(Unpaid history is MVP since 2026-12-03: the family Payments page,
  Batch 34, `FeatureDecriptions/Family Pay Buttons.md`.)*
- "Also coached by" for coaches (`otherCoaches`, with a one-off backfill) and the disclosure line
  when adding a coach → `FeatureDecriptions/ClientProfileView`.
- Removing a skater (from one coach or all) and what the family sees → `FeatureDecriptions/ClientProfileView`.
- Coach profile photos (upload, bucket, resize, display before sign-in) → `FeatureDecriptions/C_Coach Profile.md`.
- Skate Canada and Hockey Canada numbers → `FeatureDecriptions/Client Sign Up`.
- The rink-number download (owner, 2026-11-09) → `FeatureDecriptions/Coach Dashboard on website.md`, Student List.
- Financial page: rink fees (owner, 2026-11-12; the calculation is undecided, `docs/Q_Rink-Fees.md`),
  past years on screen and a per-lesson export with names → `FeatureDecriptions/Coach Financial Page.md`.
- Rink selection in the schedule builder → `FeatureDecriptions/Schedule Creater.md`.
- A coach booking for a family → `FeatureDecriptions/Bookings:`.
- Recurrence extension.
- Changing a coach's currency → `FeatureDecriptions/C_Coach Profile.md`, `FeatureDecriptions/Lesson Pricing.md`.
- Applying saved, named schedule templates → `FeatureDecriptions/Schedule Creater.md`.
- Coach-selectable themes.
- The **approval email** to a family when a coach approves their skater, sent by
  `consumer-student-link` (ADR-002, 2026-11-06) → `FeatureDecriptions/Client Sign Up`, "Coach approval".
- Distinct cancellation email templates by reason → `FeatureDecriptions/Email templates Needed:`.
- The **end-of-day report** (`sched-daily-report`, ~9 PM): the day's checked-in, no-show and
  not-recorded lessons, emailed to the coach's login email and archived to the reports bucket at
  `coach=*/date=*/`. Writes nothing to the table; a snapshot (ADR-014 d7). Its seventeenth
  function, IAM row, GSI2 use and re-run-for-that-date rule return with it (owner, 2026-11-11)
  → `FeatureDecriptions/Email templates Needed:`, "Daily report".
- A switch to turn off the coach's morning email → `FeatureDecriptions/Email templates Needed:`.
- A scheduled production canary.
- Real delivery confirmation (SES event destinations, bounces and complaints).
- The build deleting the masked file as soon as it has been imported.
- The consent-link roster join for shared lessons: inviting a skater new to the coach,
  `AWAITING_COACH` seats, the warning and its 9pm timing, the banners, the late-confirmation rule,
  `INVITER_LEFT`, the coach's Accept joining seats, and their emails. Answer review gap G16 first,
  for example with rotatable share codes (ADR-033). Product side → `FeatureDecriptions/Schedule lesson split`.
- Deleting a skater's data on request (erasure): choosing between the two drafts in `docs/deletion/`,
  reaching the table, the archive, the monthly backups and every coach the skater had, plus the
  erased-ID list a restore re-applies (owner, 2026-10-20).
- **Closing an account** (owner, 2026-11-30): MVP has no way for a coach or a family to close
  their account. Designed with it: what closing one side does to the other for an account that is
  both a coach and a family (question 8 in `FeatureDecriptions/Coach Who Is Also a Parent.md`).
- In-app payments; waitlists and packages; coach analytics; multi-timezone scheduling (one rule per
  timezone).

**Phase 3**

- Changing a coach's time zone (owner, 2026-11-12; gap G-13): how it treats lesson times already made is decided then.
- A reminder to renew a skating membership or update the number → `FeatureDecriptions/Client Sign Up`.
- Travel time between rinks in the clash check → `FeatureDecriptions/Bookings:`.

**Later, undesigned:** licensed coach sign-up (a licence number issued on purchase) →
`FeatureDecriptions/Coach Sign Up`.

---

## 25. Still undecided

**Blocks building**

- ~~**Infrastructure as Code: CDK or Terraform**, against ADR-001 A4's criteria.~~ **Settled 2026-11-12:**
  CDK (TypeScript), decided by the owner (ADR-001 A4 resolved).
- **The family read allowlist** for `LESSON#` and the family's own `SEAT#`, and the **gate-test
  rows** for `LESSON#`, `SEAT#`, `SEATEND#` and GSI4, and ADR-033's rows (the booking's
  `ConditionCheckItem` refused whole for a non-`ACTIVE` invitee; the `studentStatus`-only
  projection allowed for an `ACTIVE` session, other `STUDENT#` attributes and `PENDING` sessions
  refused), and the share-code read's row (`studentId` and the display name only; any other
  attribute, no projection, or a `Query` refused), and ADR-035 d7's rows (a blocked family's booking refused
  at the database through a direct API call; a shared booking inviting a blocked skater refused, returning
  nothing about the item; the share-check answering `bookable: false`; `client-tenant` unable to write
  `bookingBlockedAt`; the late-payment run adding a fee once when run twice; its role unable to write any
  other seat attribute).
- **Which function sends the coach's SMS opt-in confirmation.**

**Settings and details**

- The rink-fee calculation, for Phase 2 (`docs/Q_Rink-Fees.md`).
- The `/health` rate limit.
- US Figure Skating and Learn to Skate USA number formats; where the USA Hockey check-digit setting
  lives and who changes it.
- Bounds on `requiredNoticeHours` (for Phase 2 editing).
- Whether the 7-day answer-by should be checked with Kim → `FeatureDecriptions/Schedule lesson split`.
- **Whether a coach booking for a family (Phase 2) is held to the 3-month window** (ADR-031 Open).
- Whether suppression of the coach's number should also switch off `smsCancellationAlerts`.
- Whether other actions need a recent sign-in (day or week cancellation, approve and decline,
  changing contact or payment details).

**Operations**

- The restore runbook (decided in outline, not written).
- ~~Correlation IDs from API Gateway through the bus.~~ *Decided 2026-11-30 (§19, ADR-010 d8).*
- What CloudTrail records for reads of a CloudWatch Logs group.
- Operator alert SMS on its own SNS topic and configuration set; whether it needs 10DLC
  registration.
- The production canary's test mailbox (dev's is settled: the owner's test mailbox, ADR-027, 2026-11-17).
- How long dev may hold masked data; a teardown leftover check; whether an import produces stream
  records.
- Dependabot for pinned actions; GitHub run-log retention.

**Legal review**

- Every retention window marked for it (§20), the archive window, the access-log and firewall-log
  windows, registration-number retention, and minors' data handling in general.

**Product**

- Photo moderation (ADR-016 Open). Licensing and the new coach's first sign-in experience →
  `FeatureDecriptions/Coach Sign Up` ("Notes", "Open questions").
- What the Phase 2 fee is charged against when it differs from the lesson price →
  `FeatureDecriptions/cancelation.md`.

---

## 26. Source map

Which ADRs feed which sections. Read an ADR for the reasoning and the alternatives turned down.

| ADR | Title | Feeds |
|---|---|---|
| [001](ADR-001-backend-stack.md) | Backend stack and project layout | §1, §2, §3 |
| [002](ADR-002-client-registration.md) | Client registration and the client↔student link | §4, §5 |
| [003](ADR-003-lesson-pricing-and-payment.md) | Lesson pricing and payment tracking | §3, §12 |
| [004](ADR-004-schedule-patterns.md) | Schedule patterns | §6 |
| [005](ADR-005-booking-horizon-and-recurring-lessons.md) | Booking horizon | *Nothing — fully superseded* |
| [006](ADR-006-open-booking-recurring-lessons-and-cancellation.md) | Overrides, recurring lessons, cancellation records | §6, §7, §9 |
| [007](ADR-007-sms-message-constraints.md) | SMS message constraints | §13 |
| [008](ADR-008-schedule-editor.md) | The schedule editor | §6, §9 |
| [009](ADR-009-cancellation.md) | Cancellation | §10 |
| [010](ADR-010-availability-and-reliability.md) | Availability, reliability and alerting | §9, §14, §19 |
| [011](ADR-011-staging-environment.md) | Production data masking | §21 (masking rules) |
| [012](ADR-012-pii-access-logging.md) | Personal-data access logging | §18 |
| [013](ADR-013-testing-requirement.md) | Testing requirement | §22 |
| [014](ADR-014-check-in-app-and-offline-capture.md) | Check-in and offline capture | §11 |
| [015](ADR-015-late-cancellation-and-no-show-charges.md) | Late-cancellation and no-show charges | §10, §12 |
| [016](ADR-016-coach-signup.md) | Coach sign-up | §4, §13 |
| [017](ADR-017-data-retention-ttl-and-archive.md) | Retention, TTL and archive | §20 |
| [018](ADR-018-unpaid-lesson-reminder-to-coach.md) | Unpaid-lesson reminder | §12 |
| [019](ADR-019-waf-in-mvp.md) | Web Application Firewall | §1, §8, §17 |
| [020](ADR-020-repricing-booked-lessons.md) | Re-pricing booked lessons | §9 |
| [021](ADR-021-tenant-isolation-at-the-database.md) | Tenant isolation at the database | §16, §22 |
| [022](ADR-022-client-isolation-at-the-database.md) | Client isolation at the database | §5, §8, §16, §22 |
| [023](ADR-023-rinkside-check-in-joins-the-coach-website.md) | Rinkside joins the coach website | §1, §11, §13, §15, §22 |
| [024](ADR-024-client-write-link-check.md) | The client write link check | §16 |
| [025](ADR-025-many-coaches-per-skater.md) | Many coaches per skater | §5, §7 |
| [026](ADR-026-shared-lessons-by-invitation.md) | Shared lessons by invitation | §5, §8, §16 |
| [027](ADR-027-on-demand-dev-environment.md) | On-demand dev environment | §19, §21 |
| [028](ADR-028-dev-table-built-from-one-import.md) | Dev table built from one import | §21 |
| [029](ADR-029-skater-registration-number.md) | Skater registration number | §5, §18 |
| [030](ADR-030-financial-page-gross-and-rink-fees.md) | Financial page | §12 |
| [031](ADR-031-lessons-and-seats.md) | Lessons and seats | §3, §7, §8, §9 |
| [032](ADR-032-ci-on-github-actions.md) | CI on GitHub Actions | §23 |
| [033](ADR-033-invite-only-accepted-skaters.md) | Only a coach's accepted skaters can share a lesson | §2, §3, §5, §7, §8, §13, §16, §17, §18, §22, §24 |
| 034 | *Unused* (a draft, "Business emails are unique", never adopted; see ADR-016's amendment of 2026-11-30) | *Nothing* |
| [035](ADR-035-late-payment-fee-and-booking-block.md) | The late-payment fee is stored on the seat, and the booking block is enforced in the booking transaction | §2, §3, §4, §7, §8, §10, §12, §13, §14, §16, §19, §22, §25 |
