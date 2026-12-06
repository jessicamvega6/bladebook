# ADR-015: Late Cancellation and No-Show Both Carry a Charge

## Status

**Accepted** — 2026-08-30. **The charge itself is Phase 2**; the fields it depends on are
designed now so that nothing has to be retrofitted. Supersedes ADR-009 decision 3's
"a notice, not a charge" for the Phase-2 timeframe, and closes the `NO_SHOW` payment
question left open in `architecture.md` §11 and in ADR-014 decision 6.

**Amended — 2026-09-29.** Decision **1a** adds the `cancelledBy` check: only a client's own
late cancellation is chargeable. Decision **6** is scoped to Phase 2. Also supersedes ADR-009
decision 11 in part — see 1a. (Product rules: `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee".)

**Amended — 2026-09-30.** Two changes, both by the owner:

- **The two fields are renamed** to say what they are for. `lateFeeMinor` becomes
  **`missedLessonFeeMinor`** — one fee for a lesson missed by a no-show or by a cancellation
  inside the notice period — and `lateCancellationHours` becomes **`requiredNoticeHours`**.
  The old names suggested a late cancellation only and hid the no-show half of decision 1.
  The rule is unchanged. The new names are used throughout this ADR.
- **A recorded no-show waits for the coach, at least in MVP** — see decision 4.

**Amended by [ADR-020](ADR-020-repricing-booked-lessons.md)** — 2026-09-30. Decision **3**'s
stamped fee follows a change to the block's fee on upcoming lessons, by the same rules as the
price: increases only beyond the notice period, decreases at once.

**Amended by [ADR-026](ADR-026-shared-lessons-by-invitation.md)** — 2026-10-13. *Decided by the
owner.* In a shared lesson the charge is the leaver's share of the fee (product rule — see
`FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee"); it is recorded on the leaver's own line, as below.

**Amended — 2026-10-13.** *Decided by the owner.* [ADR-031](ADR-031-lessons-and-seats.md)
replaces the booking with a **lesson time** (the coach's) and a **seat** for each skater in it.
Decision **3**'s stamps (`missedLessonFeeMinor`, `requiredNoticeHours`) now live on the lesson
time, which is created from the schedule (ADR-031 decision 1). Decision **4**'s charge for a late
cancellation lives on **the seat's `CANCELLED#` line**: a cancelled seat is moved to that line
in one transaction with its delete (decision 2). A no-show keeps its **seat**. In a shared
lesson, a skater who leaves late has **their share of the fee** recorded on their own line (half,
for two); the skater who stays keeps their share and isn't asked anything (decision 8). Every
behaviour rule here still holds. *Revised 2026-10-13 (ADR-031 revision): the staying skater's
seat isn't touched, and the lesson time's `shareCount` doesn't change, so their worked-out share
stays the same. ~~A no-show's share is fixed on its seat as `amountMinor` when it is recorded.~~*
*Revised 2026-10-13: no amount is copied onto a seat; it's worked out from the lesson time (ADR-031 d7).*

---

## Context

Two questions had been open separately:

- **Is a `NO_SHOW` owed?** Unresolved since the payment model was written. ADR-014
  decision 6 made it pressing by giving the coach a button that records one.
- **Does a late cancellation cost anything?** ADR-009 decision 3 deliberately made it a
  notice — client-facing wording only, with `noticeHours` recorded so the coach could act
  on it by hand and so a Phase-2 fee would have something to read.

The owner decided they are one question — a no-show is a cancellation with zero notice —
because answering them apart opens a loophole (product rationale moved to
`FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee", on 2026-11-08).

**Amended — 2026-12-06.** *Decided by the owner.* **Late cancellations can be charged from Batch 36, not Phase 2,
at the coach's discretion** (the wording stays "may incur"; a family can still cancel late, and it may be charged):
a family's cancellation inside the coach's notice period is **unpaid at the skater's seat price** (their share in a shared lesson) until the coach marks it paid or waives it. It appears on the coach's Payments page with Mark paid and Waive, and on the family's Payments page (Batch 34). A cancellation made in time is never charged and never appears on Payments. Lessons has two tabs sharing its date range (owner, 2026-12-06): **Attendance** lists only lessons that took place; **Cancelled** lists every cancellation in the range, whatever cancelled it (the family, the coach's one lesson, day or rest of week, time off, a schedule change), late ones included and marked *Cancelled late*, in date order like the attendance list, 50 to a page with Previous and Next.
The charge sits on the cancellation's `CANCELLED#` line, which therefore carries a payment status like a seat's and
keeps no expiry while unpaid. `missedLessonFeeMinor` is not used for it. Details and what's still open:
`FeatureDecriptions/Family Pay Buttons.md`, "Late cancellations".

---

## Decision

### 1. Both a late cancellation and a no-show incur a charge

*Decided by the owner, 2026-08-30.* Both are charged, under one rule (product rule — see
`FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee"). In the model a no-show is the limiting case of a late cancellation — `noticeHours = 0`
— rather than a separate concept with its own policy, so one fee field and one threshold serve
both.

### 1a. Only the client's own late cancellation is charged — from any screen

*Decided by the owner, 2026-09-29.* Only a client's own late cancellation, from any screen, is
charged; coach and schedule-change cancellations never are (product rule and the per-screen table
— see `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee", "Who is charged"). Decision 1 said what is charged and not whose. ADR-009
has three actors and several ways to cancel, and a rule that reads `noticeHours` alone would
charge all of them, because every `CANCELLED#` line records `noticeHours` whoever wrote it.

**The rule is three checks, and a line is chargeable only when all three hold:**

| Check | Question it answers |
|---|---|
| `cancelledBy = CLIENT` | Did the client make this cancellation? |
| `noticeHours < requiredNoticeHours` | Was it late? |
| `missedLessonFeeMinor > 0` | Does this lesson's block charge a fee at all? |

**Coach and schedule-change lines** also record a small `noticeHours` when the coach acts close to a lesson, which is why
`cancelledBy` is a check in its own right and not implied by the other two.

**Which screen the client used does not matter.** An earlier draft of this decision, the
same day, exempted recurrence management entirely by also checking the batch `batchSource`. It
was dropped because the exemption did almost nothing except open a gap. Recurrence
management cancels future occurrences, and nearly all of them are far beyond any threshold,
so the time check already leaves them free. The only occurrence the `batchSource` check changed
the outcome for was one *inside* the threshold — so its only effect was to let a client drop
tomorrow's lesson free by ending the arrangement instead of using the per-lesson cancel,
which is the loophole decision 1 exists to close. So the rule reads `cancelledBy` and the
times only, never `batchSource`.

*Recurrence management's fee notice before the client accepts moved to
`FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee" on 2026-11-08 — product content.*

**Where the decision is made.** At cancellation, per line. Only a chargeable line gains
decision 4's payment fields and GSI3 membership. Every other line has none, which is
ADR-009 decision 11 holding unchanged for it.

### 2. The amount is set per block, in the schedule builder

*Decided by the owner, 2026-08-30.* The fee is set per block, beside the price (product rule —
see `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee", "Where the coach sets it"). A block becomes
`{ seq, blockName?, startTime, endTime, lessonMinutes, priceMinor, missedLessonFeeMinor }` (ADR-008).

**`missedLessonFeeMinor = 0` means no charge.** The amount is its own off switch, per block, so
no separate profile flag is stored.

### 3. The fee and the threshold are both stamped on the booking at creation

~~The booking gains `missedLessonFeeMinor` and `requiredNoticeHours`, stamped at creation~~ exactly
as ADR-003 stamps `priceMinor` and `currency`, and for the identical reason: a coach who
changes their policy must not silently rewrite what was agreed on bookings already made.

**Both halves must be stamped, not just the amount.** `noticeHours` is already recorded on
every cancellation line (ADR-009 decision 3), but a stored notice figure is only meaningful
against the threshold it was judged by. Stamping the amount while leaving the threshold on
a mutable coach profile would leave half the rule able to shift under a historical record —
the record would say three hours' notice, and nothing would establish whether three hours
was late at the time.

With both stamped, `noticeHours < requiredNoticeHours` is decidable from the record alone,
permanently, without reference to current settings.

*Replaced by ADR-031 decision 1 (2026-10-13): both are stamped on the **lesson time**
(`LESSON#`), which exists before anyone books it, so they are stamped by existing. The reason for
stamping both halves is unchanged.*

The threshold is configured on the coach profile and the amount per block (product rule — see
`FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee"). They are stamped together onto the booking
regardless of where they were configured. *Revised 2026-10-13: on the lesson time since ADR-031.*

### 4. The charge reaches the client through two structurally different paths

This follows from the existing model rather than changing it, and the two halves are not
symmetric:

- **A no-show keeps its ~~booking~~ seat.** The item survives with ~~`bookingStatus`~~
  `seatStatus = NO_SHOW` and already
  carries `paymentStatus`, `paidAt`, `markedPaidBy`, and already appears in GSI3 while
  unpaid. Nothing new is required to bill it. *Replaced by ADR-031 decisions 2 and 15
  (2026-10-13): it is the skater's **seat** that is kept, with its own payment fields and GSI3
  entry.*

  **In MVP, a recorded no-show stays `UNPAID` until the coach marks it paid or waived** (owner,
  2026-09-30). No automatic settle runs for a zero fee, so it stays in GSI3 and is picked up by
  [ADR-018](ADR-018-unpaid-lesson-reminder-to-coach.md)'s weekly reminder.

  **The amount shown for a no-show is its share of `priceMinor`** (product rule, owner
  2026-09-30 — see `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee", "No-shows on the coach's payment page"). *Note — 2026-10-13: under ADR-031 the amount a seat owes
  is its ~~`shareMinor`~~ share (decision 7), which for a private lesson is the full price.*
  *Revised 2026-10-13 (ADR-031 revision): ~~the share is fixed on the seat as `amountMinor` when
  the no-show is recorded. The dashboard shows `amountMinor`.~~* *Revised 2026-10-13: no amount is copied onto a seat; it's worked out from the lesson time (ADR-031 d7).* *Recording a no-show
  writes no amount; the dashboard shows the share worked out from the lesson time.*
- **A late cancellation deletes its ~~booking~~** (ADR-009 decision 5, which requires a
  released time to stop existing). The charge therefore has to live on the `CANCELLED#`
  record, which today has `priceMinor` but **no payment fields and no GSI3 membership**.
  *Replaced by ADR-031 decision 2 (2026-10-13): a late cancellation moves the skater's **seat**
  to its `CANCELLED#` line, carrying `cancelledBy`, `cancelledAt`, `noticeHours` and, in Phase 2,
  the fee and its payment. In a shared lesson the line records the leaver's share of the fee
  (decision 8).*

So the `CANCELLED#` record gains `paymentStatus`, `paidAt`, `markedPaidBy` and is written
into GSI3 while unpaid. *Amended 2026-10-09: and `paidVia`, how the client paid
(ADR-003 decision 4).* Without the GSI3 half, the coach's outstanding-lessons view
(`architecture.md` §10 feature 13) silently omits late-cancellation fees, and the coach is
owed money by a screen that never mentions it.

**This asymmetry is the real cost of the decision.** The no-show half is close to free; the
late-cancellation half gives a second entity a payment lifecycle.

### 5. A recorded `NO_SHOW` emits an event

ADR-014 decision 3 had `NO_SHOW` write state and emit nothing, explicitly pending this
decision. That is now resolved: it must emit, because the payment reminder is driven by an
event (§6.3) and a charge nobody is told about is not a charge.

The `CHECKED_IN` path continues to emit `CheckInRecorded`. The no-show path emits its own
event rather than reusing that one — the reminder wording differs (a missed lesson is not
an attended one), and overloading a single event would push the distinction into the
consumer.

### 6. The fee is disclosed at booking, not at cancellation

*Moved to `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee" ("What the family is told") on 2026-11-08 — product content, not an architecture
decision.* Technically: because the fee is stamped on the lesson time, the booking page can read
it, and the cancel confirmation can compute `noticeHours` live against the stamped
`requiredNoticeHours`.

---

## Consequences

- **The payment model gains a second billable entity.** Until now only a booking could be
  owed. `CANCELLED#` records become billable too, which touches the outstanding view, GSI3
  and the mark-as-paid path. This is the largest single consequence and it is Phase 2 work.
- **ADR-009 decision 3 is superseded in the Phase-2 timeframe.** Its reasoning stands as
  the record of why the fee started as a notice, and its `noticeHours` requirement is what
  makes this decision implementable at all.
- **ADR-014 decision 3 changes** — see decision 5 above.
- **A no-show is now worth recording accurately**, which raises the stakes on ADR-014's
  open question about correcting or undoing a mis-tap. A wrong tap on a phone held rinkside
  now bills a family.
- **ADR-014 decision 7's `PENDING` bucket becomes financially load-bearing.** An outcome
  stuck on an unsynced phone is now an uncollected charge, not merely an unrecorded fact.
- **Nothing is retrofitted.** The system is pre-implementation, so `missedLessonFeeMinor` and
  `requiredNoticeHours` are designed in now and simply carry zero until Phase 2 turns
  the charge on.

---

## Open

- ~~Whether a no-show and a late cancellation should ever carry different amounts.~~
  **Settled 2026-08-30: one fee for both**, as decision 2 already had it. One `missedLessonFeeMinor`
  per block covers either case. Splitting it later stays additive if a coach ever asks.
- **What the fee is charged *against* when it differs from the lesson price** — a product
  question, moved to `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee" on 2026-11-08.
- ~~Whether a coach can waive a charge.~~ **Settled 2026-08-30: yes.** `paymentStatus`
  gains `WAIVED`; see the ADR-003 amendment. It needs no ledger — waiving decides money was
  never owed, which is a state change on one booking, unlike a refund. Available from MVP (the
  dashboard action is in `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee").
- **The threshold's unit and bounds** — which values `requiredNoticeHours` may take is a product
  question, moved to `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee" on 2026-11-08. Validation follows whatever is decided.

---

## Revisit if

- Phase-2 payments (Stripe) land. Waiving an *uncollected* charge is a state change and
  works today; once money actually moves, forgiving a charge already paid is a **refund**,
  which ADR-003's no-ledger model cannot express. The waive action will need to distinguish
  the two, and only the second is blocked.
- Waived charges outnumber collected ones (product trigger — see `FeatureDecriptions/cancelation.md`, "Late-cancellation and missed-lesson fee").
- Any change is proposed to one of the two charges and not the other. That is the loophole
  in decision 1 reopening, and it should be refused on those grounds.
