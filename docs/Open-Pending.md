# BladeBook — Open & Pending

**As of:** 2026-12-23
**Purpose:** Everything not yet decided or done, in one place. Questions for a coach are
collected in `Items to ask Kim About.md`. Each bullet is a pointer, not the
full argument; the source in parentheses has the detail. When an item is settled, record it in
its source (`docs/adr/ADR-MASTER.md` for architecture, a feature note or a spec) and
delete it here; git keeps the history.

Legend: **Open question** = needs an answer · **Pending decision** = options exist, one must be
chosen · **To-do** = decided, needs doing · *Deferred* = the owner has chosen to park it.

---

## 1. Blocking — settle before the code it touches

- **To do before the first deployment: lock down the continuous integration (CI) pipeline.**
  Nothing deploys to either AWS account until all of this lockdown is in place. In the
  repository already: every action pinned to a full commit hash; AWS reached through OpenID
  Connect (OIDC) only, with no stored access keys; the AWS trust rule locked to this repository
  and one GitHub environment; workflows given the fewest permissions; separate dev and
  production deploy roles (`.github/workflows/`, `infra/lib/deploy-access-stack.ts`). Still to
  confirm in GitHub's settings:
  - the `production` environment limited to `main`;
  - the owner's approval required before every production deploy;
  - `main` protected, with two-factor authentication on the account.

- **To-do: rebuild dev's user pool so the login email can't be changed, and try it.** The pool's
  `email` attribute is now immutable in the code (`infra/lib/identity-stack.ts`), but Cognito can't
  change that on an existing pool, so dev's pool has to be rebuilt (its accounts go with it; run
  `npm --prefix infra run dev-pool` afterwards). Then try sign-up, the confirmation code and
  *Forgot password* on both websites, and check that changing `email` with an account's own token
  is refused. Production's pool is created with it. (ADR-MASTER §15)

- **Pending decision: Who sends the SMS opt-in confirmation?** The opt-in confirmation is required (ADR-MASTER §13),
  but no function holds `sns:Publish` where it happens. Suggested: a stream consumer on
  the coach's `smsCancellationAlerts` changing from false to true (family texts and `smsOptIn` are
  Phase 2). All SMS to clients is Phase 2 (§7), so this blocks
  only the coach's late-cancellation text (`smsCancellationAlerts`) in the minimum viable
  product (MVP), which sends the same opt-in confirmation.

- **Pending decision — before the launch steps below: The product's final name.** The owner is
  buying a domain now for development and may rename BladeBook later. The name gets built into
  the domain, the sender address Simple Email Service (SES) verifies, the brand registered for
  texts (10-digit long code, 10DLC), the `<Coach name> via BladeBook:` text prefix, and the
  terms and privacy links in every opt-in message — so it should be final **before SES leaves
  sandbox mode, before 10DLC registration, and before launch**. Renaming before those is cheap;
  after, each has to be redone.
- **To-do: Keep the product name and domain out of the code.** Hold them as configuration
  values, used by email templates, text templates, the SMS prefix and the infrastructure, so a
  rename is a configuration change plus re-registration, not a code change.

- **Pending decisions, before Batch 28b deploys: BladeBook Support's deploy-time settings**
  (`FeatureDecriptions/Support.md`). Both are built as deploy-time settings, never in the
  repository (the repository is public); the owner supplies them when deploying Batch 28b.
  1. **The support mailbox's full address.** It's shown on the Support page and is the sender
     of every reply.
  2. **Who may take on the `support-admin` role.** The owner's IAM Identity Center sign-in,
     named by its permission set (`supportAdminPermissionSet`); Identity Center asks for
     multi-factor authentication (MFA) at sign-in.

## 2. Coach signup and accounts

- **Open question: How licensing works** — price, renewal, per coach or per organisation,
  and above all **what happens to a coach's families when a licence lapses**. Nothing in the
  model expresses a suspended tenant. The gate must also cover a family account adding the coach
  side (`FeatureDecriptions/Coach Who Is Also a Parent.md`, "Adding the coach side").
  Where the gate sits is decided: `FeatureDecriptions/Coach Sign Up`, "Where the licence gate sits".
- **Open question: Photo moderation.** Nothing inspects or lets anyone report a coach's photo.
- **Open question: What a coach sees on first login** — an empty grey month, designed together
  with the "no times posted yet" copy.
- *Parked:* Whether any business identifier returns, and Canada's equivalent.

- **To-do (Phase 2): The rest of the multi-coach screens**, designed for about 10
  coaches. The booking pages, the profile, Home, My bookings and sign-up are designed.
  Still to do:
  - **To-do (Phase 2): group the Payments page by coach**, with no total across coaches.
   Today's Phase 2 design adds every coach together.
  - *Phase 2:* *"Also coached by"* on the coach's skater record.
  - *Phase 2:* removing a skater from one coach or from all — part of the "delete a student"
    question (§8).

## 2a. Shared lessons

- *Deferred — Phase 2:* **Open question: How the code screen fetches the coach's photo.**
- **Open question — needs Kim (§8): Is 7 days the right limit** for the staying family to
  answer when the other skater leaves in time? The owner chose 7 days so nothing waits more
  than a week.
- *Deferred — Phase 2:* **The consent-link roster join for shared lessons** — inviting a skater
  new to the coach, `AWAITING_COACH` seats, the warning and banners, and the coach's Accept joining
  seats. The earlier design is in `docs/specs/phase-2/shared-lesson-roster-join.md`. Before it
  returns, answer review gap G16, for example with rotatable share codes. Bring it back if
  families or coaches find signing up with the coach code first a burden.
- **To-do: Include every seat everywhere a lesson is walked** — the schedule-change consumer's
  cancel and re-price, the change notifier (one message per family), the drift check, coach
  cancellation, and, in Phase 2, the end-of-day report and erasure on request.

## 2b. Skating membership numbers (`FeatureDecriptions/Client Sign Up`, `Coach Sign Up`)

Every skater needs a US Figure Skating (USFSA), USA Hockey or Learn to Skate USA registration
number; it belongs to the skater, not the family account, and can change each season.
The research and Kim's questions below are still open.

- **Research: Can USFSA and USA Hockey numbers be validated?** Is there an API, a lookup service
  or a data agreement? Not known. It would only let BladeBook confirm a skater's number is real
  and current.
- **Research: How each organisation's numbers behave year to year.** USA Hockey may issue a new
  number each season; US Figure Skating member numbers may be permanent with yearly renewal.
  Unverified.
- **Open question — needs Kim (§9, question 1): US Figure Skating's and Learn to Skate USA's
  number formats.** No published format was found for either; get the length and characters
  from a real card or from Kim, so each gets its own shape check.
- **Open question — needs Kim (§12): Which skating organizations go on the sign-up list**, and can
  a skater have more than one number? Each new one needs a `skatingOrg` value and a shape check;
  more than one number changes `SKATER#`, sign-up, profile and the rink download.
- **Open question: Where the USA Hockey check-digit setting lives**, and who changes it each
  season.
- **Legal review: retention of `registrationNumber`**, kept on `SKATER#` for the account's life.
- **Phase 3: A reminder to renew a skating membership or update the number** (Kim)

## 3. Money and payments

- **Open question (Phase 2): What the missed-lesson fee is charged against when
  `missedLessonFeeMinor` ≠ `priceMinor`** — client-facing wording on the outstanding view and
  the reminder. For MVP a no-show shows its share worked out from the lesson time (the full
  price, unless shared).
- **Open question (Phase 2): Does any cancel confirmation become a definite "will incur" with
  an amount?** MVP says "may incur" everywhere.
- **Open question (Phase 2): The Pay page and a coach the family is no longer linked to.** A
  family reads a coach's prices only while one of its skaters is that coach's accepted student,
  so once the link ends their lessons can't be shown with an amount. Can't happen in MVP:
  removing a student is Phase 2. Decide it with what removing a student means
  (`FeatureDecriptions/Family Pay Buttons.md`).
- **To-do (Phase 2): Rate-limit the manual payment reminder** before the button ships.
- **Open questions (Phase 2): How BladeBook calculates rink fees.** Every question is kept in
  `Q_Rink-Fees.md`, with Part A for Kim and Part B for the owner. (`FeatureDecriptions/Coach Financial Page.md`)
- **Phase 2: A detailed export**, one row per lesson with skater names. Mostly children's data
  leaving BladeBook in a file, so it's decided together with the privacy rules: every export
  would be a logged personally identifiable information (PII) read.

## 4. Scheduling and booking

- *Deferred — Phase 2:* **Open question: The notice period's unit and bounds.** (`FeatureDecriptions/cancelation.md`)
- **Open question (Phase 2): Is a coach booking for a family held to the 3-month window?**
- **Phase 3: Travel time between rinks in the clash check.** Today only lessons that overlap
  in time clash; back-to-back lessons at different rinks don't.
- **Revisit with coach booking for a family (Phase 2): tell the coach about a clash?**
  For now only the family is warned.
- **Open question (Phase 2): Is a saved schedule a third item type or a header not in
  effect?** Decides whether "save" and "apply" are one action or two.
- **Open question (Phase 2) — needs Kim: The shape of the per-student discount** (personal
  prices are Phase 2) — a fixed price, a percentage off, or a dollar amount off; whether
  changing it re-prices booked lessons; and whether `0` should mean free. (`Items to ask Kim About.md` §5)
- **Open question (Phase 2): Do booked lessons follow a change to `requiredNoticeHours`?**
- **Phase 2: Revisit timezones for competitions.** A competition can be in another timezone
  from the coach's home rink, so "always the coach's timezone" may be wrong for those lessons.
  Revisit when competitions are designed. (`Talking with Kim:.md.md`)
- **To-do: Write the "no times posted yet" copy** for an all-grey calendar, and the coach's
  "build your schedule" prompt.
- **Open question (Phase 2): What a coach at a rink with no ice type list does.** The rink is
  chosen per tab in the schedule builder; in Phase 1 it is fixed to PCC and not selectable. Once
  rinks are selectable, ice type is still required, so a coach whose rink isn't listed can't
  save a schedule. Is there a fallback (e.g. a generic list), or does the owner add the rink
  before that coach can start? (`FeatureDecriptions/Schedule Creater.md`)

## 5. Cancellation

- **Open question: Two overlapping recurrences where there should be one** — extension is
  excluded, so clients book a second.
- *Parked:* Held slots are permanent for MVP — revisit when a coach holds one by mistake.

## 6. Rinkside app

*The rinkside page is assumed to run in an ordinary browser tab, never from the home screen:
BladeBook's users are older.*

- **Pending decision: The offline copy after the sign-in ends.** With no signal
  the page shows today's cached lessons without asking the server. Should it stop once the 4
  hours are up (which would also stop offline check-ins), and should logging out clear the
  cached lessons? The queue itself survives a logout and sends after the same coach signs in
  again.

## 7. Notifications and SMS

*All SMS to clients is Phase 2.* The coach's own late-cancellation text
(`smsCancellationAlerts`) isn't covered by this, so the carrier and
`START`/`UNSTOP` items below still apply to it if it stays in MVP. "Real delivery confirmation"
is about email (SES), not SMS, so it stays open.

- **Open question: Does the one-time opt-in confirmation satisfy the carrier**, or is
  periodic re-disclosure needed? Answer comes from 10DLC campaign vetting.
- **Open question: `START`/`UNSTOP` asymmetry** — the carrier re-subscribes, our `smsOptIn`
  stays false. Explain it in the UI?
- *Deferred (Phase 2):* **Open question: A client opted into SMS whose email bounces gets
  nothing usable.**
- *Deferred (Phase 2):* **To-do: Text-message templates for price changes** — increase, decrease ("good news") and a
  batch mixing price changes with cancellations, each length-tested.
- **Open question: Whether suppressing the coach's number in SNS should also turn off
  `smsCancellationAlerts`.** (ADR-MASTER §25)
- **Pending decision: Real delivery confirmation** — `SENT` only means "accepted by SES."
- **To-do: Register the SMS number (toll-free/10DLC)**, and confirm whether alert SMS to the
  owner's number needs it too. (architecture §9)

## 8. Data protection, privacy and retention

- **To-do: Schedule the pre-launch legal review.** Agenda: Children's Online Privacy
  Protection Act (COPPA) and state privacy laws, reportability of an exposure in the dev
  environment, every retention window below, and whether launching
  without erasure on request (Phase 2; architecture §7) is acceptable. Each window, once set, is a
  configuration value applied through Time to Live (TTL), plus a one-off backfill.
  (architecture §7)
- **To-do, before launch: Publish the attorney-reviewed terms and both privacy policies** in place of `0.1-draft`
  (`docs/legal/published/README.md`). The draft has blanks in it and must not reach production.
- **Open question: The retention windows still to set** (ADR-MASTER §20). Each needs the legal
  review, which can lengthen a window but never shorten it below the 16-month lesson-record
  window (ADR-MASTER §20, with its reasoning).
  - settled bookings (paid or waived), measured from settlement;
  - cancellation lines that aren't chargeable: ask a coach whether they're needed for tax, which
    would set the floor (`Items to ask Kim About.md`, "Keeping records of cancelled lessons").
    *Deferred.*
  - re-price lines, which name students like cancellation lines;
  - the archive itself, before objects are deleted from Deep Archive — at least 210 days, or
    objects are billed for time they were not kept.
- **To-do: Build the archive restore as an operator command** (like `reconcile-schedule`), which
  writes the access-log entry. Needed once the "contact BladeBook to request them" note ships.
- **Open question (Phase 2): What does "delete a student/client" from the coach's student list mean?**
  Going forward or retroactive? Can the client still book? What does the client see? Also
  covers what happens to a client account left empty by a rejection. Removal is per coach, and a
  coach removing a skater doesn't affect the skater's lessons with other coaches.
  Every way of removing a student — from the coach's student list, from one coach or from all
  coaches — is Phase 2, so MVP has no Remove button on either website.
  (`FeatureDecriptions/Coach Dashboard on website.md`)
- **Pending decision (Phase 2): How student data is deleted on request.** Not yet
  designed; the two to-dos below go with it. (architecture §7)
- **To-do (Phase 2): Extend the erasure design to the archive.** An erasure request must reach the
  table, the archive bucket (one object per item, keyed by coach and student), Point-in-Time
  Recovery (for 35 days, unselectively) and the monthly backups (12 months, §10), which also
  can't be edited.
- **To-do (Phase 2, with the erasure design): An erased-ID list.** A small record, kept outside every
  backup, of each erased student and client ID and the date. It holds IDs only, no names. Any
  restore (PITR, monthly backup, archive) re-applies the erasure for every listed ID before the
  data goes live, so a restore never brings an erased child back. An entry can be dropped once
  the oldest backup that could hold it has been deleted.
- **Open question: Retention of the PII access log** — itself a record about minors. For the
  legal review; the interim values (90 days in CloudWatch, 2 years in the archive) stand until
  then.
- **To-do: Confirm what CloudTrail records for CloudWatch Logs reads** (`GetLogEvents`,
  `FilterLogEvents`, Logs Insights queries).

## 9. Monitoring, logging and tenant isolation

- **To-do: Cross-tenant isolation test in continuous integration (CI).**
- **To-do: Run the booking-block gate-test rows on dev** (13e–13f and 18a–18e), and try by hand: a
  blocked family's booking refused through a direct API call; a shared booking inviting a blocked
  skater refused, returning nothing about the item; the share-check answering `bookable: false`; the
  late-payment run adding a fee once when run twice; its role unable to write any other seat attribute. (ADR-MASTER §25, `runbooks/database-gate-tests.md`)
- **To-do: Write the `SEATEND#` gate-test row**: prove the tenant roles hold on `SEATEND#` items.
  (ADR-MASTER §25, `runbooks/database-gate-tests.md`)
- **To-do: Check the approval screen shows enough to recognise the family:** guardian name and
  email, skaters' names, and each skater's organization and number (US Figure Skating, USA Hockey or Learn to Skate USA).
  The design shows organization and number; check the rest when building.
  (Harbor design)
- **With real delivery confirmation (Phase 2): SES event destinations** for bounce, complaint and delivery.
  They're needed only for real delivery confirmation;
  the pages on bounce and complaint rate read SES's account-level
  `Reputation.BounceRate` and `Reputation.ComplaintRate` metrics, which SES reports on its own
  (`infra/lib/alarms.ts`). (`docs/specs/phase-2/delivery-confirmation.md`)
- **To-do: Confirm the SES account-level suppression list is on** (bounces and complaints) in
  the production account. Planned in Batch 29.
- **To-do: Turn on Simple Notification Service (SNS) SMS delivery status logging.** Without it a
  failed text can't be told from a delivered one. (`docs/specs/phase-2/delivery-confirmation.md`)
- **To-do: Unit-test what each personally identifiable information (PII) access log line records**
  — the right actor, the subject rather than the caller, every identifier. The `AccessContext`
  parameter and the ArchUnit rule prove a line is written, not that it is right.

## 10. Reliability and operations

- **To-do: Write the restore runbook** for Point-in-Time Recovery (PITR) and the monthly
  backups. It **defaults to copy back**: prod stays on its table and a script copies
  back only the damaged records from the restored one. **Repoint** (move every Lambda, IAM and
  gate policy, and stream wiring to the new table) is for total loss only, because it loses
  everything since the restore point. Either way, the runbook must:
  - **pause notifications**: stop the stream consumers, or mark restore writes so they're
    skipped, so families don't get emails for old events;
  - **re-apply the erased-ID list** (§8) before anything goes live, once erasure ships (Phase 2);
  - re-apply what an import doesn't carry: TTL, PITR, streams and alarms, through the
    infrastructure code.
- *Deferred (Phase 2): client SMS is Phase 2, so MVP has only the coach's text.* **To-do: Separate alert SMS from client SMS** (own topic and configuration set).
- **To-do: Pass each scheduled job's target date in its trigger**, so a replayed or re-run job
  works on that date — this is what makes the end-of-day report (Phase 2) re-runnable for a past
  date, and lets a replayed day-of reminder see its date has passed.
- **Open question: Toll-free number or 10DLC for texts.** Undecided. 10DLC: a local-looking
  number, brand and campaign registration, a monthly campaign fee. Toll-free: an 8XX number,
  one verification, no campaign fee. *Held open by the owner pending research:* which number
  types AWS can use to text both US and Canadian mobiles, and what each registration needs from
  an individual without a registered business.
- **To-do before the initial launch: Turn on dev's web application firewall (WAF) in block mode and re-test.** Dev
  is built and tested without it; enabling it, running the Playwright flows and the main coach
  and client journeys, and fixing any misfiring rule is one of the last pre-launch checks.
- **To-do at launch + 2 weeks: Switch the production WAF from count to block** — review the
  counted metrics and sampled requests, adjust any rule that caught real traffic, then block.
  Rate limits are unenforced until then.
- **Pending decision: Which actions besides a schedule save need a recent
  sign-in** — day or week cancellation, approve/decline, changing contact or payment details.
- **Open question: WAF log retention** — 30 days as an interim value; the
  logs hold IP addresses and request paths, so the final window goes on the legal review's
  agenda.

## 11. Dev environment and testing

- **To-do: Write the data-loading stack's cross-account permissions** — dev's table import reading
  the masked bucket, and dev's CloudTrail writing to the log bucket in production.
- **To-do: Build the masked-build workflow** — the Step Functions workflow, the transform Lambda
  (with its item count and duplicate-key check), the export bucket and the masked bucket (each
  deletes its contents after 24 hours). The transform also replaces each `registrationNumber`
  with a fake that passes the registration-number shape check, on `SKATER#` and every `STUDENT#` copy. A masked build
  must also set the test mail bucket's `bladebook:table-source` tag to something other than `seed`, since the
  end-to-end flows start only on `seed` (`infra/lib/app-stack.ts` sets it from `seedImport` today).
- **Open question: Does an import produce stream records?** Check on the first masked build.
- **Open question: Does dev's account stack stay up between builds?**
- **Open question: Is dev's access log detailed enough to answer "did anyone read it"?**
- **Open question: How long may dev hold loaded production data?** Should a dev stack with
  loaded data page, or remind the owner, after some number of days?
- **To-do: Run the end-to-end flows on dev for the first time.** Dev's test email receiver and flows 1–6 are built
  (`e2e/README.md`, `infra/lib/test-mail.ts`). Before the deploy, check dev's account has no other active receipt rule
  set. The first run settles whether the sandbox delivers to `e2e.dev.bladebook.org` without the subdomain being
  verified on its own; if it doesn't, the stack verifies the subdomain. Then check Cognito's own sender, about 50
  emails a day, holds for the runs a day needs (a run uses four).
- **To-do: Build production's test email receiver and the post-deploy check.** The same receiver on a production test
  subdomain, chosen with production's sending domain (Batch 29), the production seed script, and flow 6 at the end of
  every approved production deploy. Batch 40 part 3 (`AI/implementation-plan.md`; `docs/specs/mvp/end-to-end-flows.md`,
  section 7).
- **Phase 2: A scheduled post-deploy check** — whether to run the post-deploy check on a schedule as well, and where: a GitHub
  Actions schedule with the test passwords as GitHub secrets, or CloudWatch Synthetics.
- **To-do: Mark the post-deploy check's test accounts and keep them out of anything summed across
  coaches.** Still to do: list everything that counts across coaches, and filter each. Planned in
  Batch 40 part 3.
- **To-do: Check that teardown left nothing behind** — a script or a check at the end of the
  destroy — and an infrastructure test that production's table and buckets stay retained and
  deletion-protected.
- **Pending decision: Should the ArchUnit test rule reach beyond `core/`?** Recommendation:
  move the cancellation consumer's orchestration into `core/` instead.
- **Pending decision: Keep pinned GitHub Actions current with Dependabot, or check by hand on a
  schedule?**
- **Pending decision: How long to keep CI run logs, and whether to copy them anywhere.**
- **To-do: Find out what's still running on Node.js 20, which GitHub Actions has deprecated.**
  The warning shows on the mutation-testing workflow's runs in GitHub Actions. The likely cause
  is the `@v4` actions, which run on Node 20: `actions/checkout`, `actions/setup-java`,
  `actions/setup-node`, `actions/upload-artifact` and `actions/download-artifact` in `ci.yml`;
  `actions/checkout`, `actions/setup-java` and `actions/upload-artifact` in `mutation.yml`; and
  `actions/checkout` and `actions/setup-node` in `deploy.yml`. Bump each to a release that runs on
  Node 24, pinned to a full commit hash (§1 lock-down).
- **To-do: Move off `actions/setup-java@v4`, which is deprecated.** Used in `ci.yml` and in
  `mutation.yml`. Likely the same fix as the Node 20 item above.

## 12. Feature descriptions — gaps to fill

- **Pending decision: Whether keeping a freed date, or cancelling one freed date, sends the
  staying family a confirmation.**
  (`FeatureDecriptions/Email templates Needed:`, "Mentioned but not decided")
- **To-do: Fill in the empty Non-Functional Requirements sections** (durability,
  scalability, performance) and reconcile the rest with the reliability decisions (ADR-MASTER §19) — e.g. 95% uptime and CPU
  autoscaling alarms don't map onto Lambda. (`FeatureDecriptions/Non Functional Requirements.md`)
- **Open question: "Storing daily schedules in long-term storage"** — is the S3 end-of-day
  report enough, or is something else meant? The report is Phase 2, so MVP stores no daily
  schedule. (`FeatureDecriptions/Non UI Functional Requirements`)

## 13. Documentation housekeeping

Nothing open.
