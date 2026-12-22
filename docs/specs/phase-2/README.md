# Phase 2 specs

Drafted 2026-11-16 from the Phase 2 list in `docs/adr/ADR-MASTER.md` §24 and
`docs/architecture.md` §10. The shape and writing rules are in `docs/specs/README.md`.

*Updated 2026-12-21 (owner):* this file is now **the Phase 2 list**. The items from
`docs/architecture.md` §10's "Phase 2+" list were moved here, each under its group below with its
spec where there is one, and that list was removed. Items with no spec are under
[Platform](#platform), [Not designed](#not-designed) and [Phase 3](#phase-3).

*Updated 2026-12-16:* Batch 34 (the family Payments page, 2026-12-03) and Batch 36 (late
cancellations charged at the seat price and the coach's Cancelled tab, 2026-12-06) brought some of
this work into the Minimum Viable Product (MVP). `missed-lesson-fee` and `cancellation-history` were
cut down to what's still Phase 2; one is listed under "Superseded" below, and one, which no longer
applied, was deleted.

**Readiness** says how much of a spec is decided:
- **Ready**: the behaviour is decided, and the open questions are details.
- **Blocked**: decided, but one named question must be answered before building.
- **Mostly open**: only a few rules are decided. The spec is mainly a list of questions.

## Money

| Spec | Scenarios | Open questions | Readiness |
|---|---|---|---|
| [missed-lesson-fee](missed-lesson-fee.md) | 34 | 12 | Blocked: whether the fee replaces the seat price (MVP since Batch 36) or is added to it, and "may" or "will" with the amount. Late-cancellation charging itself is MVP |
| [notice-period-editing](notice-period-editing.md) | 13 | 5 | Blocked: the bounds on the notice period |
| [personal-prices](personal-prices.md) | 8 | 7 | Mostly open: the shape of a personal price |
| [manual-payment-reminder](manual-payment-reminder.md) | 7 | 8 | Ready, apart from the rate limit's value |
| [financial-page-phase-2](financial-page-phase-2.md) | 10 | 8 | Ready, except rink fees (the calculation is undecided) |
| [currency-change](currency-change.md) | 7 | 8 | Mostly open |

**Items:**
- **The missed-lesson fee** (ADR-015; [missed-lesson-fee](missed-lesson-fee.md)). A separate
  amount, set **per block in the schedule builder** and stamped on the lesson time alongside
  `priceMinor`, so the client sees it at the point of booking; `0` means no fee. **Only the client
  pays, for their own late cancellation or a no-show**, never for a coach or schedule-change
  cancellation. The plumbing is already MVP: since Batch 36 (ADR-015 amended 2026-12-06) a
  family's late cancellation is charged at the skater's seat price, at the coach's discretion, on
  a `CANCELLED#` line with a payment lifecycle and GSI3 membership, and a no-show stays unpaid at
  the seat price. Whether the fee replaces those amounts or is added to them is open.
- **Personal prices** (`priceMinorOverride`, ADR-003 decision 2; [personal-prices](personal-prices.md)),
  and the shape of a discount (Kim's list §5). MVP charges every skater the schedule's price
  (owner, 2026-10-13).
- **Financial page: past years on screen, and a detailed per-lesson export** with skater names (a
  logged PII read, ADR-012; [financial-page-phase-2](financial-page-phase-2.md)). The summary
  export is MVP (ADR-030 d7).
- **Rink fees** on the financial page and in its download, calculated by BladeBook (owner,
  2026-11-12; `Q_Rink-Fees.md`; ADR-030; [financial-page-phase-2](financial-page-phase-2.md)).
- **Changing a coach's currency** after signup ([currency-change](currency-change.md)). The value
  is chosen once at signup and is stamped onto every lesson time, so a later change leaves earlier
  lessons in the original currency — correct, but it means the payment dashboard must render a
  mixed list without totalling it.

## Messages

| Spec | Scenarios | Open questions | Readiness |
|---|---|---|---|
| [family-sms](family-sms.md) | 18 | 13 | Ready, apart from template wording and who sends the opt-in confirmation |
| [approval-email](approval-email.md) | 5 | 6 | Ready |
| [just-booked-email](just-booked-email.md) | 6 | 7 | Blocked: how the notifier recognises a "just booked" seat |
| [cancellation-reasons](cancellation-reasons.md) | 2 | 10 | Mostly open |
| [end-of-day-report](end-of-day-report.md) | 9 | 9 | Ready, apart from the guard against a second email |
| [morning-email-switch](morning-email-switch.md) | 6 | 5 | Ready |
| [coach-cancel-ends-invitation](coach-cancel-ends-invitation.md) | 6 | 8 | Blocked: the `seatOutcome` value, and which function sends the email |
| [delivery-confirmation](delivery-confirmation.md) | 7 | 12 | Mostly open |

**Items:**
- **SMS to clients** ([family-sms](family-sms.md)): day-of and payment reminders, the
  cancellation digest, shared-lesson invitation and price-change texts, with the client's opt-in
  and its confirmation (ADR-007, amended 2026-10-12). MVP's only text is the coach's
  late-cancellation alert.
- **Cancellation reasons** ([cancellation-reasons](cancellation-reasons.md)) — distinct email
  templates for sick, emergency, vacation.
- **The end-of-day report** (`docs/architecture.md` §6.4; MVP feature 14 until 2026-11-11, owner;
  [end-of-day-report](end-of-day-report.md)): the 9 PM email to the coach listing the day's
  checked-in, no-show and not-recorded lessons, archived to S3, with its own function
  (`sched-daily-report`), IAM role and re-run rule. The coach analytics dashboard
  ([Not designed](#not-designed)) depends on its archive.
- **Turning off the coach's morning email** ([morning-email-switch](morning-email-switch.md)) — a
  switch on the email templates page. MVP sends it on every lesson day with no way to turn it off
  (ADR-023, amended 2026-10-13).
- **Real delivery confirmation** ([delivery-confirmation](delivery-confirmation.md)) — SES event
  destinations, bounce/complaint handling.

## Views

| Spec | Scenarios | Open questions | Readiness |
|---|---|---|---|
| [cancellation-history](cancellation-history.md) | 4 | 8 | Blocked: families have no read path to `CANCELLED#` lines. Family's view only; the coach's is MVP (Batch 36) |
| [also-coached-by](also-coached-by.md) | 14 | 7 | Blocked: whether it ships at all (Kim's list §10, question 5) |
| [removing-a-skater](removing-a-skater.md) | 6 | 11 | Mostly open (blocker #17, Open-Pending §8) |
| [rink-number-download](rink-number-download.md) | 6 | 10 | Mostly open |

**Items:**
- **A client's view of their own cancellation history** (ADR-006;
  [cancellation-history](cancellation-history.md)). In MVP a family learns of a cancellation only
  by email. *(Changed 2026-12-16: a family's unpaid lessons are MVP, on the family Payments page,
  Batch 34, `FeatureDecriptions/Family Pay Buttons.md`; the coach's view of cancellations is MVP,
  the Cancelled tab on Lessons, Batch 36, ADR-015 amended 2026-12-06.)*
- **"Also coached by"** ([also-coached-by](also-coached-by.md)) — a coach sees the names of a
  skater's other coaches (ADR-025 d4), with a one-off backfill of `otherCoaches` when it ships.

## Scheduling

| Spec | Scenarios | Open questions | Readiness |
|---|---|---|---|
| [coach-books-for-family](coach-books-for-family.md) | 6 | 10 | Blocked: whether it's held to the 3-month window |
| [recurrence-extension](recurrence-extension.md) | 4 | 10 | Mostly open |
| [saved-schedule-templates](saved-schedule-templates.md) | 3 | 8 | Mostly open |
| [rink-selection](rink-selection.md) | 11 | 7 | Ready, apart from rinks with no ice-type list |
| [shared-lesson-roster-join](shared-lesson-roster-join.md) | 22 | 8 | Blocked: gap G16, a stranger reaching a family through a share code |

**Items:**
- **Rink selection** in the schedule builder, from the rinks BladeBook has ice types for
  ([rink-selection](rink-selection.md)). Phase 1 is fixed to PCC.
- **Applying a saved schedule** ([saved-schedule-templates](saved-schedule-templates.md)) — the
  second half of ADR-008's optional Name field.
- **Named, reusable schedule templates** ("summer camp", "off-season";
  [saved-schedule-templates](saved-schedule-templates.md)) — the temporary-schedule entity ADR-006
  deliberately dissolved, returning in a more useful form.
- **Recurrence extension** ([recurrence-extension](recurrence-extension.md)) — moving a
  recurrence's end date *later*, which re-runs materialization. MVP only moves it earlier (ADR-009
  decision 4).
- **A coach booking on a client's behalf** (ADR-009;
  [coach-books-for-family](coach-books-for-family.md)). Whether it is held to the three-month
  booking window is open (ADR-031 d3).
- **The consent-link roster join for shared lessons**
  ([shared-lesson-roster-join](shared-lesson-roster-join.md)): inviting a skater new to the coach,
  `AWAITING_COACH` seats, the warning and its 9pm timing, the banners, the late-confirmation rule,
  `INVITER_LEFT`, the coach's Accept joining seats, and their emails. Answer review gap G16 first,
  for example with rotatable share codes (ADR-033).

## Platform

No specs yet.

- **Skate Canada and Hockey Canada numbers** at sign-up. Phase 1 takes US Figure Skating, USA
  Hockey or Learn to Skate USA (ADR-029, amended 2026-10-16).
- **Deleting a student's data on request (erasure)** — choosing between the two drafts in
  `docs/deletion/`, reaching the table, the archive, the monthly backups and every coach the
  skater had, plus the erased-ID list a restore re-applies (Open-Pending §8). Moved from
  pre-launch by the owner, 2026-10-20.
- **Closing an account** (owner, 2026-11-30, after these specs were drafted). MVP has no way to
  close a coach or family account. Designed with it: what closing one side does to the other for
  an account that is both (`FeatureDecriptions/Coach Who Is Also a Parent.md`, question 8).
- **Scheduled production canary** — whether to run the cancellation-path check on a schedule
  between releases, and where: a GitHub Actions schedule or CloudWatch Synthetics. MVP runs it
  after each deploy only (ADR-027, amended 2026-10-15).
- **The build deleting the masked file once imported.**
- **Coach-selectable themes** — a coach picks their theme, and **it runs throughout**: their own
  pages *and* the client-facing booking flow for every family they teach. It is the coach's brand,
  not a personal display setting. **Harbor ships as the only theme in MVP** (`design/harbor/`,
  chosen 2026-10-01 in place of Forest). Four alternates are specified and measured in
  `design/themes-phase2/`, but against Forest's 34-token contract; they need mapping onto Harbor's
  token set before this is a stored preference plus a stylesheet swap rather than a redesign. Two
  consequences: `Coach.themeId` resolves from the **`coachId` of the page being rendered**, never
  from the signed-in user; and because a client reaching a booking page is unauthenticated, the
  theme must be resolvable before first paint rather than fetched from a session.
- **Coach profile photos** (ADR-016 d5, deferred 2026-10-05) — upload, a private bucket, a resize
  step and how the family's code screen shows the photo before sign-in. Until then every screen
  takes ADR-016's no-photo path.

## Not designed

- **In-app payments** (Stripe/AWS integration) — explicitly *not* an MVP goal. Introduces
  refunds/credits, which the current no-ledger payment model cannot express.
- Waitlists / package plans.
- Coach analytics dashboard, fed by the archived daily reports (the end-of-day report, under
  Messages).
- Multi-timezone scheduling (additive config — the data model already handles it).

## Phase 3

- **A reminder to renew a skating membership or update the number** (Kim, ADR-029, amended
  2026-10-16). MVP doesn't check whether a number has lapsed.
- **Travel time between rinks in the clash check.** MVP warns only about lessons that overlap in
  time (ADR-025, amended 2026-10-13).

**Total:** 214 scenarios and 197 open questions across 23 specs (252, 210 and 25 before the
2026-12-16 update).

## Superseded

Kept for reference; not to be built from.

| Spec | Why |
|---|---|
| [family-unpaid-history](family-unpaid-history.md) | Superseded: the family Payments page is MVP (Batch 34, `FeatureDecriptions/Family Pay Buttons.md`, 2026-12-03) |

## Where the sources disagree

These came up while the specs were being written. Each spec follows the newest ruling it could
find, and lists the disagreement under its open questions.

1. **What a no-show owes.** `ADR-018:66-67` and `architecture.md:955-958` say the missed-lesson
   fee. Elsewhere it's the skater's share of the price, with the fee "an extra charge"
   (`ADR-018:70`). *Since Batch 36 (2026-12-06) MVP charges both a no-show and a late
   cancellation at the seat price; whether the Phase 2 fee replaces that or adds to it is open
   question 1 in `missed-lesson-fee`.*
2. **Booked lessons after a notice-period change.** `cancelation.md:274` says they keep their
   notice period. `Re-pricing Booked Lessons.md:57` and `Open-Pending.md:433` say it's
   undecided.
3. **A definite fee in confirmations.** `ADR-MASTER.md:1751-1752` lists it as Phase 2 scope.
   `cancelation.md:289-290` says it's decided later.
4. **Day-of reminders.** `architecture.md:2559` says one per lesson. `ADR-MASTER.md:1152` and
   `ADR-002:250` say one per family per coach per day (G-37).
5. **The text opt-in confirmation.** `ADR-007:180` sends it on every change from off to on.
   `ADR-007:242` says once per family for the life of the account.
6. **"Just booked" wording.** `cancelation.md:196` and
   `design/harbor/coach/screens-money-profile.js:381` word the email differently.
7. **SES (Simple Email Service) event destinations.** `Open-Pending.md:671` lists them as an
   MVP task for the alarms. `ADR-MASTER.md:1789` and `architecture.md:2708` put them in Phase 2.
8. ~~**`endedBy` = coach.**~~ *Settled 2026-12-16: not a conflict. Both are Phase 2 cases: the
   coach declining an invited skater (ADR-033 d7) and the coach's cancel (ADR-MASTER §8, "Ending an
   invitation"). The glossary now names both. The value's form and a `seatOutcome` for the cancel stay open in
   `coach-cancel-ends-invitation.md`.*
9. **The family's text box at sign-up.** It must start unticked (carriers reject pre-ticked
   consent), but the Harbor family sign-up demo starts ticked
   (`design/harbor/client/screens-account.js:11`).
10. ~~**Unpaid history for families.**~~ *Settled 2026-12-03: yes, in MVP (Batch 34, the family
    Payments page; `Family Pay Buttons.md`).*
11. ~~**A coach's view of cancellations.**~~ *Settled 2026-12-06: MVP, the Cancelled tab on Lessons
    (Batch 36; ADR-015 amended; G-29 in the root `README.md`).*
12. **Learn to Skate USA numbers.** `Open-Pending.md:287` says digits only. `ADR-MASTER.md:409`
    says letters and digits, 1 to 20 characters.
13. **`consumer-student-link`'s permissions** (`ADR-MASTER.md:146`) don't include the read that
    "Also coached by" needs, though ADR-025 decision 4 says the function already has it.
14. **Share codes.** They "never change" (`ADR-026:91`, `:285`; `ClientProfileView:29-30`), but
    the suggested fix for G16 is rotatable share codes (`ADR-033:203`, `Open-Pending:202`).
15. *Removed 2026-12-16; settled.*
16. **Shared-lesson invitation emails.** One email per invitation listing every date
    (`Schedule lesson split:59`, G-38), against a Phase 2 warning sent for each lesson in the
    same file.
17. **Citation.** `architecture.md:2666` and `ADR-031:191` cite ADR-009 for a coach booking for
    a family, but ADR-009 doesn't mention it. Only `cancelation.md:217` does.
