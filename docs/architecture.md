# BladeBook — Architecture

> A scheduling, student-management, and payment-reminder platform for hockey / figure-skating coaches.

**Status:** Design and implementation under way (the `backend/` and `web/` code exist and deploy)
**Last updated:** 2026-12-23

> This document describes the design as it currently stands. Architecture decisions live in
> [ADR-MASTER.md](adr/ADR-MASTER.md), business-logic decisions in the feature files in
> `FeatureDecriptions/`; where this document disagrees with either, **they are authoritative** (§11).

---

## 0. Terminology

A **student** may be a child *or* an adult, so "parent" is not a universal role. The model uses **client** instead:

| Term | Meaning |
|---|---|
| **Student** | The person taking the lesson — any age. |
| **Client** | The person who books, is billed, and receives notifications for a student. For an adult student that's the student themselves; for a minor it's their guardian. |
| **`clientRelationship`** | `SELF` \| `GUARDIAN` — records which of the above applies. A parent is recorded as a guardian. |
| **`isMinor`** | Drives the child-data obligations in §7. Only students flagged as minors pull in consent/Children's Online Privacy Protection Act (COPPA) handling. |

"Guardian" means whoever books for a minor, parent or otherwise. The product doesn't distinguish the two.

Booking is stored as **lesson times** and **seats**:

| Term | Meaning |
|---|---|
| **Lesson time** | One bookable time in a coach's schedule, stored as its own record (`LESSON#<date>#<startTime>`). It belongs to the coach and is `OPEN`, `BOOKED` or `HELD`. It carries the lesson's total price (`priceMinor`, stored nowhere else), `shareCount` (how many ways that price is split), the notice period, `maxSkaters`, how many seats are taken and, while one waits, a **pending leave**. A **held** lesson time is one the coach kept after cancelling; it has no seats. |
| **Seat** | One skater's place in a lesson time (`SEAT#<date>#<startTime>#<studentId>`). A private lesson is a lesson time with one seat; a shared lesson has two. Each seat carries that skater's payment, attendance and reminder flags. Its share of the price is always worked out from the lesson time (`priceMinor ÷ shareCount`); no amount is ever copied onto the seat, except the late-payment fee, which is stored when added. |
| **Share** | One skater's part of a lesson's price: `priceMinor ÷ shareCount`, with odd cents one each to the earliest skaters in the lesson time's `joinOrder`. Always worked out, never stored. |
| **Pending leave** | What the lesson time records when one skater leaves a shared lesson in time, as a `pendingLeave` map: `leaveId`, `leftStudentId`, `leftAt`, `stayingStudentId` and `answerBy`. The staying family's seat isn't touched by the leave; `consumer-invite` copies the `answerBy` onto it as `choiceAnswerBy` for reading, and their screens ask *Keep or cancel?*. |
| **Freed place** | A shared lesson made private at the full price at once, because the other skater left in time (I36). Its family can invite one new skater to that one lesson. |
| **Remaining dates** | On the staying family's card, the dates a leave freed that are still waiting for their answer: left in time, not answered, not started, answer-by time not passed, not cancelled by the coach. |
| **Deadline** | A time at which the hourly sweep must act: `EXPIRE` (an invitation not accepted by the lesson's start) on the **invited seat**; no answer to a pending leave keeps the lesson, so there is no answer deadline (I36). Stored as `dueAt` + `dueKind`. |

---

## 1. Goals & Priorities

| Priority | What it means for the design |
|---|---|
| **Security-first** | Least-privilege Identity and Access Management (IAM) per function, Cognito auth, encryption everywhere, personally identifiable information (PII) minimization — and because **some students are minors**, explicit attention to guardian-consent / child-data handling wherever that applies (see §7). |
| **Event-driven** | Domain events (`LessonBooked`, `CheckInRecorded`, …) flow through EventBridge; reminders and reports are event/schedule consumers, not inline code. |
| **Low cost at low scale** | Fully serverless, pay-per-use, no always-on infrastructure. Target **~$25–37/month idle in production**, plus the dev environment for the hours it is up (on-demand dev environment, costed in §12). |
| **AWS-native** | Deployable to Amazon Web Services (AWS) from day one via infrastructure-as-code. |

---

## 2. Tech Stack

| Layer | Choice | Rationale |
|---|---|---|
| **Compute** | Java on AWS **Lambda** (seventeen functions in the minimum viable product (MVP), listed in §3; the end-of-day report is Phase 2) | Language you know; pay-per-use ≈ $0 at low traffic. |
| **Java runtime** | **Spring Boot 4** on **Java 17**, the **`java17.al2023` managed runtime** (Amazon Linux 2023), **arm64** | Java 17 over Java 25: the same 2029-06-30 deprecation date. Chosen on ecosystem depth, published support policy, and AWS-managed Java Virtual Machine (JVM) patching — *not* on latency. **SnapStart is not used**: cold start is not a design constraint. The async consumers use plain `RequestHandler` classes with no framework. |
| **API** (application programming interface) | API Gateway (**REST API**: representational state transfer (REST)) | Chosen over the cheaper Hypertext Transfer Protocol (HTTP) API (~$3.50/M requests vs ~$1/M — cents at this volume) because only a REST API can take a Web Application Firewall (WAF). Cognito authorizer on every protected route. |
| **Data** | **DynamoDB** (single-table, on-demand) | No virtual private cloud (VPC) required → avoids ~$32/mo network address translation (NAT) gateway. ~$0–2/mo at our scale. |
| **Auth** | **Cognito** User Pool | Managed auth; free up to tens of thousands of users. Groups for `Coach` / `Client` (an adult student or a minor's guardian). |
| **Events** | **EventBridge** (custom bus + Scheduler) | Central event backbone + cron for scheduled jobs. |
| **Email** | **Simple Email Service (SES)** | ~$0.10 per 1,000 emails. |
| **Short Message Service (SMS)** | **Simple Notification Service (SNS)** (MVP: the coach's late-cancellation text only; client texts are **Phase 2**, **opt-in per phone number**) | ~$0.01–0.02/text; requires toll-free or 10-digit long code (10DLC) registration. Opt-in keeps cost + compliance contained. |
| **Frontend** | **React + TypeScript** on **Simple Storage Service (S3) + CloudFront** | ~$1/mo hosting; clean split from backend. Two sites: the **coach website**, which includes the rinkside check-in page at `/rinkside/` on the coach host, and the **family website**. Visual theme is **Harbor** (`design/harbor/`). Coach-selectable alternates are Phase 2. |
| **Edge security** | **WAF** on the API and Cognito | **In MVP**: one web access control list (ACL) attached to the REST API's stage and the Cognito user pool, so sign-up, sign-in and every API call pass through it. CloudFront serves the sites and the API under `/api/*`; the API accepts only requests carrying CloudFront's secret origin header. ~$15/mo per environment (10 rules: 1 origin-header, 3 AWS managed rule groups, 6 rate-based), plus requests. |
| **IaC** (infrastructure as code) | **AWS Cloud Development Kit (CDK)**, in TypeScript | Maven is wired into `cdk.json`'s app command so `cdk deploy` cannot ship a stale Java archive (JAR), and `cdk-nag` runs in continuous integration (CI) as the §7 checklist, enforcing §7's least-privilege rules. |

---

## 3. System Architecture

```mermaid
flowchart TB
    subgraph Users
        Coach["👤 Coach<br/>(web app)"]
        Client["👤 Client<br/>(adult student, or guardian)<br/>(web app)"]
        CheckIn["📲 Rinkside check-in<br/>(page in the coach website)"]
    end

    subgraph Edge["Edge / CDN"]
        CF["CloudFront<br/>sites and /api/* on one host<br/>US visitors only (CloudFront Function)"]
        S3["S3 (React static site)"]
    end

    subgraph Auth
        Cognito["Cognito User Pool<br/>groups: Coach / Client<br/>two app clients: coach website, family website"]
        L_Group["λ auth-post-confirmation<br/>adds Coach or Client when the email is confirmed<br/>also the post-authentication trigger:<br/>on a sign-in that asks for it, adds that website's group<br/>(a coach adds the family side, a family the coach side)"]
    end

    subgraph API["API Layer"]
        WAF["🛡️ WAF web ACL<br/>one ACL, 10 rules"]
        APIGW["API Gateway (REST API)<br/>Cognito authorizer on every route but /health"]
        L_Api["λ api-coach / λ api-client<br/>(students, schedules, bookings, check-in)<br/>each refuses the wrong app client or group (403)"]
    end

    subgraph Events["Event Backbone"]
        Stream["DynamoDB Streams"]
        Pipe["EventBridge Pipe"]
        Bus["EventBridge custom bus"]
        Sched["EventBridge Scheduler<br/>(day-of reminder, weekly unpaid,<br/>nightly drift check, nightly lesson roller<br/>and its January year close,<br/>hourly deadline sweep,<br/>2am late-payment run)"]
        DLQ["☠️ Dead-letter queues<br/>one per consumer, and one for the Pipe,<br/>except the TTL archiver, the lesson-time roller, the deadline sweep<br/>and the late-payment run"]
        Alerts["🔔 Operator alert topic<br/>(SNS + CloudWatch metrics)"]
    end

    UpCheck["⏱️ Up-check<br/>(health checks, about once a minute)"]

    Consumers["λ 14 event and scheduled consumers<br/>(each one drawn in §3.1 Event consumers)"]

    subgraph Data
        DDB[("DynamoDB<br/>single table")]
        SupportT[("DynamoDB<br/>support table")]
        Reports["🪣 S3 reports bucket<br/>(private, SSE-KMS)<br/>cancellation archive; daily reports from Phase 2"]
        Archive["🧊 S3 archive bucket<br/>(expired items → Deep Archive)"]
    end

    DataLoadRef["Data-loading stack<br/>(masked dev builds, on request — §7 Lower environments)"]

    subgraph Notify["Delivery"]
        SES["SES (email)"]
        SNS["SNS (coach SMS, opt-in)<br/>not built yet"]
    end

    Coach --> CF
    Client --> CF
    CheckIn --> CF
    CF --> S3
    Coach & Client & CheckIn -->|sign-up, sign-in| WAF
    CF -->|/api/* with the origin header| WAF
    WAF --> Cognito
    WAF -->|origin header checked| APIGW
    APIGW --> Cognito
    Cognito -->|email confirmed, or a sign-in<br/>asking for the other side| L_Group
    APIGW --> L_Api
    L_Api <--> DDB
    L_Api -->|support tickets,<br/>support-ticket-writer role| SupportT
    L_Api -->|business-email confirmation,<br/>support-ticket email| SES

    DDB --> Stream --> Pipe --> Bus
    Bus --> Consumers
    Sched --> Consumers
    Stream -->|TTL removals only| Consumers
    Consumers <--> DDB
    Consumers --> SES & SNS
    Consumers --> Reports
    Consumers --> Archive
    Consumers --> Alerts
    Consumers -.->|on repeated failure| DLQ
    Pipe -.->|failed records, I28| DLQ

    DDB -.->|export, on request| DataLoadRef

    UpCheck -.->|home page| CF
    UpCheck -.->|/health, rate-limited| WAF
    UpCheck -.->|no answer: alarm| Alerts
    APIGW -.->|server errors 5xx: alarm| Alerts
    L_Group -.->|error: alarm, I27| Alerts
```

**Key idea:** the API Lambdas only read and write DynamoDB, apart from two kinds of email: `api-coach`
sends the business-email confirmation, and both APIs email BladeBook Support tickets (the `support-ticket`
template). All other notification, cancellation
and reporting logic lives in **independent event/schedule consumers** — so we can add,
change, or split them (e.g. the rinkside check-in page) without touching the core API.
Domain events are derived from committed writes via change-data-capture (§6), never
published alongside them.

### 3.1 Event consumers

The fourteen consumers in the box above, one by one: what starts each one, and what each one reads or writes. Events reach them through the EventBridge bus, schedules through EventBridge Scheduler, and expired items through DynamoDB Streams (§6 has the step-by-step flows).

They are `consumer-booking-confirmation`, `consumer-payment-reminder`, `consumer-schedule-change`, `consumer-change-notifier`, `consumer-student-link`, `consumer-family-sync`, `consumer-invite` and `consumer-ttl-archiver` on events or the stream; and `sched-day-reminder`, `sched-unpaid-reminder`, `sched-drift-check`, `sched-lesson-roller` (also `sched-year-close`, its January rule), `sched-deadline-sweep` and `sched-late-payment` (not built yet) on schedules. With `api-coach`, `api-client` and `auth-post-confirmation` that makes seventeen functions (ADR-MASTER §2).

**Shared lessons and the scheduled jobs:**

- **`consumer-invite` keeps read-only copies.** Each seat carries the other skater's name and status (`partnerName` + `partnerStatus`), and **`consumer-invite` writes them**, reacting to seat changes about a second later — never either family's request. It keeps two more read-only copies the same way: `invitedClientId` + the keys of GSI1, a global secondary index (GSI), on an invited seat, so the invitation shows on the invited family's Home and My bookings before they accept, and `choiceAnswerBy` on the staying seat while a pending leave waits. The lesson time's pending leave stays the authority. **It only ever copies:** its role allows reads, and `UpdateItem` limited by the `dynamodb:Attributes` condition to the key fields plus `partnerName`, `partnerStatus`, `invitedClientId`, `GSI1PK`, `GSI1SK`, `choiceAnswerBy`, `freedPlace`, the email guards (`inviteEmailSent`, `joinedEmailSent`, `joinedHostEmailSent`, `emailSent`) and `requestId` — no `PutItem` or `DeleteItem`. The coach's Accept changes only the `STUDENT#` item.
- **`consumer-invite` also sends the shared-lesson emails**. It reacts to seat changes and to lesson-time `pendingLeave` changes, through the change stream, and sends the shared-lesson emails that aren't deadlines: the invitation to the invited family, and every outcome email — joined, declined, withdrawn and expired. It never ends a seat: the inviting family's cancel ends an invited seat still `INVITED` as `WITHDRAWN` in the same transaction; once accepted, the seat is `BOOKED` and the cancel is an ordinary leave. Cancellation emails, including *cancel all*, and "now private: keep or cancel" (`share-other-cant-make-it`) come from the change notifier (G-38). There is no no-answer email (I36).
- **`sched-deadline-sweep`** runs **every hour** and acts on invitation deadlines (§6.10).
- **`sched-lesson-roller`** runs **nightly** and keeps lesson times stored about 15 months ahead.
- **`consumer-family-sync`** also updates, on a skater's name change, `studentName` on their upcoming seats, found per coach by querying that coach's upcoming `SEAT#` items and keeping the skater's (no index across families); `consumer-invite` then refreshes `partnerName` on the seats sharing a lesson with them.
- **`consumer-ttl-archiver`, `sched-lesson-roller` (with its year close), `sched-deadline-sweep` and `sched-late-payment` have no dead-letter queues.** Each is safe to run twice. The roller's, sweep's and late-payment run's completion metrics drive missed-run alarms; the year close's shows on the dashboard only; the archiver relies on the stream-age alarm.

```mermaid
flowchart LR
    Bus["EventBridge custom bus<br/>(domain events)"]
    Sched["EventBridge Scheduler"]
    Stream["DynamoDB Streams"]

    subgraph OnEvent["Run on an event"]
        L_Confirm["λ Booking confirmation<br/>table read/write · email"]
        L_Pay["λ Payment reminder<br/>table read/write · email"]
        L_Cancel["λ Schedule change (add, remove, cancel, re-price lesson times)<br/>table read/write"]
        L_Notify["λ Change notifier<br/>table read/write · email · coach SMS (not built yet)"]
        L_Link["λ Student link sync<br/>table read/write · decline email<br/>mirrors bookingBlockedAt (not built yet)"]
        L_Family["λ Family sync<br/>table read/write · seat names"]
        L_Invite["λ Invite (shared lessons)<br/>on seat and pending-leave changes,<br/>and booking, joined and ended markers · copies only, no Put or Delete · email"]
    end

    subgraph OnSchedule["Run on a schedule"]
        L_Remind["λ Day-of reminder<br/>table read/write · email to families,<br/>and the coach's morning email"]
        L_Unpaid["λ Unpaid-lesson reminder (weekly, to the coach)<br/>table read/write · email"]
        L_Drift["λ Nightly drift check<br/>reads table · hands a stuck batch to Schedule change<br/>(metrics as log lines, alarms page)"]
        L_Roller["λ Lesson-time roller (nightly)<br/>and its year close (January 1–7)<br/>table read/write · completion metric"]
        L_Sweep["λ Deadline sweep (hourly)<br/>table read/write · DeadlineSweepCompleted<br/>(its expired email goes through consumer-invite)"]
        L_Late["λ Late-payment run (daily 2am) - not built yet<br/>table read/write · adds the fee, starts and lifts blocks<br/>· the booking-paused email to coaches"]
    end

    subgraph OnStream["Run on an expired item"]
        L_Archive["λ TTL archiver<br/>S3 archive bucket"]
    end

    DLQ["☠️ Dead-letter queues<br/>one per consumer, except the TTL archiver,<br/>the lesson-time roller, the deadline sweep and the late-payment run<br/>(a run that keeps failing lands here)"]

    Bus --> L_Confirm & L_Pay & L_Cancel & L_Notify & L_Link & L_Family & L_Invite
    Sched --> L_Remind & L_Unpaid & L_Drift
    Sched -->|nightly, and January 1–7| L_Roller
    L_Drift -.->|finish a stuck batch| L_Cancel
    Sched -->|every hour| L_Sweep
    Sched -->|daily 2am| L_Late
    Stream -->|TTL removals only| L_Archive
    OnEvent -.-> DLQ
    L_Remind & L_Unpaid & L_Drift -.-> DLQ
```

---

## 4. Domain Model

**The whole model at a glance.** Boxes and relationships only; each group's fields are in the
smaller diagrams below.

*Every item also carries `requestId`, the correlation identifier (ID) of the request, job or command that wrote it;
it isn't repeated in the boxes below.*

```mermaid
erDiagram
    COACH ||--|| SCHEDULE_DEFAULT : "publishes"
    COACH ||--o{ SCHEDULE_TEMP : "may declare"
    SCHEDULE_TEMP ||--o{ DATE_OVERRIDE : "expands into"
    COACH ||--o{ DATE_OVERRIDE : "may override dates with"
    COACH ||--o{ STUDENT : manages
    CLIENT ||--o{ SKATER : "registers"
    SKATER ||--o{ STUDENT : "one per coach"
    SKATER ||--|| SKATER_CODE : "shared by"
    CLIENT ||--o{ CLIENT_STUDENT_LINK : "sees each coach through"
    CLIENT_STUDENT_LINK }o--|| STUDENT : "mirrors"
    COACH ||--|| COACH_CODE : "is found by"
    CLIENT ||--o{ RECURRENCE : "holds in its partition"
    COACH ||--o{ CHANGE_BATCH : "records"
    CLIENT ||--o{ STUDENT : "books and is billed for"
    COACH ||--o{ LESSON_TIME : "stores, made from the schedule"
    LESSON_TIME ||--o{ SEAT : "has one per skater; none when HELD"
    STUDENT ||--o{ SEAT : "holds"
    CLIENT ||--o{ SEAT : "books, is invited to (GSI1), or invites and owns until accepted"
    STUDENT ||--o{ RECURRENCE : "may hold"
    RECURRENCE ||--o{ SEAT : "describes (via recurrenceId)"
    SEAT ||--o| CANCELLED_LESSON : "moves to when cancelled"
    SEAT ||--o| SEAT_END : "moves to when declined, withdrawn or expired"
    CHANGE_BATCH ||--o{ CANCELLED_LESSON : contains
    CHANGE_BATCH ||--o{ REPRICED_LESSON : contains
    CHANGE_BATCH }o--o{ LESSON_TIME : "cancels, re-prices"
    COACH ||--o| SCHEDULE_LEASE : "held while a schedule change runs"
    COACH ||--o{ CLOSED_YEAR : "saves each January"
    SEAT ||--o{ PAY_CORRECTION : "records an undone payment of"
    CLIENT ||--o{ BOOKING_MARKER : "one per booking request"
    CLIENT ||--o{ JOINED_MARKER : "one per accepted invitation"
    CLIENT ||--o{ ENDED_MARKER : "one per decline or withdrawal"
```

**Coach and schedule**

```mermaid
erDiagram
    COACH ||--|| SCHEDULE_DEFAULT : "publishes"
    COACH ||--o{ SCHEDULE_TEMP : "may declare"
    SCHEDULE_TEMP ||--o{ DATE_OVERRIDE : "expands into"
    COACH ||--o{ DATE_OVERRIDE : "may override dates with"
    COACH ||--|| COACH_CODE : "is found by"
    COACH ||--o| SCHEDULE_LEASE : "held while a schedule change runs (§9)"

    COACH {
        string coachId "Cognito sub"
        string firstName
        string lastName
        string loginEmail "Cognito username"
        string businessEmail "Reply-To; defaults to loginEmail; a different address only once confirmed"
        map    pendingBusinessEmails "address to tokenHash (SHA-256) and expiresAt (3 days)"
        list   confirmedBusinessEmails "the other confirmed addresses"
        int    businessEmailsVersion "every change to the address list is conditioned on it"
        string phone
        bool   displayPhoneToClients
        bool   displayEmailToClients "off by default"
        bool   smsCancellationAlerts "coach opts in"
        string coachTimezone "IANA, required"
        string currency "USD|CAD, default USD, set at signup"
        int    requiredNoticeHours "notice threshold for the missed-lesson fee, default and minimum 24; raisable Phase 2"
        bool   latePaymentFeeOn
        int    latePaymentFeeMinor "not stored while off"
        int    latePaymentFeeDays "days after the lesson end; not stored while off"
        bool   bookingBlockOn
        int    bookingBlockDays "equals latePaymentFeeDays when both are on"
        datetime bookingBlockAcknowledgedAt "server time the coach ticked the shared-lesson cost; removed when blocking is off; not built yet"
        string coachCode "system-generated"
        string profilePhotoKey "optional, S3, Phase 2"
        string paymentInstructions "always in the reminder email"
        bool   acceptsCashapp
        bool   acceptsVenmo
        bool   acceptsPaypal
        string cashappHandle "optional"
        string venmoHandle "optional"
        string paypalHandle "optional"
        bool   acceptsCash "default false; adds Cash to how-paid"
        string themeId "Phase 2; Harbor for MVP"
        date   morningEmailSentOn "morning email idempotency guard"
    }
    SCHEDULE_DEFAULT {
        string scheduleName "optional label"
        map days "weekday -> ordered blocks"
        int    scheduleVersion "goes up on every save, default or temporary"
    }
    SCHEDULE_TEMP {
        string tempId
        string scheduleName "optional label"
        date   startDate
        date   endDate
        number expiresAt "TTL"
    }
    DATE_OVERRIDE {
        date   overrideDate
        string tempId "which temp expanded into this date"
        list   blocks "empty = no lessons that day"
        number expiresAt "TTL"
    }
    SCHEDULE_LEASE {
        string holder "the run that holds it"
        datetime leasedAt
        bool   rerun "another save arrived; run again when done"
    }
    COACH_CODE {
        string coachCode "the code a family types, item key"
        string coachId
        string coachFirstName
        string coachLastName
        string profilePhotoKey
    }
```

**Families and skaters**

```mermaid
erDiagram
    CLIENT ||--o{ SKATER : "registers"
    SKATER ||--o{ STUDENT : "one per coach"
    SKATER ||--|| SKATER_CODE : "shared by"
    CLIENT ||--o{ CLIENT_STUDENT_LINK : "sees each coach through"
    CLIENT_STUDENT_LINK }o--|| STUDENT : "mirrors"
    CLIENT ||--o{ STUDENT : "books and is billed for"

    CLIENT {
        string clientId "Cognito sub"
        string clientName
        string clientEmail
        string clientPhone
        enum   clientRelationship "SELF|GUARDIAN"
        bool   smsOptIn "Phase 2"
    }
    SKATER {
        string studentId "one ID across every coach"
        string studentName
        bool   isMinor
        enum   clientRelationship "SELF|GUARDIAN"
        enum   skatingOrg "USFS|USA_HOCKEY|LEARN_TO_SKATE_USA"
        string registrationNumber "cleaned-up form"
        string shareCode "never changes"
    }
    SKATER_CODE {
        string code
        string studentId
        string displayName "first name, last initial"
    }
    STUDENT {
        string studentId
        string studentName
        bool   isMinor
        string clientId
        enum   clientRelationship "SELF|GUARDIAN"
        string clientName "denormalized from CLIENT"
        string clientEmail "denormalized from CLIENT"
        string clientPhone "denormalized from CLIENT"
        bool   smsOptIn "denormalized from CLIENT; Phase 2"
        enum   studentStatus "PENDING|ACTIVE"
        enum   skatingOrg "copied from SKATER"
        string registrationNumber "copied from SKATER"
        datetime bookingBlockedAt "family blocked for an overdue balance"
        enum   bookingBlockAnswer "KEEP|CANCEL, the coach's answer; kept when lifted"
        datetime bookingBlockEmailedAt "coach emailed about this block"
        string bookingBlockLiftedBy "sort key of the line whose marking lifted it"
        int    priceMinorOverride "optional; Phase 2"
        list   otherCoaches "Phase 2"
    }
    CLIENT_STUDENT_LINK {
        string studentName "mirrored from STUDENT"
        enum   studentStatus "mirrored from STUDENT"
        datetime bookingBlockedAt "mirrored from STUDENT"
        int    priceMinorOverride "mirrored from STUDENT; Phase 2"
        string coachFirstName "copied from COACH_CODE at registration"
        string coachLastName "copied from COACH_CODE at registration"
        datetime signedUpAt "the family sign-up the decline answers"
        datetime declineEmailAt "the decline email claim, before the link is deleted"
    }
```

**Lesson times and seats**

```mermaid
erDiagram
    LESSON_TIME ||--o{ SEAT : "has one per skater; none when HELD"
    RECURRENCE ||--o{ SEAT : "describes (via recurrenceId)"
    SEAT ||--o| SEAT_END : "moves to when declined, withdrawn or expired"

    LESSON_TIME {
        date   lessonDate
        time   startTime
        enum   lessonStatus "OPEN|BOOKED|HELD"
        datetime startsAtUtc
        string coachTz
        int    durationMinutes
        int    priceMinor "the whole lesson's price, stored only here"
        string currency
        int    missedLessonFeeMinor "0 = no charge"
        int    requiredNoticeHours
        int    maxSkaters "from the block; never lowered once BOOKED"
        int    seatsTaken
        int    shareCount "how many ways priceMinor is split"
        list   joinOrder "skater IDs sharing the price, earliest first; joiner appended; odd cents"
        int    blockSeq
        string iceType
        int    scheduleVersion "the schedule save that made it"
        map    pendingLeave "leaveId, leftStudentId, leftAt, stayingStudentId, answerBy"
        datetime dueAt "older records only"
        enum   dueKind "ANSWER; older records only, never written"
        number expiresAt "TTL"
    }
    SEAT {
        string studentId
        string clientId "GSI1 key; none on an invited seat until accepted"
        string studentName "display form, Mia R."
        enum   seatStatus "INVITED|BOOKED|CHECKED_IN|NO_SHOW"
        datetime startsAtUtc "copied from the lesson time"
        string coachTz "copied from the lesson time"
        int    durationMinutes "copied from the lesson time"
        string idempotencyKey "the request that created it"
        datetime joinedAt
        string recurrenceId "optional"
        int    bookedIntervalWeeks "interval when booked; never updated"
        string inviteId "shared lessons"
        string invitedByClientId "shared lessons; owns the seat until accepted"
        string invitedClientId "read-only copy by consumer-invite; GSI1 key before accepting"
        string partnerName "the other skater's display name; written by consumer-invite"
        enum   partnerStatus "the other skater's seatStatus, or LEFT; written by consumer-invite"
        datetime choiceAnswerBy "copy of the pending leave's answerBy; written by consumer-invite"
        bool   freedPlace "the staying seat may invite a skater; written by consumer-invite"
        bool   inviteEmailSent "invitation email guard"
        bool   joinedEmailSent "joined email guard"
        bool   joinedHostEmailSent "joined email guard for the inviting family"
        datetime dueAt "next deadline; GSI4 while set"
        enum   dueKind "EXPIRE"
        bool   confirmationSent "booking-confirmation idempotency guard"
        date   remindedOn "day-of reminder idempotency guard"
        date   settleReminderSentOn "Monday last listed as unpaid; re-run guard"
        datetime outcomeAt
        datetime recordedAt
        enum   paymentStatus "UNPAID|PAID|WAIVED"
        datetime paidAt
        string markedPaidBy
        enum   paidVia "CASH|CASHAPP|VENMO|PAYPAL|OTHER"
        string paidViaOther "with OTHER only, max 40"
        datetime waivedAt
        string waivedBy
        int    latePaymentFeeMinor "added once by sched-late-payment"
        datetime latePaymentFeeAddedAt
        datetime latePaymentFeeWaivedAt
        string latePaymentFeeWaivedBy
        bool   paymentReminderSent "automatic-send idempotency guard"
        int    paymentReminderCount "Phase 2; includes manual re-sends"
        datetime lastPaymentReminderAt "Phase 2"
        number expiresAt "TTL"
    }
    SEAT_END {
        enum   seatOutcome "DECLINED|WITHDRAWN|EXPIRED"
        datetime endedAt
        string endedBy "the family or SWEEP; the coach from Phase 2"
        string studentId
        string studentName
        string clientId
        string inviteId
        bool   emailSent "outcome email guard"
        number expiresAt "TTL, same window as cancellation lines"
    }
    RECURRENCE {
        string recurrenceId
        string studentId
        string clientId
        string weekday
        time   startTime
        int    intervalWeeks "1-4; may only increase"
        date   endDate "may only move earlier"
        date   startedOn
        enum   recurrenceStatus "ACTIVE|ENDED; never deleted"
        string changingId "a series change in progress"
        datetime changingSince "when that change started"
        number expiresAt "TTL"
    }
```

**Booking, joined and ended markers** (ADR-MASTER §4): written by `api-client` after
a request's seats, in the coach's partition; `LessonBooked` and `SharedLessonChanged` match on them, so each
request, answer or withdrawal sends one email.

```mermaid
erDiagram
    CLIENT ||--o{ BOOKING_MARKER : "one per booking request"
    CLIENT ||--o{ JOINED_MARKER : "one per accepted invitation"
    CLIENT ||--o{ ENDED_MARKER : "one per decline or withdrawal"
    BOOKING_MARKER }o--o{ SEAT : "lists (seatKeys)"
    JOINED_MARKER }o--o{ SEAT : "lists the dates joined (seatKeys)"

    BOOKING_MARKER {
        string clientId "key: BOOKED#clientId#idempotencyKey"
        list   seatKeys "the seats the request booked"
        datetime bookedAt
        number expiresAt "TTL, 30 days"
    }
    JOINED_MARKER {
        string clientId "key: JOINED#clientId#inviteId"
        list   seatKeys "the dates the answer joined"
        datetime bookedAt
        number expiresAt "TTL, 30 days"
    }
    ENDED_MARKER {
        string clientId "key: ENDED#clientId#inviteId#DECLINED or WITHDRAWN"
        datetime bookedAt
        number expiresAt "TTL, 30 days"
    }
```

**Schedule changes and cancellations**

```mermaid
erDiagram
    CHANGE_BATCH ||--o{ CANCELLED_LESSON : contains
    CHANGE_BATCH ||--o{ REPRICED_LESSON : contains

    CHANGE_BATCH {
        string batchId
        enum   cancelledBy "CLIENT|COACH|SCHEDULE_CHANGE|UNPAID_BALANCE|NO_ANSWER; NO_ANSWER older records only"
        string cancelledById "the acting identity"
        enum   batchSource "DEFAULT|DATE_OVERRIDE|LESSON|DAY|WEEK|RECURRENCE|RECONCILE|UNPAID_BALANCE"
        date   affectedFrom
        date   affectedTo
        int    lessonCount
        int    clientCount
        enum   executionStatus "PLANNED|EXECUTED; EXECUTED fires the notifier"
        enum   planStatus "WRITING|COMPLETE; nothing carried out until COMPLETE"
        number expiresAt "TTL"
    }
    CANCELLED_LESSON {
        string seatKey "the seat it replaced"
        string studentId
        string studentName "denormalized"
        string clientId
        string recurrenceId "optional"
        date   lessonDate
        time   startTime
        int    durationMinutes
        int    priceMinor
        enum   cancelledBy "CLIENT|COACH|SCHEDULE_CHANGE|UNPAID_BALANCE|NO_ANSWER; NO_ANSWER older records only"
        datetime cancelledAt
        int    noticeHours "gap to the lesson start"
        string timeOffName "the time off that cancelled it"
        datetime claimedAt "the payment-reminder claim"
        bool   paidViaOther "paid through another coach line"
        enum   executionStatus "PLANNED|EXECUTED|SKIPPED"
        enum   skippedReason "BOOKING_GONE|NO_LONGER_NEEDED|LESSON_PASSED|CHECKED_IN"
        enum   notificationStatus "PENDING|SENT|FAILED|SUPPRESSED"
        datetime notifiedAt
        list   channels
        string failureReason
        enum   paymentStatus "UNPAID|PAID|WAIVED, a family's late cancellation only"
        datetime paidAt
        string markedPaidBy
        enum   paidVia
        datetime waivedAt
        string waivedBy
        int    latePaymentFeeMinor "owed lines only"
        datetime latePaymentFeeAddedAt
        datetime latePaymentFeeWaivedAt
        string latePaymentFeeWaivedBy
        number expiresAt "TTL"
    }
    REPRICED_LESSON {
        string seatKey "one line per seat"
        string studentId
        string clientId
        date   lessonDate
        time   startTime
        int    oldPriceMinor
        int    newPriceMinor
        int    oldMissedLessonFeeMinor
        int    newMissedLessonFeeMinor
        enum   direction "INCREASE|DECREASE"
        enum   executionStatus "PLANNED|EXECUTED|SKIPPED"
        enum   skippedReason "BOOKING_GONE|NO_LONGER_NEEDED|LESSON_PASSED|CHECKED_IN"
        enum   notificationStatus "PENDING|SENT|FAILED|SUPPRESSED"
        datetime notifiedAt
        list   channels
        string failureReason
        number expiresAt "TTL"
    }
```

**Closed years and payment corrections** (ADR-MASTER §4, §12): the year close saves each
coach's figures once each January; undoing a payment in a closed year writes a correction instead of
changing the saved year.

```mermaid
erDiagram
    COACH ||--o{ CLOSED_YEAR : "saves each January (sched-year-close)"
    COACH ||--o{ PAY_CORRECTION : "records"
    SEAT ||--o{ PAY_CORRECTION : "an undone payment of (seatKey)"

    CLOSED_YEAR {
        int    year "item key, written once"
        list   months "per month: lessons, paid lessons, gross, earlier and undone counts and gross, per currency"
        datetime savedAt
        enum   savedBy "JOB|READ|UNDO"
    }
    PAY_CORRECTION {
        datetime undoneAt "part of the key, with seatKey"
        date   lessonDate
        time   startTime
        string studentId
        int    amountMinor
        string currency
        int    forYear "the closed year it corrects"
        string undoneBy
        number expiresAt "TTL, lesson-record window (16 months)"
    }
```

**Open times are stored, as lesson times**. The
nightly `sched-lesson-roller` writes one `LESSON#` record for every time the schedule
produces, from today to the end of the booking window plus 12 months — about 15 months
ahead — so every date a series can reach already exists. A lesson time's identity is
`(date, startTime)`, which is exactly what its sort key encodes. It holds nothing about who
booked it, so reading it reveals nothing.

**The lesson is the coach's; each skater's place in it is a seat**. A private
lesson is a lesson time with one seat, a shared lesson has two. Neither family owns a shared
lesson, so either can leave under the same rules. There is no booking item (the `BOOKED#` marker only records that a request was made), no participant
item and no invitation item: an invitation *is* a seat with `seatStatus = INVITED`.

**No family's action writes another family's records, except answering an invitation addressed to their own skater**. The
lesson's total price is stored once, on the lesson time (`priceMinor`), and each skater's share
is always worked out from it (`priceMinor ÷ shareCount`); no amount is ever copied onto a
seat, except the late-payment fee, which is stored when added. A leave is recorded on the lesson time as a **pending leave**, not on the
other family's seat. The partner fields and the other read-only copies on seats are written by
`consumer-invite`. An invited seat belongs to the inviting family until the invited
family accepts it.

**A seat that ends is moved, not kept**, so its key stays free for the same skater to book
the same time again. A cancelled seat becomes a `CANCELLED#` line; a declined, withdrawn or
expired invitation becomes a `SEATEND#` record. Each move is one transaction with the seat's
delete.

**Seat states**:

```mermaid
stateDiagram-v2
    [*] --> BOOKED: family books, or adds an accepted sibling
    [*] --> INVITED: share code at booking, or one-date invite on a freed place<br/>only a skater ACTIVE with the coach
    INVITED --> BOOKED: invited family accepts
    INVITED --> SEATEND: declined, withdrawn, or lesson starts
    BOOKED --> CANCELLED: family or coach cancels
    BOOKED --> CHECKED_IN: rinkside
    BOOKED --> NO_SHOW: rinkside
    note left of BOOKED
        stays BOOKED if the other skater left in time<br/>and the family keeps it at full price
    end note
```

*`SEATEND` and `CANCELLED` are not seat states: they are the records a seat moves to.
"Keep or cancel?" is not a seat state either: it comes from the pending leave on the lesson
time, and the staying seat stays `BOOKED` throughout.*

**Seats copy `startsAtUtc`, `coachTz` and `durationMinutes` from their lesson time**, so the 7am job (and the 9pm report, from Phase 2) read seats through GSI2 and never need the lesson time.

*Attendance is state on the seat (`seatStatus` + `outcomeAt` + `recordedAt`), not a
separate entity — simpler and matches the access patterns.*

*The client contact fields are denormalized onto `STUDENT` from `CLIENT#…/PROFILE`, so
notification code never branches on age and never needs a second read. `CLIENT` is the
source of truth; `consumer-family-sync` copies a profile edit to every coach's `STUDENT#` record about a second
later.*

---

## 5. DynamoDB Single-Table Design

DynamoDB is **access-pattern-first**: we design keys around the queries, not the entities.

**The one exception to the single table is BladeBook Support's tickets.** They are kept in a table of
their own, `bladebook-<env>-support`, so the main table's backups leave them out; it has its own
point-in-time recovery. Only the `support-ticket-writer` role writes to it (§7).

### Access patterns

| # | Query | Served by |
|---|---|---|
| 1 | Get a coach's profile | Main table, partition key (PK) |
| 2 | List all students for a coach | Main table, `begins_with(SK, "STUDENT#")` on the sort key (SK) |
| 3 | Get one student | Main table, PK+SK |
| 4 | **A coach's availability for a date range** | **One range query on lesson times**: main table, `SK between LESSON#<from> and LESSON#<to>`. `OPEN` is free; `BOOKED` and `HELD` both show as taken |
| 5 | A coach's day or range — lesson times and who is in them (coach day view) | **Two range queries** on the main table: `SK between LESSON#<from> and LESSON#<to>`, and `SK between SEAT#<from> and SEAT#<to>` |
| 6 | List a client's upcoming bookings (their own, or their child's) | **GSI1** (by client) **on seats**, filtered on `studentId` for one student. An invited seat is in the invited family's GSI1 before they accept it, through the `invitedClientId` copy `consumer-invite` writes |
| 7 | **List ALL seats on a date across every coach** (for the scheduled jobs) | **GSI2** (by date) **on seats** — one entry per seat, written only once a seat is `BOOKED` |
| 8 | List a client's students | Main table, `PK = CLIENT#<sub>`, `begins_with(SK, "STUDENT#")` |
| 9 | Resolve a coach code to a coach | Main table, `GetItem PK = CODE#<code>` |
| 10 | List a coach's pending students | Pattern #2, filtered on `studentStatus = PENDING` |
| 11 | List a coach's unpaid seats, oldest first | **GSI3** (sparse) **on seats**, `GSI3PK = COACH#<coachId>` |
| 12 | List a student's unpaid seats | Client: GSI1 (by client), filtered on `studentId` and `paymentStatus`. **Coach: GSI3, filtered on `studentId`** — `api-coach` holds no GSI1 |
| 12a | **Coach dashboard — every lesson in a date range** (serves both the payment section and the lesson list) | Main table, `SK between SEAT#<from> and SEAT#<to>`, with pattern #5's `LESSON#` range for price and time. The date range is **required before the list renders**, which is what keeps this query bounded. |
| 13 | List date overrides in a range (month grid, week view) | Main table, `SK between SCHEDULE#DATE#<from> and SCHEDULE#DATE#<to>` |
| 14 | List a coach's cancellation batches, newest first | Main table, `begins_with(SK, "CHANGEBATCH#")`, descending |
| 15 | List the cancelled and re-priced lessons in one batch | Main table, `begins_with(SK, "CANCELLED#<isoTs>#<batchId>")` and `begins_with(SK, "REPRICED#<isoTs>#<batchId>")` |
| 16 | List the surviving seats of one recurrence | GSI1 (by client), filtered on `recurrenceId` |
| 17 | List a coach's temporary schedules | Main table, `begins_with(SK, "SCHEDULE#TEMP#")` |
| 18 | Find temps overlapping a candidate date range | Pattern #17, filtered on `startDate`/`endDate` |
| 19 | A coach's week, time by time — open / booked / held | Pattern #5 over a Sun–Sat range — `lessonStatus` from the lesson times, names from the seats |
| 20 | A client's cancellable upcoming bookings | GSI1 (by client), filtered on `seatStatus = BOOKED` |
| 21 | A client's recurring arrangements (recurrence management) | Main table, `PK = CLIENT#<sub>`, `begins_with(SK, "RECURRENCE#")` — no filter |
| 22 | Every unpaid past seat older than a cutoff, across coaches (the weekly coach reminder) | **Scan on GSI3** — sparse, so it holds only outstanding debts — filtered on the date in `GSI3SK`; also scanned nightly by `sched-late-payment` |
| 23 | **Every deadline now due** — invited seats (`EXPIRE`) (the hourly sweep) | **GSI4** (sparse): `GSI4PK = DUE`, `GSI4SK` up to the current time — read across every coach |
| 24 | **Retry attribution** — what happened to a failed date for this skater? | **`GetItem` on the family's own seat key**, `SEAT#<date>#<startTime>#<studentId>`, strongly consistent. The seat carries this request's `idempotencyKey` → *booked* (a retry found its own write); a seat from another request → *already booked*; no seat → *unavailable* |
| 25 | **Is an invited skater on this coach's student list?** (the share-check, before the booking is sent) | `GetItem` on `COACH#<coachId>/STUDENT#<studentId>`, projection `studentStatus` and `bookingBlockedAt`, in the family's tagged session |

### Attribute names avoid DynamoDB reserved words

DynamoDB reserves about 570 words — `NAME`, `STATUS`, `DATE`, `START`, `END`, `SOURCE`,
`TIMEZONE` among them, ignoring case — and an attribute with one of those names must be
aliased in every expression or the request fails. The model uses none of them: each
generic word carries a prefix, for example `studentStatus`, `lessonStatus`, `seatStatus`,
`recurrenceStatus`, `lessonDate`, `overrideDate`, `scheduleName`, `blockName`, `studentName`,
`startTime`, `endTime`, `batchSource` and `coachTimezone`.

**Any new attribute is checked against AWS's reserved-word list before it is used.**
None of these names is reserved: `lessonStatus`,
`seatStatus`, `seatsTaken`, `shareCount`, `joinOrder`, `pendingLeave`, `leftStudentId`, `leftAt`, `stayingStudentId`,
`invitedClientId`, `choiceAnswerBy`, `dueAt`, `dueKind`,
`answerBy`, `leaveId`, `partnerName`, `partnerStatus`, `joinedAt`, `scheduleVersion`,
`blockSeq`, `iceType`, `inviteId`, `invitedByClientId`, `idempotencyKey`, `seatOutcome`,
`endedAt` and `endedBy`. The bare words they avoid — `STATUS`, `NAME` — are
reserved, which is why each carries a prefix.

### Table layout

**Main table** — partition key `PK`, sort key `SK`:

| Entity | PK | SK | Notable attributes |
|---|---|---|---|
| Coach profile | `COACH#<coachId>` | `PROFILE` | firstName, lastName, loginEmail, **businessEmail** (Reply-To; defaults to loginEmail), pendingBusinessEmails, confirmedBusinessEmails, businessEmailsVersion, phone, displayPhoneToClients, **displayEmailToClients**, **coachTimezone** (an Internet Assigned Numbers Authority (IANA) time zone name, required), currency (USD\|CAD, default USD), **requiredNoticeHours** (default 24 and never below it, raisable from Phase 2), **smsCancellationAlerts** (default false), **latePaymentFeeOn / latePaymentFeeMinor / latePaymentFeeDays**, **bookingBlockOn / bookingBlockDays / bookingBlockAcknowledgedAt** (a switched-off setting stores no amount or days; both on means equal days; the block can't be switched on without the coach's acknowledgement, stamped by `api-coach`), coachCode, profilePhotoKey, paymentInstructions, cashapp/venmo/paypal handles, **acceptsCash / acceptsCashapp / acceptsVenmo / acceptsPaypal** (one switch per payment type), **morningEmailSentOn** (the date the coach's morning email went out; retry guard), themeId *(Phase 2)* |
| Default schedule | `COACH#<coachId>` | `SCHEDULE#DEFAULT` | `scheduleName` (optional), `days` — weekday → ordered blocks, **scheduleVersion** (goes up on every save, default or temporary; each lesson time records the version that made it) |
| Temp schedule header | `COACH#<coachId>` | `SCHEDULE#TEMP#<tempId>` | `scheduleName` (optional), `startDate`, `endDate` |
| Date override | `COACH#<coachId>` | `SCHEDULE#DATE#<yyyy-mm-dd>` | `tempId`, `blocks` — empty list means no lessons that day |
| Schedule-change lease | `COACH#<coachId>` | `SCHEDULE#APPLYING` | holder, leasedAt, **rerun** — one run of the schedule change per coach at a time; present only while a run holds it (ADR-MASTER §9) |
| Student | `COACH#<coachId>` | `STUDENT#<studentId>` | studentName, isMinor, clientRelationship, clientId, studentStatus, clientName/Email/Phone, smsOptIn, **skatingOrg + registrationNumber** (copied from the skater's `SKATER#` by `consumer-family-sync`; shown on the Students list and Waiting for approval), priceMinorOverride (Phase 2), **otherCoaches** (*Phase 2*; names of the skater's other `ACTIVE` coaches, kept by `consumer-student-link`), **bookingBlockedAt**, **bookingBlockAnswer** (`KEEP\|CANCEL`), **bookingBlockEmailedAt**, **bookingBlockLiftedBy**. One coach's view of a skater; the same `studentId` can appear under several coaches. |
| Lesson time | `COACH#<coachId>` | `LESSON#<yyyy-mm-dd>#<startTime>` | **lessonStatus** (`OPEN\|BOOKED\|HELD`), lessonDate, startTime, startsAtUtc, coachTz, durationMinutes, **priceMinor + currency + missedLessonFeeMinor + requiredNoticeHours** (stamped from the schedule when the lesson time is made, so a booking stamps nothing new), **maxSkaters** (from the block; never lowered once `BOOKED`) + **seatsTaken**, **shareCount** (how many ways the price is split: +1 when a skater joins or fills a freed place, 1 at once when the other skater leaves in time (I36), unchanged by a late leave), **joinOrder** (the skater IDs sharing the price, earliest first; a joiner is appended; after an in-time leave the leaver stays in it until the staying family answers, and Keep sets it to the remaining skaters; a late leaver stays in it and in `shareCount`, so the odd cent may sit with them; odd cents go to the earliest), blockSeq, iceType, **scheduleVersion** (the schedule save that made it), and while the staying family has a question to answer, a **pending leave** (`pendingLeave` map: `leaveId`, `leftStudentId`, `leftAt`, `stayingStudentId`, `answerBy`), with no deadline for the sweep (I36). **`priceMinor` is the lesson's total price and the only place it is stored**. Made by the nightly `sched-lesson-roller` about 15 months ahead. Holds no names and nothing about who booked — a pending leave holds only random skater IDs and a time, and isn't in the availability read — so the availability query reveals nothing. No GSI keys. |
| Seat | `COACH#<coachId>` | `SEAT#<yyyy-mm-dd>#<startTime>#<studentId>` | One skater's place in a lesson time: studentId, **clientId** (GSI1 key, an invited seat has none until the invited family accepts it), studentName (display form, "Mia R."), **seatStatus** (`INVITED\|BOOKED\|CHECKED_IN\|NO_SHOW`), copies of the lesson time's **startsAtUtc, coachTz and durationMinutes** (so the 7am and 9pm jobs never read the lesson time), **idempotencyKey** (the request that created it, for retry attribution), joinedAt (no share stored: worked out from the lesson time, **latePaymentFeeMinor, latePaymentFeeAddedAt, latePaymentFeeWaivedAt/By** when a late-payment fee is added), recurrenceId + **bookedIntervalWeeks** (never updated), inviteId + **invitedByClientId** (shared lessons; the inviting family owns an invited seat until it is accepted), **partnerName + partnerStatus** (the other skater's display name and status), **invitedClientId** (on an invited seat, the invited family, with their GSI1 keys, so the invitation shows on their Home and My bookings before they accept) and **choiceAnswerBy** (on the staying seat, a copy of the pending leave's `answerBy`, cleared once answered) — all three **read-only copies written by `consumer-invite`**, never by a family's request; the lesson time's pending leave stays the authority, **freedPlace** (on the staying seat once a pending leave names it, written by `consumer-invite`), **inviteEmailSent / joinedEmailSent / joinedHostEmailSent** (`consumer-invite`'s email guards), **confirmationSent**, **remindedOn**, **settleReminderSentOn**, **outcomeAt + recordedAt**, paymentStatus, paidAt, markedPaidBy, **paidVia** (CASH\|CASHAPP\|VENMO\|PAYPAL\|OTHER; optional, editable, coach-only; none when waived), **paidViaOther** (with `OTHER` only: the coach's optional note of what it was, at most 40 characters), **waivedAt + waivedBy**, paymentReminderSent, *(Phase 2)* paymentReminderCount + lastPaymentReminderAt, **dueAt + dueKind** (`EXPIRE`, on an invited seat), and its GSI1 (from `clientId`, or before accepting from `invitedClientId`), GSI2 (only once `BOOKED`), GSI3 and GSI4 keys. A separate `SEAT#` prefix keeps seats out of the availability query. |
| Seat end | `COACH#<coachId>` | `SEATEND#<yyyy-mm-dd>#<startTime>#<studentId>#<isoTs>` | A declined, withdrawn or expired invitation, moved here in one transaction with the seat's delete, **seatOutcome** (`DECLINED\|WITHDRAWN\|EXPIRED`), **endedAt**, **endedBy** (the family or `SWEEP`; the coach from Phase 2), studentId, studentName, clientId, inviteId, **emailSent** (`consumer-invite`'s guard). Kept for the same window as cancellation lines. |
| Recurrence header | `CLIENT#<clientId>` | `RECURRENCE#<coachId>#<recurrenceId>` | studentId, clientId, weekday, startTime, **intervalWeeks** (1–4), endDate, startedOn, **recurrenceStatus** (`ACTIVE\|ENDED` — never deleted), **changingId + changingSince** (a change in progress, claimed before any lesson is cancelled; stale after 5 minutes) — read only by recurrence management, never on the booking path |
| Cancellation batch | `COACH#<coachId>` | `CHANGEBATCH#<isoTs>#<batchId>` | **cancelledBy** (`CLIENT\|COACH\|SCHEDULE_CHANGE\|UNPAID_BALANCE\|NO_ANSWER` — `UNPAID_BALANCE` is the coach's *Cancel* for a family blocked from booking, never chargeable, `NO_ANSWER` appears on older records only and is never chargeable, I36), cancelledById, batchSource, affectedFrom, affectedTo, lessonCount, clientCount, **executionStatus** (`PLANNED\|EXECUTED`), **planStatus** (`WRITING\|COMPLETE`; nothing carried out until `COMPLETE`) |
| Cancelled lesson | `COACH#<coachId>` | `CANCELLED#<isoTs>#<batchId>#<seatKey>` — one line per cancelled **seat** | **cancelledBy**, lessonDate, startTime, durationMinutes, priceMinor, studentId, studentName, clientId, recurrenceId, **cancelledAt, noticeHours**, **executionStatus** (`PLANNED\|EXECUTED\|SKIPPED`), **skippedReason** (`BOOKING_GONE\|NO_LONGER_NEEDED\|LESSON_PASSED\|CHECKED_IN`), notificationStatus, notifiedAt, channels, failureReason, **claimedAt** (a recipient's email claimed), **timeOffName** (when a time off cancelled it), for a family's late cancellation (at the coach's discretion) the charge at the skater's seat price — for a late leave of a shared lesson, the leaver's share — and its paymentStatus, paidAt, markedPaidBy, paidVia, paidViaOther, waivedAt, waivedBy; owed lines gain the same four late-payment fee attributes as a seat |
| Re-priced lesson | `COACH#<coachId>` | `REPRICED#<isoTs>#<batchId>#<seatKey>` — one line per **seat** | lessonDate, startTime, studentId, clientId, **oldPriceMinor + newPriceMinor**, old and new missedLessonFeeMinor, direction (`INCREASE\|DECREASE`), **executionStatus** (`PLANNED\|EXECUTED\|SKIPPED`), **skippedReason** (`BOOKING_GONE\|NO_LONGER_NEEDED\|LESSON_PASSED\|CHECKED_IN`), notificationStatus, notifiedAt, channels, failureReason |
| Closed year's figures | `COACH#<coachId>` | `CLOSEDYEAR#<year>` | year, **months** (per month: lessons, paid lessons, gross, earlier and undone counts and gross; amounts per currency), savedAt, **savedBy** (`JOB\|READ\|UNDO`) — written once (ADR-MASTER §12) |
| Payment correction | `COACH#<coachId>` | `PAYCORRECTION#<isoTs>#<seatKey>` | undoneAt, lessonDate, startTime, studentId, **amountMinor**, currency, **forYear**, undoneBy, expiresAt (lesson-record window) — a payment undone in a closed year (ADR-MASTER §12) |
| Booking request | `CLIENT#<clientId>` | `BOOKREQUEST#<idempotencyKey>` | **requestHash**, requestedAt, expiresAt (30 days) — written by `api-client` before a request's first date; a key used again for a different request is refused |
| Booking marker | `COACH#<coachId>` | `BOOKED#<clientId>#<idempotencyKey>` | clientId, **seatKeys**, bookedAt, expiresAt (30 days) — written by `api-client` after a request's seats; `LessonBooked` and `SharedLessonChanged` match it |
| Joined marker | `COACH#<coachId>` | `JOINED#<clientId>#<inviteId>` | clientId, **seatKeys** (the dates joined), bookedAt, expiresAt (30 days) — `SharedLessonChanged` matches it |
| Ended marker | `COACH#<coachId>` | `ENDED#<clientId>#<inviteId>#<DECLINED\|WITHDRAWN>` | clientId, bookedAt, expiresAt (30 days) — `SharedLessonChanged` matches it |
| Client profile | `CLIENT#<cognitoSub>` | `PROFILE` | clientName, clientEmail, clientPhone, clientRelationship, smsOptIn — copied to every coach's `STUDENT#` records by `consumer-family-sync` |
| Skater | `CLIENT#<cognitoSub>` | `SKATER#<studentId>` | studentName, isMinor, clientRelationship, **skatingOrg** (`USFS\|USA_HOCKEY\|LEARN_TO_SKATE_USA`; Phase 2 adds `SKATE_CANADA\|HOCKEY_CANADA`) **+ registrationNumber** (copied to each coach's `STUDENT#` by `consumer-family-sync`), **shareCode** (never changes) — the source of truth for who the skater is; one `studentId` across all their coaches |
| Client→student link | `CLIENT#<cognitoSub>` | `STUDENT#<coachId>#<studentId>` | studentName, studentStatus, **bookingBlockedAt**, priceMinorOverride (Phase 2) — all mirrored from the `STUDENT#` item by `consumer-student-link`; coachFirstName, coachLastName — copied from the `CODE#` item at registration; **signedUpAt** (the coach record's, so a decline deletes only its own link); **declineEmailAt** (the decline email's claim) |
| Coach code lookup | `CODE#<coachCode>` | `CODE` | coachId, **coachFirstName, coachLastName, profilePhotoKey** (shown on the sign-up code screen before the family has an account, and on the pending screens) — written with `attribute_not_exists(PK)` |
| Skater share code | `SKATERCODE#<code>` | `CODE` | studentId, display name (first name, last initial); issued by `consumer-family-sync` with `attribute_not_exists(PK)` |

A **block** is `{ seq, blockName?, startTime, endTime, lessonMinutes, priceMinor, missedLessonFeeMinor, maxSkaters }` (`maxSkaters` default 1) — the name optional
and **coach-facing only**; anything that must refer to a block falls
back to `Block <seq>`, a per-schedule sequence assigned at creation, never reused and never
renumbered — where `lessonMinutes` is one of
30, 45, 60, 90 or 120 (a user interface (UI) constraint; the stored field is an
integer). Blocks within a day must not overlap (abutting is allowed); breaks are simply
the gaps between blocks. A whole schedule is one item, a few kilobytes, far inside the
400 KB limit.

**Resolution for a date `D`:** if `SCHEDULE#DATE#<D>` exists, its blocks apply (even if
empty); otherwise the default's weekday map applies. One rule, one lookup, no
precedence stack.

**The temp header is never read on the booking path.** `SCHEDULE#TEMP#` items exist for
management only — listing, naming, "runs 7 days," delete-as-a-unit, and overlap validation
in the editor. Availability resolves from `SCHEDULE#DATE#` items alone, so a stale or
missing header can misname a listing but can never affect what a client is able to book.
Date items are written first, header last.

**A held lesson time is a time the coach has kept** after cancelling: the lesson time stays, with `lessonStatus = HELD` and **no seats**. A family
sees it as *taken*, exactly like a booked one. Because the GSI keys live only on seats, a held
lesson time is out of the client's views (GSI1), the 7am reminder (and the Phase 2 9pm report) (GSI2) and
the unpaid list (GSI3) with no filtering logic anywhere.

**requestId** on every item written: the correlation ID of the request, job or command that wrote it, carried across the stream to the consumers.

**Items expire through Time to Live (TTL)**. One attribute, `expiresAt` (seconds
since 1970), set per item from a per-item-type window held in configuration; an item without
it never expires. Past date overrides, temp headers and held lesson times expire 30 days
after their dates (the date-override window). Seats and chargeable cancellation lines get an expiry only **when
settled**, so an unpaid lesson never disappears. A past lesson time is kept as long as any seat or line for it
is kept, and expires with the last of them; one that never had a seat expires on the
date-override window. `SEATEND#` records are kept for the same window as cancellation lines.
Profiles, links and codes are never on TTL — they end
by account closure, or by erasure on request once it ships (Phase 2). Parent records never expire before their children:
a batch header is raised to its latest line, and header repair only runs for
arrangements with an upcoming lesson. For MVP, lesson and payment records
are kept 16 months after they settle (the lesson-record window); every other window for records
about people has no value until the legal review, so those records are kept.

**GSI1–GSI3 are written by seats**.
**GSI4 is written by invited seats** (I36). Lesson times write no GSI keys.

**GSI1 — "by client"** (client-facing views — My bookings and Home):
`GSI1PK = CLIENT#<clientId>`, `GSI1SK = SEAT#<date>#<startTime>`. An invited seat has **no
`clientId`** until the invited family accepts it, but `consumer-invite` copies the
invited family onto it as `invitedClientId` and adds their GSI1 keys, so the invitation shows
on their Home and My bookings before they accept. Accepting sets the seat's `clientId`.
Keying by client lets the database hold a client's tenant role to its own seats.

**GSI2 — "by date, global"** (the scheduled jobs):
`GSI2PK = DATE#<yyyy-mm-dd>`, `GSI2SK = COACH#<coachId>#<startTime>`, one entry per seat.
A seat gets its GSI2 keys **only when it becomes `BOOKED`**: `INVITED` seats have none, so the jobs see only `BOOKED`, `CHECKED_IN` and `NO_SHOW` seats
→ the morning reminder job (and, from Phase 2, the end-of-day report) does a single `Query(GSI2PK = DATE#today)`.

**GSI3 — "unpaid", sparse**:
`GSI3PK = COACH#<coachId>`, `GSI3SK = UNPAID#<date>#<studentId>`, written **only while
a seat is `UNPAID`** and removed when marked paid or waived, so the index holds only
outstanding debts and stays permanently small. That smallness is what lets the weekly
unpaid-lesson reminder **scan** it across every coach (as does the nightly late-payment run); the only other scan is the lesson roller's keys-only scan to list coaches. Late-cancellation `CANCELLED#`
lines join GSI3 while unpaid, because a cancelled seat is moved to its line and the charge
has to live on the line instead.

**GSI4 — "deadlines", sparse**:
`GSI4PK = DUE`, `GSI4SK = <dueAtUtc>#<coachId>#<itemKey>`, written **only while a record has a
pending deadline** (`dueAt` + `dueKind`) and removed when the sweep acts or the deadline no
longer applies. `EXPIRE` sits on the **invited seat**, the only kind (I36). `<itemKey>` is that record's sort key. The hourly `sched-deadline-sweep` queries everything due up to now. It reads
across every coach, like GSI2, so only `sched-deadline-sweep` can read it. The IAM roles of `sched-lesson-roller` and `sched-deadline-sweep` are in
`infra/lib/jobs.ts` (ADR-MASTER §2).

> **This is the crux of choosing DynamoDB here.** GSI2 is what makes the cross-coach
> "everyone with a lesson today" queries O(1)-ish instead of a full table scan. It's
> the modeling work we traded the ~$20–45/mo Postgres+VPC bill for.

---

## 6. Event-Driven Flows

We publish domain events **reliably** using **DynamoDB Streams → EventBridge Pipe → EventBridge bus** (change-data-capture). This avoids the "dual-write" problem of writing to the table and separately to the bus and having one fail — the event is derived from the committed write.

### 6.1 Booking a lesson

```mermaid
sequenceDiagram
    participant P as Client (web)
    participant API as api-client λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant Cf as Booking confirmation λ
    participant SES as SES
    P->>API: POST /bookings (idempotencyKey, studentId, picked times, recurring?,<br/>intervalWeeks?, endDate?, shareCode?)
    Note over API: checked before anything is written -<br/>skater linked and ACTIVE, each picked time inside the booking window,<br/>end date no more than 12 months after the first pick.<br/>A series is checked on its first date only
    alt a picked time is outside the window
        API-->>P: whole request refused - "That date is further ahead than you can book."<br/>Nothing is booked
    else checks pass
        opt a share code was given (§6.9)
            API->>DB: GetItem SKATERCODE#35;<code> - studentId and display name
        end
        Note over API: a recurrence expands every intervalWeeks (1–4) from the first date
        loop each date - one transaction per date
            API->>DB: TransactWriteItems - update LESSON#35;<date>#35;<startTime> if lessonStatus = OPEN<br/>and startsAtUtc is in the future → BOOKED, seatsTaken 1 (2 with an invitation or a sibling),<br/>shareCount = the number of BOOKED seats (1, or 2 with a booked sibling), joinOrder lists them<br/>+ put SEAT#35;<date>#35;<startTime>#35;<studentId> BOOKED, idempotencyKey, if it doesn't exist<br/>+ with a sibling, put the sibling's seat BOOKED<br/>+ with a share code, put the invited seat INVITED - no clientId<br/>+ with either, ConditionCheckItem COACH#35;<coachId> / STUDENT#35;<their studentId>,<br/>studentStatus = ACTIVE and attribute_not_exists(bookingBlockedAt)<br/>+ always, ConditionCheckItem on the booking skater's own STUDENT#35;,<br/>attribute_not_exists(bookingBlockedAt)
            alt transaction succeeds
                DB-->>API: booked
            else transaction cancelled
                API->>DB: GetItem the family's own SEAT#35; key for this skater - strongly consistent
                Note over API: this request's idempotencyKey → booked (a retry found its own write)<br/>another request's seat → already booked for this student<br/>no seat → unavailable. A failed ACTIVE check lands here too,<br/>and says nothing about the skater.<br/>A failed block check, named by the cancellation reasons: on the booking skater,<br/>"Booking with Dana is paused until your balance is paid." - on an invited skater,<br/>"Problem with booking for Mia R. ..." and nothing more
            end
        end
        opt recurring, and at least one date booked
            API->>DB: put the RECURRENCE#35; header in the client's partition, last
        end
        API-->>P: 201 Created — each date booked, already booked for this student, or unavailable
        API->>DB: put the BOOKED#35; marker listing the request's seats, after the dates and header
        DB->>Bus: (stream) LessonBooked — one per booking request (the marker)
        Bus->>Cf: route
        Cf->>SES: confirmation email
    end
```

**The lesson time is the lock**. Each date is one
transaction: the lesson time moves from `OPEN` to `BOOKED` only if it is still `OPEN` and
hasn't started, and the seat is put only if it doesn't exist. Of two families racing for the
same time, one transaction succeeds and the other gets **unavailable**.

**Every picked time must be inside the booking window**: from today to the end
of the month two months after the current one, in the coach's time zone (on April 24: April,
May and June). It is checked with the request's other checks, before anything is written. A
repeating series is checked on its **first** date only; its later dates may run past the
window up to the end date. A pick outside the window refuses the **whole** request — unlike
*unavailable*, it can only come from something other than the booking page. A retry
is never refused by the window: the window only grows as time passes (on May 1 it runs to
the end of July), so a pick that was inside it stays inside it. *Open (Phase 2): whether a coach booking for a family is held to the same window.*

**A failed date is attributed by reading the family's own seat**. The family
reads only its own skater's key, strongly consistent, and there are three outcomes:
the seat carries this request's `idempotencyKey` → *booked* (a retry found its own write); a
seat from another request → *already booked for this student*; no seat → *unavailable*.
Another family's occupancy stays invisible.

**Sharing at booking** adds the invited seat to the same transaction (§6.9). It
holds the place at once, and the booking family pays the full price until the invited
skater joins: the lesson time's `shareCount` is 1, and an invited seat doesn't count. The
invited seat is the booking family's record until the invited family accepts it, so it has
no `clientId` yet; `consumer-invite` adds the read-only `invitedClientId` and GSI1 keys a
second later, so the invitation shows on the invited family's Home and My bookings.

**Only a skater `ACTIVE` with the coach can be invited or added as a sibling**. The
same transaction holds a `ConditionCheckItem` on `COACH#<coachId>/STUDENT#<studentId>`,
`studentStatus = ACTIVE`, for the invited skater or sibling; a failed check fails that date's
transaction and returns nothing about the item. **Every booking transaction also
holds a `ConditionCheckItem` on the booking skater's own `STUDENT#` item,
`attribute_not_exists(bookingBlockedAt)`**, and the invited skater's or sibling's check gains the
same condition: a family blocked for an overdue balance can't book, even from a page left open or
a direct call. A failure on the booking skater's item returns *"Booking with Dana is paused until
your balance is paid."*; one on an invited skater's item returns *"Problem with booking for Mia R.
Please have them reach out to Coach Dana."* and nothing more. So the family learns at the share
step rather than when the booking is sent, the booking page first calls the **share-check**
endpoint, `POST /api/client/share-check` with `{ shareCode, coachId }`, which answers
`{ displayName, onCoachRoster, bookable }` (§6.9). A skater who isn't on the coach's list
stops the booking at the share step with *"Mia R. isn't one of Coach Dana's students yet. Mia's
family can sign up with Coach Dana's code, and once Coach Dana accepts Mia you can share a
lesson."* Nothing is booked. A sibling not yet accepted is shown as **not available to add
until Coach Dana accepts them**, and can't be picked. The transaction's check stays the
authority.

**Recurring bookings** materialize immediately: the client marks a booking recurring,
picks a frequency of every 1–4 weeks (`intervalWeeks`), and gives an end date (**capped
at 12 months** after the first pick). The system books every date when the series is made,
each date its own transaction, partial success allowed, each seat carrying a shared
`recurrenceId`, plus one `RECURRENCE#` header recording the arrangement, written last in the
family's partition and only if at least one date was booked. The
lesson roller keeps lesson times stored about 15 months ahead, so every date a series can
reach already exists. The header exists because the current interval cannot be recovered
from the surviving seats once one has been cancelled by hand.

**A failed booking repairs itself**. Each selected time is its own recurrence,
and its `recurrenceId` is derived from the request's idempotency key and the time, so the
app's automatic retry recognises the lessons its first attempt wrote. A key used again for a
different request is refused: a `BOOKREQUEST#` item in the family's partition, written before the
first date, keeps a hash of what the key was first used for. Every seat is
stamped with `bookedIntervalWeeks` — the interval it was booked under, never updated — and
headers are never deleted (ending an arrangement marks it `ENDED`), so a header that was
never written is rebuilt automatically the next time the client's bookings load. Results
distinguish *booked*, *already booked for this student* and *unavailable*; if a client
resubmits without a time the failed request included, the app asks whether to keep or
cancel the lessons it already holds, rather than guessing. Dates that cannot be booked are
skipped and reported — see §10 feature 5. Multi-coach booking is
unchanged.

### 6.2 Day-of reminders

```mermaid
sequenceDiagram
    participant Sch as EventBridge Scheduler (7:00am)
    participant R as Day-of reminder λ
    participant DB as DynamoDB (GSI2)
    participant N as SES
    Sch->>R: cron trigger, carrying its target date
    R->>DB: Query GSI2PK = DATE#35;<target date> — BOOKED, CHECKED_IN and NO_SHOW seats
    loop each family, per coach
        R->>DB: claim remindedOn = target date on every seat in it<br/>(seats already claimed are left out)
        R->>N: one email listing that family's lessons with that coach,<br/>Reply-To the coach (SMS is Phase 2)
    end
    loop each coach with seats that day
        R->>DB: GetItem the coach's profile
        R->>R: skip if morningEmailSentOn == target date
        R->>N: morning email to the coach's login email -<br/>the rinkside link first, then the day's lessons
        R->>DB: set morningEmailSentOn = target date on the coach's profile
    end
```

The same run also sends each coach with lessons that day **one
morning email** listing them, with the rinkside link first. It goes to the coach's **login email**, not the business email. It is marked as sent on the coach's
profile (`morningEmailSentOn`), the way `remindedOn` marks a seat, so a retry never sends it
twice.

Only `BOOKED`, `CHECKED_IN` and `NO_SHOW` seats are on GSI2: a seat gets its GSI2 keys only
when it becomes `BOOKED`. A pending leave may still be on the lesson time on the
lesson day; it changes nothing, because the lesson is already private at full price (I36).

### 6.3 Attendance (check-in / no-show) → payment reminder

```mermaid
sequenceDiagram
    participant C as Coach (rinkside page)
    participant API as api-coach λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant Pay as Payment reminder λ
    participant SES as SES
    C->>API: POST /bookings/{id}/attendance {CHECKED_IN | NO_SHOW}
    API->>DB: conditional update on the seat (seatStatus = BOOKED) → seatStatus,<br/>outcomeAt (device), recordedAt (server) - no amount is written
    opt the line is already past the coach's late-payment days (late attendance)
        API->>DB: in the same transaction - latePaymentFeeMinor on the seat (fee on),<br/>bookingBlockedAt on the family's STUDENT#35; items (block on, past its days)
        Note over API,DB: the Payments banner shows at once -<br/>the coach's booking-paused email goes at the next 2am run (§8)
    end
    alt CHECKED_IN
        DB->>Bus: (stream) CheckInRecorded
        Bus->>Pay: route
        Pay->>DB: read the student's client, the coach profile and the lesson time<br/>(priceMinor, shareCount, joinOrder - the share is worked out)
        Pay->>SES: payment reminder to the student's client (SMS is Phase 2)
        Pay->>DB: set paymentReminderSent
    else NO_SHOW
        DB->>Bus: (stream) NoShowRecorded
        Note over Bus,Pay: no consumer in MVP — the fee is 0 and no reminder is sent.<br/>The lesson stays UNPAID on the coach's dashboard
    end
```

The email states the **specific amount owed** for that lesson — the full price for a private
lesson, the skater's share of a shared one — plus the coach's `paymentInstructions`
(HTML-escaped). **No amount is ever copied onto the seat**: the share is worked
out from the lesson time as `priceMinor ÷ shareCount`, odd cents one each to the earliest
skaters in its `joinOrder`. Check-in, no-show and marking paid or waived write no amount,
except the late-payment fee, which is stored when added: late attendance on a line past its
days writes the fee. The
payment reminder, the unpaid list and weekly reminder and the financial page
 all work it out the same way. A past lesson's share can't change — price changes
never reach past lessons and nobody joins or leaves once a lesson has started — so
it gives the same answer every time.

**The coach records both outcomes.** The app marks a student **present or absent** — a
no-show is an affirmative act, not something inferred from silence.
`CHECKED_IN` emits `CheckInRecorded` and `NO_SHOW` emits `NoShowRecorded` — two events, not
one, because the reminder wording differs. **Both are charged, under one
rule**, since a no-show is a cancellation with zero notice: the lesson's
`missedLessonFeeMinor`. In MVP that fee is `0` and no reminder goes to the family, but a
recorded no-show still stays `UNPAID` on the coach's dashboard until the coach marks it paid
or waived. For now the dashboard shows it at its **full
lesson price** — the skater's share of a shared lesson, worked out from the lesson time —
labelled as a no-show.

**Offline capture.** This is the only surface used *inside* a rink, where there
is often no signal. When the device is offline the app tells the coach, stores the student,
the outcome and the time in device storage, and replays the queue when connectivity
returns. Two consequences: `outcomeAt` is the **device's** time and `recordedAt` is the
server's, because an outcome replayed hours later must not read as though it happened
then; and the write is conditional on the seat still being `BOOKED`, so a duplicated
replay cannot emit `CheckInRecorded` twice and send a second payment reminder — and a
replay onto a seat cancelled while the phone was offline fails rather than overwriting
it. That last case is mostly the *client* cancelling a lesson the offline coach never got
told about, so the app reports it as a cancellation rather than as an error the coach
caused. A queued check-in never expires: the server accepts the phone's time
whenever it arrives, **as long as it fits the lesson** — from an hour before the start to the
end of that day, in the coach's timezone — which catches a wrong clock. On
Android and Chrome the queue is sent in the background when signal returns; on an
iPhone, when the app next opens. The rare entry rejected for a wrong time is listed on the
phone for the coach to record on the website. If the app opens and today's lessons haven't loaded,
it says so — *"Today's lessons haven't loaded. Open the app with signal before you leave for
the rink."* — rather than showing an empty day. Because the reminder is driven by that event, an offline session delays
every reminder in it.

**Offline capture and replay, step by step**:

```mermaid
sequenceDiagram
    participant C as Coach
    participant P as Rinkside page (browser tab)
    participant API as api-coach λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    Note over P: opened with signal earlier - the service worker keeps the page,<br/>and today's lessons are cached
    opt opened with signal and Safari has cleared the offline copy
        P-->>C: says so plainly and reloads the copy
    end
    C->>P: open at the rink with no signal
    alt today's lessons are cached
        P-->>C: today's check-in list
    else not cached
        P-->>C: "Today's lessons haven't loaded. Open the app with signal<br/>before you leave for the rink."
    end
    Note over C,P: a page Safari has cleared cannot open at all with no signal -<br/>the d5a advice to open it with signal before leaving covers this
    C->>P: tap Checked in or No-show
    P->>P: queue student, outcome and outcomeAt (phone clock) in device storage
    P-->>C: banner - saved on the phone, sent when signal returns,<br/>not dismissible while the queue has entries
    Note over C,P: cancelling is disabled offline
    Note over P: signal returns - Background Sync on Android and Chrome,<br/>on an iPhone the next time the page is opened
    loop each queued entry
        P->>API: POST /bookings/{id}/attendance {outcome, outcomeAt}
        alt outcomeAt outside the lesson window, or in the future
            API-->>P: rejected
            P-->>C: "2 check-ins couldn't be sent" - Record on the website or Done,<br/>removed from the phone after 7 days
        else time fits the lesson
            API->>DB: conditional update on the seat, seatStatus = BOOKED →<br/>seatStatus, outcomeAt (device), recordedAt (server),<br/>no amount written -<br/>except the late-payment fee and block when already past their days
            alt seat still BOOKED
                API-->>P: recorded - drop from the queue
                DB->>Bus: (stream) CheckInRecorded or NoShowRecorded (§6.3)
            else already recorded - a duplicate replay or a website correction
                API-->>P: treated as success - dropped silently
            else seat gone - the family cancelled while the phone was offline
                API-->>P: condition failed
                P-->>C: "cancelled by the family at 3:50pm, before your check-in reached BladeBook" -<br/>entry cleared
            else any other failure
                P-->>C: stays queued and visible
            end
        end
    end
```

### 6.4 End-of-day report (Phase 2)

> **Phase 2.** The end-of-day report isn't in MVP. This section stays as the
> design for when it ships. In MVP a lesson with no recorded outcome shows as *Not recorded* on
> Payments and the lesson list, and as "attendance not recorded" in the weekly unpaid reminder;
> it's never shown as a no-show. No job reminds the coach about it each evening.

```mermaid
sequenceDiagram
    participant Sch as EventBridge Scheduler (9:00pm, Phase 2)
    participant Rep as End-of-day report λ
    participant DB as DynamoDB (GSI2)
    participant S3 as S3 reports bucket
    participant SES as SES
    Sch->>Rep: cron trigger, carrying its target date
    Rep->>DB: Query GSI2PK = DATE#35;<target date> — BOOKED, CHECKED_IN and NO_SHOW seats
    Rep->>Rep: partition CHECKED_IN / NO_SHOW / PENDING(still BOOKED)
    Rep->>S3: PutObject report.json (archive)
    Rep->>SES: email coach the daily summary
```

**Three buckets, and `PENDING` is the default.** The
report partitions the day into **checked in**, **no-show**, and **pending** — and a seat
the coach never recorded an outcome for lands in `PENDING`, not in no-show.

This matters because of offline capture. A seat still sitting at `BOOKED` at 9pm can
mean three different things: the coach forgot to record anything, the coach recorded it on
a phone that still has not regained signal, or the student genuinely never appeared. The
report cannot tell those apart, so it stops pretending it can. Reporting the unknown case
as a no-show would quietly convert "my phone never reconnected" into "your student did not
show up" — a claim about a family, made from missing data.

**The email names each pending student and lesson** and says what to do: open the rinkside
app with signal to send queued check-ins, or record them on the lesson list. It
is the coach's only nightly prompt — no push notification is sent.

`PENDING` is a **bucket in the report, derived from `seatStatus`**, not a stored seat state.
**The 9pm job writes nothing to the table** — no status and no
amount. The absence of a recorded outcome *is* the pending state, and
once a queued outcome replays the seat simply leaves that bucket.

**The report is a snapshot, not a correction.** It states what the server knew at 9:00pm.
A check-in that replays at 10pm updates the seat but does not regenerate or re-send the
report — so a pending count that stays high across several days is the coach's signal that
a phone is not syncing.

**Report archival (S3).** Each daily report is persisted to a private S3 bucket keyed by coach and date:

```
s3://bladebook-reports/coach=<coachId>/date=<yyyy-mm-dd>/report.json
```

- `report.json` is machine-readable (per-student checked-in / no-show / pending breakdown) so it can later feed the Phase-2 coach analytics dashboard — queryable directly with **Athena**, no DynamoDB load.
- The bucket is **private** (Block Public Access on, no public policy), encrypted with **server-side encryption using AWS Key Management Service (KMS) keys (SSE-KMS)**, with a **lifecycle policy**. See §7 — some of that data is about minors.

### 6.5 Schedule change → lesson times added, removed, cancelled and re-priced → notification

**First, a recent sign-in**. A schedule save is the most destructive action in the system, so `api-coach` refuses it unless the coach typed their password in the last 15 minutes. The preview is not guarded.

```mermaid
sequenceDiagram
    participant C as Coach (website)
    participant Cog as Cognito
    participant API as api-coach λ
    C->>API: preview a schedule change
    API-->>C: the impact preview - not guarded
    C->>API: save the change
    API->>API: check auth_time in the token -<br/>when the coach last typed their password, not reset by a token refresh
    alt signed in within the last 15 minutes (configurable)
        API->>API: carry on with the save
    else older
        API-->>C: refused - recent sign-in needed
        C->>Cog: enter the password, plus the MFA (multi-factor authentication) code if it's on
        Cog-->>C: fresh tokens - new auth_time
        C->>API: the website retries the save
        API->>API: carry on with the save
    end
```

**Then the save itself:**

```mermaid
sequenceDiagram
    participant C as Coach
    participant API as api-coach λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant X as Schedule change λ
    participant N as Change notifier λ
    C->>API: POST /schedule/preview
    Note over API: one shared evaluator compares the lesson times the old schedule makes<br/>with the new ones - add, remove, cancel or re-price
    API-->>C: "47 lessons cancelled, 14 re-priced $50→$60" — confirm?
    Note over C: a price change of 50% or more, up or down: a warning<br/>tops the preview and Accept stays off until the coach<br/>ticks "I've checked the new price"
    C->>API: PUT /schedule
    Note over API: refused unless the coach signed in<br/>within the last 15 minutes
    API->>DB: write default / date overrides - scheduleVersion + 1 on SCHEDULE#35;DEFAULT
    DB->>Bus: (stream) ScheduleChanged
    Bus->>X: route — batchId derived from the stream event id
    X->>DB: claim CHANGEBATCH, attribute_not_exists(SK)
    alt claim succeeds
        Note over X: fresh run — header planStatus = WRITING
    else header already exists
        Note over X: resume — write only the missing records
    end
    X->>DB: Query LESSON#35; and SEAT#35; in the affected range — the same evaluator<br/>sorts each lesson time into unchanged / add / remove / cancel / re-price
    X->>DB: write the whole plan - a CANCELLED#35; line per seat, a REPRICED#35; line per seat whose share changes,<br/>executionStatus = PLANNED, then planStatus = COMPLETE (no lesson time or seat is touched before this).<br/>Adding or removing an open lesson time is part of the save, not a batch line
    loop each step - batch lines, plus the save's adds and removes
        X->>DB: re-check against the current schedule, lesson time and seats
        alt no longer applies
            X->>DB: mark it SKIPPED with its skippedReason
            Note over X: a cancellation SKIPPED as LESSON_PASSED → the coach is told
        else add
            X->>DB: put LESSON#35; OPEN, stamped with the new scheduleVersion
        else remove
            X->>DB: delete LESSON#35; only if lessonStatus is still OPEN,<br/>or a HELD time the new schedule no longer makes
            Note over X: booked since the preview - the step becomes a cancel<br/>in the same batch, and the family gets the ordinary cancellation email
        else cancel
            X->>DB: TransactWriteItems — each seat moves to its CANCELLED#35; line, EXECUTED,<br/>and the lesson time is deleted, all or nothing
        else re-price
            X->>DB: set the lesson time's priceMinor under rules, mark EXECUTED -<br/>every share follows it, nothing is written on the seats
        end
    end
    X->>DB: mark the batch header EXECUTED — last
    Note over X,Bus: the consumer does not emit — the header<br/>reaching EXECUTED drives the notifier down the CDC path
    DB->>Bus: (stream) LessonsChanged — Pipe filter matches only<br/>the header's transition to EXECUTED
    Bus->>N: route (one event per batch)
    N->>DB: read the batch's EXECUTED lines, group by client
    loop each client not yet SENT
        N->>N: SES email (SMS is Phase 2)
        N->>DB: stamp notificationStatus on that client's lines
    end
```

**A schedule save changes stored lesson times**. The preview compares the
lesson times the old schedule produces with the ones the new schedule produces, and sorts
each into **add, remove, cancel or re-price**. Preview and execution share one evaluator in
`core/`.

- **Add** puts a new `OPEN` lesson time.
- **Remove** deletes an `OPEN` lesson time **only if it is still `OPEN`**. A **held** lesson time
  the new schedule no longer produces is removed too; one it
  still produces stays held. If a family booked
  it after the preview, that step becomes a **cancel** in the same batch, and the family gets
  the ordinary cancellation email (MVP rule).
- **Cancel** moves every seat to a `CANCELLED#` line and deletes the lesson time. The client
  is told the lesson is cancelled and given a link to book a different time; the system never
  guesses a replacement.
- **Re-price** sets the lesson time's new `priceMinor`, following the re-pricing rules (below). That is the
  only write: every share follows it, because shares are always worked out from the lesson
  time. A `REPRICED#` line is written per seat whose share changes, for the email.

**The batch records only what affects a family**: cancel and re-price lines, one
per seat (`CANCELLED#…#<seatKey>`, `REPRICED#…#<seatKey>`). Adding or removing an *open* lesson
time isn't a batch line; it is part of the save.

**Every lesson time records the `scheduleVersion` that made it.** The version lives on the
`SCHEDULE#DEFAULT` item and goes up on every save, default or temporary. A booking and a schedule
save both change the same lesson-time record, so a booking cannot land on a time the
new schedule removed.

**The notifier fires once per batch, when the batch is finished**. Each
`CANCELLED#` line carries two separate states: `executionStatus` (`PLANNED` → `EXECUTED`, or
`SKIPPED` if its seat was already gone) and `notificationStatus` (has anyone been told).
Triggering on a line write would either tell families before their seat was cancelled, or
split one client's cancellations across several messages. Triggering on the header means
nobody is told about a cancellation that has not happened, and each client gets one
complete message. The cost is that notification waits for the whole batch to run.

**Recovering from failure**:

- **Every key comes from the triggering event** — the batch ID and the header's timestamp
  from the stream record — so a retry can only resume, never start a second batch.
- **The header carries `planStatus`**: `WRITING`, then `COMPLETE`. No lesson time or seat is
  touched until the whole plan is written; a resume on `WRITING` fills in only the records
  that are missing.
- **Every step is re-checked against the current schedule, lesson time and seats before it is
  carried out**, and marked `SKIPPED` with a reason if it no longer applies — the seat is gone,
  the coach has since changed the schedule again, or the lesson's time has passed. Two batches
  in flight therefore end at the coach's latest intent. A cancellation skipped because the
  lesson has passed is the one unrecoverable case: the family was never told, so the coach is.
- **When retries run out, the consumer's dead-letter queue pages**, and the owner runs
  **`reconcile-schedule --coach <id> [--dry-run]`** instead of redriving: it first finishes the
  coach's unfinished batches, then checks the current schedule against every upcoming lesson
  time and fixes what doesn't match. It is also the recovery for an event lost outright.
- **A nightly drift check** runs the same checks for every coach with lessons in the next 30
  days. A batch stuck for over an hour it hands to `consumer-schedule-change` to finish, paging
  only if that fails; a lesson that should have been cancelled pages; outstanding
  re-prices go to the dashboard. It writes nothing to the table itself.
- **The coach website shows the change's status** — applying, emailing families, done, or
  *"we're having trouble applying this change"* after an hour — read from the batch header
  (in MVP).
- **Other consumers' dead-letter queues** are replayed, discarded or re-run for their date
  with `redrive-dlq --function <name> [--dry-run]`. Scheduled jobs'
  triggers carry their target date, so a re-run works on that date. The operator's procedure
  is `docs/runbooks/reconcile-schedule.md`.

**A booked lesson time that still fits but whose block's price changed is re-priced**
(on the lesson time). An upcoming lesson follows the coach's current price;
a past lesson never changes, and (Phase 2) a
student's personal price override is left alone. **Increases** apply only to lessons beyond
the lesson time's `requiredNoticeHours`, and the preview tells the coach which nearer lessons
keep the old price; **decreases** apply to every upcoming lesson. The missed-lesson fee
follows the same rules. After a re-price, every share follows the new price
(`priceMinor ÷ shareCount`, same cent rule), since no amount is copied onto a seat other than the late-payment fee.
A lesson marked paid in advance and then re-priced would show the new amount, not what was
paid; that case isn't designed for. Each family gets one message per batch covering cancellations and price
changes together — a decrease framed as good news. **A large price change triggers a warning
at the top of the preview that the coach must tick to acknowledge** before Accept enables;
it shows when a price changes by 50% or more of the old price, up or down.

**The preview is mandatory.** Families can book only three months ahead, but a
series can run 12 months past its first date, and lesson times are stored about 15 months
ahead. Nothing else bounds how much one save can destroy. The preview is advisory — the
authoritative record is always the batch the consumer writes. A save rewrites up to a year
of lesson times in the background — a few thousand writes, pennies.

**It covers default changes as well as temporary ones**. A default
change is the more dangerous of the two: it governs every date without an override, so
with 12-month series behind it, one save can reach a year out. A temp is bounded by its own
range. The preview also states how long the schedule runs — until the end date for a temp,
indefinitely for the default — and that accepting will send cancellation emails.

**The odd-cents warning**. When a block allows 2 or more skaters and its price
doesn't split evenly, the editor warns: "Split 2 ways, $45.01 is $22.51 and $22.50. One
family will pay a cent more." It shows whenever the price or the skaters-per-lesson changes,
and the coach can still save.

### 6.6 Direct cancellation

Client- and coach-initiated cancellations write the **same** `CHANGEBATCH#` and
`CANCELLED#` records as the schedule-driven path above, tagged with `cancelledBy`. A
single-lesson cancellation is a batch of one. **Cancelling moves a seat, it doesn't keep it**:
the seat is deleted and its `CANCELLED#` line written in one transaction, which
leaves the seat's key free for the same skater to book that time again. The lesson time's
`seatsTaken` drops, and the lesson time **reopens** (`OPEN`) when its last seat goes — unless
the coach holds it. The notifier trigger is the same too: the header is marked `EXECUTED`
last, and a single-lesson cancel writes header, line, seat delete and lesson-time update in
one transaction, already `EXECUTED`. Two differences from §6.5:

- **No `ScheduleChanged` event and no conflict re-evaluation** for a family's cancel or a coach's
  single lesson: they never alter `SCHEDULE#DEFAULT` or any `SCHEDULE#DATE#` item, so only seats and
  lesson times move. *A coach's whole day or rest of the week is the exception (I24): it is time off, so it writes `SCHEDULE#DATE#` items and goes through the schedule change
  (below).*
- **The notification direction depends on the actor.** A coach cancelling notifies each
  affected client, once per batch. A **client** cancelling notifies the **coach** only when it is
  inside the coach's notice period (`requiredNoticeHours`) — the
  client already knows.

A coach cancelling **one lesson** is asked whether to **release** the time for rebooking (every
seat moves to its line and the lesson time goes back to `OPEN`) or **hold** it (the lesson time
becomes `HELD`, with no seats).

**A coach cancelling a whole day or the rest of the week makes it time off** (I24). Those dates become a time off named **"Cancelled"** (from today on,
for the week), or, inside a special schedule, that schedule's times are switched off on those dates.
There is no release-or-hold question and nothing is held: the times leave the booking page. The
schedule change (§6.5) then cancels the booked lessons in one planned batch, in the same request,
recorded as a schedule change (`cancelledBy = SCHEDULE_CHANGE`,
`batchSource` `DAY` or `WEEK`), so families get the schedule-change email, worded as a cancel when it only cancels (I35), and a batch that stops part-way is finished like any schedule
change. Lessons that have started, and seats already `CHECKED_IN` or `NO_SHOW`, are never cancelled.

**A family cancelling a shared lesson is leaving it**. Their seat moves to its
line. If they leave in time, the lesson time records a **pending leave** asking the staying
family to keep or cancel; if late, nothing is asked. The other family's seat isn't touched
either way — see §6.9. The inviting family's cancel ends an invited seat still `INVITED` as
`WITHDRAWN` in the same transaction: it is their own record, and nobody else is paying yet.
Once the invited family has accepted, the seat is `BOOKED` and theirs, and the
cancel is an ordinary leave of a shared lesson, in time or late.

**A coach cancels from two surfaces**: the week view on the website, and the
rinkside check-in page, also through `api-coach`. The page has a cancel section and a cancel action on each
lesson in the check-in list. Both cancel **one lesson, a whole day or the rest of the week** and
nothing in between (lessons on different days are cancelled one by one).
**Only a single lesson asks release or hold**, because a hold is permanent; a day or the week is
time off (I24). Both surfaces write the same records and share the same preview. **A cancel
from the rinkside check-in list always confirms, even for a single lesson** — the button sits
beside check-in and no-show, and a cancel cannot be undone.

**A client can also reduce a recurrence's frequency**: `intervalWeeks` may only
increase, and the dates that fall off the new interval are cancelled as one batch.
Recurrence management is subtractive only — it never books a lesson time. **While a series
is shared**, only *cancel one lesson* and *cancel the series* are offered (§6.9).

**Both paths, step by step**:

```mermaid
sequenceDiagram
    participant F as Family (web)
    participant C as Coach (website or rinkside)
    participant AC as api-client λ
    participant AK as api-coach λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant N as Change notifier λ
    participant SES as SES
    participant SNS as SNS
    alt family cancels
        F->>AC: cancel one lesson, or a recurrence change —<br/>end earlier, reduce frequency, cancel all future
        Note over F,AC: confirm first - MVP wording "Bookings cancelled within 24 hours may incur<br/>a late cancellation fee". A recurrence change also names<br/>each occurrence inside requiredNoticeHours
        AC->>DB: CHANGEBATCH#35; header cancelledBy = CLIENT, each SEAT#35; moved to a CANCELLED#35; line<br/>(cancelledBy, cancelledAt, noticeHours) if clientId = caller,<br/>seatsTaken drops, lesson time OPEN when its last seat goes
        Note over AC,DB: a shared lesson - in time, the lesson time records a pending leave<br/>(keep or cancel?) - late, nothing is asked (§6.9)
        Note over AC,DB: the other seat still INVITED - the caller's own invitation, so the cancel ends it<br/>WITHDRAWN in the same transaction (invitedByClientId = caller).<br/>Once accepted it is BOOKED and theirs - the cancel is an ordinary leave.<br/>The other family's seat is never touched
        Note over AC,DB: a late line gains payment fields and GSI3, owed at the seat price<br/>at the coach's discretion
    else coach cancels
        Note over C: rinkside with no signal - cancel is disabled,<br/>"Cancelling needs a connection"
        C->>AK: cancel one lesson - release or hold<br/>(a day or the rest of the week is time off instead, I24: see §6.5)
        opt more than one lesson, or any cancel from the check-in list
            AK-->>C: preview or confirmation - names the lessons,<br/>says families will be emailed
            C->>AK: accept
        end
        Note over AK: skip lessons already started, CHECKED_IN or NO_SHOW
        AK->>DB: header cancelledBy = COACH, every seat moved to a CANCELLED#35; line, and per lesson time<br/>release = back to OPEN, hold = lessonStatus HELD with no seats
    end
    Note over AC,DB: one lesson - header, lines, seat deletes and lesson-time update in one transaction,<br/>all EXECUTED. Several - one transaction per lesson time, header marked EXECUTED last
    DB->>Bus: (stream) LessonsChanged - the header reaching EXECUTED
    Bus->>N: route (one event per batch)
    N->>DB: read the batch header and its EXECUTED lines
    alt cancelledBy = COACH
        loop each affected client not yet SENT
            N->>SES: one email - lessons cancelled, link to book another time,<br/>Reply-To the coach (client SMS is Phase 2)
            N->>DB: stamp notificationStatus on that client's lines
        end
    else cancelledBy = CLIENT, inside requiredNoticeHours
        N->>SES: email the coach
        opt coach ticked smsCancellationAlerts (MVP)
            N->>SNS: one text to the coach pointing to the email (not built yet)
        end
        N->>DB: stamp notificationStatus
    else cancelledBy = CLIENT, with enough notice
        Note over N: the coach is not told. A shared lesson's staying family gets<br/>"now private - keep or cancel", once for the batch (§6.9)
    end
```

### 6.7 Client registration and coach approval

A family looks up one or more coach codes before it has an account, signs up on BladeBook's own sign-up steps (the browser talks to Cognito directly), then registers. The codes are resolved again in the family's own session, the family's partition is written, and a `PENDING` `STUDENT#` item goes to each coach. The coach accepts or declines through `api-coach`, which writes only the `STUDENT#` item; `consumer-student-link` mirrors the change onto the family's link item, and on a decline sends the decline email and then deletes it, so an email SES doesn't accept is retried.

```mermaid
sequenceDiagram
    participant F as Family (web)
    participant Cog as Cognito
    participant PC as auth-post-confirmation λ
    participant API as api-client λ
    participant DB as DynamoDB
    participant AC as api-coach λ
    participant Bus as EventBridge
    participant SL as Student link sync λ
    participant SES as SES
    F->>API: look up coach code, before sign-in — WAF 20 per 5 min
    API->>DB: GetItem CODE#35;<coachCode> under the code-lookup role —<br/>coachId, name and photo only
    API-->>F: "Code found — you're signing up with Dana"
    Note over F: one or more coach codes
    F->>Cog: create account (email + password), verify the email -<br/>on the BladeBook form, straight to Cognito
    Cog->>PC: post-confirmation trigger - signed up through the family app client
    PC->>Cog: add to the Client group
    F->>Cog: refresh tokens - they now carry Client
    F->>API: register — SELF or GUARDIAN, skaters, which skater goes with which coach
    API->>DB: resolve every code again in the clientId-only session
    API->>DB: write own partition — PROFILE, SKATER#35;<studentId> per skater,<br/>a link per skater per coach, PENDING, with the coach's name
    loop each coach, in a session tagged with that coach
        API->>DB: put STUDENT#35;<studentId> PENDING under COACH#35;<coachId>
    end
    API-->>F: "Waiting for Coach Dana's approval" — sees nothing of the coach,<br/>cannot book
    alt coach accepts
        AC->>DB: STUDENT#35; studentStatus = ACTIVE — only that item
        DB->>Bus: (stream) StudentChanged
        Bus->>SL: route
        SL->>DB: set status ACTIVE on the link item, if it exists
        Note over F,DB: about a second later the family's session for this coach is ACTIVE —<br/>schedule readable, booking allowed
    else coach declines
        AC->>DB: DeleteItem STUDENT#35; — an application delete, not TTL
        DB->>Bus: (stream) StudentChanged — removal, old image carries the contents
        Bus->>SL: route
        SL->>DB: GetItem coach profile (Reply-To)
        SL->>DB: claim declineEmailAt on the link (only for the sign-up it answers)
        SL->>SES: decline email — "the coach does not have availability<br/>to take on new students"
        SL->>DB: delete the link item - after the email
        Note over F: the client account is kept, even with no students
    end
```

### 6.8 Family changes reach every coach

A family edits its profile or a skater in its own partition only. `FamilyChanged` triggers `consumer-family-sync`, which copies the fields onto every coach's `STUDENT#` record for that family, about a second later. For a new skater it also issues the `SKATERCODE#` share code. A skater's name change also updates `studentName` on their upcoming seats; `consumer-invite`, reacting to those seat changes, then refreshes `partnerName` on the seats sharing a lesson with them.

```mermaid
sequenceDiagram
    participant F as Family (web)
    participant API as api-client λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant FS as Family sync λ
    F->>API: edit contact details or smsOptIn, or a skater —<br/>name, skatingOrg, registrationNumber
    API->>DB: UpdateItem own partition only — CLIENT#35;<cognitoSub> PROFILE<br/>or SKATER#35;<studentId>
    API-->>F: saved
    DB->>Bus: (stream) FamilyChanged — PROFILE or SKATER#35; modified
    Bus->>FS: route (idempotent, with a dead-letter queue)
    FS->>DB: GetItem and Query the family's partition —<br/>the changed item and its STUDENT#35;<coachId>#35;<studentId> links
    loop each coach the family's skaters are with
        FS->>DB: UpdateItem COACH#35;<coachId> / STUDENT#35;<studentId> — copy the fields
        opt the skater's name changed
            FS->>DB: update studentName on the skater's upcoming SEAT#35; items
            Note over FS,DB: consumer-invite reacts to those seat changes and refreshes<br/>partnerName on the seats sharing a lesson with them
        end
    end
    Note over FS,DB: lag is about a second — a reminder in that window<br/>uses the old phone
    opt a new SKATER#35; item
        FS->>DB: put SKATERCODE#35;<shareCode>, attribute_not_exists(PK) so codes are unique
        FS->>DB: copy shareCode onto the SKATER#35; item
    end
    Note over DB,Bus: a studentName change on STUDENT#35; also raises StudentChanged —<br/>consumer-student-link mirrors it onto the link item
```

### 6.9 Shared lesson by invitation

A shared lesson is a lesson time with **two seats**. Neither family owns it.
behaviour rules hold — share codes, the invited family confirming while signed in,
siblings, coaches seeing every skater — through the shared-lesson mechanism described below. Only a skater
`ACTIVE` with the coach can be invited or added as a sibling; the consent-link roster
join, the warning and the banners are Phase 2.

**No family's action writes another family's records, except answering an invitation addressed to their own skater**. The
price is stored once, on the lesson time; a leave is recorded on the lesson time; the partner
fields and the other read-only copies on seats are written by `consumer-invite`; and an invited seat is the inviting family's record
until the invited family accepts it. So the rule that a family writes only its own records
needs no exception for shared lessons.

**Inviting, at booking**. Family A gives skater B's share code in the share box
while booking (§6.1). The share-code record gives only B's `studentId` and display name. The
same transaction adds an **invited seat** for B: `seatStatus = INVITED`, B's `studentId` and
display name, `inviteId` and `invitedByClientId`. It has **no `clientId`** yet. About a second
later `consumer-invite` adds the read-only `invitedClientId` and Family B's GSI1 keys, so the
invitation shows on Family B's Home and My bookings before they accept.

**Only a skater `ACTIVE` with the coach can be invited or added as a sibling**. The
booking transaction holds a `ConditionCheckItem` on `COACH#<coachId>/STUDENT#<studentId>`,
`studentStatus = ACTIVE` and `attribute_not_exists(bookingBlockedAt)`, with
the same check on the booking skater's own item; a failed check fails that date's transaction.
It needs no
policy change: `client-tenant` already allows `ConditionCheckItem` in the coach's partition.


**The share-check** tells the booking page as soon as the code is entered.
`POST /api/client/share-check` on `api-client`, with `{ shareCode, coachId }`, answers
`200 { displayName, onCoachRoster, bookable }`, or `404` if the code doesn't exist. The sender comes from
the verified token, never the body, and must have a skater `ACTIVE` with that coach; anything
else is the ordinary 404. `api-client` resolves the code to B's `studentId` (never returned),
then reads `COACH#<coachId>/STUDENT#<studentId>` with `Select = SPECIFIC_ATTRIBUTES` and the
projection `studentStatus` and `bookingBlockedAt`, in the family's tagged session. `bookable: false`, for a
skater whose family is blocked, shows *"Problem with booking for Mia R. Please have them reach out to Coach
Dana."* and nothing more. `onCoachRoster` is true only for
`ACTIVE`; a `PENDING` skater and one the coach has never had both answer false, so the response
doesn't say whether a request is waiting. The firewall's code-lookup rule (20 per 5 minutes, shared with sign-up and the coach-code lookup) covers the route,
and it writes an access-log line. It is advice for the screen: the
transaction's check stays the authority. When the answer is false, the share step shows
*"Mia R. isn't one of Coach Dana's students yet. Mia's family can sign up with Coach Dana's
code, and once Coach Dana accepts Mia you can share a lesson."* and nothing is booked.
**Book stays disabled** while the share-code box has anything in it, until the share-check for
that exact code and coach answers `onCoachRoster: true`. A check
in flight, a failed or rate-limited check, and a changed code or coach all keep it off; clearing
the box allows a private booking.

- **The invited seat holds the place at once.** Nobody can join without an invitation anyway.
- **Family A pays the full price until B joins.** An `INVITED` seat doesn't count in the
  lesson time's `shareCount`, which stays 1.
- **One invitation covers a whole series:** each date gets its own invited seat with the
  same `inviteId`.
- **Siblings:** added directly, `BOOKED`. A sibling not yet accepted is shown as **not
  available to add until Coach Dana accepts them**, and can't be picked. No invitation.
- **The invitation email** goes to Family B. `consumer-invite` sends it,
  reacting to the seat change. It also sends every outcome email: joined,
  declined, withdrawn and expired ("no longer available").
  "Now private: keep or cancel" (`share-other-cant-make-it`) comes from the change notifier instead (see *Leaving a shared lesson*, below; G-38).

**Who owns the invited seat**. It is **Family A's** record until Family B accepts.
Family B reaches it through the emailed link, Home or My bookings.

- **Accepting is Family B's own write**, always after the write link check on their skater
  (`ClientLinks.requireActive`). Its condition:
  the seat has **no `clientId`**, is `INVITED`, and its `studentId` is the caller's skater. It
  sets the seat's `clientId` to Family B and moves it on (below). From then on it is theirs,
  like any seat.
- **Declining** is Family B's response too, under the same condition (no `clientId`, `INVITED`,
  `studentId` = the caller's skater): the seat moves to `SEATEND#` with `seatOutcome =
  DECLINED`.
- **Withdrawing** is Family A's, and only while the seat is `INVITED` (`invitedByClientId` = the
  caller). Once Family B has accepted, the seat is `BOOKED` and theirs, like any seat.
- **If Family A cancels their own seat** while the invited seat is still `INVITED`, nobody else
  is paying yet, and it is Family A's own record, so **their cancel ends it** as `WITHDRAWN` in
  the same transaction. Once Family B has accepted, the seat is `BOOKED`, and Family A's cancel
  is an ordinary leave of a shared lesson, in time or late.
  `consumer-invite` never ends a seat — it only copies.

**Joining**. Family B confirms on the signed-in page. **Each date is one
transaction**, so a series joins lesson by lesson and Family B gets the dates that work.

- **Accepted:** after `requireActive`, B's seat goes `INVITED → BOOKED`, if the lesson hasn't
  started, and the lesson time's `shareCount` goes up by one. Nothing on Family A's seat
  changes; both shares follow from the new `shareCount`. A skater no longer `ACTIVE` with the
  coach (in MVP, one the coach declined since the invitation) is refused with
  ordinary "no longer available" message.
- **Declined** (by Family B, under the accept condition), **withdrawn** (by Family A, or by
  Family A's own cancel while still `INVITED`) or **expired** (the lesson starts first): the seat
  moves to `SEATEND#`, `seatsTaken` drops, and the lesson stays private at the full price.

**Each family sees the other skater through its own seat.** `partnerName` + `partnerStatus`
on each seat show the *other* skater's display name and status. **`consumer-invite` writes
them**, reacting to seat changes, about a second later — never either family's request.
It keeps two more read-only copies the same way: `invitedClientId` and GSI1 keys
on the invited seat (the invitation, for the invited family), and `choiceAnswerBy` on the
staying seat (the question, for the staying family — a copy of the pending leave's `answerBy`,
cleared once answered). The lesson time's pending leave stays the authority; the copies are for
reading. Each family still reads only its own seats, so the database keeps every other
seat's name out of a family's reach, and still sees who it shares with.

**Price shares**. **The total price is on the lesson time** (`priceMinor`), and
only there. **Each skater's share is worked out, not stored:** `priceMinor ÷ shareCount`, with
odd cents one each to the earliest skaters in the lesson time's `joinOrder` (the skater IDs
sharing the price, earliest first; a joiner is appended): $45.01 for two is $22.51 and $22.50.

- **`shareCount`** is the number of skaters the price is split between. It goes up by one when
  a skater joins or fills a freed place, and becomes 1 at once when the other skater leaves in
  time (I36). **A late leave doesn't change it**, so the
  staying skater keeps paying their share.
- **`joinOrder` follows the same moves.** After an in-time leave the leaver stays in it until
  the staying family answers; Keep sets it to the remaining skaters. A late leaver stays in
  both `joinOrder` and `shareCount`, so the odd cent may sit with them.
- **No amount is ever copied onto a seat.** Everything that shows what a skater owes works it
  out from the lesson time: the booking and cancel pop-ups, My bookings, the payment reminder,
  the coach's Payments page and unpaid list, the weekly unpaid reminder and the
  financial page's gross. Check-in, no-show and marking paid or waived write no
  amount, and the 9pm report job writes nothing to the table (§6.4). The one exception is the
  late-payment fee, stored when added; late attendance on a line past its days writes the fee.
 A past lesson's share
  can't change — price changes never reach past lessons and nobody joins or leaves
  once a lesson has started — so working it out gives the same answer every time.
- **A re-price** changes only the lesson time's `priceMinor`, and every share
  follows it. A lesson marked paid in advance and then re-priced would show the new amount,
  not what was paid; it isn't designed for. A `REPRICED#` line is written per
  seat whose share changes, for the email (§6.5).

**Inviting and joining, step by step:**

```mermaid
sequenceDiagram
    participant A as Family A (web)
    participant API as api-client λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant Inv as Invite λ
    participant SES as SES
    participant B as Family B (web)
    A->>API: POST /api/client/share-check { shareCode MIA-4K7QX, coachId }<br/>(only on a time with maxSkaters ≥ 2) - WAF share-code rule, 20 per 5 min
    Note over API: the sender comes from the verified token and must have a skater ACTIVE<br/>with that coach - anything else, or an unknown code, is the ordinary 404
    API->>DB: GetItem SKATERCODE#35;<shareCode> - studentId (never returned) and display name
    API->>DB: GetItem COACH#35;<coachId> / STUDENT#35;<studentId> - projection studentStatus and bookingBlockedAt,<br/>in the family's tagged session - and an access-log line
    alt Mia is ACTIVE with the coach, and her family isn't blocked
        API-->>A: 200 { displayName "Mia R.", onCoachRoster true, bookable true }
    else ACTIVE, but her family is blocked for an overdue balance
        API-->>A: 200 { displayName "Mia R.", onCoachRoster true, bookable false }
        Note over A: "Problem with booking for Mia R. Please have them reach out to Coach Dana."<br/>and nothing more - nothing is booked
    else PENDING, or never the coach's - the same answer
        API-->>A: 200 { displayName "Mia R.", onCoachRoster false, bookable false }
        Note over A: "Mia R. isn't one of Coach Dana's students yet. Mia's family can sign up<br/>with Coach Dana's code, and once Coach Dana accepts Mia you can share a lesson."<br/>Nothing is booked
    end
    A->>API: book with the share code (§6.1)
    loop each date - one transaction per date
        API->>DB: lesson time OPEN → BOOKED, seatsTaken 2, shareCount 1 + Family A's seat BOOKED<br/>+ Mia's seat INVITED (inviteId, invitedByClientId = Family A,<br/>no clientId - Family A's record until accepted)<br/>+ ConditionCheckItem on Mia's STUDENT#35;, studentStatus = ACTIVE and not blocked,<br/>and on Family A's own skater, not blocked - the authority
    end
    API->>DB: the BOOKED#35; marker, listing the request's seats (after every date)
    DB->>Bus: (stream) each seat written INVITED (SharedLessonChanged)
    Bus->>Inv: route
    Inv->>DB: read-only copies - partnerName and partnerStatus on both seats,<br/>invitedClientId + Family B's GSI1 keys on Mia's seat (shows on their Home and My bookings)
    DB->>Bus: (stream) the marker (SharedLessonChanged)
    Bus->>Inv: route
    Inv->>DB: the same copies for every date the marker lists
    Inv->>SES: email Family B - one invitation for every date, a series as one line (texts are Phase 2)
    B->>API: open the link, Home or My bookings, signed in - confirm page shows Mia's clashes
    B->>API: Go ahead
    Note over API: ClientLinks.requireActive on Mia - accepting is Family B's<br/>own write, conditioned on no clientId, INVITED, studentId = Mia.<br/>Mia no longer ACTIVE (the coach declined her since) - "no longer available"
    loop each date - lesson by lesson
        API->>DB: Mia's seat INVITED → BOOKED if the lesson hasn't started,<br/>clientId = Family B, and the lesson time's shareCount + 1, Mia added to joinOrder.<br/>Family A's seat is not touched
    end
    API->>DB: the JOINED#35; marker, listing the dates joined (after every date)
    DB->>Bus: (stream) the seat changes
    Bus->>Inv: route
    Inv->>DB: refresh partnerName and partnerStatus on both seats, about a second later
    DB->>Bus: (stream) the marker (SharedLessonChanged)
    Bus->>Inv: route
    Inv->>SES: email both families - "joined", one each for every date, a series as one line
    opt Family A cancels their own seat while Mia's is still INVITED
        API->>DB: Family A's own transaction also ends Mia's seat - SEATEND#35; WITHDRAWN,<br/>then an ENDED#35; marker after its dates
        DB->>Bus: (stream) the ENDED#35; marker
        Bus->>Inv: route
        Inv->>SES: email Family B - "withdrawn"
    end
    Note over A,B: once Mia has joined, her seat is BOOKED and Family B's - Family A's cancel<br/>is an ordinary leave, in time or late
    Note over B,API: declining - Family B's response under the accept condition → SEATEND#35; DECLINED
    Note over A,B: declined, withdrawn, or the lesson starts first - Mia's seat moves to SEATEND#35;<br/>(seatOutcome, endedAt, endedBy), seatsTaken drops, the lesson stays private at the full price,<br/>or reopens if no seat is left. A lesson that starts first is the hourly sweep's EXPIRE (§6.10)
    Note over Inv,B: consumer-invite sends each outcome email - joined, declined, withdrawn,<br/>expired ("no longer available")
```

**Leaving a shared lesson**. Either family, the same rules. One transaction per
date:

- **In time** (outside the notice period): the leaver's seat moves to a `CANCELLED#` line and
  `seatsTaken` drops, and **`shareCount` becomes 1: the staying skater's lesson is private at the
  full price at once** (I36). The **lesson time** records a **pending leave** — `leaveId`, `leftStudentId`,
  `leftAt`, `stayingStudentId` and `answerBy` — with no deadline for the sweep. `consumer-invite`
  copies the `answerBy` onto the staying seat as `choiceAnswerBy`, and marks it a **freed place**,
  so their screens show *Keep or cancel?* reading only their own seat.
- **Late** (inside the notice period): the leaver's line is owed at their share of the
  lesson — half, for two, charged at the coach's discretion. `shareCount` doesn't change,
  so the staying skater keeps paying their share, and isn't asked anything.

**The answer-by time** is whichever comes first: the start of that lesson's notice period, or
**7 days after the leave**. It applies to one-off cancels and to cancelling the series, so
nothing waits more than a week.

**The staying family is told, and answers:**

- **Keep it** → their own write to the lesson time: the pending leave is cleared and `joinOrder`
  becomes the remaining skaters (the price is already the full price).
- **Cancel with no charge** → their own seat becomes a `CANCELLED#` line and the pending leave
  is cleared. The lesson time reopens (`OPEN`) when its last seat goes.
- **No answer by `answerBy`** → **the lesson stays booked at the full price.** The card stops
  showing, worked out from the clock; nothing runs (I36).

The "now private: keep or cancel" email (`share-other-cant-make-it`) is always sent, by the change notifier from the leaving
family's batch. There is no "cancelled, no answer" email.

**Changing a shared series**. While a series is shared, a family can only
**cancel one lesson** or **cancel the series** (all future lessons, not today's).
*End earlier* and *make less frequent* are hidden. A series counts as shared while **any future
lesson in it has another skater, joined or invited**. Once none does, both come back; filling a
freed date makes it shared again until that lesson is over.

**The staying family's card** is built from **their own seats**: every
seat with `choiceAnswerBy` set is a remaining date — freed by the other skater leaving in time,
not yet answered, and still waiting (not started, answer-by not passed, not cancelled by the
coach). Who left comes from `partnerName` with `partnerStatus = LEFT`; the full price from the
lesson time's `priceMinor`. Grouping by `recurrenceId` gives one card per series. Families never
read the pending leave; Keep's write to the lesson time is conditioned on the pending leave still
naming their skater.

- **One freed date** gets the ordinary card: keep at full price, or cancel with no charge.
- **More than one** gets one card for the series, listing each date with its answer-by and
  the totals, with **Keep all remaining dates**, **Cancel all remaining dates** (confirmation
  first: "No charge. This can't be undone.") and a keep-or-cancel choice per date.
- **Cards merge per series:** dates still waiting from earlier one-off cancels by the same
  skater join the series card, each keeping its own answer-by.
- **Keep all and cancel all** run one transaction per date, each re-checked first. A date that
  has started, or was already answered or cancelled, is skipped and listed as no longer
  available.
- Cancelling all sends the family one email listing the dates, from the change notifier. The
  coach isn't emailed: none of these cancellations is late.

**A freed place can take a new skater**. As soon as the other skater leaves in time,
**Invite a skater** appears on it in My bookings — only there; otherwise sharing is offered only
while booking. It works like inviting at booking: a new invited seat holds the place, and the
staying family pays the full price until the new skater joins, then `shareCount` goes up and
both pay their share. **It covers that one lesson only** — never a series. The new skater goes
through the same steps: must already be `ACTIVE` with the coach, accepts, joins.

**Leaving and answering, step by step:**

```mermaid
sequenceDiagram
    participant L as Leaving family (web)
    participant API as api-client λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant S as Staying family (web)
    participant Inv as Invite λ
    participant N as Change notifier λ
    participant SES as SES
    L->>API: cancel one lesson, or cancel the series
    loop each date - one transaction per date
        alt in time - outside the notice period
            API->>DB: leaver's seat → CANCELLED#35; line, seatsTaken drops<br/>+ the lesson time records a pending leave (leaveId, leftStudentId, leftAt,<br/>stayingStudentId, answerBy) - no deadline for the sweep.<br/>shareCount = 1 - the staying skater's lesson is private at the full price at once (I36)
            Note over API,DB: answerBy = the start of the notice period,<br/>or 7 days after the leave, whichever comes first
            DB->>Bus: (stream) the lesson time's pendingLeave changed
            Bus->>Inv: route
            Inv->>DB: copy answerBy onto the staying seat as choiceAnswerBy,<br/>partnerStatus = LEFT, freedPlace = true
        else late - inside the notice period
            API->>DB: leaver's seat → CANCELLED#35; line owed at their share of the price,<br/>seatsTaken drops - shareCount and joinOrder unchanged, the staying skater keeps their share, not asked
        end
    end
    Bus->>N: LessonsChanged - the leaving family's batch
    N->>SES: one "now private - keep or cancel" email to the staying family,<br/>listing every date (G-38)
    Note over DB,Inv: consumer-invite clears choiceAnswerBy once the pending leave<br/>is answered or cancelled - again through the stream
    S->>API: open My bookings or Home
    API->>DB: read the family's own seats - each with choiceAnswerBy set is a date waiting,<br/>grouped by recurrenceId into one card per series. The pending leave is never read
    API-->>S: one date, or the series card with the remaining dates
    alt keep - one date, per date, or Keep all remaining dates
        API->>DB: per date - the staying family's own write to the lesson time,<br/>only if the pending leave still names their skater as the one staying<br/>and answerBy hasn't passed:<br/>pending leave cleared, joinOrder = the remaining skaters<br/>(already private at the full price since the leave)
    else cancel - one date, per date, or Cancel all after "No charge. This can't be undone."
        API->>DB: a CHANGEBATCH#35; - per date, re-checked first, their own seat → CANCELLED#35; line,<br/>no charge, pending leave cleared,<br/>lesson time OPEN when its last seat goes, header EXECUTED last
        DB->>Bus: (stream) LessonsChanged
        Bus->>N: route
        N->>SES: cancel all - one email listing the dates, the coach isn't emailed
    else no answer by answerBy
        Note over S,DB: nothing runs - the lesson stays booked at the full price,<br/>and the card stops showing
    end
    Note over API,DB: a date that has started, or was already answered or cancelled,<br/>is skipped and listed as no longer available
    opt any time after the leave - Invite a skater on My bookings (a freed place)
        S->>API: share code, for that one lesson only - the share-check first (§6.9)
        API->>DB: put a new INVITED seat (invitedByClientId = the staying family, no clientId),<br/>with a ConditionCheckItem on the new skater's STUDENT#35;, studentStatus = ACTIVE and not blocked,<br/>seatsTaken 2 - the staying family pays the full price until the new skater joins,<br/>then shareCount goes up
    end
```

### 6.10 Hourly deadline sweep

**`sched-deadline-sweep` runs every hour**. A record with a pending deadline
carries `dueAt` and `dueKind`, and sits in **GSI4** only while it has one
(`GSI4SK = <dueAtUtc>#<coachId>#<itemKey>`). There is one kind:

- **`EXPIRE`** — an invitation still `INVITED` at the lesson's start. On the **invited seat**.

A pending leave has no deadline: no answer keeps the lesson at the full price (I36). An `ANSWER`
left on an older record is cleared like any unknown kind.

Each hour the sweep queries what's due, **re-checks each record**, acts, and then removes the
record's deadline; it never sets one. A deadline that no longer applies is skipped. The sweep
is a system function, so its writes are no family's.

- **Urgent emails go at once** — expired (sent by `consumer-invite` when the seat moves to
  `SEATEND#`).
- **The sweep cancels nothing** (I36); `NO_ANSWER` stays readable on older records.
- **An expiry moves the seat to `SEATEND#`** with `seatOutcome = EXPIRED` and
  `endedBy = SWEEP`. `consumer-invite` sends the *expired* email — the ordinary "no longer
  available".
- **The sweep is one of two functions whose execution role can delete in any coach's
  partition** (with `consumer-schedule-change`; `consumer-student-link` deletes only in `CLIENT#` partitions).
  `consumer-invite` only copies (§7).
- **Screens work out *expired* from the time itself**, so families
  never see a stale state between runs.
- **A missed hour catches up on the next run.** The sweep emits **`DeadlineSweepCompleted`**,
  and the missed-run alarm pages when no run has completed for **2 hours** (a default
  that can be changed).
- **The sweep sends no email itself** and holds no `ses:SendEmail`: the expired email comes from `consumer-invite`. There is no no-answer email (I36).
- **No dead-letter queue.** The sweep is a scheduled function, not an event consumer, and is
  safe to run twice because it re-checks every record.
- **No cutoff before the lesson**: an unanswered invitation expires at the
  lesson start (`EXPIRE`).

```mermaid
sequenceDiagram
    participant Sch as EventBridge Scheduler
    participant Sw as Deadline sweep λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant Inv as Invite λ
    participant SES as SES
    participant CW as CloudWatch
    Sch->>Sw: every hour (§8)
    Sw->>DB: Query GSI4 - GSI4PK = DUE, everything due up to now
    loop each due record - an invited seat (EXPIRE) -
        Sw->>DB: re-read the record, and the lesson time and its seats
        alt the deadline no longer applies
            Note over Sw: skipped - answered, joined, cancelled or moved since
        else EXPIRE - still INVITED at the lesson's start
            Sw->>DB: seat moves to SEATEND#35; - seatOutcome EXPIRED, endedBy SWEEP,<br/>seatsTaken drops, the lesson stays private at the full price
            DB->>Bus: (stream) the seat change
            Bus->>Inv: route
            Inv->>SES: the ordinary "no longer available" email to both families at once<br/>(Reply-To the coach's businessEmail)
        end
        Sw->>DB: remove the record's deadline (dueAt, dueKind, GSI4 key)
    end
    Sw->>CW: DeadlineSweepCompleted metric
    Note over CW: missed-run alarm pages after 2 hours with no completed run.<br/>A missed hour catches up on the next run
```

### 6.11 Coach sign-up

A coach signs up in two steps: a Cognito account with a verified email, then a profile. The profile write is safe to repeat, so a signup that fails between the two steps is finished by the coach's next sign-in rather than rolled back.

```mermaid
sequenceDiagram
    participant C as Coach (website)
    participant Cog as Cognito
    participant PC as auth-post-confirmation λ
    participant API as api-coach λ
    participant DB as DynamoDB
    participant SES as SES
    C->>Cog: sign up - login email and password, on the BladeBook form
    Cog-->>C: one-time code to the email
    C->>Cog: confirm the code - email verified
    Cog->>PC: post-confirmation trigger - signed up through the coach app client
    PC->>Cog: add to the Coach group
    Note over C,Cog: step 1 done - the Cognito user is the source of truth,<br/>coachId is its sub
    C->>Cog: sign in - Secure Remote Password (SRP), on the BladeBook form
    Cog-->>C: tokens, with the Coach group
    C->>API: GET profile
    API->>DB: GetItem COACH#35;<coachId> / PROFILE - tenant role tagged coachId = the token sub (§7)
    alt profile exists
        API-->>C: coach website
    else missing - a new signup, or one that failed after step 1
        C->>API: profile - name, phone, coachTimezone and currency (required, d6),<br/>payment details and switches, and the business-email choice
        Note over C,API: blocking on needs bookingBlockAcknowledged: true, or 400 (not built yet)
        API->>DB: PutItem COACH#35;<coachId> / PROFILE - coachCode, requiredNoticeHours 24,<br/>businessEmail defaults to loginEmail, bookingBlockAcknowledgedAt = server time if blocking is on
        Note over API,DB: idempotent by construction - a retry<br/>cannot create a second coach
        alt "Use my login email"
            loop until the code is free
                API->>API: generate a coachCode
                API->>DB: PutItem CODE#35;<coachCode> / CODE - coachId, coachFirstName,<br/>coachLastName, attribute_not_exists(PK)
            end
            API-->>C: signup complete - the coach code is shown to hand out
        else "Use a different email"
            API->>DB: UpdateItem PROFILE - pendingBusinessEmails[address] =<br/>tokenHash, expiresAt now + 3 days
            API->>SES: confirmation link to the new address (§6.13)
            API-->>C: signup complete - the code shows "Not working yet"
            Note over API,DB: no CODE#35; item until the address is confirmed
        end
    end
    Note over C,DB: no rollback - a failure between Cognito and the profile is finished<br/>by the next sign-in taking the "missing" branch
```

### 6.12 Nightly lesson-time roller

Lesson times are stored, so something must keep them
stored far enough ahead. Each night `sched-lesson-roller` works out, for every coach, every lesson
time from today to the end of the booking window plus 12 months, and creates any that don't exist
yet as `OPEN`, stamped from the schedule. It never changes or removes an existing lesson time;
schedule saves do that (§6.5).

```mermaid
sequenceDiagram
    participant Sch as EventBridge Scheduler
    participant R as Lesson-time roller λ (sched-lesson-roller)
    participant DB as DynamoDB
    participant CW as CloudWatch
    participant SNS as SNS (owner's phone)
    Sch->>R: nightly (§8)
    loop each coach
        R->>DB: read SCHEDULE#35;DEFAULT (blocks, scheduleVersion)<br/>and the SCHEDULE#35;DATE#35; overrides
        R->>R: work out every lesson time from today to the end of the<br/>booking window plus 12 months - about 15 months ahead
        loop each lesson time not yet stored
            R->>DB: put LESSON#35;<date>#35;<startTime> OPEN, condition attribute_not_exists -<br/>stamped with priceMinor, currency, missedLessonFeeMinor,<br/>requiredNoticeHours, maxSkaters and scheduleVersion
        end
    end
    R->>CW: completion metric
    alt one missed night
        Note over CW: shows on the dashboard - not urgent, lesson times are stored 12 months past the window
    else three missed nights
        CW->>SNS: alarm pages the owner
    end
    Note over R,DB: a scheduled function, not an event consumer - no dead-letter queue.<br/>Safe to run twice - it only creates lesson times that don't exist
```

**The year close**, run by the same function in the first week of January:

```mermaid
sequenceDiagram
    participant Sch as EventBridge Scheduler (January 1-7, 8am)
    participant R as Lesson-time roller λ
    participant DB as DynamoDB
    participant CW as CloudWatch
    Sch->>R: year-close trigger
    R->>DB: keys-only Scan - list the coaches
    loop each coach whose year has closed
        R->>DB: PutItem CLOSEDYEAR#35;<year> - attribute_not_exists (written once)
    end
    R->>CW: completion metric - dashboard only, no page
    Note over R,DB: api-coach also saves the year first on a read or an Undo -<br/>an Undo in a closed year writes PAYCORRECTION#35, in the same transaction
```

### 6.13 Business-email confirmation

A business email that differs
from the login email is used only once the coach confirms it from a link. The link carries a random token that
works once and lasts 3 days; the profile keeps only its Secure Hash Algorithm (SHA-256) hash. The coach signs in
to confirm, so the request goes through `api-coach` like every other coach route. Until a new coach confirms,
the coach code doesn't work: the `CODE#` item is written on confirmation.

```mermaid
sequenceDiagram
    participant C as Coach (any device)
    participant Page as Confirm page (coach website)
    participant Cog as Cognito
    participant API as api-coach λ
    participant DB as DynamoDB
    Note over C,DB: the link email was sent at sign-up (§6.11) or from Profile → Business email
    C->>Page: open the link - the token is in the address
    opt not signed in on this device
        Page->>Cog: sign in - Secure Remote Password (SRP), on the BladeBook form
        Cog-->>Page: tokens, with the Coach group
    end
    Page-->>C: "Confirm this address?" - opening the link alone changes nothing,<br/>so a mail scanner can't confirm it
    C->>Page: choose Confirm
    Page->>API: confirm - token (Coach group and coach app client)
    API->>API: SHA-256 hash of the token
    API->>DB: GetItem COACH#35;<coachId> / PROFILE - tenant role tagged coachId = the token sub (§7)
    alt a pending address's tokenHash matches and expiresAt has not passed
        API->>DB: UpdateItem PROFILE, only if businessEmailsVersion is unchanged - businessEmail = the address,<br/>the other confirmed ones in confirmedBusinessEmails, remove pendingBusinessEmails[address],<br/>businessEmailsVersion + 1 (single use)
        opt no CODE#35; item yet (a new coach)
            loop until the code is free
                API->>DB: PutItem CODE#35;<coachCode> / CODE - attribute_not_exists(PK)
            end
        end
        API-->>Page: confirmed - families' replies now go here
    else no match, already used, or past 3 days
        API-->>Page: "This link has expired" - Resend from Profile or sign-up
    end
    Note over C,DB: Resend writes a new tokenHash and expiresAt over the old entry, so the earlier link stops working.<br/>A link opened while signed in as another coach matches nothing in that coach's profile
```

### 6.14 Weekly unpaid-lesson reminder

Every Monday the coach gets one email listing each lesson
unpaid for more than 7 days (the amount includes any late-payment fee). A lesson is listed again every Monday until it is marked paid or waived; the stamp
on the seat only stops a re-run on the same Monday from listing it twice.

```mermaid
sequenceDiagram
    participant Sch as EventBridge Scheduler (Monday morning)
    participant U as Unpaid-lesson reminder λ
    participant DB as DynamoDB (GSI3 and table)
    participant SES as SES
    Sch->>U: weekly trigger, carrying that Monday's date
    U->>DB: Scan GSI3 - seats still UNPAID, lesson date more than 7 days ago,<br/>any attendance (no-shows and not recorded included)
    U->>U: skip seats whose settleReminderSentOn is already this Monday
    U->>DB: read each listed seat's lesson time - priceMinor, shareCount, joinOrder<br/>(the share it owes) and each coach's loginEmail
    loop each coach with listed seats
        U->>SES: one email to the coach's login email - date, time, skater,<br/>amount (any late-payment fee shown separately), no-show or attendance-not-recorded labels
        U->>DB: UpdateItem each listed seat - settleReminderSentOn = this Monday
    end
    Note over U,DB: a seat leaves GSI3 when it is marked paid or waived -<br/>until then it is listed again every Monday
    Note over U,SES: one aggregate access-log line per run -<br/>repeated failure goes to its dead-letter queue
```

### 6.15 Nightly late-payment run

Every night at 2am Central Time one job adds the coach's late-payment fee to
each line past its days, blocks booking for each family with a line past the block days, emails the coach the
keep-or-cancel question once per block, and lifts any block whose overdue balance has reached $0. Each step is
safe to run twice, so a failed line waits for the next night and the job has no dead-letter queue.

```mermaid
sequenceDiagram
    participant Sch as EventBridge Scheduler (daily 02:00 Central)
    participant L as Late-payment run λ
    participant DB as DynamoDB (GSI3 and table)
    participant SES as SES
    participant Bus as EventBridge
    participant Lk as Student link sync λ
    Note over Sch,Lk: Not built yet
    Sch->>L: daily trigger
    L->>DB: Scan GSI3 - every coach's UNPAID lines (seats, and owed CANCELLED#35; lines)
    L->>DB: GetItem each coach's PROFILE once - latePaymentFeeOn, Minor, Days,<br/>bookingBlockOn, Days
    loop each line past its lesson end + latePaymentFeeDays (fee on)
        L->>DB: UpdateItem - latePaymentFeeMinor, latePaymentFeeAddedAt<br/>if paymentStatus = UNPAID and attribute_not_exists(latePaymentFeeMinor)
        Note over L,DB: condition fails - already added, or marked paid meanwhile -<br/>skipped, so the fee is added once only
    end
    loop each family with a line past bookingBlockDays (block on), not yet blocked
        L->>DB: UpdateItem every skater's STUDENT#35; with that coach - set bookingBlockedAt,<br/>remove bookingBlockAnswer, bookingBlockEmailedAt, bookingBlockLiftedBy (a new block asks again)
    end
    loop each blocked family without bookingBlockEmailedAt (new, or set by late attendance, §6.3)
        L->>SES: the booking-paused email to the coach - businessEmail, else loginEmail
        L->>DB: set bookingBlockEmailedAt
    end
    loop backstop - each blocked family whose overdue balance is now $0
        L->>DB: remove bookingBlockedAt - keep bookingBlockAnswer,<br/>no bookingBlockLiftedBy, so no Undo brings it back, and no note (d44)
    end
    DB->>Bus: (stream) StudentChanged - bookingBlockedAt set or removed
    Bus->>Lk: route
    Lk->>DB: mirror bookingBlockedAt onto the family's CLIENT#35; link item -<br/>their booking page shows the pause
    Note over L,DB: a failed line is logged and retried the next night - no dead-letter queue.<br/>A missed run shows on the dashboard after one night and pages after two
```

### 6.16 The coach answers a booking block, and lifting it

The Payments banner (Prevent Booking.md d33) asks the coach to
keep or cancel a blocked family's lessons. Marking lines paid or waived lifts the block once the family's
overdue balance is $0, and *Undo* on that same line brings it back, with the coach's answer.

```mermaid
sequenceDiagram
    participant C as Coach (Payments page)
    participant API as api-coach λ
    participant DB as DynamoDB
    participant Bus as EventBridge
    participant N as Change notifier λ
    participant SES as SES
    Note over C,SES: Not built yet
    Note over C,API: a blocked family with no bookingBlockAnswer shows the banner -<br/>Keep lessons or Cancel lessons (Prevent Booking.md d42)
    alt Keep lessons
        C->>API: keep
        API->>DB: bookingBlockAnswer = KEEP on the family's STUDENT#35; items -<br/>the banner goes, every lesson stays booked
    else Cancel lessons
        API-->>C: confirm - "This can't be undone." Cancel lessons or Go back
        C->>API: Cancel lessons
        API->>DB: one CHANGEBATCH#35;, batchSource and cancelledBy = UNPAID_BALANCE -<br/>a CANCELLED#35; line per seat not yet started (later today included), never chargeable,<br/>a shared lesson an ordinary leave, no RECURRENCE#35; write,<br/>bookingBlockAnswer = CANCEL, header EXECUTED last
        DB->>Bus: (stream) LessonsChanged
        Bus->>N: route
        N->>SES: one "Lessons cancelled for an unpaid balance" email to the family -<br/>nothing to the coach
    end
    C->>API: mark a line paid or waived
    API->>DB: update the line, then read GSI3 by clientId - the family's overdue balance<br/>with this coach, leaving out the line just written
    opt the overdue balance is now $0
        API->>DB: remove bookingBlockedAt from the family's STUDENT#35; items,<br/>bookingBlockLiftedBy = this line's key, keep bookingBlockAnswer
        opt bookingBlockAnswer = CANCEL
            API-->>C: "The Rossi family can book again. The lessons you cancelled can't be brought back.<br/>Any recurring lessons will need to be booked again."
        end
    end
    C->>API: Undo on a paid or waived line
    API->>DB: the line back to UNPAID
    alt the line is the one in bookingBlockLiftedBy
        API->>DB: in the same transaction, bookingBlockedAt set again -<br/>bookingBlockAnswer kept, so the coach isn't asked again (d41, d43)
        opt bookingBlockAnswer = CANCEL
            API-->>C: "The Rossi family's booking is paused again. Undo doesn't bring back<br/>the lessons you cancelled. Any recurring lessons will need to be booked again."
        end
    else any other line
        Note over API,DB: nothing now - the next 2am run sees it as a new block and asks again (d33)
    end
    Note over API,N: every set or removed bookingBlockedAt reaches the family's link item<br/>through StudentChanged and the link sync (§6.15)
```

### Event catalog

One Pipe puts each stream record on the bus unchanged, and each event below is an EventBridge rule of
that name matching the raw record (key prefix, new and old image) (I6). Scheduled jobs aren't events:
Scheduler invokes each function directly, and each schedule is named after its function (ADR-MASTER §3).

| Event | Source | Consumers |
|---|---|---|
| `LessonBooked` | A booking request's `BOOKED#` marker, written after its seats — **one per booking request**, so the family gets one confirmation listing every lesson, a series as one line (start, how often, end date) | Confirmation email |
| `LessonsChanged` | **`CHANGEBATCH#` header reaching `executionStatus = EXECUTED`** (*not* the seat's move and *not* a line write) | Change notifier — covers cancellations and re-pricing; one message per client per batch, routed **by actor**: coach- and schedule-driven cancellations go to each affected client; client-driven ones go to the coach, only inside the coach's `requiredNoticeHours`; `UNPAID_BALANCE` batches go to the family as one "Lessons cancelled for an unpaid balance" email, and nothing to the coach (Prevent Booking.md d29) |
| `ScheduleChanged` | Schedule / date-override write | Schedule change λ — adds, removes, cancels and re-prices lesson times |
| `CheckInRecorded` | Attendance write, `CHECKED_IN` only | Payment reminder |
| `NoShowRecorded` | Attendance write, `NO_SHOW` only | Payment reminder — **Phase 2**, when the missed-lesson charge switches on. A separate event from `CheckInRecorded` because the reminder wording differs: a missed lesson is not an attended one. |
| `StudentChanged` | `STUDENT#` item under `COACH#` modified (`studentStatus`, `studentName`, `bookingBlockedAt` or, from Phase 2, `priceMinorOverride` changed) or removed | Student link sync λ — mirrors the change onto the client's link item. The Invite λ doesn't react to it: the coach's Accept changes only the `STUDENT#` item. |
| `FamilyChanged` | `CLIENT#` `PROFILE` or `SKATER#` item modified | Family sync λ — copies contact and skater details to every coach's `STUDENT#` record; also issues each new skater's share code; and updates `studentName` on the skater's upcoming seats (`consumer-invite` then refreshes `partnerName` on the seats sharing a lesson with them) |
| `SharedLessonChanged` (I6) | A shared-lesson seat change: a seat written `INVITED`, accepted, joined, moved to `SEATEND#` (declined, withdrawn, expired) or to a `CANCELLED#` line (a leave, or the inviting family cancelling), or its `studentName` changed; or a lesson time's `pendingLeave` written or cleared; or a booking's `BOOKED#`, an accepted invitation's `JOINED#` or a decline's or withdrawal's `ENDED#` marker written — all through the change stream. | Invite λ — writes the read-only copies on the seats in that lesson, about a second later: `partnerName` + `partnerStatus`, `invitedClientId` + GSI1 keys on an invited seat, and `choiceAnswerBy` on the staying seat while a pending leave waits; and sends the shared-lesson emails that aren't deadlines: the invitation (for a booking, from its `BOOKED#` marker, once every date is written: one email, a series as one line) and every outcome email ("joined" from the answer's `JOINED#` marker, and "declined" and "withdrawn" from an `ENDED#` marker, the same way; "no longer available" from each date) — joined, declined, withdrawn and expired ("no longer available"); "keep or cancel" is the change notifier's (G-38). A system function, so its writes are no family's. It never ends a seat: the inviting family's own cancel, or the hourly sweep's `EXPIRE`, does. |
| `sched-day-reminder` (schedule) | Scheduler, daily 7am | Day-of reminder λ |
| `sched-daily-report` (schedule) — *Phase 2* | Scheduler | End-of-day report λ |
| `sched-unpaid-reminder` (schedule) | Scheduler, weekly | Unpaid-lesson reminder λ |
| `sched-drift-check` (schedule) | Scheduler, nightly | Drift check λ — reads only; finishes a stuck batch through `consumer-schedule-change` |
| `sched-lesson-roller` (schedule) | Scheduler, nightly | Lesson roller λ (`sched-lesson-roller`) — keeps lesson times stored to the end of the booking window plus 12 months |
| `sched-year-close` (schedule) | Scheduler, January 1–7, 8:00am Central | Lesson roller λ (its second rule): saves last year's figures (`CLOSEDYEAR#`) for every coach whose year has closed |
| `sched-late-payment` (schedule) | Scheduler, daily 02:00 America/Chicago | Late-payment run λ (`sched-late-payment`) — adds the late-payment fee to overdue unpaid lines, blocks families with an overdue balance and emails their coach, and clears blocks whose overdue balance is $0 |
| `sched-deadline-sweep` (schedule) | Scheduler, every hour | Deadline sweep λ (`sched-deadline-sweep`) — acts on `EXPIRE` deadlines (invited seats) through GSI4; emits `DeadlineSweepCompleted` |

---

## 7. Security Model

### Authentication
- **Cognito User Pool** with two groups: `Coach` and `Client` (an adult student booking for themselves, or a guardian booking for a minor — same permissions either way).
- API Gateway's **Cognito authorizer** validates the token on every protected request. No custom authorizer is needed: the rinkside page uses the coach website's app
  client, and the API code tells the coach and family app clients apart (below).
- **Two app clients:** one for the coach website (rinkside page included) and one for the
  family website. `api-coach` and `api-client` each refuse, with 403, a token
  issued to the other website's app client. The check is in the API code, alongside the group
  check below, because the REST API's Cognito authorizer can't tell app clients apart.
- **Two-step sign-in** (multi-factor authentication (MFA), by authenticator app) is built for both coaches and families, optional for each; coaches hold the most sensitive data. Cognito has no backup codes, so a lost phone goes through BladeBook Support (below).
- **BladeBook's own sign-in forms**. Sign-up, verifying the email,
  log-in, forgot password, the password asked again, change password and the MFA code are all
  BladeBook's own pages. The browser calls Cognito directly, signing in with Secure Remote
  Password (SRP); passwords and codes never reach the APIs. Cognito's hosted pages aren't used,
  so the app clients have no sign-in redirects. Cognito's "Prevent user existence errors" setting is on.
- **Coach signup is self-serve and ungated for now**. Cognito owns credentials and
  recovery entirely — there is no recovery of BladeBook's own making; the forgot-password page
  only calls Cognito — and the login email must be verified before the account can hold
  students. The signup is resumable: Cognito user
  first, then the profile and `CODE#` item, and first login completes a missing profile.
- **The rinkside check-in page shares the coach website's sign-in**. It is a section of the coach website at `/rinkside/` on the coach host, signs in
  through the same app client, and its routes run in `api-coach`.
- **Only a coach can use `api-coach`, rinkside routes included**. Coaches and
  families share one user pool, so a family's token passes the Cognito authorizer. `api-coach`
  therefore also requires `Coach` in the token's `cognito:groups` claim, in one shared check on
  every route, and refuses a token without it with 403. `api-client` does the same for the
  `Client` group, so a coach's token can't use the family website's routes. These checks cover
  every route that needs a sign-in; `api-client`'s coach-code lookup before sign-up, both APIs'
  `support-tickets` routes and `/health` take no token. The rinkside page
  shows only its sign-in screen until the coach signs in, and every screen after that links
  back to the coach website's Today page.
- **A new account gets its group when its email is confirmed**. A Cognito
  post-confirmation trigger adds `Coach` to an account confirmed through the coach app client
  and `Client` to one confirmed through the family app client, so the first signed-in request,
  the coach's profile or the family's registration, already carries its group. The same function
  is also Cognito's post-authentication trigger, for one account in both groups: on a
  sign-in that asks for it, it adds the group for the website signed in on, so a coach can add the
  family side and a family the coach side; told apart by `triggerSource`.

**Adding the other side (one account in both groups)**

```mermaid
sequenceDiagram
    participant P as Person - a coach, or a family
    participant W as The other side's website
    participant Cog as Cognito
    participant PC as auth-post-confirmation λ
    participant API as That website's API
    P->>W: sign in with their existing email and password<br/>(and the multi-factor authentication (MFA) code, if on)
    W->>Cog: sign in through this website's app client
    Cog->>PC: post-authentication trigger - no note
    PC-->>Cog: returns at once, changes nothing
    Cog-->>W: tokens, without this website's group
    W->>API: first request
    API-->>W: 403 - this sign-in can't use this website
    W->>P: family website: "Are you a coach also signing up for BladeBook as a skater?"<br/>coach website: "Are you a skater or parent also signing up for BladeBook as a coach?"
    alt No
        W->>P: signed out, with today's message
    else Yes
        W->>Cog: sign in again with the note (ClientMetadata,<br/>on the password step and the MFA step)
        Cog->>PC: post-authentication trigger - with the note
        PC->>Cog: add the group for this app client<br/>(family website → Client, coach website → Coach)
        Cog-->>W: tokens
        W->>Cog: refresh tokens - they now carry the group
        W->>API: first request
        API-->>W: NO_ACCOUNT (family) or NO_PROFILE (coach)
        W->>P: today's family registration, at the skaters step,<br/>or the coach sign-up's profile step
    end
    Note over W,API: The trigger runs on every sign-in: a failure or a run past 5 seconds<br/>blocks that sign-in, and its errors page the owner.<br/>Asked on the coach website's own sign-in only, not the rinkside page.
```

- **Cognito sends one code email**. Sign-up and forgot password
  get the user pool's built-in verification message. Production's user pool sends
  it through SES; dev's uses Cognito's own email sender, because dev's SES stays in the sandbox. There is
  no custom message trigger, so the email names no coach or family and states no expiry
  (`design/harbor/email/cognito/cognito-code.html`).
- **Schedule saves require a recent sign-in**. Saving a schedule change is
  refused unless the token's `auth_time` is within the last 15 minutes; the website then asks
  for the password (and MFA code, if on) and retries. The third wrong password there signs the coach
  out. This guards the most destructive action in the system on every device, in place of the
  separate rinkside token.
- **Sessions last 60 minutes on the coach and family websites and 4 hours on the rinkside
  page**, counted from sign-in. Cognito's refresh token lasts 4 hours on the coach app client and
  60 minutes on the family app client; `api-coach`
  and `api-client` refuse requests whose `auth_time` is past their route's limit.
- **A signed-out session stops working at once**. The websites send the access token in
  `X-BladeBook-Access` beside the ID token. After the checks above, each API verifies it and calls
  Cognito's `GetUser` with it: a signed-out, missing or mismatched one gets **401**; Cognito
  unreachable or throttled gets **503**, never a pass.
- **BladeBook Support works signed out**, because the person asking can't log in
  (`FeatureDecriptions/Support.md`). Its form posts to `/api/coach/support-tickets` or
  `/api/client/support-tickets`, each API's one signed-out write, rate-limited by the firewall. The API
  saves the ticket through the untagged `support-ticket-writer` role, which may only put a new item in
  the `SUPPORT` partition of the separate `bladebook-<env>-support` table and gets nothing back, and
  emails it to the support mailbox with the `support-ticket` template. The owner works tickets as the
  `support-admin` role (`infra/lib/support-admin.ts`), which reads and closes tickets, reads one
  account's records for the identity checks, turns two-step sign-in off and signs every session out;
  a CloudTrail trail with log-file validation records every change it makes.

**The signed-out check**, on every signed-in request:

```mermaid
sequenceDiagram
    participant U as Browser
    participant APIGW as API Gateway (Cognito authorizer)
    participant F as api-coach or api-client λ
    participant Cog as Cognito
    U->>APIGW: request with the ID token,<br/>and the access token in X-BladeBook-Access
    APIGW->>F: ID token verified
    F->>F: app-client and group check (403 on the wrong one)
    F->>F: access token - signature, token_use = access, client_id,<br/>sub matches the ID token
    F->>Cog: GetUser with the access token
    alt revoked, missing or mismatched
        F-->>U: 401 - sign in again
    else Cognito unreachable or throttled
        F-->>U: 503 - never a pass
    else signed in
        F->>F: continue to the request
    end
```

**A Support ticket**, from the signed-out form to the owner:

```mermaid
sequenceDiagram
    participant P as Signed-out person
    participant W as WAF (Support form rule, 10 per 10 min)
    participant API as api-coach or api-client λ
    participant STS as STS
    participant T as DynamoDB support table
    participant SES as SES
    participant O as Owner (support-admin, MFA)
    participant A as S3 archive bucket
    P->>W: POST /api/coach/support-tickets or /api/client/support-tickets<br/>(no sign-in, through CloudFront)
    W->>API: origin header checked
    API->>STS: AssumeRole support-ticket-writer (untagged)
    API->>T: PutItem PK SUPPORT, SK TICKET#35;<createdAt>#35;<ticketId><br/>attribute_not_exists, nothing returned
    API->>SES: support-ticket email to the support mailbox
    API-->>P: ticket received
    Note over T: neither tenant role reaches this table, which has its own PITR
    O->>T: read the ticket as support-admin
    Note over O: check the account's records to confirm who is asking
    O->>SES: support-mfa-confirm to the account's login email
    Note over O: reply within 48 hours - MFA off and a global sign-out,<br/>then support-mfa-turned-off, the ticket closes with its outcome
    O->>A: the closed ticket moves to support-tickets/
```

### Authorization (data isolation)

- The `coachId` / `clientId` comes from the **verified JSON Web Token (JWT) claim**, never from the request body. `clientId` is the Cognito `sub`.
- Every DynamoDB key is scoped by that identity (`PK = COACH#<coachId-from-token>`), so a coach structurally cannot read another coach's students. Every client read is rooted at `PK = CLIENT#<sub-from-token>`, so a client cannot enumerate another client's students.
- **Coach access is gated twice — in code and at the database**. `api-coach`
  holds no DynamoDB permissions of its own. Per request, it assumes a
  tenant role tagged `coachId = <sub>`, whose policy allows only
  `LeadingKeys = COACH#${aws:PrincipalTag/coachId}` (plus a narrow `CODE#` statement). A
  query built against another coach's partition fails with `AccessDeniedException` rather
  than returning data. The repository gets this client from `AccessContext`, so
  the key the code builds and the tag DynamoDB checks come from the same verified token.
  **Clients are gated the same way**: a `client-tenant` role tagged `clientId`,
  `coachId` and `linkStatus` gives full access to `CLIENT#<sub>` and GSI1 (keyed by
  client), reads of the coach's partition **limited to an attribute allowlist** — schedule,
  `LESSON#` attributes for availability (and, for any lesson time — an attribute list can't be limited to their own — `priceMinor`, `shareCount` and `joinOrder`, never `pendingLeave`), the family's own `SEAT#` key for retry attribution,
 `studentStatus` and `bookingBlockedAt` on `STUDENT#` items, by key only, for the share-check,
 and public profile fields, never another family's student or seat
  — **and only for an `ACTIVE` family**: a family with no approved skater reads
  nothing of the coach's, only their own account — and writes confined to that one coach's
  partition. The coach-code lookup before sign-in runs under a separate, untagged
  `code-lookup` role that can read only the `CODE#` item's display fields. The consumers and
  the scheduled jobs stay on their execution roles.
- **One check is enforced only in code:** a client **write** into the coach's partition — booking, cancelling, editing a student — must verify that the target `studentId` appears in the caller's link set. The database confines the write to the right coach but cannot confine it to the right family. Reads don't depend on this check: GSI1 is keyed by client. This is the natural place for an authorization test. **Enforced structurally:** new writes take a `LinkedSkater` that only `core.data` creates after checking the family's links; writes to an existing seat carry a `clientId = :caller` condition, so DynamoDB refuses another family's. An invited seat has no `clientId` yet: withdrawing it is conditioned on `invitedByClientId = :caller` and `seatStatus = INVITED`; accepting it is the invited family's own write, after the link check on the invited skater, conditioned on the seat having no `clientId`, being `INVITED`, and its `studentId` being the caller's skater. Declining is the invited family's response under the same condition. Inviting is checked by the database too: the booking transaction's `ConditionCheckItem` requires the invited skater's `studentStatus = ACTIVE`. A never-linked failure is a logged security event, and repeated ones page (3+ in 15 minutes for one family, 10+ a day overall; both configurable).
- Clients see only whether a lesson time is free — never who holds a taken one. A client sees
  their own lessons as theirs; every other taken lesson time, whether `BOOKED` by another
  family or `HELD` by the coach, looks identical.
  Lesson-time items hold nothing about who booked, so reading them reveals nothing.
- **One deliberate cross-coach disclosure**: a coach sees the **names** of a
  skater's other coaches, and only once the skater is `ACTIVE` with both. It is a copy written by
  `consumer-student-link`, not a read permission, so no coach can read another coach's partition.
  The family is told when they add a coach. ***Phase 2:*** *not in MVP.*
- **One way onto a coach's roster**: the coach code. An invitation reaches
  only a skater already `ACTIVE` with the coach, so it can't put a family on a stranger's
  roster. The consent-link roster join is Phase 2.
- **No family's action writes another family's records, except answering an invitation
  addressed to their own skater** (accept or decline), so
  the own-records rule needs no other exception for shared lessons:
  - **The price is stored once, on the lesson time** — the coach's record — and each share is
    worked out from it (`priceMinor ÷ shareCount`), so joining, keeping or re-pricing never
    rewrites the other family's seat.
  - **A leave is recorded on the lesson time** as a pending leave; the staying family's seat
    isn't touched. Keeping is the staying family's own write to the lesson time, after the
    link check on the staying skater; cancelling is a write to their own seat.
  - **An invited seat is the inviting family's record until accepted** — no `clientId`, and
    only the inviter can withdraw it, while `INVITED`. **Accepting** is the invited family's own
    write, after the write link check, conditioned on no `clientId`, `INVITED` and the caller's
    skater: it sets their `clientId`.
  - **The read-only copies on seats are written by `consumer-invite`**, a system function
    reacting to seat changes — never by a family's request: `partnerName` +
    `partnerStatus`, `invitedClientId` + GSI1 keys on an invited seat, and `choiceAnswerBy` on
    the staying seat. **It only ever copies**: its role allows reads, and `UpdateItem` limited by the `dynamodb:Attributes`
    condition to the key fields plus `partnerName`, `partnerStatus`, `invitedClientId`,
    `GSI1PK`, `GSI1SK`, `choiceAnswerBy`, `freedPlace`, the email guards (`inviteEmailSent`,
    `joinedEmailSent`, `joinedHostEmailSent`, `emailSent`) and `requestId`; no `PutItem` or
    `DeleteItem`. The condition can't
    limit it to `SEAT#` items, but a lesson time has none of those fields, so a stray write
    could only add a meaningless copy.
  - **Ending an invited seat when the inviting family cancels first**: the inviting
    family's cancel ends an invited seat still `INVITED` as `WITHDRAWN` in the same
    transaction; once accepted, the seat is `BOOKED` and the cancel is an ordinary leave.
   An invitation still unanswered at the lesson's start is ended by the hourly
    sweep. The sweep's writes are a system function's, and it is **one of two
    functions whose execution role can delete in any coach's partition** (with
    `consumer-schedule-change`; `consumer-student-link` deletes only in `CLIENT#` partitions).
- **A family's read of its own lesson time** may include `priceMinor`, `shareCount` and
  `joinOrder`, which they need to work out their share — **never `pendingLeave`**; the
  keep-or-cancel question is read from their own seat's `choiceAnswerBy`.
  *Accepted residual:* `shareCount` and `joinOrder` show a family that a lesson is shared — the
  other skater's random ID, never a name.
- **Residual, unchanged**: a family's writes land in the
  coach's partition, and only the code check keeps one family off another family's seat with
  the same coach. Gate tests need rows for `LESSON#`, `SEAT#`, `SEATEND#`
  and GSI4, and, because only accepted skaters can be invited: a booking transaction whose invited seat names a skater who isn't
  `ACTIVE` with the coach is refused whole; a `GetItem` of a `STUDENT#` item projecting only
  `studentStatus` and `bookingBlockedAt` is allowed for an `ACTIVE` session; any other `STUDENT#` attribute is still
  refused; and a `PENDING` session is refused. The booking block adds: a booking for a blocked family's
  skater is refused at the database when sent straight to the API; a shared booking inviting a
  blocked skater is refused and returns nothing about the item; the share-check answers
  `bookable: false`; `client-tenant` can't write `bookingBlockedAt`; the late-payment run adds a fee
  once when run twice; and the run's role can't write any other seat attribute.
- A coach's phone, email and payment types (one switch per type) are shown to
  families only if the coach switches each on, and **only to families the coach has confirmed** — never to a `PENDING` family,
  since a coach code can be passed around or guessed.

**The database gate, step by step** (the 403 check): neither API function can reach the table on its own; each request gets temporary credentials stamped with who is asking, and DynamoDB refuses any key outside that person's partition.

```mermaid
sequenceDiagram
    participant U as Coach or family (web)
    participant GW as API Gateway
    participant F as api-coach λ<br/>or api-client λ
    participant STS as AWS STS (Security Token Service)
    participant DB as DynamoDB
    U->>GW: request with Cognito token
    GW->>F: authorizer passed
    Note over F: the function's own role has no DynamoDB actions at all
    F->>F: verify the token - the caller is its sub, never the request body
    F->>F: shared check - the token's app client and group<br/>api-coach: coach app client + Coach<br/>api-client: family app client + Client
    opt wrong app client or wrong group
        F-->>U: 403 Forbidden - no route code runs
    end
    alt api-coach
        F->>STS: AssumeRole coach-tenant - tag coachId = sub,<br/>source identity sub, session name coach-sub
        STS-->>F: credentials for that coach only (cached per container)
    else api-client
        F->>STS: session 1 - AssumeRole client-tenant tagged clientId = sub
        F->>DB: read the family's own link items (CLIENT#35;sub)
        DB-->>F: coachId and linkStatus (ACTIVE or PENDING)
        F->>STS: session 2 - tagged clientId, coachId, linkStatus
        STS-->>F: credentials (cached per tag set)
    end
    F->>DB: read or write with those credentials
    alt key inside the tagged partition
        DB-->>F: done
    else any other partition
        DB-->>F: AccessDenied - refused by the database,<br/>whatever the code asked for (LeadingKeys condition)
    end
```

### Client writes into a coach's partition

How `api-client` checks a family's link before it writes anything into a coach's partition, and what it does when the check fails.

```mermaid
sequenceDiagram
    participant F as Family (web)
    participant API as api-client λ
    participant CD as core.data (in api-client)
    participant DB as DynamoDB
    participant CW as CloudWatch
    participant SNS as SNS (owner's phone)
    F->>API: a write into the coach's partition
    Note over API: clientId = the verified token's sub, never the request body (§7)
    alt new write - book a lesson, a recurring series, edit a skater
        API->>CD: ClientLinks.requireActive(caller, skaterId)
        CD->>DB: read the family's own link items, in their own tenant session
        alt linked and ACTIVE
            CD-->>API: LinkedSkater (private constructor)
            API->>CD: repository write - takes a LinkedSkater, no String overload
            CD->>DB: write into the coach's partition - the client-tenant role<br/>confines it to that coach. A booking with an invited skater or a sibling<br/>also holds a ConditionCheckItem on their STUDENT#35;, studentStatus = ACTIVE.<br/>Every booking checks attribute_not_exists(bookingBlockedAt) on each skater (not built yet)
        else linked, but declined or still pending (removed: Phase 2)
            CD-->>API: not ACTIVE - an ordinary application event
            API-->>F: 409 "Mia's lessons are no longer available to book.<br/>Contact Coach Dana."
        else never this family's
            CD->>CW: security event to the access-log group - identifiers only
            API-->>F: 404 not found
        end
    else write to an existing item - cancel a lesson, change a recurrence
        CD->>DB: update or delete with condition clientId = :callerSub,<br/>added inside the repository method
        alt the family's own
            DB-->>CD: written
        else another family's seat
            DB-->>CD: ConditionalCheckFailed
            CD->>CW: security event to the access-log group - identifiers only
            API-->>F: 404 not found
        end
        opt the cancelled seat had invited another skater, still INVITED
            CD->>DB: in the same transaction, end it WITHDRAWN -<br/>condition invitedByClientId = :callerSub and INVITED
        end
        Note over CD,DB: once accepted, that seat is BOOKED and the other family's -<br/>the cancel is an ordinary leave and doesn't touch it
    else Keep after the other skater left
        CD->>DB: update the lesson time - condition pendingLeave.stayingStudentId<br/>= the caller's skater and answerBy not passed (the family never reads the pending leave)
        Note over CD,DB: ConditionalCheckFailed here - answered or cancelled since - shows as no longer available
    else answer an invitation - accept or decline
        API->>CD: ClientLinks.requireActive(caller, skaterId) - always
        CD->>DB: update the invited seat, or move it to SEATEND#35; DECLINED -<br/>condition no clientId, INVITED, studentId = the caller's skater
    end
    Note over API,DB: besides its own seats and invitations, a family writes only the coach's lesson time<br/>(every booking and cancel updates it). The one record of another family's it can change -<br/>answering an invitation addressed to its own skater, accept or decline
    Note over CW: a metric counts security events
    opt one family 3+ in 15 minutes, or everyone 10+ in a day (configurable)
        CW->>SNS: alarm pages the owner
    end
    Note over API,CD: an ArchUnit rule fails the build if anything outside core.data<br/>makes a LinkedSkater, or api-client reaches the coach's partition another way
```

### Least privilege
- **One IAM role per Lambda**, granted only the specific actions it needs (e.g. the end-of-day report λ, Phase 2, gets `dynamodb:Query` on GSI2, `dynamodb:GetItem` for student names and the coach profile, `ses:SendEmail` and `s3:PutObject` scoped to the reports bucket/prefix — nothing else). The full per-function table is in **ADR-MASTER §2** (Execution roles). Only the scheduled jobs that need it hold GSI2 (day-of reminder and drift check; the end-of-day report too from Phase 2), an index that crosses tenants. GSI4 crosses tenants too: `sched-deadline-sweep` reads it every hour. So does GSI3 for `sched-late-payment`, which scans it nightly and may update only the fee attributes on `SEAT#` and `CANCELLED#` items and the `bookingBlock…` attributes on `STUDENT#` items, limited by `dynamodb:Attributes`. The end-of-day report (Phase 2) only reads the table; it writes nothing. `consumer-invite` writes across coaches, but only copies: reads, plus `UpdateItem` limited by the `dynamodb:Attributes` condition to the key fields and `partnerName`, `partnerStatus`, `invitedClientId`, `GSI1PK`, `GSI1SK`, `choiceAnswerBy`, `freedPlace`, its email guards `inviteEmailSent`, `joinedEmailSent`, `joinedHostEmailSent` and `emailSent`, and `requestId`; no `PutItem` or `DeleteItem`. `sched-deadline-sweep` is one of two functions whose execution role can delete in any coach's partition (with `consumer-schedule-change`; `consumer-student-link` deletes only in `CLIENT#` partitions). `sched-deadline-sweep` holds no `ses:SendEmail`: it sends no email. Only `sched-deadline-sweep` can read GSI4; the roles of `sched-lesson-roller` and `sched-deadline-sweep` are in `infra/lib/jobs.ts` (ADR-MASTER §2).
- No wildcard `dynamodb:*`, `ses:*`, or `s3:*`. `cdk-nag` fails the build on any.
- **Production deploys come only from GitHub Actions, with no stored AWS keys**. Each account has its own least-privilege deploy role, reached through OpenID Connect (OIDC) by a trust rule locked to this repository and, for production, its `production` environment on `main`. Production takes only a tagged build from `main`, and every production deploy waits for the owner's approval; actions are pinned to commit hashes. Dev may also be built by hand with `build-dev`, signed in through IAM Identity Center.
- **A limit worth knowing before relying on this:** in a single-table design, per-function
  roles cannot separate *item types*. DynamoDB fine-grained access control conditions on the
  partition key (`dynamodb:LeadingKeys`) and on attributes — there is no sort-key condition —
  so a role permitted to write `CANCELLED#` lines can write `SCHEDULE#DATE#` items too.
  **A static execution role cannot scope a function to one coach** — `dynamodb:LeadingKeys`
  compares against the caller's credentials, and an execution role serves every tenant.
  That is why the two API functions use **per-request tenant roles** instead;
 everything else keeps its execution
  role. What roles bound is **which actions**, **which indexes** (index ARNs are separate
  resources, so omitting GSI2 genuinely blocks cross-tenant reads), **which services**, and —
  for the two API functions — **which coach** or **which client**. Item-type separation still comes
  from routing and token scope, and `AccessContext` and
  the cross-tenant test still carry real weight.

### Deploys

The only way code reaches
production. Every merge into `main` builds, runs every test that needs no AWS, and tags a
version; production deploys only a tagged build, after the owner's approval. The browser flows
run in dev while the change is worked on and check production right after the deploy.

```mermaid
sequenceDiagram
    participant O as Owner
    participant GH as GitHub (main, protected)
    participant W as GitHub Actions workflow
    participant Env as production environment
    participant PrR as Production deploy role
    participant SM as Secrets Manager
    participant Prod as Production
    O->>GH: merge a pull request - checks must pass
    GH->>W: the push to main starts the workflow
    Note over O,GH: earlier, while working: the browser flows run in dev
    Note over W: actions pinned to commit hashes,<br/>read-only token by default (d2.1, d2.6)
    W->>W: build the JARs, run the unit tests, ArchUnit and mutation testing
    W->>GH: tag the build with a version - production deploys only tagged builds
    W->>Env: ask to deploy to production
    Env->>O: waits for the owner's approval
    O->>Env: approve - deploys from main only (d2.4)
    W->>PrR: OpenID Connect (OIDC) token - must come from the production environment
    PrR-->>W: short-lived credentials (d2.3, d2.7)
    W->>Prod: deploy the tagged build
    W->>SM: read the test accounts' passwords - the one secret it may read
    W->>Prod: post-deploy check - as the test coach and family,<br/>save a schedule change that cancels a booking
    alt check passes
        Note over W: release done
    else check fails
        W-->>O: the job fails - the owner rolls back
    end
    Note over Prod: between releases the up-check watches -<br/>a scheduled canary is Phase 2
```

**Security scanning**. Secret scanning with push
protection stops a credential reaching the public repository. Dependabot raises alerts and fix pull requests for
vulnerable dependencies. CodeQL's static application security testing (SAST) runs on every pull request, and a high or
critical finding blocks the merge. ZAP's dynamic application security testing (DAST) attacks **dev only, never
production**, on seed data, before launch and before security-relevant releases, run from the owner's machine so its
findings never reach a public run log.

### Data protection
- **At rest:** the table and every bucket are encrypted with **AWS-managed keys** —
  `aws/dynamodb` and `aws/s3`. No monthly fee, and every
  use of the key is logged in CloudTrail, unlike DynamoDB's default AWS-owned key.
  **Customer-managed keys** ($1/month each) are the upgrade if any of these arrive: a key
  policy as a second lock beyond IAM; **crypto-shredding** — deleting a key so everything
  encrypted under it, including backups and the archive, becomes unreadable, one way erasure could
  work; or a customer or regulator
  requiring control of the keys.
- **Durability:** **Point-in-Time Recovery (PITR) is enabled** on the main table, with
  **deletion protection** and an explicit `RemovalPolicy.RETAIN` in the CDK stack.
 Restores land in a *new* table, so recovery is a runbook rather
  than a button — and that runbook does not yet exist. A **monthly DynamoDB export to S3** (Glacier
  Instant Retrieval, kept 12 months) covers what PITR's 35 days can't.
- **In transit:** Transport Layer Security (TLS) everywhere (CloudFront, API Gateway); enforce `aws:SecureTransport` on the reports bucket policy.
- **S3 reports bucket:** private — **Block Public Access** on, no public bucket policy, SSE-KMS, versioning + a retention **lifecycle policy**.
- **Cancellation records** name students and carry contact-adjacent data, so they inherit the same posture as any other student data. Their retention window is set by the legal review and applied through TTL.
- **Retention and archive**. Items expire from the table through TTL. A dedicated
  archiver — a second reader on the stream, separate from the notification Pipe — copies
  every TTL-removed item to a private archive bucket, one object per item keyed by coach and
  student so an erasure request can find and delete it. The bucket has versioning off, so a
  delete really deletes. A lifecycle rule moves objects to **S3 Glacier Deep Archive** after
  30 days — with an explicit size filter, since S3 does not transition objects under 128 KB
  by default — and expires them after a window the legal review sets. Deep storage is chosen
  for friction rather than cost: archived children's data can only be read through a
  deliberate restore that takes hours. The notification Pipe drops TTL removals explicitly.

  **Expiry to archive, step by step**:

```mermaid
sequenceDiagram
    participant DB as DynamoDB
    participant St as DynamoDB Streams
    participant P as EventBridge Pipe
    participant A as TTL archiver λ
    participant S3 as S3 archive bucket
    DB->>DB: TTL deletes an item past its expiresAt (typically within a few days)
    DB->>St: REMOVE record with the item's old image
    St->>P: read by the notification pipe
    Note over P: drops TTL removals on purpose - nothing reacts to an expiry
    St->>A: second reader - its filter matches only REMOVEs made by DynamoDB itself
    Note over St,A: deletes the app makes (a cancelled seat) are not archived -<br/>they already leave a CANCELLED#35; record
    A->>S3: PutObject the old image, key derived from the item's key
    Note over A,S3: a redelivered event rewrites the same object - idempotent.<br/>No table access at all.
    Note over S3: moves to Glacier Deep Archive after 30 days
    opt the archiver keeps failing
        Note over St,A: no dead-letter queue - the stream-age alarm raises it,<br/>PITR (point-in-time recovery, 35 days) is the fallback
    end
```

- **Check-in device cache**. The phone caches **today's lessons only** —
  student names and times, no contact details. A guardian's contact details are fetched from
  `api-coach` when the coach taps a student, **only with signal**, shown for that tap and
  never stored; offline the tap says *"Contact details need a connection."* Every reveal is
  logged when it happens.
- **Coach profile photos** are **Phase 2**. MVP has no user-uploaded content: no photo bucket, upload path or resize
  step, and `profilePhotoKey` is never set. When photos arrive they are optional, capped at
  2 MB, resized to 512 px, original not kept.
- **Secrets:** any third-party keys in **Secrets Manager**, never in env vars/code.
- **Audit:** CloudTrail on, **with data events in both environments**. PII access logging is
  specified in ADR-MASTER §18: application-layer logging names
  the human (CloudTrail can for the two API functions, which run under sessions named for the coach or client, but not for functions on an execution role), scheduled jobs emit one aggregate line per run, client reads are tagged by
  relationship, the share-code lookup and the share-check are logged reads (each returns a child's display name), and log lines carry identifiers but **never values**. Retention is deferred
  to the legal review. What pages and what waits for the morning dashboard is in ADR-MASTER §19
  (the API answering with server errors pages). Tenant-isolation proof remains open — see
  [Open-Pending.md](Open-Pending.md) §9. The one boundary in the system that
  only code enforces is the client-write link check in the Authorization section above;
  it is the thing most worth logging and testing.

### Lower environments

**Production is the only long-running environment**. A **dev environment** — a full
stack built from the same infrastructure code — is built when there is work for it and
destroyed when that work is done; one at a time, not one per branch. The owner builds it with
`build-dev`, from their own machine signed in through IAM Identity Center, or from a workflow.
Each dev table is **created from one import file** when the
stack is built: **seed data** by default, or, after launch and only on request, a **masked
subset of production** — never both. Because a copy of
production is a copy of children's data, **masking happens in the export→transform→import
pipeline, never after loading** — an unmasked row must never exist in a dev table, even
briefly (masking rules, which also replace each registration number with a fake in the right shape for its organization).

**Production and dev are separate AWS accounts** under one AWS Organization. The
account boundary is what keeps dev in Simple Email Service (SES) sandbox mode, which applies
per account, and it means dev credentials can't destroy anything in production. The masking
job, the load log and dev's access logs live in a small data-loading stack in the production
account, apart from the application stack. **An AWS Step Functions workflow
prepares each masked build**: export → transform Lambda → masked file; a failed check stops it
before any file is written. Dev's table is then created from that file, and the scan runs as soon
as the build finishes. The raw export lands in an
export bucket only the transform can read, deleted automatically after a day; the masked output
goes to a separate bucket only dev's import can read, also deleted after 24 hours. A restart is a fresh run, never a resume.


```mermaid
flowchart LR
    subgraph Prod["Production account"]
        DDB[("DynamoDB<br/>production table")]
        subgraph DataLoad["Data-loading stack"]
            SFN["Step Functions workflow<br/>(build-dev --masked, on request)"]
            ExportB["🪣 Export bucket<br/>(raw export, only the transform reads it,<br/>deleted after a day)"]
            L_Transform["λ Transform<br/>(subset, mask, remap to test accounts,<br/>asserts on its own output)"]
            MaskedB["🪣 Masked bucket<br/>(only dev's import reads it,<br/>deleted after 24 hours)"]
            Logs["Load log and dev access logs"]
        end
    end
    subgraph Dev["Dev account (built on demand)"]
        Seed["Seed data file<br/>(the default)"]
        DevTable[("Dev table<br/>created from one import")]
        DevReports["🪣 Dev reports bucket"]
        DevArchive["🧊 Dev archive bucket<br/>and photo storage"]
        Scanner["λ Dev scanner<br/>(after every masked build,<br/>daily, and on demand -<br/>can read dev only)"]
    end
    SFN -->|starts export| DDB
    DDB -->|export, optionally --as-of within PITR| ExportB --> L_Transform
    SFN --> L_Transform
    L_Transform -->|every check passes| MaskedB
    L_Transform -.->|a check fails: stop, nothing written| SFN
    MaskedB -->|imported when dev is built| DevTable
    Seed -.->|or, by default| DevTable
    Scanner -->|scans| DevTable
    Scanner -->|scans| DevReports
    Scanner -->|scans| DevArchive
```

**One masked build, step by step**:

```mermaid
sequenceDiagram
    participant O as Owner (build-dev)
    participant Acc as Dev account stack
    participant SF as Step Functions (prod data-loading stack)
    participant Prod as DynamoDB (production)
    participant Ex as Export bucket
    participant T as Transform λ
    participant Mb as Masked bucket
    participant App as Dev application stack
    participant Sc as Scanner
    O->>Acc: 1 - build dev's Cognito user pools and test accounts
    O->>SF: 2 - build-dev --masked --coaches ... [--clients ...] [--as-of ...] --reason "..."
    Note over O,SF: run history and CloudTrail's record of who started it<br/>cover most of the load log
    SF->>Prod: start the export - now, or --as-of within the PITR window
    loop until the export is done
        SF->>Prod: check on it
    end
    Prod->>Ex: raw export - readable only by the transform, deleted after a day
    SF->>T: run the transform
    T->>Ex: read the raw export
    T->>Acc: read the test accounts' subs by email
    T->>T: filter to the named subset, mask with a fresh salt,<br/>remap onto test accounts, one placeholder photo
    T->>T: self-checks - masked fields differ, reserved email and phone patterns,<br/>no production identifier survives, no duplicate keys
    alt any check fails
        T-->>SF: failed
        Note over SF: fail step - no masked file is written. A restart is a new run
    else all pass
        T->>Mb: masked file and its item count - deleted after 24 hours
    end
    O->>App: 3 - build the application stack, the table created from the masked file
    App->>Mb: import reads the file across the account boundary
    App->>App: compare the import's item and error counts with the transform's
    alt any difference
        Note over App: the build fails and the application stack is torn down
    else counts match
        App->>Sc: 4 - scan as soon as the build finishes, before anyone signs in
        opt finding
            Sc->>Acc: disable dev's Cognito app clients, page the owner -<br/>keys and field names only, never the value
        end
    end
    Note over Sc: also daily while dev exists, and on demand
```

Replacements are **non-deliverable by construction**: emails become `@example.com` (reserved
by Request for Comments (RFC) 2606), phones become `+1 555 01XX` (reserved by the North American Numbering Plan).
Dev additionally never leaves Simple Email Service (SES) sandbox mode and has no
toll-free/10DLC number, so it cannot reach a real person even if a mask were missed.
Masking is deterministic per load so the model's denormalised copies stay consistent, and
the salt is rotated each time so no stable fake-to-real mapping accumulates.

**The transform asserts on its own output** — every masked field must
differ from its source, emails and phones must match the reserved patterns, and every string
field must be either allowlisted as non-PII or recognisably masked. A failure aborts the
load: dev keeps what it had rather than receiving unmasked data.

**A load copies a subset, remapped onto test accounts**.
Every coach and client partition is keyed by a Cognito `sub`, which dev accounts can never
share, so a straight copy would be data no dev login owns. Each load instead names the
coaches and clients to copy (`build-dev --masked --coaches …`, with `--clients`, and `--as-of` to
export the table as it stood at a past moment within the PITR window) — there is no default
list — and assigns them by order to pools of test accounts (`coach-a@example.com`,
`client-1@example.com`, …) that are created each time dev is built. Every occurrence of a
copied identifier is rewritten, and the transform aborts if any production identifier
survives. Nothing linking a real identity to a test login is stored. Profile photos are never
copied: every coach gets one shared placeholder.

**A separate scanner then checks dev from the outside**, applying
the same deny-by-default rule to the dev table, the reports bucket and the archive bucket; any object in
photo storage other than the placeholder is a finding. It runs as soon as
every masked build finishes, before anyone signs in — not after a failed build,
which leaves no dev table to check (no masked file is written, or the stack is torn down) —
on demand, and **daily while dev exists** — the only trigger that catches data written
between builds. Its Identity and Access Management (IAM) role can
read dev and nothing else; a component that scans for PII must not be able to reach the
real thing.

**On a finding it contains automatically and destroys nothing**: the
dev Cognito app clients are disabled (one for the coach website, which includes rinkside check-in, and one for the family website), closing
every authenticated path to the data, and a
page goes out. Purge is a human action taken after triage, because deleting the data also
deletes the evidence of how it got there. The alert records item keys and field names and
**never the offending value** — writing an unmasked email into a log group moves the
exposure rather than ending it.

**Tearing dev down is a purge, so it follows the same rule**: no teardown while
a scanner finding is open; dev's access logs and the load log are kept outside the stack so
triage can still ask "did anyone read it?" afterwards; and teardown deletes everything dev
created, while production's table and buckets stay retained and deletion-protected, asserted
by an infrastructure test.

### ⚠️ Minors' data (this is a real obligation, not a nice-to-have)
Students may be adults or children. Where `isMinor = true`, we're storing data about a child plus their **guardian's contact info**, which triggers:
- **Parental/guardian consent** as the lawful basis for contact; SMS especially is opt-in, per phone number; client SMS is Phase 2.
- Likely **COPPA** (US) considerations and, depending on where coaches operate, state privacy laws. *Flagging for legal review before launch — not something to hand-wave.*

Because a coach's roster can mix both, the safe default is to treat a student as a minor until the coach says otherwise, and to apply these controls to **all** students regardless of age:
- **Data minimization** — collect only what's needed for scheduling, contact and the skater's registration number, which the rinks require and the coach passes on.
- Access logging + the ability to delete a student's data on request. *Deletion on request
  is Phase 2; the legal review should confirm launching without it.*
- The storage guardrails above — they cost nothing extra to apply uniformly and avoid a per-record compliance branch.

### Edge
- **WAF (Web Application Firewall), in MVP**: one web access control list (ACL) attached to the
  REST API's stage and to the Cognito user pool. CloudFront has no ACL of its own: it serves both
  sites and the API under `/api/*`, from the same host, so the API needs no cross-origin resource
  sharing (CORS).
  - **Only CloudFront reaches the API.** CloudFront adds a secret origin header (kept in Secrets
    Manager), and the firewall's first rule refuses any API request without it.
  - **Rate rules count by the visitor's address**, which a CloudFront Function on `/api/*` writes
    into a BladeBook header, overwriting any value sent. Cognito's requests count by their own
    source address. Limits per address:

    | Rule | Limit |
    |---|---|
    | Every request (separate counters for the API and for Cognito) | **1,000** per 5 minutes |
    | Client sign-up, the coach-code lookup, the share-code lookup and `/share-check` | **20** per 5 minutes |
    | Cognito sign-up and sign-in | **10** per 5 minutes |
    | `/health` | **100** per 5 minutes |
    | BladeBook Support's form (both APIs) | **10** per 10 minutes, its own counter |

  - **AWS managed rules**: the core rule set (SQL injection (SQLi), cross-site scripting (XSS)) and
    known bad inputs, on everything; the Internet Protocol (IP) address reputation list on Cognito
    only, because the API's requests arrive from CloudFront's addresses.
  - **Both sites allow visitors from the United States only** (the 50 states and DC), by a
    CloudFront Function on every request: a plain-language page on the site paths, a short JSON
    error on `/api/*`. Cognito has no country rule for now, so sign-up and sign-in can be reached
    from abroad, under Cognito's rate rules.
  - **In production every rule counts, not blocks, for the first two weeks after launch**, then
    blocks. The firewall is a pair of settings per environment (`wafEnabled`, `wafMode`);
    production's is never off. **Dev starts with it off**; turning it on in block mode and
    re-running the Playwright flows is one of the last checks before the initial launch and
    before releases that change the API's routes or request shapes.
  - **Logs** (`wafLogging`) record only requests a rule matched, with the `Authorization` header
    redacted, kept 30 days pending the legal review; on in production from launch, and in dev
    whenever its firewall is on.
  - The JSON Web Token (JWT) and the firewall do different jobs: the token decides who may call a
    route; the firewall stops floods and attack patterns, including on routes with no token.
- API Gateway **throttling** to cap abuse and cost.

---

## 8. Scheduled Jobs

| Job | Trigger | What it does |
|---|---|---|
| Day-of reminders | EventBridge Scheduler, ~7:00am (coach timezone) | Query `DATE#today` on GSI2, email each family once per coach, listing their lessons that day (SMS is Phase 2). Also emails each coach with lessons that day one list of them, at their login email, with the rinkside link first; no lessons, no email. |
| End-of-day report — *Phase 2* | EventBridge Scheduler, ~9:00pm | Query `DATE#today` on GSI2, split the seats into checked-in, no-show and pending (§6.4), archive to S3 (writes nothing to the table), email the coach. |
| Unpaid-lesson reminder | EventBridge Scheduler, weekly (Monday morning) | Scan GSI3 for seats unpaid for more than 7 days, email each coach one list asking them to mark each paid or waived, and stamp `settleReminderSentOn` with that Monday so a re-run doesn't list it twice. A lesson is listed every Monday until it is settled. |
| Drift check | EventBridge Scheduler, nightly | For every coach with lessons in the next 30 days (found through GSI2), check for unfinished change batches and for lesson times that don't match the current schedule. Writes nothing itself: a batch stuck over an hour goes to `consumer-schedule-change` to finish, paging only if that fails; pages for a lesson that should have been cancelled; dashboard for outstanding re-prices. |
| **Lesson roller** (`sched-lesson-roller`) | EventBridge Scheduler, nightly | Keeps lesson times stored to the end of the booking window **plus 12 months** — about 15 months ahead — so every date a series can reach already exists, creating only lesson times that don't exist. Reports a completion metric: a missed night shows on the dashboard after one night and pages after **3** (defaults that can be changed). No dead-letter queue. A second rule, `sched-year-close` (January 1–7), saves last year's figures for every coach (ADR-MASTER §12). |
| **Deadline sweep** (`sched-deadline-sweep`) | EventBridge Scheduler, **every hour** | Queries GSI4 for invited seats whose deadline is due, re-checks each, and acts: expires invitations not accepted by the lesson's start (`EXPIRE`); no answer to a pending leave keeps the lesson (I36). Removes the deadline of each record it acts on and sets none. Its `DeadlineSweepCompleted` metric drives the missed-run alarm, which pages after **2 hours** with no completed run (a default that can be changed). No dead-letter queue (§6.10). |
| **Late-payment run** (`sched-late-payment`) | EventBridge Scheduler, daily 02:00 Central Time | Scans GSI3 for overdue unpaid lines; adds the late-payment fee once (conditional update); sets `bookingBlockedAt` on blocked families and sends the coach the booking-paused email; clears blocks whose overdue balance is $0 |

**These are the only seven scheduled functions, six of them in MVP** (the end-of-day report is Phase 2). One more schedule runs no function of ours: a monthly DynamoDB export to S3, started by EventBridge Scheduler, kept in S3 Glacier Instant Retrieval and deleted after 12 months. The third exists because a lesson only expires once
settled, so an unsettled one would otherwise sit forever unnoticed. The fourth
exists because a lost event raises no error and leaves nothing retrying. The
fifth exists because open times are **stored**, not computed, so something must keep
them stored ahead of the families. The sixth exists because an invitation's expiry is
due at a time, not on an event. It runs hourly because nothing here needs better than an hour
and one-off timers would each need creating, moving and cancelling. The seventh, `sched-late-payment`, exists because a late-payment fee and a
booking block start when time passes, not on an event: it runs once a night at 2am Central
Time for every coach. The fifth, sixth and seventh have no dead-letter queue: each is safe to run twice,
and a missed run is caught by its completion metric's alarm instead. Their IAM
roles are in `infra/lib/jobs.ts` (ADR-MASTER §2). Recurrences are materialized at booking time, and cancellation is
event-driven.

*Timezone:* `Coach.coachTimezone` is a required IANA identifier stored from the first write,
and every lesson time carries `startsAtUtc` and `coachTz`. MVP runs one
Scheduler rule per job pinned to the launch timezone (Central, `America/Chicago`) using Scheduler's native IANA
support, which handles daylight saving time (DST). A second timezone is one more rule — no migration, no key
redesign.

---

## 9. Notifications

| Channel | Service | Cost | Notes |
|---|---|---|---|
| Email | SES | ~$0.10 / 1,000 | Primary channel; ~$0 at our scale. Must move SES out of sandbox before prod. |
| SMS | SNS | ~$0.01–0.02 / msg | **MVP: the coach's late-cancellation text only** (`smsCancellationAlerts`). Client texts are **Phase 2**; their opt-in is per phone number, held on the client profile and copied to each student. Requires US toll-free/10DLC number registration (~$2/mo + one-time). |

Every client always gets **email**, and in MVP only email. Layering SMS on where `smsOptIn = true`
is **Phase 2**.
Delivery always targets the client contact fields, so an adult student is notified
directly and a minor's guardian is notified on their behalf — same code path.

**Replies go to the coach.** Every client-facing email sets `Reply-To: businessEmail` from
the coach profile, which defaults to the login email. The envelope sender stays
the application's verified domain, so SES identity and bounce handling are unaffected. This
means the day-of and payment reminders read the coach profile as well as the student.

**Email to the coach goes to the login email.** The morning email and the weekly unpaid-lesson reminder (and, from Phase 2, the end-of-day report) go to `loginEmail`, the address Cognito verified, never to `businessEmail`. *Exception: the
booking-paused email, sent when a family is blocked for an overdue balance, goes to `businessEmail` if set,
else `loginEmail`.*

**Day-of reminders are one per family per coach per day**, listing each of that family's
lessons with that coach.

**Cancellations are grouped too** — one message per client per *batch*, listing
that client's cancelled lessons, because the triggering event is one decision that
happened to touch several lessons rather than one lesson. When the
**client** cancels **inside the coach's notice period** (`requiredNoticeHours`), the message
goes to the **coach** instead — by email, and **by text too if the coach has opted in**
(`smsCancellationAlerts`, unticked by default). When the coach chooses *Cancel* for a family blocked for an overdue balance
(`cancelledBy = UNPAID_BALANCE`), the family gets one "Lessons cancelled for an unpaid balance" email
listing every cancelled lesson, and the coach gets nothing.

### SMS is one segment

*In MVP these rules apply to the coach's late-cancellation text; the client templates below are
Phase 2.*

| Rule | Why |
|---|---|
| **160 characters, hard-enforced** before `sns:Publish` | Past one segment the carrier splits the message, bills per segment, and guarantees nothing about ordering or reassembly |
| **GSM-7 characters only** (the Global System for Mobile Communications (GSM) 7-bit alphabet) | One character outside GSM-7 — `’`, `—`, `é`, any emoji — flips the whole message to UCS-2 (Universal Coded Character Set, two bytes a character) and drops the limit to **70**. Extension-table characters (`[ ] { } \ ~ ^ \|` and `€`) count as two |
| **The SMS is a pointer; the email is the record** | 160 characters cannot hold a lesson list or payment instructions, so it states what happened and directs to the email — which every client always receives |
| **Never interpolate user-authored free text** | `paymentInstructions` above all: unbounded, PII-adjacent, and half of it is worse than none because it looks complete |
| **Budget and truncate variable fields deterministically** | A long student name must never push a message into a second segment |

Every text to a family opens **`<Coach name> via BladeBook:`**; texts to the coach open **`BladeBook:`**. The coach's name is budgeted at 20
characters and transliterated to GSM-7. Worst-case lengths: day-of reminder
**88**, payment reminder **115**, cancellation digest **105**. As a consequence, the coach's payment instructions are **email-only**.

**One message is exempt: the opt-in confirmation**, sent once per phone number when SMS is
turned on: in MVP, when a coach ticks `smsCancellationAlerts`; for clients, Phase 2. It carries the program identity, frequency and rate disclosures, and
the HELP/STOP instructions — at most ~230 characters, two segments — so the recurring templates
don't have to spend budget on compliance text. The GSM-7 and no-free-text rules still
apply to it.

**Check `CheckIfPhoneNumberIsOptedOut` before every publish.** SNS honours STOP itself
but does not error when you publish to an opted-out number, so a naive send records
success for a message that was never delivered. A suppressed send is recorded as
`SUPPRESSED` — distinct from `FAILED` — and flips `smsOptIn` to false so the coach's view
matches reality.

**"Sent" means SES/SNS accepted the message**, not that it was delivered or read. Real
delivery confirmation needs SES event destinations and is not in MVP.

---

## 10. MVP Scope vs. Later Phases

### MVP (Phase 1)

| # | Feature | Source |
|---|---|---|
| 1 | **Coach signup** (self-serve; timezone + currency captured here), coach auth, student roster, and the **PENDING confirmation queue** | — |
| 2 | Client **self-registration with a `coachCode`**, including multiple children in one sign-up, **one or more coach codes at sign-up**, and **adding further coaches** later; a skater can have several coaches, each approving separately; each skater gives one registration number (US Figure Skating, USA Hockey or Learn to Skate USA), checked for shape only | — |
| 3 | Coach **schedule editor**, reached from two dashboard buttons — *Edit weekly schedule* and *Add time off or a special schedule*. Time off is a name and a date range, nothing else; a special schedule is the tabbed form (start of day (SOD), end of day (EOD), lesson length, cost, **rink** — fixed to Pelham Civic Center (PCC) in Phase 1 — and **ice type**, required and never shown to families) with a live slot calendar and per-slot selection | `FeatureDecriptions/Schedule Creater.md` |
| 4 | **Monthly calendar** for both coach and client, with prev/next navigation; the coach also gets a **Sun–Sat week view**, and the client opens a day, whose strip shows its week | — |
| 5 | Clients book open lesson times **up to three months ahead** (the months the booking page shows, checked by the system) — **single or recurring with an end date** (≤12 months after the first pick), partial success reported per skipped date. Every booking is private; the booking family can **invite another family's skater by share code** to share it, up to the block's `maxSkaters` (default 1, at most 2 — a setting that may be raised; the lesson's set price is split evenly between the skaters). Only a skater the coach has accepted can be invited or added as a sibling. Either family can leave under the same rules; after an in-time leave the staying family keeps the lesson at the full price or cancels with no charge — for a series, **Keep all** or **Cancel all remaining dates**, or date by date — and a lesson the other skater left in time is a **freed place** that can take a one-lesson invite. An unaccepted invitation expires at the lesson start, acted on by an **hourly sweep** | — |
| 6 | **Validation, impact preview and explicit acceptance** before any schedule save — covering default *and* temporary changes, cancellations *and* re-pricing, with a large-price-change warning, an **odd-cents warning** when a shared block's price doesn't split evenly, and the change's status shown until it finishes | — |
| 7 | **Cancellation records** + notification with send/failure state, routed by actor | — |
| 8 | **Client cancellation** — per-lesson cancel with confirmation, plus recurrence management (move the end date earlier, reduce the frequency, or cancel all future lessons; while a series is shared, only cancel one lesson or cancel the series) | — |
| 9 | **Coach week view** — the week by timeslot, showing *Open*, the student's name, or a held lesson time | — |
| 10 | **Coach cancellation** — one lesson, one day, or one week, from the week view or the rinkside check-in page, choosing release-or-hold per lesson | — |
| 11 | Day-of email reminders to families, and the coach's morning email with the rinkside link | §6.2 |
| 12 | **Attendance on the rinkside check-in page**, a mobile-first section of the coach website at `/rinkside/` on the coach host — check-in *and* no-show, recorded rinkside on a phone, capturing offline and replaying when signal returns; guardian contact details on a tap, only with signal and never cached; lesson cancellation. Same sign-in as the coach website; routes in `api-coach` | §6.3 |
| 13 | **Payments surface**: price and currency on each lesson time, plus a **coach payment dashboard** — lessons in a required date range, mark as paid with **how the client paid** (the payment types on the coach's profile, including Cash if the coach turned it on, plus *Other*; no free text; optional, editable, seen only by the coach), **mark as waived**, waive a late-payment fee alone, filter by unpaid — plus a **coach lesson list** over the same date range where attendance can be corrected to attended or no-show | — |
| 14 | *Not in MVP: the end-of-day report email to the coach is Phase 2 (below)* | §6.4 |
| 15 | **Coach late-cancellation text** (`smsCancellationAlerts`), including its one-off opt-in confirmation message. Client SMS is Phase 2 | §9 |
| 16 | **Financial page** for taxes: year-to-date (YTD) total gross (money received: lessons marked paid plus missed-lesson fees collected, plus late-payment fees paid, in their own column; counted by lesson date; calendar year, closed once it ends), plus a **summary CSV download** (monthly gross and paid-lesson counts, and the month's paid late-payment fees) for this year or last. *Rink fees are Phase 2.* | `FeatureDecriptions/Coach Financial Page.md` |
| 17 | **Late-payment fee**: a coach's optional fee, one amount, added once to a line still unpaid the coach's days after the lesson ends; paid with the lesson, shown split out, waivable alone | `FeatureDecriptions/Late-Payment Fee.md`, `docs/specs/mvp/late-payment-fee.md` |
| 18 | **Booking block**: a family with an overdue balance can't book with that coach until the coach's marking brings it to $0; the coach is asked to keep or cancel their upcoming lessons | `FeatureDecriptions/Prevent Booking.md`, `docs/specs/mvp/prevent-booking.md` |
| 19 | **BladeBook Support**: a signed-out Support page and form on both websites and the rinkside page, for someone who has lost the phone their two-step sign-in code comes from; the ticket is saved and emailed to support, which turns two-step sign-in off after identity checks | `FeatureDecriptions/Support.md` |

> **Scope warning.** MVP has eighteen features (feature 14 is Phase 2). Features 3, 4, 6, 9
> and 10 are all the same surface — a coach spends nearly all their time in the schedule and
> week views, and that surface is the largest single piece of MVP work by a wide margin, as
> well as the thing a coach judges the product by. Feature 12 is the **rinkside check-in page**, which is
> less work than that schedule surface but has its own offline requirements: a service
> worker, a replay queue and its own entry point. Its Harbor design is
> in `design/harbor/rinkside/`.

### Phase 2+
- **SMS to clients**: day-of and payment reminders, the cancellation digest, shared-lesson
  invitation and price-change texts, with the client's opt-in and its confirmation. MVP's only text is the coach's late-cancellation alert.
- **A client's view of their own cancellation history**. In MVP a family learns of a
  cancellation only by email. A family's unpaid lessons are MVP, on the family Payments page
  (`FeatureDecriptions/Family Pay Buttons.md`); the coach's view of cancellations is MVP, the
  Cancelled tab on Lessons.
- **Skate Canada and Hockey Canada numbers** at sign-up. Phase 1 takes US Figure Skating, USA
  Hockey or Learn to Skate USA.
- **Financial page: past years on screen, and a detailed per-lesson export** with skater names (a logged PII read). The summary export is MVP.
- **Rink fees** on the financial page and in its download, calculated by BladeBook (`Q_Rink-Fees.md`).
- **Rink selection** in the schedule builder, from the rinks BladeBook has ice types for. Phase 1
  is fixed to PCC.
- **"Also coached by"** — a coach sees the names of a skater's other coaches,
  with a one-off backfill of `otherCoaches` when it ships.
- **Personal prices** (`priceMinorOverride`), and the shape of a discount
  (Kim's list §5). MVP charges every skater the schedule's price.
- **Deleting a student's data on request (erasure)** — not yet designed; it must reach the table, the archive, the monthly backups and every coach the
  skater had, plus the erased-ID list a restore re-applies (Open-Pending §8).
- **Closing an account.** MVP has no way to close a coach or family account.
  Designed with it: what closing one side does to the other for an account that is both
  (`FeatureDecriptions/Coach Who Is Also a Parent.md`, question 8).
- **Phase 3: a reminder to renew a skating membership or update the number** (Kim). MVP doesn't check whether a number has lapsed.
- **Phase 3: travel time between rinks in the clash check.** MVP warns only about lessons that
  overlap in time.
- **Applying a saved schedule** — the second half of the schedule editor's optional Name field.
- **Recurrence extension** — moving a recurrence's end date *later*, which re-runs
  materialization. MVP only moves it earlier.
- **A coach booking on a client's behalf**. Whether it is held to the three-month booking window is open.
- **Changing a coach's currency** after signup. The value is chosen once at signup and is
  stamped onto every lesson time, so a later change leaves earlier lessons in the original
  currency — correct, but it means the payment dashboard must render a mixed list without
  totalling it.
- **The missed-lesson fee**. A separate amount, set **per block in the schedule
  builder** and stamped on the lesson time alongside `priceMinor`, so the client sees it at the
  point of booking; `0` means no fee. **Only the client pays, for their own late cancellation or
  a no-show**, never for a coach or schedule-change cancellation. The plumbing is already MVP:
 a family's late cancellation is charged at the
  skater's seat price, at the coach's discretion, on a `CANCELLED#` line with a payment
  lifecycle and GSI3 membership, and a no-show stays unpaid at the seat price. Whether the fee
  replaces those amounts or is added to them is open (`docs/specs/phase-2/missed-lesson-fee.md`).
- **Cancellation reasons** — distinct email templates for sick, emergency, vacation.
- **The consent-link roster join for shared lessons**: inviting a skater new to the coach,
  `AWAITING_COACH` seats, the warning and its 9pm timing, the banners, the late-confirmation
  rule, `INVITER_LEFT`, the coach's Accept joining seats, and their emails. Answer review gap
  G16 first, for example with rotatable share codes.
- **Scheduled post-deploy check** — whether to run the cancellation-path check on a schedule between releases, and where: a GitHub Actions schedule or CloudWatch Synthetics. MVP runs it after each deploy only.
- **The end-of-day report** (§6.4): the 9 PM email to the
  coach listing the day's checked-in, no-show and not-recorded lessons, archived to S3, with its
  own function (`sched-daily-report`), IAM role and re-run rule. The coach analytics dashboard
  below depends on its archive.
- **Turning off the coach's morning email** — a switch on the email templates page. MVP sends it on every lesson day with no way to turn it off.
- **In-app payments** (Stripe/AWS integration) — explicitly *not* an MVP goal. Introduces refunds/credits, which the current no-ledger payment model cannot express.
- Waitlists / package plans.
- **Named, reusable schedule templates** ("summer camp", "off-season") — a more useful form of the temporary-schedule entity that was dissolved.
- **Coach-selectable themes** — a coach picks their theme, and **it runs throughout**:
  their own pages *and* the client-facing booking flow for every family they teach. It is
  the coach's brand, not a personal display setting. **Harbor ships as the only theme in
  MVP** (`design/harbor/`). Four alternates are specified and measured in
  `design/themes-phase2/`, but against Forest's 34-token contract; they need mapping onto
  Harbor's token set before this is a stored preference plus a stylesheet swap rather than a redesign. Two consequences:
  `Coach.themeId` resolves from the **`coachId` of the page being rendered**, never from
  the signed-in user; and because a client reaching a booking page is unauthenticated,
  the theme must be resolvable before first paint rather than fetched from a session.
- **Coach profile photos** — upload, a private bucket,
  a resize step and how the family's code screen shows the photo before sign-in. Until then every
  screen takes the no-photo path.
- **Real delivery confirmation** (SES event destinations, bounce/complaint handling).
- Coach analytics dashboard, fed by the archived daily reports.
- Multi-timezone scheduling (additive config — the data model already handles it).

---

## 11. Decision Record

Decisions are written in one of two places, by what they are about:

- **Architecture** — the data model, APIs, functions, jobs, events, infrastructure, security,
  isolation, and testing and CI — goes in [ADR-MASTER.md](adr/ADR-MASTER.md), by topic.
- **Business logic** — product rules, what users can do, prices, fees, deadlines, wording, screens,
  flows and phase moves — goes in the feature file in `FeatureDecriptions/`.

A ruling with both parts is split: the rule in the feature file, and only the structural change it
forces in ADR-MASTER. Where this document disagrees with either, they win. The ADRs it was built from are retired to
[`adr/retired/`](adr/retired/), kept for their original reasoning and rejected alternatives,
and no longer maintained.

### The largest open threads

- **Queued check-ins.** Check-in captures locally with no signal and replays when signal returns;
 how long a queued entry may sit unreplayed is open.
- **The coach-signup gate**. Signup is self-serve and
  ungated for now; what makes that acceptable is that **a fraudulent coach account is
  empty**, because student data arrives only when a family enters a `coachCode` handed over in
  person, and even then the student is `PENDING` until the coach confirms them. The signup uniform resource locator (URL)
  is intended to be gated by a **licence number issued on purchase**,
  which gates *commerce, not identity*, and does not discharge §7. If enrolment ever stops
  requiring an out-of-band code, the gate question reopens.
- **Missed-lesson charges**. What the fee is charged against when it differs from the
  lesson price, and the bounds on `requiredNoticeHours`.
- **Student data deletion.** §7 commits to "the ability to delete a student's data on
  request" as part of the minors' obligations, and nothing implements it. It is **Phase 2**;
  the legal review should confirm launching without it. The promise is already written into
  §7, so the gap is between a stated obligation and the product, not merely a missing
  feature.
- **The rink-number download** (Student First Name, Student Last Name, Skater Number, from the
  coach's Students tab) is a logged read of personal data. Phase 2, with the name split
  when the file is made.
- **Retention of cancellation records**, which name students,
  pending a conversation with a coach about whether cancellation records are needed for tax
  purposes — which would set the floor for any retention window, and would mean the answer is
  a business record-keeping requirement rather than a data-minimisation one.
- **Monitoring, logging and PII access auditing** — see
  [Open-Pending.md](Open-Pending.md) §9.

---

## 12. Cost Model (idle, us-east-1, approximate)

**Production**

| Component | Monthly |
|---|---|
| Lambda (all functions) | ~$0 (free tier) |
| DynamoDB (on-demand), PITR, monthly export to S3 Glacier Instant Retrieval | ~$0–2 |
| API Gateway (REST) | ~$0–1 |
| Cognito | ~$0 |
| EventBridge | ~$0 |
| SES (email) | ~$0–1 |
| S3 + CloudFront, including the archive | ~$1 |
| **WAF** — one web ACL ($5) + 10 rules at $1 each (1 origin-header, 3 AWS managed rule groups, 6 rate-based), plus $0.60 per million requests | ~$15 |
| **SMS** — for the coach's late-cancellation text (client texts are Phase 2): the number, plus carrier registration fees; a monthly campaign fee if 10DLC is chosen (toll-free vs 10DLC is open) | ~$3–12 |
| **CloudWatch alarms** — the pages and dead man's switches, ~15–20 | ~$2 |
| **Route 53 hosted zone** for the production subdomain (~$0.50) + the domain's yearly renewal at Cloudflare | ~$2 |
| Encryption keys — **AWS-managed**, no monthly fee (§7) | ~$0 |
| CloudTrail data events, Secrets Manager (including the post-deploy check's test-account credentials, ~$0.40), WAF logs | under $1 |
| Up-check: two health checks, home page and API `/health` | about $1 |
| **Production subtotal** | **~$25–37** |

**Dev** (built on demand, destroyed when done)

| State | Monthly |
|---|---|
| Not running — most months | ~$0.50 — the `dev.<domain>` hosted zone, kept in the dev account between builds |
| Up for a session — WAF off, alarms off, no SMS number | pennies to a few dollars, for the hours it is up |
| WAF on — before launch and before WAF-relevant releases | the web ACL and rules prorated for those hours |
| A masked build — after launch, on request | a cent or two per build: the production export, the transform and the import |

**Total, most months: ~$26–38** (production, plus dev's hosted zone), plus dev for the hours it is up.

> Costs scale with *usage*, and usage here is tiny — the design deliberately has **no always-on infrastructure** (no NAT gateway, no idle DB instance, no load balancer).
>
> Stored lesson times (about 15 months ahead per coach) and 12-month series mean
> the table holds an order of magnitude more items than a 7-day window would have. A
> schedule save can rewrite up to a year of lesson times — a few thousand writes, pennies.
> At this scale that is still cents, and GSI2 is queried one date at a time so its
> partitions stay small — but "how many seats exist" is not trivially bounded, and any
> future full-range scan must be written knowing that.
>
> `sched-deadline-sweep` runs about 720 times a month and the roller about 30; both sit inside
> the Lambda free tier, and their two missed-run alarms fit the existing alarm count. The same
> holds for `sched-late-payment`: about 30 runs a month, one small GSI3 scan each, and
> one more missed-run alarm.
