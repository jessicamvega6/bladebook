# BladeBook — Implementation Plan

**Last checked:** 2026-11-23, against `main` after PR #68.
**Sources:** `docs/adr/ADR-MASTER.md` (current through ADR-033) and the ADRs it cites, the Harbor screen designs in
`design/harbor/`, `docs/architecture.md` §10 (MVP features 1–16), `docs/Blockers-Before-Coding.md`, and the feature
notes in `FeatureDecriptions/`.

This file holds **only what's current**: the rules, where the build stands, what's blocked, what's left to build, and
the decisions still in force. When a batch merges, update §2 and §4 here, and write its log in `AI/batch-logs/`.

| Looking for | Where it is |
|---|---|
| Open gaps (G-) and shortcuts (SC-), and what closes each one | Root `README.md` (the only list) |
| What a built batch did, its rulings and how it was checked | `AI/batch-logs/batch-NN.md` (was §7) |
| The ADR vs screen conflicts (A1–A11, S1–S12, B1–B12, R1–R10) and every answered question | `AI/plan-history.md` (was §4 and §6) |

---

## 1. Ground rules

| Rule | How it's applied |
|---|---|
| Plan first | Nothing is built until the owner says **go**. |
| Small vertical slices | Each batch runs end to end: React page → `api-coach` / `api-client` → `core` service → repository → DynamoDB Local. A batch is done only when every layer works for that slice. |
| One branch per batch | Off fresh `main`; merged, deleted, then the next batch starts. |
| Test-driven development (TDD) on `core/` | A failing test (red) first, then the least code that makes it pass (green). Code counts as working only once its tests are green. |
| Test focus | Happy path, sad path, error states and invalid input, and important boundaries first. |
| Mutation testing (PIT) on `core/` | ADR-013 decision 3. Runs on all of `core/`, nightly (08:00 UTC) and by hand only; never on pull requests or pushes to `main` (owner, 2026-11-16; `.github/workflows/mutation.yml`). The build fails below `pit.mutationThreshold` in `backend/core/pom.xml`, **85%** (baseline 87% on 2026-11-13). Raise it as tests improve; never lower it to make a run pass. Locally, from `backend/`: `./mvnw -pl core test-compile pitest:mutationCoverage` (needs Docker). |
| ADR vs screen conflicts | **Nothing that conflicts gets built.** Before each batch, Claude lists that batch's conflicts and the owner rules ADR or screen for each one (Question 2). Anything unruled stays out and is listed as a gap. |
| Gaps and shortcuts | Listed in the root `README.md` only (owner, 2026-11-08: no panel in the websites). Writing a gap down doesn't count as building it. |
| Layout | `controller/`, `service/`, `repository/` (`core.data`), `dto/`, `domain/`, `config/`, `security/` and `exception/` packages. `core/` stays framework-free (ADR-001). |
| Java 17 | Chosen over the ADRs' Java 25 (owner, 2026-11-06; ADR-001 A10, runtime `java17.al2023`). No pattern-matching `switch`, record patterns, sequenced-collection methods or unnamed `_` variables. |

## 2. Where the build stands

**Built and merged** (each links to its log):

| Batch | What it built | PR |
|---|---|---|
| [1](batch-logs/batch-01.md) | Walking skeleton, coach profile and coach code | #6 |
| [2](batch-logs/batch-02.md) | Weekly schedule and the coach's month, week and day views | #10 |
| [3](batch-logs/batch-03.md) | Family sign-up with a coach code; the coach approves or declines | #13 |
| [4](batch-logs/batch-04.md) | Booking one lesson | #22 |
| [5](batch-logs/batch-05.md) | Cancelling one lesson, by the family and the coach | #23 |
| [6](batch-logs/batch-06.md) | Time off, special schedules and the save impact preview | #24 |
| [7](batch-logs/batch-07.md) | Rinkside attendance online, and the Lessons page's corrections | #25 |
| [8](batch-logs/batch-08.md) | Payments | #27 |
| [9](batch-logs/batch-09.md) | Repeating bookings | #28 |
| [10](batch-logs/batch-10.md) | The rinkside page offline | #29 |
| [11](batch-logs/batch-11.md) | Shared lessons | #38 |
| [12](batch-logs/batch-12.md) | The financial page and its download | #37 |
| [13](batch-logs/batch-13.md) | Emails and scheduled jobs | #39 |
| [14](batch-logs/batch-14.md) | Business-email confirmation | #50 |
| [15](batch-logs/batch-15.md) | Family profile: *Add a skater* and *Add a coach* | #30 |
| [16](batch-logs/batch-16.md) | Coach Profile → *Visibility & texts* | #31 |
| [22](batch-logs/batch-22.md) | Today's lessons and figures | #53 |
| [23](batch-logs/batch-23.md) | The rinkside Week tab | #51 |
| [26](batch-logs/batch-26.md) | Saving a closed year's figures | #52 |
| [17a](../infra/README.md) | Infrastructure, part 1: `infra/` in CDK (no batch log; its record is `infra/README.md`) | #54 |
| [27](batch-logs/batch-27.md) | Lessons from before last year are view only (an unpaid one can still be waived) | #57 |
| [17b](../infra/README.md) | Infrastructure, part 2: the table from the seed import, the API and its functions, SES, the event backbone and the seven consumers, the scheduled jobs, the access log, the firewall and alarms, `auth-post-confirmation`, and the deploy workflow (I1–I20, I29). No batch log; its record is `infra/README.md` | #61 |
| [17c](../infra/README.md) | Infrastructure, part 3: the family read allowlist, the gate tests against dev's real table and roles (76 of 76), each website at its host's root and uploaded by the stack, Figtree from BladeBook's own files, and the Content Security Policy (I11, I14, I17, I30, I31). No batch log; its record is `infra/README.md` | #63 |
| 18 | Real sign-in on both websites and the rinkside page, with every stand-in removed (I31, I32), and three wrong passwords before a schedule save signing the coach out (I33). No batch log | #64 |
| 30a | Security scanning, the repository settings: secret scanning with push protection, Dependabot alerts and security updates, CodeQL, and `main`'s ruleset blocking a merge on a high or critical finding. No batch log; its record is `docs/runbooks/security-scanning.md` | #83 |
| 30b | Security scanning, the first findings: every day-one alert decided (three dismissed as false positives, nine fixed, the rest fixed before). No batch log; each decision is in `docs/runbooks/security-scanning.md` | #86 |
| [31](batch-logs/batch-31.md) | A signed-out session stops working at once: both APIs check the access token with Cognito (G-34). Still to do: the dev check (*Log out*, then the old tokens get 401) after a deploy | #91 |
| [19](batch-logs/batch-19.md) | The clash warning across coaches on the family's booking pages (G-22) | #100 |
| [20](batch-logs/batch-20.md) | A warning before the coach website's 60-minute sign-in runs out, keeping the open page (G-7) | #101 |
| [30d](batch-logs/batch-30d.md) | Each API's OpenAPI document, generated by a test and committed in `docs/api/` (springdoc in test scope only) | #103 |

**Under way:** [30c](batch-logs/batch-30c.md), ZAP against dev: the full run is done (2026-12-06, no high left open); only the firewall-on run is left, moved to the very last thing before launch (owner, 2026-12-07). Not a batch: PR #72, the state-machine fixes found by modelling them in TLA+ (`docs/tla/`).


**What that means for the code:**

- `backend/` is a Maven multi-module build (`core`, `api-coach`, `api-client`, `consumers`). Locally it runs against
  DynamoDB Local, with events and scheduled jobs run in-process or on a local timer (Question 4); in dev they run on
  AWS.
- `web/` has three Vite entry points (coach, rinkside and family) and the rinkside page's service worker.
  `web/src/shared/auth` is the sign-in (Batch 18): BladeBook's own forms call Cognito through Amplify's Auth module.
  Local development signs in against dev's real user pool (I31).
- `infra/` holds the CDK (TypeScript) app from Batches 17a–17c. In dev, `bladebook-dev-identity` (the user pool, its
  groups and app clients, the test accounts, the seed bucket and SES for the owner's test mailbox),
  `bladebook-dev-app` (both websites behind CloudFront, the table, the API, the events and jobs, and the tenant roles)
  and `bladebook-dev-deploy-access` (GitHub's deploy role) are deployed, and dev is bootstrapped with the data denies
  (I13). The app runs in dev. Production's account doesn't exist yet.

## 3. Blocked outside this work

| Blocker | Effect on this plan |
|---|---|
| The production AWS account doesn't exist yet | Batch 29 can't start. The account needs CloudFront verification by AWS Support as soon as it exists, as dev's did (`infra/README.md`). |
| The product's final name (`docs/Blockers-Before-Coding.md` §5) | Needed before SES leaves the sandbox (Batch 29). |
| Events (DynamoDB Streams → EventBridge) and scheduled jobs can't run locally | Locally they're called in-process or on a local timer (Question 4); in dev they run on AWS. |
| Rink-fee calculation undecided (`docs/Q_Rink-Fees.md`) | **Phase 2** (owner, 2026-11-12). The financial page shows gross only and says rink fee calculation is coming. |
| Which function sends the coach's SMS opt-in confirmation (ADR-007 d8) | The coach's late-cancellation text, and the *Text me on late cancellations* switch, aren't built. |
| Coach who is also a parent: every question answered (2026-11-26, 2026-11-30; question 8 moved to Phase 2 with account closing) | Planned as Batch 33. Coaches with MFA turned on need Batch 28 first. |

## 4. What's left to build, in order

Batch numbers are names, not order. The rows below are the build order (owner, 2026-11-12, 2026-11-13 and 2026-11-16).
**Ready now:** 21, 25, 28, 32, 33, 36 and 24 (owner, 2026-11-30: the ready
batches go after 30c, whose scans are done; its firewall-on run is the very last thing before launch, owner 2026-12-07; 33 stays after 28, since coaches with MFA turned on need it). *36 (cancelled lessons on the coach's
Lessons and Payments pages) added to the ready list 2026-12-06 (owner): designed that day, nothing blocks it, and it comes before 34.* *24 (the rest of repeating bookings) added after 36
(owner, 2026-12-06): its Harbor screen was already drawn, and the day-view interval was dropped.* 21, 25 and 28's Harbor designs were
drawn 2026-11-23 (`876c236`); 32 (API errors and telemetry) and 33 (a coach who is also a parent) were added 2026-11-30
with every ruling made, and 33 starts with a cold-start test on dev. The rest wait on a design, a decision or the production account
(owner, 2026-11-23: unblock them next). *30 added 2026-11-25 (ADR-032 amended): 30a–30b go first because the
repository is already public and nothing scans it for leaked secrets.*

| # | Batch | Waits on |
|---|---|---|
| 30c | **Security scanning: ZAP against dev** (ADR-032, amended 2026-11-25 and 2026-12-03, D1–D5). A script, `infra/scripts/zap-scan.ts` (`npm run zap-scan` in `infra/`; owner, 2026-12-03, D1: in `infra/`, with the sign-in moved beside it so nothing is duplicated), that runs ZAP's container image, **pinned by digest**, against dev: a passive scan of both websites, then an active scan of both APIs signed out and signed in as the test coach and test family. It refuses to run unless the target is dev and dev was built from seed data (not `--masked`). First with the firewall off, then once with it on. Reports go to a git-ignored folder; the ZAP settings and the false-positive rules file are committed. **Checked by:** a full run against dev with no high or critical finding left open, and the firewall-on run showing the app still works. **Rerun** before launch, and before any release that changes sign-in (Batch 28's multi-factor authentication is one), the database gate, the firewall or a route's access checks. | Dev built from seed data (it exists). *Sign-in built 2026-11-25:* `infra/scripts/zap-sign-in.ts` (`npm run zap-sign-in` in `infra/`; moved from `web/scripts/` 2026-12-03 with `zap-auth.ts` and its tests) signs the test accounts in by SRP through the websites' own Amplify version (infra pins `web/package.json`'s; a test fails if they differ) and writes one env file per account to `~/.bladebook/zap/` (readable by the owner only) with ZAP's `ZAP_AUTH_HEADER_VALUE` and `ZAP_AUTH_HEADER_SITE`, so each token goes to its own dev host only. It refuses unless both dev stacks are in dev's account and have test accounts. Tokens and the API's sign-in age both end at 60 minutes: sign in again before each pass. *Since Batch 31* the APIs also need the access token in `X-BladeBook-Access`: the sign-in writes it as `BLADEBOOK_ACCESS_HEADER` and `…_VALUE`, and the runner must add it, to the same dev host only. *Built 2026-12-03:* the scan runner and its rules file; it finds the endpoints from 30d's OpenAPI documents (`docs/api/`, merged #103). *Full run 2026-12-06:* no high or medium left open; two SQL injection alerts and one timestamp alert recorded as false positives (owner, 2026-12-07). Dev was **not** rebuilt from seed afterwards (owner, 2026-12-07), so two accounts added by hand keep their data. *Still to do:* the firewall-on run (D5), **the very last thing before launch** (owner, 2026-12-07). **Must finish before launch** (Batch 29 and the launch items). |
| 21 | **Editing time off** (G-30): *Edit* on each time off in the schedule hub's list, like a special schedule's. Change the dates, review only the dates added or removed, save. Families hear only about lessons that actually change. | — *Designed 2026-11-23* (`design/harbor/coach/schedule.html`): *Edit* on each time off, the form opened with its saved dates (the first day locked once it has started), the dates added and the dates given back, and *Nothing has changed yet*. The server side is built: `PUT /api/coach/schedule/temps/{tempId}` takes time off, and its preview compares the old dates with the new; the website is what's left (`TimeOffForm` makes new time off only) |
| 25 | **The rest of the rinkside page offline** (G-32): a notice when Safari has cleared the page's offline copy (ADR-014 amendment of 2026-10-13), and a check on a real iPhone at a rink. | — *Designed 2026-11-23* (`design/harbor/README.md`): Today says the page is saved for no signal again, worded to be true on a first visit too, so the page never has to tell the two apart. The iPhone check can be done now: the site runs in dev |
| 28 | **A coach's multi-factor authentication (MFA)** (I32): turning it on in Profile → Account with an authenticator app, its code at log-in and when signing in again before a save, and turning it off. *Added 2026-12-03 (owner): **BladeBook Support** (`FeatureDecriptions/Support.md`, runbook `docs/runbooks/mfa-support.md`).* A *BladeBook Support* link on every Log in and in the code step's *Lost your phone?* box opens a signed-out page of frequently asked questions (FAQ) on password and two-step sign-in problems, ending in a support form for two-step sign-in. A ticket is saved in the table and emailed to the owner; the reply is always the same whether or not the email has an account, and says to expect an email from BladeBook support. The firewall rate-limits the form. The owner checks the details, emails the account's login address, and turns two-step sign-in off (and signs out every session) only on a reply within 48 hours; otherwise a new ticket is needed. | — *Designed 2026-11-23* (`design/harbor/coach/screens-profile-mfa.*`): turning it on and off in Profile → Account, the code at log-in on the website and the rinkside page, and the code in the *Confirm it's you* box before a schedule save. Batch 18 has merged *Support (2026-12-03):* three questions to answer first (`docs/Open-Pending.md` §1): the support mailbox's address, whether the change log covers every table write or only `support-admin`'s, and which AWS sign-in may assume `support-admin`. Each website has its own Support page and form through its own API; the owner's `support-admin` role, with every change it makes logged by CloudTrail, handles tickets (ADR-012 amended); the two signed-out routes create tickets through their own `support-ticket-writer` role, which can only put a new `SUPPORT` item. Designed 2026-12-03 as static pages (`design/harbor/coach/screens-support.*`, `design/harbor/client/screens-support.*`). |
| 32 | **API errors and telemetry** (ADR-010 d4, ADR-MASTER §19; closes the open correlation-ID item in ADR-MASTER's Operations list and ADR-012's Open list; `docs/monitoring-questions.md` §4–5). *Added 2026-11-30 (owner): tiers 1 and 2 of the telemetry options, about $0.20 a month.* **Tier 1, errors on the morning dashboard:** a graph of the REST API's `4XXError`, `5XXError` and `Count`, one of `Latency` (p50 and p99), and one of `Errors` and `Throttles` for `api-coach` and `api-client`, which is what splits the errors by API (one REST API serves both, so its own 4xx/5xx can't). All are metrics AWS already records: no custom metrics, and the dashboard stays one of the 3 free ones. One alarm on the API's 5xx that **pages** (owner, 2026-11-30; ADR-010 amended): 5 or more in each of 2 running 5-minute periods, missing data not breaching. **Tier 2, following a request:** ~~X-Ray active tracing~~ *no X-Ray for now (owner, 2026-11-30; ADR-010, amended)*. A **correlation ID** (ADR-010 d8, ADR-MASTER §19): API Gateway's `$context.requestId` written as `requestId` on every item the APIs write, read from the stream's new image by each consumer; a consumer's own writes keep the triggering record's ID; scheduled jobs and operator commands use `<function>:<Lambda request ID>`. Every log line JSON: time, level, function, `requestId`, event type, internal IDs only (coach, family, seat, batch), message; the denylist kept. Every error body from both APIs carries `requestId`; the coach website's message for a server or unexpected error ends *(ref <first 8 characters>)*; the family website doesn't show it. Rules meant for a real change (`FamilyChanged`, `StudentChanged`) compare that field's old and new images, since a repeated identical save now produces a stream record. *Not in it:* X-Ray (off for now), Lambda Insights (about $5–20 a month) and CloudWatch RUM (tier 3). **Checked by:** in dev, a forced 500 shows on the dashboard and fires the alarm; one Logs Insights query on a coach's schedule save finds the API's line and every consumer's line it caused, the cancellation emails included; a forced 500 on the coach website shows *(ref …)* and that prefix finds the request; saving the same family profile twice runs `consumer-family-sync` safely. | — *Both rulings made 2026-11-30: the 5xx alarm pages; the correlation ID is ADR-010 d8.* The coach website's error reference may want a look in the Harbor design first. |
| 33 | **A coach who is also a parent, both ways** (`FeatureDecriptions/Coach Who Is Also a Parent.md`; ADR-023 d10, amended 2026-11-30; ADR-MASTER §2). **First, the cold-start test on dev (owner, 2026-11-30):** attach `auth-post-confirmation` to Cognito's post-authentication trigger, doing nothing yet, and measure what a cold start adds to sign-in on both websites and the rinkside page, against Cognito's 5 seconds; if it is too slow the owner picks the fix (SnapStart on the same function, or a lighter-language function). Then: the function tells its two triggers apart by `triggerSource`; on sign-in it returns at once unless the sign-in carries the "add the other side" note, and otherwise adds the group of the app client the sign-in came through (`groupFor` in `PostConfirmation.java`); it reads no groups, since adding a group the account already has changes nothing (owner, 2026-11-30). `infra/lib/identity-stack.ts` wires the trigger; `infra/lib/alarms.ts` gives post-authentication errors **their own alarm**, apart from post-confirmation's. `web/src/shared/auth/cognito.ts` sends the note (`clientMetadata`) on every answer step of the sign-in. Both websites' 403 (`web/src/family/App.tsx:104`, `web/src/coach/App.tsx:143`) keep the sign-in and ask *"Are you a coach also signing up for BladeBook as a skater?"* (family website) or *"Are you a skater or parent also signing up for BladeBook as a coach?"* (coach website): No signs out as today; Yes signs in again with the note (the password typed a second time), refreshes, and lands in today's family registration ~~at the skaters step~~ *at coach codes, already logged in (owner, 2026-12-03)* or today's coach business sign-up. No link between the websites. Tests: the trigger in both directions and every refusal (no note, an unknown app client), a group the account already has (no change), the no-note path, both questions, and every API route with a token holding both groups. *Not in it:* account closing (Phase 2). | Coaches with MFA turned on need Batch 28 first: the family log-in needs its code step too. *Designed 2026-12-03* (`design/harbor/client/screens-other-side.*`, `design/harbor/coach/screens-other-side.*`): both questions, the password typed again, No, where each sign-up opens, and the family log-in's code step. |
| 24 | **The rest of repeating bookings** (G-20): refuse a key seen again with a different request, and ask about a series an earlier attempt booked that a resubmission drops (ADR-MASTER §7; ADR-006 d4b). *The coach's day view doesn't show how often a series repeats now after a* Make it less frequent *(owner, 2026-12-06): dropped, and with it the ADR question.* | — *Designed* (`design/harbor/client/screens-booking.*`: `book-result-resubmit`) |
| 29 | **Production email** (ADR-MASTER §13, §19; ADR-010 d4; Open-Pending §9 and the owner's 2026-10-12 bounce ruling; I34). Sets prod's `emailDomain` to `bladebook.org`, so the deploy verifies the sending domain and writes its DomainKeys Identified Mail (DKIM) records. Turns SES's account-level suppression list on for bounces and complaints (in the stack if CDK supports it, otherwise a runbook step). Moves production's Cognito codes from Cognito's own sender to SES, **from `no-reply@bladebook.org`** (I34), still one generic message (no custom message trigger). Writes the SES production-access request: what is sent, why every address is already verified by a code, the suppression list, and the bounce and complaint alarms that already exist (`infra/lib/alarms.ts`). Then, once the Domain-based Message Authentication, Reporting and Conformance (DMARC) reports show only SES sending as `bladebook.org`, moves the DMARC policy from `p=none` to `p=quarantine`, and later `p=reject` (I34). No custom MAIL FROM domain (I34). Checked by sending each template to a real Gmail and a real Yahoo address: it arrives in the inbox, DKIM and DMARC pass, and the From and Reply-To are right. *Not in it:* Phase 2's per-address bounce flag and the SES event destinations it needs; the other launch items (the firewall's block mode, the DAST pass on dev (Batch 30c), the restore runbook, the production canary and its mailbox, the legal review). | The production AWS account and its CloudFront verification (§3); the product's final name (`docs/Blockers-Before-Coding.md` §5: before SES leaves the sandbox). The DMARC record itself is added by hand beforehand (I34). |
| 35 | **Added 2026-12-03 (owner): two-step sign-in for families** (ADR-MASTER §2, amended 2026-12-03). Optional, by authenticator app, as for coaches. A *Two-step sign-in* card on the family Profile with *Turn on* (the same three steps as Batch 28: check it's you, add to the app, type a code) and *Turn off* (confirms with a current code), reusing Batch 28's pieces from `web/src/shared/auth`. The family log-in's code step (drawn for Batch 33 in `design/harbor/client/screens-other-side.*`) then serves every family. No server or AWS change: the user pool already allows it for every account, and turning it on and off goes from the browser to Cognito. Updates `infra/lib/identity-stack.ts`'s comment that families aren't asked, and the family Support page's note that only accounts that also coach have two-step sign-in. Lost phones go through BladeBook Support (Batch 28). **Checked by:** turning it on, logging in with a code, turning it off, as a family, in tests and on dev. | Batch 28 (the shared setup and code steps, and BladeBook Support). *Designed 2026-12-06* (`design/harbor/client/screens-mfa.*`): the Signing in card on Profile, the three setup steps and a wrong code, turning it off; the family log-in's code step and the Support page now say any family can turn it on. |
| 36 | **Added 2026-12-06 (owner): cancelled lessons on the coach's Lessons and Payments pages** (ADR-015 and ADR-MASTER "Charges" amended 2026-12-06; brings forward the coach's half of G-29). **Lessons:** Lessons has two tabs sharing its date range: **Attendance** lists only lessons that took place; **Cancelled** lists every cancellation in the range, whatever cancelled it (the family, the coach's one lesson, day or rest of week, time off, a schedule change), late ones included and marked *Cancelled late*, in date order like the attendance list, 50 to a page with Previous and Next. **Payments:** only those late cancellations appear, unpaid at the skater's seat price (their share in a shared lesson), with *Mark paid* and *Waive*; charging is the coach's choice, so all wording stays "may". **Data:** the `CANCELLED#` line gains a payment status, paid date and how paid like a seat's, and keeps no expiry while unpaid (ADR-017); `PaymentService` and the financial figures count a paid late cancellation like a paid lesson. A family can still cancel late from My bookings. **Checked by:** tests for each kind of cancellation on the Cancelled tab and never on Attendance, the paging past 50, marking a late one paid and waived, and its expiry. | — *Designed 2026-12-06* (`design/harbor/coach/screens-cancelled.*`: `lessons-cancelled`, `lessons-cancelled-pages`, `payments-late-cancel`, `payments-late-cancel-all`). Comes before Batch 34, which shows late cancellations to families. |
| 34 | *Reworked 2026-12-03 by the owner: pay buttons in the payment-reminder email and a Pay page on the family website listing unpaid lessons with checkboxes; choosing an option opens that app with the total and records `reportedAsPaid`, `reportedVia`, `reportedPaidAt` on each lesson the moment the option is tapped, with no "Done, I paid" step (undoable for a month after the lesson, until the coach confirms); the coach sees a reported-as-paid indicator and confirms, which alone sets `paymentStatus`. Payments joins the family website's top navigation. See `FeatureDecriptions/Family Pay Buttons.md`, which lists what's still open. *Late cancellations (owner, 2026-12-06): Batch 36 puts them on the coach's pages first; Batch 34 then lists them on the family's Payments page.* Designed 2026-12-03 (`design/harbor/client/screens-pay.*`). The text below is the 2026-11-16 plan.* **Added 2026-11-16: Pay buttons for families** (owner, 2026-11-16, option 1 of two). Next to a lesson the family owes for, a button for each payment type the coach has turned on (ADR-016 decision 7) opens that app with the coach's handle and, where the link allows it, the skater's share and a note already filled in: `paypal.me/<handle>/<amount>`, `cash.app/$<cashtag>/<amount>`, and a `venmo.com` pay link (not officially documented, so it can change). The family confirms in their own app and the money goes straight to the coach; BladeBook still never moves money, so ADR-003 stands and nothing is added on AWS. BladeBook can't see whether they paid, so the coach still marks the lesson paid; the family may pick how they paid when they tap, as a hint the coach confirms. Venmo and Cash App work in the US only. Option 2, a real payment processor that marks lessons paid on its own, is not planned | ~~**Last: after every other batch** (owner, 2026-11-16).~~ *After all the other ready batches (owner, 2026-12-03).* Needs Open-Pending §3's Phase 2 question settled first, since families would see what they owe (coach-only in MVP; ADR-003). The Harbor design needs the buttons and the family's "what I owe" view |
| — | The coach's late-cancellation SMS and its switch (G-3) | Blocked (§3) |

## 5. Decisions still in force

Each is the owner's. The full wording, and every decision that's been settled for good, is in `AI/plan-history.md`.

- ~~**Question 3, signing in locally** (2026-11-06):~~ *Replaced 2026-11-20 (owner, I31): from Batch 18, local development signs in against dev's real user pool, and the token stub leaves the APIs' shipped code for test-only code.* **Question 3, as it was:** a token stub that exists only in the local profile. It issues
  tokens with the right group and app-client claims, the real checks run against it, and it's listed as a shortcut
  (SC-1) until Batch 18.
- **Question 4, events and scheduled jobs locally** (2026-11-06 and 2026-11-12): consumer handlers are written for
  real, with tests, and a local dispatcher calls them in-process after the write. Scheduled jobs run on a local timer
  or by hand. Emails go to a local outbox. Each is a listed shortcut until Batch 17b.
- **Shared lessons' gate-test rows** (2026-11-12): built locally, with the family read allowlist listed as a shortcut
  until the gate tests pass on real AWS.
- **Rink fees are Phase 2** (2026-11-12).
- **Changing a coach's time zone is Phase 3** (G-13, 2026-11-12). In MVP it's set at sign-up.
- **Not in MVP** (2026-11-12): what the coach sees of cancellations afterwards (G-29, Phase 2), and reporting a
  skaters-per-lesson change on the review page (G-31).
- **PIT covers all of `core/`** (ADR-013, amended 2026-11-13). If runs get too slow, give service tests in-memory
  fakes rather than narrowing PIT.

## 6. Open questions

New ones go here until the owner rules, then move to `AI/plan-history.md`.

**Batch 17b and 17c conflicts (listed 2026-11-17): all twenty ruled the same day** (I1–I20), recorded in
`AI/plan-history.md`. None open.
