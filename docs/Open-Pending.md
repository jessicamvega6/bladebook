# BladeBook — Open & Pending

**As of:** 2026-12-21
**Purpose:** Everything not yet decided or done, in one place. Questions for a coach are
collected in `Items to ask Kim About.md`. Each bullet is a pointer, not the
full argument; the source in parentheses has the detail. When an item is settled, record it in
its source (a new or amended Architecture Decision Record (ADR), a feature note or a spec) and
delete it here; git keeps the history.

Legend: **Open question** = needs an answer · **Pending decision** = options exist, one must be
chosen · **To-do** = decided, needs doing · *Deferred* = the owner has chosen to park it.

---

## 1. Blocking — settle before the code it touches

- **To do before the first deployment: lock down the continuous integration (CI) pipeline.**
  Nothing deploys to either AWS account until all of ADR-032 decision 2 is in place. In the
  repository already: every action pinned to a full commit hash; AWS reached through OpenID
  Connect (OIDC) only, with no stored access keys; the AWS trust rule locked to this repository
  and one GitHub environment; workflows given the fewest permissions; separate dev and
  production deploy roles (`.github/workflows/`, `infra/lib/deploy-access-stack.ts`). Still to
  confirm in GitHub's settings:
  - the `production` environment limited to `main`;
  - the owner's approval required before every production deploy;
  - `main` protected, with two-factor authentication on the account.

  (ADR-032)
- **Pending decision: Who sends the SMS opt-in confirmation?** Required by ADR-007 decision 8,
  but no function holds `sns:Publish` where it happens. Suggested: a stream consumer on
  `smsOptIn` changing from false to true. All SMS to clients is Phase 2 (§7), so this blocks
  only the coach's late-cancellation text (`smsCancellationAlerts`) in the minimum viable
  product (MVP), which sends the same opt-in confirmation. (ADR-001 A6, ADR-016 decision 2,
  ADR-009 decision 9)

- **Pending decision — before the launch steps below: The product's final name.** The owner is
  buying a domain now for development and may rename BladeBook later. The name gets built into
  the domain, the sender address Simple Email Service (SES) verifies, the brand registered for
  texts (10-digit long code, 10DLC), the `<Coach name> via BladeBook:` text prefix, and the
  terms and privacy links in every opt-in message — so it should be final **before SES leaves
  sandbox mode, before 10DLC registration, and before launch**. Renaming before those is cheap;
  after, each has to be redone.
- **To-do: Keep the product name and domain out of the code.** Hold them as configuration
  values, used by email templates, text templates, the SMS prefix and the infrastructure, so a
  rename is a configuration change plus re-registration, not a code change. (ADR-007, ADR-011)

- **Pending decisions, before Batch 28b deploys: BladeBook Support's deploy-time settings**
  (`FeatureDecriptions/Support.md`). Both are built as deploy-time settings, never in the
  repository (the repository is public); the owner supplies them when deploying Batch 28b.
  1. **The support mailbox's full address.** It's shown on the Support page and is the sender
     of every reply.
  2. **Who may assume the `support-admin` role.** Its trust policy names the owner's own AWS
     sign-in (an IAM user or an IAM Identity Center user) and requires multi-factor
     authentication (MFA). (ADR-012)

## 2. Coach signup and accounts

- **Open question: How licensing works** — price, renewal, per coach or per organisation,
  and above all **what happens to a coach's families when a licence lapses**. Nothing in the
  model expresses a suspended tenant. The gate must also cover a family account adding the coach
  side (`FeatureDecriptions/Coach Who Is Also a Parent.md`, "Adding the coach side"). (ADR-016)
  *Where the gate sits is decided (owner, 2026-12-17):* the licence number is asked for and
  checked on the coach profile step (sign-up's business details, the first save of the coach's
  `PROFILE`), in `api-coach`, not in Cognito's post-authentication trigger. That one check covers
  both ways in: a new coach, and a family adding the coach side (Batch 33), since both reach the
  coach API with the `Coach` group and no profile, and land on that step. A refusal is a message
  on that page, not a failed sign-in, and the trigger stays free of database reads. Accepted: an
  account can hold `Coach` with no profile and no licence; it has no coach code and nothing to
  work with, the same as a coach who stopped part-way through sign-up today.
- **Open question: Photo moderation.** Nothing inspects or lets anyone report a coach's photo.
  (ADR-016)
- **Open question: What a coach sees on first login** — an empty grey month, designed together
  with ADR-008's "no times posted yet" copy. (ADR-016, ADR-008)
- *Parked:* Whether any business identifier returns, and Canada's equivalent. (ADR-016)

- **To-do (Phase 2): The rest of the multi-coach screens** (ADR-025 d7), designed for about 10
  coaches. The booking pages, the profile, Home, My bookings and sign-up are designed (ADR-025).
  Still to do:
  - **To-do (Phase 2): group the Payments page by coach**, with no total across coaches
    (ADR-025 m). Today's Phase 2 design adds every coach together.
  - *Phase 2:* *"Also coached by"* on the coach's skater record (ADR-025 d4).
  - *Phase 2:* removing a skater from one coach or from all — part of the "delete a student"
    question (§8).

## 2a. Shared lessons (ADR-026)

- **Open question — needs Kim (§8 Q7): Is 7 days the right limit** for the staying family to
  answer when the other skater leaves in time? The owner chose 7 days so nothing waits more
  than a week. (ADR-031 decision 8, ADR-031 Open)
- **To-do: Add the share-code rows to the gate tests** and re-run them, since `client-tenant`
  gains a read statement. The gate tests also need rows for lesson times, seats, ended seats and
  the deadline index (global secondary index GSI4). The family's read allowlist must cover
  lesson-time attributes for availability (leaving out a lesson time's pending leave) and the
  family's own seat for retry checks. Rows to add:
  - a family session can't change another family's accepted seat in any way;
  - a booking transaction whose invited seat names a skater who isn't `ACTIVE` with the coach is
    refused as a whole (its `ConditionCheckItem` fails);
  - for the share-check, a `GetItem` of a `STUDENT#` item projecting only `studentStatus` is
    allowed for an `ACTIVE` session, refused with any other attribute, and refused for a
    `PENDING` session;
  - the share-code read returns `studentId` and the display name only; any other attribute, no
    projection, or a `Query` is refused.

  (ADR-026, ADR-031 Consequences, ADR-033 Consequences and d2a, ADR-022;
  `runbooks/database-gate-tests.md`)
- **Open question: The IAM roles of `sched-lesson-roller` and `sched-deadline-sweep`** — only the
  sweep may read GSI4 (ADR-031 d14). The sweep handles only `EXPIRE` and `ANSWER` and sends no
  email (no `ses:SendEmail`) (ADR-033 d5).
- **To-do: Build the hourly deadline sweep (`sched-deadline-sweep`)** — runs every hour on GSI4;
  `dueKind` is `EXPIRE | ANSWER`: it expires `INVITED` invitations and handles the staying
  family's answer-by time. No warning email. Its missed-run alarm is part of ADR-010. (ADR-026
  d5a, ADR-031 decision 12, ADR-033 d5)
- **To-do: Build the share-check endpoint** (ADR-033 d2a) — `POST /api/client/share-check` on
  `api-client`, so the booking page learns at the share step whether the invited skater is the
  coach's student. Sender from the verified token; `GetItem` of `COACH#<coachId>/STUDENT#<studentId>`
  projecting only `studentStatus`; `onCoachRoster` true only for `ACTIVE`. Needs `studentStatus`
  on `client-tenant`'s read allowlist (ADR-022 d6), the firewall's code-lookup rate rule
  (ADR-019) and an access-log line (ADR-012).
- *Deferred — Phase 2:* **The consent-link roster join for shared lessons** — inviting a skater
  new to the coach, `AWAITING_COACH` seats, the warning and banners, and the coach's Accept joining
  seats. The design in ADR-026 d5/d5a and ADR-031 d5, d6, d12 is kept as the record. Before it
  returns, answer review gap G16, for example with rotatable share codes. Bring it back if
  families or coaches find signing up with the coach code first a burden. (ADR-033 d7)
- **To-do: Include every seat everywhere a lesson is walked** — the schedule-change consumer's
  cancel and re-price, the change notifier (one message per family), the drift check, coach
  cancellation, and, in Phase 2, the end-of-day report and erasure on request. (ADR-026
  Consequences, ADR-031 decision 2)

## 2b. Skating membership numbers (`FeatureDecriptions/Client Sign Up`, `Coach Sign Up`)

Every skater needs a US Figure Skating (USFSA), USA Hockey or Learn to Skate USA registration
number; it belongs to the skater, not the family account, and can change each season (ADR-029).
The research and Kim's questions below are ADR-029's Open items.

- **Research: Can USFSA and USA Hockey numbers be validated?** Is there an API, a lookup service
  or a data agreement? Not known. It would only let BladeBook confirm a skater's number is real
  and current.
- **Research: How each organisation's numbers behave year to year.** USA Hockey may issue a new
  number each season; US Figure Skating member numbers may be permanent with yearly renewal.
  Unverified.
- **To-do: Validate and sanitize the skater's number.** It's a free-text box, so it needs a
  rule for each organisation: trim spaces, uppercase, check against a pattern made only of
  allowed characters, cap the length, and store the cleaned-up form. This checks the shape only;
  it can't prove the number belongs to a real, current member. What's known so far
  (researched 2026-10-12):
  - **USA Hockey:** 14 characters, 9 digits and 5 letters, new every season. One digit
    position is a check digit that's fixed for the season (2015–16: the 4th digit was 6), so
    that value must be a setting, not built into the code. Volunteer and manager numbers
    contain "XX"; older bulletins disagree about where.
  - **US Figure Skating:** no published format found. Members seem to keep their number when
    they renew. Learn to Skate USA numbers are a separate series. **Get the length and
    characters from a real card or from Kim.** Until then: digits only, within a loose length
    range.
- **Open question — needs Kim (§9, question 7): Learn to Skate USA's number format,** now that
  those numbers are accepted. Until then, digits only within a loose length range. (ADR-029
  Open)
- **Open question — needs Kim (§12): Which skating organizations go on the sign-up list**, and can
  a skater have more than one number? Each new one needs a `skatingOrg` value and a shape check;
  more than one number changes `SKATER#`, sign-up, profile and the rink download. (ADR-029)
- **Open question: Where the USA Hockey check-digit setting lives**, and who changes it each
  season. (ADR-029 Open)
- **Legal review: retention of `registrationNumber`**, kept on `SKATER#` for the account's life
  (ADR-017). (ADR-029 Open)
- **Phase 3: A reminder to renew a skating membership or update the number** (Kim; ADR-029)

## 3. Money and payments

- **Open question (Phase 2): What the missed-lesson fee is charged against when
  `missedLessonFeeMinor` ≠ `priceMinor`** — client-facing wording on the outstanding view and
  the reminder. For MVP a no-show shows its share worked out from the lesson time (the full
  price, unless shared). (ADR-015, ADR-031)
- **Open question (Phase 2): Does any cancel confirmation become a definite "will incur" with
  an amount?** MVP says "may incur" everywhere. (ADR-015 decision 6)
- **Open question (Phase 2): The Pay page and a coach the family is no longer linked to.** A
  family reads a coach's prices only while one of its skaters is that coach's accepted student,
  so once the link ends their lessons can't be shown with an amount. Can't happen in MVP:
  removing a student is Phase 2. Decide it with what removing a student means
  (`FeatureDecriptions/Family Pay Buttons.md`).
- **To-do (Phase 2): Rate-limit the manual payment reminder** before the button ships.
  (ADR-003)
- **Open questions (Phase 2): How BladeBook calculates rink fees.** Every question is kept in
  `Q_Rink-Fees.md`, with Part A for Kim and Part B for the owner. (ADR-030,
  `FeatureDecriptions/Coach Financial Page.md`)
- **Phase 2: A detailed export**, one row per lesson with skater names. Mostly children's data
  leaving BladeBook in a file, so it's decided together with the privacy rules: every export
  would be a logged personally identifiable information (PII) read (ADR-012).

## 4. Scheduling and booking

- **Open question (Phase 2): Is a coach booking for a family held to the 3-month window?**
  (ADR-031 decision 3, ADR-031 Open, ADR-009)
- **Phase 3: Travel time between rinks in the clash check.** Today only lessons that overlap
  in time clash; back-to-back lessons at different rinks don't. (ADR-025 b)
- **Revisit with coach booking for a family (Phase 2, ADR-009): tell the coach about a clash?**
  For now only the family is warned. (ADR-025 f)
- **Open question (Phase 2): Is a saved schedule a third item type or a header not in
  effect?** Decides whether "save" and "apply" are one action or two. (ADR-008)
- **Open question (Phase 2) — needs Kim: The shape of the per-student discount** (personal
  prices are Phase 2) — a fixed price, a percentage off, or a dollar amount off; whether
  changing it re-prices booked lessons; and whether `0` should mean free. (ADR-003, ADR-020,
  `Items to ask Kim About.md` §5)
- **Open question (Phase 2): Do booked lessons follow a change to `requiredNoticeHours`?**
  (ADR-020)
- **Phase 2: Revisit timezones for competitions.** A competition can be in another timezone
  from the coach's home rink, so "always the coach's timezone" may be wrong for those lessons.
  Revisit when competitions are designed. (ADR-006, `Talking with Kim:.md.md`)
- **To-do: Write the "no times posted yet" copy** for an all-grey calendar, and the coach's
  "build your schedule" prompt. (ADR-008)
- **To-do: Amend ADR-008 to add rink and ice type to the block.** Ice type is required on every
  tab and never shown to families. The values are each rink's own names for its sessions, kept
  in a per-rink list that the owner adds to as BladeBook reaches new rinks; coaches pick from it
  and don't create their own. The rink is also per tab, fixed to Pelham Civic Center (PCC) in
  Phase 1 (below). The ice type sits on each stored lesson time with the price and currency
  (ADR-031 decision 1), so a later schedule change doesn't change past rink fees (Phase 2, §3).
  (ADR-008, ADR-003, `FeatureDecriptions/Schedule Creater.md`)
- **Open question (Phase 2): What a coach at a rink with no ice type list does.** The rink is
  chosen per tab in the schedule builder; in Phase 1 it is fixed to PCC and not selectable. Once
  rinks are selectable, ice type is still required, so a coach whose rink isn't listed can't
  save a schedule. Is there a fallback (e.g. a generic list), or does the owner add the rink
  before that coach can start? (`FeatureDecriptions/Schedule Creater.md`)

## 5. Cancellation

- **Open question: Two overlapping recurrences where there should be one** — extension is
  excluded, so clients book a second. (ADR-009)
- *Parked:* Held slots are permanent for MVP — revisit when a coach holds one by mistake.
  (ADR-009)

## 6. Rinkside app

*The rinkside page is assumed to run in an ordinary browser tab, never from the home screen:
BladeBook's users are older (ADR-023).*

- **Pending decision (ADR-023 Open): The offline copy after the sign-in ends.** With no signal
  the page shows today's cached lessons without asking the server. Should it stop once the 4
  hours are up (which would also stop offline check-ins), and should logging out clear the
  cached lessons? The queue itself survives a logout and sends after the same coach signs in
  again (owner, R2). (ADR-023 d6, d7)

## 7. Notifications and SMS

*All SMS to clients is Phase 2 (owner).* The coach's own late-cancellation text
(`smsCancellationAlerts`, ADR-009 decision 9) isn't covered by this, so the carrier and
`START`/`UNSTOP` items below still apply to it if it stays in MVP. "Real delivery confirmation"
is about email (SES), not SMS, so it stays open.

- **Open question: Does the one-time opt-in confirmation satisfy the carrier**, or is
  periodic re-disclosure needed? Answer comes from 10DLC campaign vetting. (ADR-007)
- **Open question: `START`/`UNSTOP` asymmetry** — the carrier re-subscribes, our `smsOptIn`
  stays false. Explain it in the UI? (ADR-007)
- *Deferred (Phase 2):* **Open question: A client opted into SMS whose email bounces gets
  nothing usable.** (ADR-007)
- *Deferred (Phase 2):* **To-do: Text-message templates for price changes** — increase, decrease ("good news") and a
  batch mixing price changes with cancellations, each length-tested. (ADR-007, ADR-020)
- **Pending decision: Real delivery confirmation** — `SENT` only means "accepted by SES."
  (ADR-006)
- **To-do: Register the SMS number (toll-free/10DLC)**, and confirm whether alert SMS to the
  owner's number needs it too. (architecture §9, ADR-010)

## 8. Data protection, privacy and retention

- **To-do: Schedule the pre-launch legal review.** Agenda: Children's Online Privacy
  Protection Act (COPPA) and state privacy laws, reportability of an exposure in the dev
  environment (ADR-011 decision 6c, ADR-027), every retention window below, and whether launching
  without erasure on request (Phase 2; architecture §7) is acceptable. Each window, once set, is a
  configuration value applied through Time to Live (TTL), plus a one-off backfill.
  (architecture §7, ADR-017)
- **Open question: The retention windows ADR-017 is waiting on** — each needs the legal
  review. *Floor set by the owner:* any window holding lesson or payment records
  (settled bookings, chargeable cancellations, re-price lines) is **at least 16 months**,
  whatever the legal review says. The review can make a window longer, never shorter.
  **Why 16 months:** the financial page totals the calendar year, so on 31 December a lesson
  from 1 January is already 12 months old and must still count. After that the coach files their
  taxes from the year's figures: in the US by 15 April, and for most Canadians by 30 April. That's
  15.5 to 16 months after 1 January, so 16 months keeps a whole year's records live until
  those deadlines. It doesn't cover a US filing extension (to 15 October) or Canada's
  self-employed deadline (15 June), and coaches are self-employed. Those need about 18 months, or
  22 for the US extension. Records past the floor aren't lost; they're in the archive and can be
  restored.
  Each window still needs the legal review:
  - settled bookings (paid or waived), measured from settlement;
  - cancellation records, not chargeable and chargeable — ask a coach whether they are needed
    for tax, which would set the floor. *Deferred.* (ADR-006, ADR-009);
  - re-price lines, which name students like cancellation lines (ADR-020);
  - the archive itself, before objects are deleted from Deep Archive — at least 210 days, or
    objects are billed for time they were not kept.
  (ADR-017 decision 2)
- **Pending decision: The date-override expiry window** — 30 days after the date is
  proposed; also used for temp headers and held slots. Needs no legal input. Options raised:
  keep 30 days, or expire a named temp's header and all its date records **together, about 13
  months after its end date**, so a coach can reopen last year's camp and move its dates
  (ADR-008 decision 7a) until Phase 2's saved schedules exist. *Deferred by the owner.*
  (ADR-017)
- **To-do: Build the archive restore as an operator command** (like `reconcile-schedule`), which
  writes the access-log entry. Needed once the "contact BladeBook to request them" note ships.
  (ADR-017)
- **Open question (Phase 2): What does "delete a student/client" from the coach's student list mean?**
  Going forward or retroactive? Can the client still book? What does the client see? Also
  covers what happens to a client account left empty by a rejection. Removal is per coach, and a
  coach removing a skater doesn't affect the skater's lessons with other coaches (ADR-025 g).
  Every way of removing a student — from the coach's student list, from one coach or from all
  coaches — is Phase 2, so MVP has no Remove button on either website.
  (`FeatureDecriptions/Coach Dashboard on website.md`, ADR-002, ADR-025 n)
- **Pending decision (Phase 2): How student data is deleted on request.** Two approaches
  drafted (erasure by constant, erasure by token), neither chosen; the two to-dos below go
  with it. (architecture §7, `docs/deletion/`)
- **To-do (Phase 2): Extend the erasure design to the archive.** An erasure request must reach the
  table, the archive bucket (one object per item, keyed by coach and student), Point-in-Time
  Recovery (for 35 days, unselectively) and the monthly backups (12 months, §10), which also
  can't be edited. (ADR-017, `docs/deletion/`)
- **To-do (Phase 2, with the erasure design): An erased-ID list.** A small record, kept outside every
  backup, of each erased student and client ID and the date. It holds IDs only, no names. Any
  restore (PITR, monthly backup, archive) re-applies the erasure for every listed ID before the
  data goes live, so a restore never brings an erased child back. An entry can be dropped once
  the oldest backup that could hold it has been deleted. (`docs/deletion/`, ADR-010, ADR-017)
- **Open question: Retention of the PII access log** — itself a record about minors. For the
  legal review; the interim values (90 days in CloudWatch, 2 years in the archive) stand until
  then. (ADR-012)
- **To-do: Confirm what CloudTrail records for CloudWatch Logs reads** (`GetLogEvents`,
  `FilterLogEvents`, Logs Insights queries). (ADR-012 Open)

## 9. Monitoring, logging and tenant isolation

- **To-do: Cross-tenant isolation test in continuous integration (CI).** (monitoring-questions
  §1, ADR-013)
- **To-do: Confirm a gate-test row covers this exact case:** coach B's session updating coach
  A's `PENDING` `STUDENT#` item is refused. Add it if missing. (`runbooks/database-gate-tests.md`,
  ADR-021)
- **To-do: Check the approval screen shows enough to recognise the family:** guardian name and
  email, skaters' names, and each skater's organization and number (US Figure Skating, USA Hockey or Learn to Skate USA).
  The design shows organization and number (ADR-029); check the rest when building.
  (Harbor design, ADR-002)
- **To-do (Phase 2): Configure SES event destinations** for bounce, complaint and delivery.
  They're needed only for Phase 2's per-address bounce flag and for real delivery confirmation;
  the pages on bounce and complaint rate (ADR-010 decision 4) read SES's account-level
  `Reputation.BounceRate` and `Reputation.ComplaintRate` metrics, which SES reports on its own
  (`infra/lib/alarms.ts`). (monitoring-questions §3, `docs/specs/phase-2/delivery-confirmation.md`)
- **To-do: Confirm the SES account-level suppression list is on** (bounces and complaints) in
  the production account. Planned in Batch 29. (monitoring-questions §3)
- **To-do: Refresh every `STUDENT#` item's `clientEmail` copy** once a family's email change is
  verified, so messages never go to a stale copy. (architecture §4, ADR-021 d6)
- **To-do: Turn on Simple Notification Service (SNS) SMS delivery status logging.**
  (monitoring-questions §3)

## 10. Reliability and operations

- **To-do: Write the restore runbook** for Point-in-Time Recovery (PITR) and the monthly
  backups (ADR-010). It **defaults to copy back**: prod stays on its table and a script copies
  back only the damaged records from the restored one. **Repoint** (move every Lambda, IAM and
  gate policy, and stream wiring to the new table) is for total loss only, because it loses
  everything since the restore point. Either way, the runbook must:
  - **pause notifications**: stop the stream consumers, or mark restore writes so they're
    skipped, so families don't get emails for old events;
  - **re-apply the erased-ID list** (§8) before anything goes live, once erasure ships (Phase 2);
  - re-apply what an import doesn't carry: TTL, PITR, streams and alarms, through the
    infrastructure code.
- *Deferred (Phase 2): client SMS is Phase 2, so MVP has only the coach's text.* **To-do: Separate alert SMS from client SMS** (own topic and configuration set). (ADR-010)
- **To-do: Pass each scheduled job's target date in its trigger**, so a replayed or re-run job
  works on that date — this is what makes the end-of-day report (Phase 2) re-runnable for a past
  date, and lets a replayed day-of reminder see its date has passed. (ADR-010 decision 2a)
- **Open question: Toll-free number or 10DLC for texts.** Undecided. 10DLC: a local-looking
  number, brand and campaign registration, a monthly campaign fee. Toll-free: an 8XX number,
  one verification, no campaign fee. *Held open by the owner pending research:* which number
  types AWS can use to text both US and Canadian mobiles, and what each registration needs from
  an individual without a registered business. (ADR-007)
- **To-do before the initial launch: Turn on dev's web application firewall (WAF) in block mode and re-test.** Dev
  is built and tested without it; enabling it, running the Playwright flows and the main coach
  and client journeys, and fixing any misfiring rule is one of the last pre-launch checks.
  (ADR-019 decision 4a, ADR-027)
- **To-do at launch + 2 weeks: Switch the production WAF from count to block** — review the
  counted metrics and sampled requests, adjust any rule that caught real traffic, then block.
  Rate limits are unenforced until then. (ADR-019 decision 2)
- **Pending decision (ADR-023 Open): Which actions besides a schedule save need a recent
  sign-in** — day or week cancellation, approve/decline, changing contact or payment details.
- **Open question: WAF log retention** — 30 days as an interim value (ADR-019 decision 4b); the
  logs hold IP addresses and request paths, so the final window goes on the legal review's
  agenda. (ADR-019)

## 11. Dev environment and testing

*There is no staging environment: production is the only long-running environment, and dev is
built on demand and destroyed when done (ADR-027).*

- **To-do: Write the data-loading stack's cross-account permissions** — dev's table import reading
  the masked bucket, and dev's CloudTrail writing to the log bucket in production. (ADR-027
  decision 9, ADR-028)
- **To-do: Build the masked-build workflow** — the Step Functions workflow, the transform Lambda
  (with its item count and duplicate-key check), the export bucket and the masked bucket (each
  deletes its contents after 24 hours). The transform also replaces each `registrationNumber`
  with a fake that passes ADR-029's shape check, on `SKATER#` and every `STUDENT#` copy.
  (ADR-027 decision 9, ADR-028)
- **Open question: Does an import produce stream records?** Check on the first masked build.
  (ADR-028 Open)
- **Open question: Does dev's account stack stay up between builds?** (ADR-028 Open)
- **Open question: Is dev's access log detailed enough to answer "did anyone read it"?**
  (ADR-011 decision 6c, ADR-027 decision 4)
- **Open question: How long may dev hold loaded production data?** Should a dev stack with
  loaded data page, or remind the owner, after some number of days? (ADR-027 Open)
- **To-do: Build the test email receiver.** The MX record for `e2e.dev.bladebook.org`, an SES
  receipt rule into an S3 bucket that deletes mail after 2 days, and access for the tests to that
  bucket only; then production's, with the post-deploy check. Check whether the sandbox needs the subdomain
  verified on its own. Planned as Batch 40 (`AI/implementation-plan.md`), with the end-to-end
  flows that use it. (ADR-027, amended 2026-12-17; `docs/specs/mvp/end-to-end-flows.md`)
- **Phase 2: A scheduled production canary** — whether to have one, and where: a GitHub
  Actions schedule with the test passwords as GitHub secrets, or CloudWatch Synthetics.
  (ADR-027 Open)
- **To-do: Mark the post-deploy check's test accounts and keep them out of anything summed across
  coaches.** How is settled (ADR-027 decision 7, amended 2026-12-20): a list of the test
  accounts' `sub`s in production's settings is the authority, and every cross-coach count
  leaves listed accounts out; the server stamps a visible `testData` label on the account's
  profile only; the server refuses any link between a listed and an unlisted account, with a
  test. Still to do: list everything that counts across coaches, and filter each. Planned in
  Batch 40 part 3.
- **To-do: Check that teardown left nothing behind** — a script or a check at the end of the
  destroy — and an infrastructure test that production's table and buckets stay retained and
  deletion-protected. (ADR-027 decision 5 and Open)
- **Pending decision: Should the ArchUnit test rule reach beyond `core/`?** Recommendation:
  move the cancellation consumer's orchestration into `core/` instead. (ADR-013)
- **Pending decision: Keep pinned GitHub Actions current with Dependabot, or check by hand on a
  schedule?** (ADR-032 Open)
- **Pending decision: How long to keep CI run logs, and whether to copy them anywhere.**
  (ADR-032 Open)
- **To-do: Find out what's still running on Node.js 20, which GitHub Actions has deprecated.**
  The warning shows on the mutation-testing workflow's runs in GitHub Actions. The likely cause
  is the `@v4` actions, which run on Node 20: `actions/checkout`, `actions/setup-java` and
  `actions/upload-artifact` in `mutation.yml`, and `actions/checkout`, `actions/setup-java` and
  `actions/setup-node` in `ci.yml`. Bump each to a release that runs on Node 24, pinned to a
  full commit hash (§1 lock-down).
- **To-do: Move off `actions/setup-java@v4`, which is deprecated.** Used in `ci.yml` and in
  `mutation.yml`. Likely the same fix as the Node 20 item above.

## 12. Feature descriptions — gaps to fill

- **To-do: Write the shared-lesson email to the family who stays** — "now private — keep or
  cancel", always sent. Its answer-by time is whichever comes first, the start of the notice
  period or 7 days after the leave. (ADR-026, ADR-031 decision 8, I36;
  `FeatureDecriptions/Email templates Needed:`)
- **To-do: Write the shared-lesson emails ADR-031 adds** — "Shared lesson dates cancelled" (one
  email listing the dates, after *Cancel all remaining dates*) and the one-date invitation for
  a freed place. Also decide whether keeping a freed date sends a confirmation (listed under
  "Mentioned but not decided"). (ADR-031 decisions 9 and 10;
  `FeatureDecriptions/Email templates Needed:`)
- **Pending decision: Two shared-lesson emails ADR-031 leaves undecided** — a confirmation for
  cancelling one freed date, and "the other skater can't make it": once per date or once per
  series. (`FeatureDecriptions/Email templates Needed:`, "Mentioned but not decided")
- **To-do: Write the pending-student decline email.**
  (`FeatureDecriptions/Coach Dashboard on website.md`)
- **To-do: Fill in the empty Non-Functional Requirements sections** (durability,
  scalability, performance) and reconcile the rest with ADR-010 — e.g. 95% uptime and CPU
  autoscaling alarms don't map onto Lambda. (`FeatureDecriptions/Non Functional Requirements.md`)
- **Open question: "Storing daily schedules in long-term storage"** — is the S3 end-of-day
  report enough, or is something else meant? The report is Phase 2, so MVP stores no daily
  schedule. (`FeatureDecriptions/Non UI Functional Requirements`)

## 13. Documentation housekeeping

- **To-do: Clear stale text inside ADRs** — each is a leftover, not a live question:
  - ADR-003 Status still says whether a no-show is owed is unresolved.
  - ADR-009 Open still carries "cancellation in the rinkside app widens ADR-014's question"
    (settled by ADR-014 decisions 10 and 11).
  - ADR-014 decision 6 still says a no-show emits nothing; one settled Open item has leftover
    text saying check-in falls to `api-coach`.
  - ADR-001 A3 says 35 theme tokens (the theme defines 34) and lists two questions ADR-014 has
    since settled; decision 4 uses the old `SLOT#` key.
  - ADR-013 Open says "two API functions" (there are three).

## Settled, not yet recorded elsewhere

- **Can accepting a `PENDING` student leak data across coaches?** Closed by the owner
  2026-10-12: no. A pending family can't read the coach's partition (ADR-022 d6), code guessing
  is rate-limited (ADR-019), and Accept is a write in the coach's own partition that the database
  refuses for any other (ADR-021). What remains is a person risk, a coach accepting a stranger,
  and the approval step is its control. (`docs/monitoring-questions.md` §1 points here)
