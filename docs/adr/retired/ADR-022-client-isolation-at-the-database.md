# ADR-022: Client Isolation Enforced at the Database as Well as in Code

## Status

**Accepted** — 2026-10-01. **Building on it waits for the client-gate tests in decision 9,
which run alongside ADR-021's.**

**Extends [ADR-021](ADR-021-tenant-isolation-at-the-database.md) to `api-client`**, which
ADR-021 decision 9 left code-only.

**Amends** [ADR-001](ADR-001-backend-stack.md) A6 (amendment A9: `api-client`'s roles,
including the `code-lookup` role for the step before sign-in),
[ADR-002](ADR-002-client-registration.md) (GSI1 keyed by client; the link carries the
student's price override), [ADR-006](ADR-006-open-booking-recurring-lessons-and-cancellation.md)
decisions 3 and 4 (retry attribution without `ALL_OLD`), [ADR-009](ADR-009-cancellation.md)
decision 4c (where the recurrence header lives), [ADR-012](ADR-012-pii-access-logging.md)
decision 1, [ADR-013](ADR-013-testing-requirement.md) decision 4,
[ADR-016](ADR-016-coach-signup.md) decision 7a and ADR-021 decision 6 (one more mirrored
field).

**Verified — 2026-10-05.** Decision 9's tests ran against a real table, using
[the gate-test runbook](../../runbooks/database-gate-tests.md): **every row passes.** Row 1 on
GSI1 came back as hoped: the index is locked to the family, so bookings need no copy under
`CLIENT#`. **Building on this ADR no longer waits.**

**Amended — 2026-10-05.** Decision **8**'s *"there is no IAM condition key for it"* was wrong in
effect: row 9, confirmed on a second run with a control (`gate-results-20261005-175359.txt`, results file, since removed; recoverable from git history), shows the
`client-tenant` policy **refuses** a failed write that asks for `ALL_OLD`. The database blocks
the leak; the ArchUnit rule stays as a second guard. Results: `gate-results-20261005-174949.txt` (results file, since removed; recoverable from git history).

**Amended — 2026-10-05.** [ADR-024](ADR-024-client-write-link-check.md) settles how decision 8's code-level link check is enforced:
new writes take a `LinkedSkater` that only `core.data` can create after checking the family's
links, and writes to an existing item carry a `clientId = :caller` condition, so DynamoDB
refuses a write to another family's booking. An ArchUnit rule holds both in place.

**Amended — 2026-10-06.** [ADR-025](ADR-025-many-coaches-per-skater.md) relaxes the one-coach rule, so decision 2's `coachId` is the
coach the request is about, chosen from the family's links, and `linkStatus` is per coach
(`ACTIVE` if any of the family's skaters is `ACTIVE` with that coach). No policy changes.

**Amended — 2026-10-06.** [ADR-026](ADR-026-shared-lessons-by-invitation.md) adds one read statement to `client-tenant`: `GetItem` on
`SKATERCODE#*`, limited to a skater's display name. *(Widened 2026-10-20 to `studentId` and the display name; see below.)* Decision 9's gate tests gain rows for it.

**Superseded in part — 2026-10-13.** *Decided by the owner.*
[ADR-031](ADR-031-lessons-and-seats.md) replaces decision **8**'s retry attribution through GSI1
with **a direct read of the family's own seat key** (`SEAT#<date>#<startTime>#<studentId>`),
strongly consistent: present means *already booked*, absent means *unavailable* (ADR-031 decision
4). The family only ever reads its own skater's key. Booking is rebuilt as **lesson times** and
**seats**, which brings these consequences here:

- **New item prefixes** in the coach's partition: `LESSON#` (stored lesson times), `SEAT#` (each
  skater's place) and `SEATEND#` (ended invitations). GSI1 now indexes seats:
  `GSI1SK = SEAT#<date>#<startTime>`.
- **Availability reads `LESSON#` items.** They hold nothing about who booked — no family data —
  so reading them reveals nothing (ADR-031 decision 1). *Revised 2026-10-13 (ADR-031 revision):
  a lesson time may carry a **pending leave** (random skater IDs and a time), `shareCount` and
  `joinOrder`. The availability allowlist must leave the pending leave out. No family needs to
  read it: `consumer-invite` copies its `answerBy` onto the staying family's own seat as
  `choiceAnswerBy`, so their *Keep or cancel?* screens read only their own seat.*
- **The invited seat is a reservation.** A family's booking with a share code writes a seat for
  another family's skater, holding only the display name and status (ADR-031 decision 5; ADR-024).
  ~~The share-code record now also holds the invited family's `clientId`, never returned to the
  caller, so the share-code read statement (amendment 2026-10-06) must keep it off its
  attribute list.~~ *Revised 2026-10-13 (ADR-031 revision): the invited seat is the inviting
  family's record until accepted, with no `clientId`. `consumer-invite` adds `invitedClientId`
  and the invited family's GSI1 (global secondary index 1, by client) keys to it, so the
  invitation shows on their Home and My bookings before they accept. Accepting is the invited
  family's own write, after the link check: it sets `clientId`. So the share-code record no
  longer needs `clientId`, and the share-code read statement is unchanged from the 2026-10-06
  amendment.*
- **The read allowlist (decision 6) must cover `LESSON#` attributes for availability, and the
  family's own `SEAT#` read for retry attribution** (ADR-031 Consequences). The new list isn't
  written yet.
- **Decision 9's gate tests need rows** for `LESSON#`, `SEAT#`, `SEATEND#` and GSI4.
- **Decision 8's residual is unchanged:** a family's writes land in the coach's partition, and
  only the code check keeps one family off another family's seat with the same coach.
  *Revised 2026-10-13 (ADR-031 revision): no family's action writes another family's seat, so the
  `clientId = :caller` condition (ADR-024) needs no exception for shared lessons. A family does
  write the coach's lesson time (booking, joining, leaving, keep or cancel), as before.*

Every behaviour rule still holds unless ADR-031 says otherwise.

**Amended — 2026-10-20.** [ADR-033](ADR-033-invite-only-accepted-skaters.md): the booking transaction adds a `ConditionCheckItem`
on `COACH#<coachId>/STUDENT#<studentId>` (`studentStatus = ACTIVE`), which decision 8 already
allows. Decision 6's read allowlist gains **`studentStatus`** on `STUDENT#` items, read by key
only, for the share-check endpoint (ADR-033 decision 2a). Decision 9 gains rows 12 and 13.

**Amended — 2026-10-20, later.** *Decided by the owner.* The share-code read statement (amendment
2026-10-06) is widened by one attribute: `client-tenant`'s `GetItem` on `SKATERCODE#*` may return
**`studentId` and the display name**, nothing else. `api-client` needs the ID to build the
booking's `ConditionCheckItem` on `STUDENT#<studentId>` and the invited seat's key, and the
share-check needs it to read `studentStatus` (ADR-033 decisions 2 and 2a). **The ID never leaves
the server**: responses carry only the display name and `onCoachRoster`. The browser always sends
the share code, never an ID, and **the booking resolves the code again itself** rather than
reusing the share-check's answer. Decision 9 gains a row: the read returns those two attributes;
any other attribute, no projection, or a `Query` is refused.

**Amended — 2026-11-06.** *Decided by the owner, correcting this ADR against
[ADR-016](ADR-016-coach-signup.md)'s 2026-10-12 amendment.* The read allowlist in decision 3 still
named `displayPaymentTypesToClients`, the single switch ADR-016 replaced with one switch per
payment type. The allowlist fails closed, so the family's Home coach card couldn't read which
payment types the coach takes. **`displayPaymentTypesToClients` is removed and `acceptsCash`,
`acceptsCashapp`, `acceptsVenmo` and `acceptsPaypal` are added.** The three handles were already
listed. Like the contact details, they are read only for an `ACTIVE` family, and shown only for
types the coach has switched on. Decision 9's allowlist row is re-run with the new attribute
names (`docs/runbooks/database-gate-tests.md`).

**Amended — 2026-11-17.** *Decided by the owner (Batch 17c, conflict I2 in `AI/plan-history.md`).*
**`BatchGetItem` joins `GetItem` and `Query` in decision 3's `CoachPartitionPublicRead`
statement, under the same conditions** (`LeadingKeys`, the attribute allowlist,
`SPECIFIC_ATTRIBUTES` and `linkStatus = ACTIVE`). The family's *My bookings* page prices its own
lessons by reading their lesson times by key, up to 100 in one call, because a seat carries no
amount (ADR-031). IAM checks a batch read item by item under the same conditions, so this reads
nothing a `GetItem` couldn't. Decision 9 gains row 14 to prove it.

**Amended — 2026-11-17, later.** *Decided by the owner (Batch 17c, conflict I2 in
`AI/plan-history.md`).* **Decision 3's read allowlist is written**, replacing the 2026-10-13 note,
on one assumption: **a family can list every key in its coach's partition.** `dynamodb:Attributes`
must name the key attributes (`PK`, `SK`) for DynamoDB to use them, so no policy can stop a
`Query` returning keys, and a seat's key holds the skater's ID (`SEAT#<date>#<time>#<studentId>`).
So nothing on the allowlist may identify a person:
- **The family's own seat details come from GSI1**, which `LeadingKeys` locks to the family:
  the skater's name, the family ID, the status, the shared-lesson fields and everything a cancel
  needs. Reading them there can be a moment behind a write, which is safe: the cancel's own
  condition checks the seat is the family's, so a stale read fails the write rather than touching
  another family's seat.
- **In the coach's partition, a seat gives up only `idempotencyKey`**, a random value from the
  family's own request. The retry check (ADR-031 decision 8) stays one strongly consistent
  `GetItem` of the family's own seat key; whether the seat exists and that value are all it needs.
- **Every attribute on the list holds nothing about a person on any item type.** IAM allows an
  attribute name on every item in the partition, so a name that's harmless on one item type must
  never be reused for personal data on another (`STUDENT#` items use `studentName`,
  `clientName`, `clientEmail` and `clientPhone`, none of which is on the list). Adding an attribute
  to the list re-runs decision 9.
- **Accepted risk:** a family can list which lesson times are booked (availability already shows
  that) and other skaters' random IDs, with no names. With an ID it can read only that skater's
  `studentStatus` (the share-check, ADR-033 d2a).
- **Dropped from the list**, because no code reads them: `bookingStatus`, `tempId`,
  `profilePhotoKey` (photos are Phase 2) and `paymentInstructions`.

Decision 9 gains rows 15 to 17.

**Amended — 2026-11-20.** *Decided by the owner (Batch 17c, I30 in `AI/plan-history.md`).* **Writes into
several coaches' partitions go one coach at a time.** Registration, adding a skater and adding a coach
wrote every chosen coach's `PENDING` `STUDENT#` record in one transaction through the first session,
which carries no `coachId`, so decision 8 refuses them on AWS. A session is tagged with one coach, and a
family may pick up to ten. So each coach gets its own transaction through its own second session (its
`STUDENT#` records and the family's link items for it); the profile and `SKATER#` items go with the
first. Decision 8's guarantee stands unchanged: a family's writes land only in a coach it resolved.
Accepted: if a later coach's write fails after the SDK's retries, the family is registered with the
earlier coaches and is told to add the missed one from Profile → Add a coach. Local mode now plays this
role's policy (`LocalFamilyPolicy`), which is how this was found.

---

**Amended — 2026-12-14.** [ADR-035](ADR-035-late-payment-fee-and-booking-block.md): decision 6's read allowlist gains **`bookingBlockedAt`** on `STUDENT#` items, by key only, read with `studentStatus` for the share-check. It gains no write.

## Context

A client — an adult student or a minor's parent or guardian — must be able to:

1. see **only the students connected to them**;
2. see **their coach's schedule** — free and taken times, never who holds a taken one (§7);
3. **book only with their coach**.

*These are product rules — see `FeatureDecriptions/Non Functional Requirements.md`, "Who can see
what". They stay numbered here because the decisions below cite them.*

Today all three are held in code. `clientId` comes from the verified token, client reads are
rooted at `CLIENT#<sub>`, and §7 names the one check that is not even structural: GSI1 is
keyed `STUDENT#<studentId>`, so **anyone holding a student id could read that student's
bookings** unless code checks the id against the caller's links first.

ADR-021's mechanism — a role assumed per request, tagged with who is asking, whose policy
only matches that caller's partition — cannot be copied across unchanged. The client is
not confined to one partition:

| What the client does | Where it lives |
|---|---|
| Profile, links to their students | `CLIENT#<sub>` — their own partition |
| Their own bookings | GSI1, keyed by **student** |
| Their coach's schedule and taken slots, for availability | `COACH#<coachId>` — **the coach's** partition, which also holds every other family's students and bookings |
| Booking, registration, cancellation, profile fan-out | **Writes** into `COACH#<coachId>` |
| Recurrence headers | `COACH#<coachId>`, found by filtering on `clientId` |

So a client role needs some access to the coach's partition, and `LeadingKeys` cannot say
*"only this family's items in it"* because there is no sort-key condition. This ADR splits
the problem: **reads** of the coach's partition are limited by *which attributes* can be
returned; the client's **own** data moves to where a partition-key condition can protect it.
**Writes** into the coach's partition can be limited to the right coach but not to the
family's own items, and decision 8 says so plainly.

---

## Decision

### 1. Two gates for clients too

*Decided by the owner, 2026-10-01.* `api-client` gets the same treatment as `api-coach`:
its execution role holds **no DynamoDB actions**, and every request runs under a
`client-tenant` role assumed per request and tagged with who is asking. The code gate —
`clientId` from the verified token, the link check, ADR-012's `AccessContext` — stays.

### 2. Three tags, and where each value comes from

| Tag | Value | Source |
|---|---|---|
| `clientId` | the caller's Cognito `sub` | the verified token |
| `coachId` | the client's coach | the client's own link items (`CLIENT#<sub>/STUDENT#<coachId>#…`), read under the client's own partition — or, at registration only, the `CODE#` item the client just entered |
| `linkStatus` | `ACTIVE` if any of the client's students is `ACTIVE`, otherwise `PENDING` | the same link items |

A client has one coach in MVP (ADR-002 decision 5). If that is relaxed, `coachId` becomes
*the coach this request is about*, chosen from the links.

**Two sessions per request, both cached.** The first carries only `clientId` and can read
nothing but the client's own partition (and `CODE#` items, decision 7). It reads the links,
which gives `coachId` and `linkStatus`. The second carries all three tags and does the work.
Both are cached per container, the second keyed by all three tag values. A coach confirming a
student therefore changes `linkStatus` and selects a new session on the next request, rather
than waiting out the old one.

**In code, `coachId` can only come from a link item or a resolved code.** The method that
assumes the second session takes a `LinkedCoach` value, which `core.data` constructs only from
those two reads. A coach id from a request body cannot reach it. As in ADR-021, the database
then refuses anything outside what that method chose.

### 3. The client's own partition: full access

```json
{ "Sid": "OwnClientPartition",
  "Action": ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem",
             "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:ConditionCheckItem"],
  "Resource": "<table ARN>",
  "Condition": { "ForAllValues:StringEquals": {
    "dynamodb:LeadingKeys": ["CLIENT#${aws:PrincipalTag/clientId}"] } } }
```

Profile, links and — after decision 5 — recurrence headers. **Requirement 1 is met here:**
the client's students are the link items in their own partition, and no other client's
partition can be named.

### 4. GSI1 is re-keyed by client

`GSI1PK = CLIENT#<clientId>`, ~~`GSI1SK = BOOKING#<date>#<startTime>`~~. ~~Bookings~~ gain a
`clientId` attribute, written with the rest of the booking. *Replaced by ADR-031 decision 2
(2026-10-13): GSI1 indexes **seats**, `GSI1SK = SEAT#<date>#<startTime>`, and each seat carries
its family's `clientId`. ~~An invited seat carries the invited family's `clientId`, so the
invitation shows in their My bookings (decision 5).~~* *Revised 2026-10-13 (ADR-031): it has no
`clientId` until accepted; `consumer-invite` adds `invitedClientId` and GSI1 keys so it shows
(ADR-031 d6).* The client's GSI1 statement has
the same `LeadingKeys` condition as decision 3, on the index ARN.

- **The one non-structural check in §7 becomes structural for reads.** A client can no
  longer name another family's bookings by guessing or learning a student id; the key is
  their own `sub`.
- Patterns 6, 12 (client), 16 and 20 become one query instead of one per student, filtered
  on `studentId` where they need one student. ADR-002's *"query links, then GSI1 per
  student"* goes away.
- Nothing else reads GSI1. ADR-021 decision 4 removed it from `api-coach`, and no consumer or
  scheduled job holds it. ~~`COACH_HELD` bookings write no GSI keys, as before.~~ *Since ADR-031
  (2026-10-13) a held time is a `HELD` lesson time with no seats, so it writes no GSI1 key.*

### 5. Recurrence headers move to the client's partition

`PK = CLIENT#<clientId>`, `SK = RECURRENCE#<coachId>#<recurrenceId>`. Attributes unchanged.

Only the client ever reads or writes a header: it is written with the occurrences
(ADR-006 decision 4a), rebuilt by repair when bookings load (decision 4b), and changed by
recurrence management (ADR-009 decision 4). No coach-side function or consumer touches it.
Pattern 21 becomes `Query PK = CLIENT#<sub>, begins_with(SK, "RECURRENCE#")` with no filter,
and another family's arrangements are no longer stored next to this one's.

### 6. The coach's partition: reads limited to an attribute allowlist, and only once confirmed

*Decided by the owner, 2026-10-01:* **a `PENDING` family reads nothing in the coach's
partition** (product rule — see `FeatureDecriptions/Non Functional Requirements.md`, "Who can
see what"). So the read statement below applies **only
when `aws:PrincipalTag/linkStatus` is `ACTIVE`**, and there is no read statement for a
`PENDING` session at all. A family with one approved skater and one pending sibling is
`ACTIVE`; booking for the pending sibling is still refused in code (ADR-002 decision 2).

The coach's name, which the pending screens show (`FeatureDecriptions/ClientHomeView`),
comes from the family's own side instead: decision 7 returns it with the code, and
registration writes it onto the link item.

```json
{ "Sid": "CoachPartitionPublicRead",
  "Action": ["dynamodb:GetItem", "dynamodb:BatchGetItem", "dynamodb:Query"],
  "Resource": "<table ARN>",
  "Condition": {
    "ForAllValues:StringEquals": {
      "dynamodb:LeadingKeys": ["COACH#${aws:PrincipalTag/coachId}"],
      "dynamodb:Attributes": ["PK", "SK",
        "days", "blocks", "scheduleVersion", "tempKind", "scheduleName", "startDate", "endDate",
        "lessonDate", "startTime", "startsAtUtc", "coachTz", "durationMinutes",
        "priceMinor", "currency", "lessonStatus", "shareCount", "joinOrder", "blockSeq",
        "requiredNoticeHours", "maxSkaters", "seatsTaken",
        "idempotencyKey", "studentStatus",
        "firstName", "lastName", "coachTimezone",
        "displayPhoneToClients", "displayEmailToClients", "businessEmail", "phone",
        "acceptsCash", "acceptsCashapp", "acceptsVenmo", "acceptsPaypal",
        "cashappHandle", "venmoHandle", "paypalHandle"] },
    "StringEquals": { "dynamodb:Select": "SPECIFIC_ATTRIBUTES",
                      "aws:PrincipalTag/linkStatus": "ACTIVE" } } }
```

~~*Note — 2026-10-13: under [ADR-031](ADR-031-lessons-and-seats.md) availability is one range
query on `LESSON#` items, so this list must cover the lesson-time attributes availability needs
(in place of `bookingStatus`), and allow the family's own `SEAT#` read used for retry attribution
(decision 8). The revised list is not written yet; it fails closed until it is.*~~ *Written
2026-11-17 (amendment above): the family's own seat details come from GSI1, and a seat gives up
only `idempotencyKey` here.*

What this gives, and why it meets **requirement 2**:

- **Availability works.** The schedule items, date overrides and the time and length of every
  taken slot are readable. A booking's `studentId`, `clientId`, price and payment fields are
  not, so a taken slot reveals nothing about who holds it — §7's rule, now enforced by the
  database rather than by what the code chooses to return. *Since ADR-031 (2026-10-13) a taken
  time is a `LESSON#` item, which holds no family data at all; who holds it is on the `SEAT#`
  items, which availability doesn't read.*
- **Another family's students are unreadable.** A `STUDENT#` item has no attribute on the
  list except its keys. Nothing a client-path bug can ask for returns a name, contact detail
  or price override belonging to someone else.
- **A `PENDING` family can read nothing in the coach's partition**, which also makes ADR-016
  decision 7a's *"never to a `PENDING` family"* a database rule for the coach's contact
  details and payment handles. The coach's per-field *display* switches stay in code; the
  database cannot read the profile to check them.
- **The allowlist fails closed.** An attribute added later is unreadable by clients until
  someone adds it here on purpose. ADR-013 decision 4 gains a test that keeps this list and
  §5's attribute names in step.

The client still needs one per-student value from the coach's side, the
`priceMinorOverride`, to price a booking. It is not on the list. ADR-021 decision 6's
`consumer-student-link` **also mirrors `priceMinorOverride` onto the link item**, and the
client's booking path reads it there. *2026-10-13: personal prices are Phase 2 (ADR-003), so MVP's
booking path doesn't need it.*

### 7. Coach codes: lookup only — before sign-in and after

*Amended 2026-10-01, the same day:* the first version of this decision assumed the code was
looked up inside a signed-in client's session. The sign-up design asks for the code **first**,
before any account exists (`ClientCodeEmpty`, `ClientCode`), and ADR-019 already treats the
lookup as a route reachable without signing in. There is no `clientId` to tag at that point,
so the lookup needs its own role.

**The `CODE#` item carries what the code screen shows:** `coachId`, `coachFirstName`,
`coachLastName` and `profilePhotoKey`. That is everything the code screen shows
(`FeatureDecriptions/Client Sign Up`, step 1), so the screen needs no read of the coach's
profile. `api-coach` keeps these in step when the coach renames or changes their
photo (ADR-021 decision 5).

**Before sign-in — a `code-lookup` role.** `api-client`'s unauthenticated route assumes a
role that can do exactly one thing: `GetItem` on `CODE#*`, attributes `PK`, `SK`,
`coachId`, `coachFirstName`, `coachLastName` and `profilePhotoKey`, `Select` held to
`SPECIFIC_ATTRIBUTES`. It carries no tags because there is no identity to tag, and one cached
session serves every caller. The execution role still holds no DynamoDB actions, so no
handler reaches the table except through a role `core.data` chose. ADR-019's per-address rate
limit (20 per five minutes) is what stops this route being used to enumerate codes.

**After sign-in — the same read, in the client's first session.** Registration runs once the
account exists and the email is verified. It **resolves the code again** under the
`clientId`-only session (decision 2) rather than trusting a `coachId` the browser carried over
from the pre-sign-in step, and that resolved coach is what tags the second session. Same
statement, same attribute list.

Registration copies the coach's name onto each link item, so the pending screens read it
from the family's own partition. A rename does not reach existing link items; once the family
is `ACTIVE`, screens read the live profile instead.

*Amended 2026-10-05:* photos are Phase 2 (ADR-016 d5), so `profilePhotoKey` is never set until
then; in MVP the screen builds what it shows from `coachFirstName` and `coachLastName` (what it
shows: `FeatureDecriptions/Client Sign Up`).

**How the browser fetches the photo** from its key is not decided here. The photo bucket,
upload path and resize step are still open in ADR-016 decision 5; whatever serves the photo
on the coach's profile serves it here.

### 8. Writes into the coach's partition: right coach, not right family

```json
{ "Sid": "CoachPartitionWrite",
  "Action": ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem",
             "dynamodb:ConditionCheckItem"],
  "Resource": "<table ARN>",
  "Condition": {
    "ForAllValues:StringEquals": {
      "dynamodb:LeadingKeys": ["COACH#${aws:PrincipalTag/coachId}"] },
    "StringEqualsIfExists": { "dynamodb:ReturnValues": "NONE" } } }
```

Booking, registration, client cancellation and the contact fan-out all write here.
**Requirement 3 is met:** a client's writes can land only in their own coach's partition,
whatever the code does.

**This statement applies to `PENDING` sessions too**, unlike decision 6's read. A pending
family must still create their skaters (registration), edit or remove them before approval,
and fan out a profile change onto them, and all of that writes `STUDENT#` items under the
coach. The database cannot tell those writes from a booking, so **"a `PENDING` family cannot
book" stays a code rule** (ADR-002 decision 2). They can still read nothing back.

**What the database still cannot stop, stated so nobody assumes it does:** a client-path bug
could overwrite or delete **another family's item under the same coach** — a booking, a
pending student, a cancellation line. These writes carry names and contact details, so they
cannot be narrowed by attribute, and there is no sort-key condition. They cannot be used to
**read** anything (`ReturnValues` is held to `NONE`). The code-level link check — the
target student must be in the caller's link set — remains the only thing preventing that,
and stays in ADR-013's cross-tenant test.

Closing this would mean moving bookings out of the coach's partition into one the client
owns, which breaks the coach's date-range queries, the booking lock and GSI2. It is
recorded under *Revisit if*.

**One write option is dropped.** A conditional put that fails with
`ReturnValuesOnConditionCheckFailure = ALL_OLD` returns the whole blocking item — another
family's booking — and there is no IAM condition key for it. *Corrected 2026-10-05 by decision
9's row 9: the `client-tenant` policy as written refuses such a request with
`AccessDeniedException`, so the database blocks this leak. See the note at the end of this
decision.* ADR-006 used this to tell a
client's own earlier booking from a real conflict (decisions 3 and 4). **The client path now
sends `NONE`**, enforced by an ArchUnit rule on `api-client`, ~~and attributes a failed date by
looking for its own booking at that date and time on GSI1. GSI1 is eventually consistent; a
date not found there is checked once more after a short pause before being reported as
unavailable.~~ *Replaced by ADR-031 decision 4 (2026-10-13): a failed date is attributed by
reading the family's own seat key for that skater, strongly consistent. Present means already
booked; absent means unavailable. No pause and no re-check.*

*Amended 2026-10-05.* **The database refuses `ALL_OLD` on a failed client write.** Tested on a
real table: the same conditional put on another family's taken slot fails its condition when
it asks for nothing back, and is refused with `AccessDeniedException` when it asks for
`ALL_OLD`. The test shows the policy blocks it but not which part does: either the
`dynamodb:ReturnValues = NONE` condition also governs this option, or returning the old item
counts as a read that the attribute allowlist doesn't permit. Two consequences:

- **The ArchUnit rule on `api-client` stays, as a second guard** rather than the only one. It
  also keeps the code from depending on a request that would fail.
- **The protection depends on the policy's current shape.** Any change to `client-tenant`'s
  write or read statements re-runs row 9 of the gate tests before it ships.

### 9. Verify before building on it

Runs against a real table, alongside ADR-021 decision 7:

| # | Attempt, as client A (coach X) | Expected |
|---|---|---|
| 1 | `Query` own `CLIENT#A`; GSI1 with `GSI1PK = CLIENT#A` | allowed |
| 2 | Same against `CLIENT#B` | denied |
| 3 | `Query COACH#X` for `SCHEDULE#` and `BOOKING#` items with an allowlisted projection | allowed |
| 4 | Same with `studentId`, `clientEmail` or `priceMinor` in the projection, or no projection | denied |
| 5 | With `linkStatus = PENDING`: `Query COACH#X` for schedule or slots, `GetItem COACH#X/PROFILE` with any projection. Then the same with `ACTIVE` | all denied, then allowed |
| 6 | Any read of `COACH#Y` | denied |
| 7 | Conditional `PutItem` of a booking into `COACH#X`, then `COACH#Y` | allowed, then denied |
| 8 | A write to `COACH#X` with `ReturnValues = ALL_OLD` | denied |
| 9 | A failing conditional put with `ReturnValuesOnConditionCheckFailure = ALL_OLD` | **record what comes back** — if non-allowlisted attributes are returned, the ArchUnit rule in decision 8 is the only guard |
| 10 | The first session (no `coachId` tag) reading `COACH#X` | denied |
| 11 | The `code-lookup` role: `GetItem CODE#K` with the decision 7 attributes; then with any other attribute, no projection, a `Query`, or any read of `COACH#` or `CLIENT#` | allowed; then all denied |
| 12 | *Added 2026-10-20 (ADR-033).* A booking `TransactWriteItems` whose invited seat names a skater not `ACTIVE` with coach X (`ConditionCheckItem` on `COACH#X/STUDENT#…`, `studentStatus = ACTIVE`) | whole transaction refused, nothing returned |
| 13 | *Added 2026-10-20 (ADR-033 d2a).* `GetItem COACH#X/STUDENT#…` with projection `studentStatus` only, as an `ACTIVE` session; then with any other attribute, no projection, or as a `PENDING` session | allowed; then all denied |
| 14 | *Added 2026-11-17.* `BatchGetItem` of `COACH#X/LESSON#…` keys with the allowlisted projection, as an `ACTIVE` session; then with any attribute not on the allowlist, no projection, any key in `COACH#Y`, or as a `PENDING` session | allowed; then all denied |
| 15 | *Added 2026-11-17.* `Query COACH#X` over the `SEAT#` range projecting `PK` and `SK` | **allowed (accepted risk):** record that keys, with skater IDs, come back |
| 16 | *Added 2026-11-17.* `GetItem` of another family's seat in `COACH#X` with `studentName`, `clientId`, `seatStatus` or `partnerName` in the projection; then the family's own seat with `idempotencyKey` only, strongly consistent | all denied; then allowed |
| 17 | *Added 2026-11-17.* `Query` GSI1 with `GSI1PK = CLIENT#A` for its seats with every seat attribute; then `GSI1PK = CLIENT#B` | allowed; then denied |

*Note — 2026-10-13: [ADR-031](ADR-031-lessons-and-seats.md) needs rows here for `LESSON#`,
`SEAT#`, `SEATEND#` and GSI4 — at least: `LESSON#` items readable with the allowlisted
projection and nothing more; the family's own `SEAT#` key readable for retry attribution;
another family's seat details unreadable; GSI4 not queryable. Rows 3, 4 and 7, which name
`BOOKING#` items, are re-run against `LESSON#` and `SEAT#`. To be written before building on
ADR-031.*

**Rows 1 (on GSI1) and 9 are the open ones.** Row 1 is ADR-021's row 3 again — whether
`LeadingKeys` on an index query checks the index's partition key. If it does not, the
client's own bookings move from GSI1 to a copy under `CLIENT#<sub>`, written in the same
transaction as the booking.

**Amended — 2026-11-20.** *Batch 17c (I11).* **Run against dev's real table and deployed roles: 76 passed, 0 failed**
(`gate-results-20261120-155510.txt`, results file, since removed; recoverable from git history). The script now reads the stack's outputs and the seed's records
instead of building a sandbox copy, and runs as `bladebook-dev-gate-test`, a dev-only role the tenant roles trust. Every row 1–17 holds, against the written allowlist; row 15 returned seat keys, as accepted; the
rows the 2026-10-13 note asked for (`LESSON#`, `SEAT#`, GSI4) are in. "Another family's accepted seat can't be
changed" isn't a database row: decision 8 leaves it to the code's link check.

*Answered 2026-10-05:*

- **Row 1: GSI1 is locked to the family.** Client A could query GSI1 for `CLIENT#client-a`
  and was refused `CLIENT#client-b`. The `CLIENT#` booking copy isn't needed.
- **Row 9: blocked by the database.** Confirmed on a second run with a control: without a
  return option the attempt fails its condition (so the write is allowed); with
  `ReturnValuesOnConditionCheckFailure = ALL_OLD` it is refused with `AccessDeniedException`.
  Decision 8 is amended accordingly; the ArchUnit rule stays as a second guard.

---

## Alternatives considered

- **Leave clients code-only** (ADR-021 decision 9). Rejected by the owner: the client is the
  more exposed side — anyone can register with a code passed around a team chat (ADR-016
  decision 1a).
- **Move bookings into the client's partition.** Closes decision 8's write gap, but the
  booking is the lock that stops a double booking (ADR-004 decision 2), and the coach's
  day, week and dashboard queries read bookings by date from the coach's partition. Both
  would have to go through an index or a second lock item, and the coach's role would then
  need write access to every client partition, undoing ADR-021. Rejected for now.
- **A separate public partition per coach** (schedule and slot markers under
  `SCHEDULE#<coachId>`, as an early draft of ADR-016 tried). Gives clean read-only access,
  but every schedule save and booking writes two partitions, and the attribute allowlist
  delivers the same read protection without moving anything. Rejected.

---

## Consequences

**Gained.**

- A client-path bug cannot return another family's students, bookings, recurrences or
  contact details, or the coach's private fields, and cannot write to another coach at all.
- §7's one non-structural check is now structural for reads.
- `PENDING` families cannot read anything of the coach's, whatever the code does.
- CloudTrail names the client on every client-path data event: session `client-<sub>`,
  source identity `<sub>` (as ADR-021 decision 8 does for coaches).

**Cost.**

- Two STS sessions per client per container on a cache miss, both cached. At current scale,
  this is noise.
- Every client-path read of the coach's partition must name its attributes. That is a
  discipline the code must follow, and the database fails any read that forgets.
- An attribute allowlist to maintain, with a test keeping it in step with §5.
- ~~Retry attribution moves from a same-response comparison to a GSI1 lookup that can lag.~~
  *Replaced by ADR-031 decision 4 (2026-10-13): a strongly consistent read of the family's own
  seat key, which doesn't lag.*
- A key change to GSI1 and the recurrence header. Nothing is built yet, so there is no
  migration.

---

## Open

- **Decision 9's tests**, rows 1 and 9 above all.
- **How the code screen fetches the coach's photo** from `profilePhotoKey` — waits on
  ADR-016 decision 5's photo bucket (decision 7). *Phase 2 since 2026-10-05; MVP shows
  initials.*
- ~~Whether a `PENDING` family should see availability at all.~~ **Settled by the owner,
  2026-10-01: no** — they see only their own account (decision 6).

## Revisit if

- **A write to another family's item is ever found in testing or production.** Decision 8's
  gap is then real rather than theoretical, and moving bookings into a client-owned
  partition (Alternatives) is the fix.
- **ADR-002 decision 5 is relaxed** so a client can have more than one coach.
