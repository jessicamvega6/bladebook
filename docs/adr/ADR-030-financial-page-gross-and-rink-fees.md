# ADR-030: The Financial Page — Gross Is Money Received, BladeBook Calculates Rink Fees

## Status

**Accepted in part** — 2026-10-12. *Decided by the owner.* Decisions 1–7 are settled. **How rink
fees are calculated is not:** every question about it is in `docs/Q_Rink-Fees.md` (Part A for
Kim, Part B for the owner), and this ADR is amended when they're answered.

**Amended — 2026-11-12.** *Decided by the owner.* **Rink fees are Phase 2.** The calculation needs
answers from outside BladeBook (`docs/Q_Rink-Fees.md`) that aren't available yet. In MVP the page
shows year-to-date gross only (decisions 1, 2, 4 and 5 for gross), the summary download holds
monthly gross and paid-lesson counts with no rink fees or net (decision 7), and the page says rink
fee calculation is coming. Decisions 3, 6 and 8 apply from Phase 2. The page's note above the
figures keeps the screen's line, *"Gross is money you've received,"* with the banner saying the
figures come from lessons marked paid (implementation plan R10d).

**Amended — 2026-11-13.** *Decided by the owner.* **A lesson from a closed year that is marked
paid later counts in the year, and month, it was marked paid, flagged as for an earlier year.**
Until then it counted in no year. The closed year itself is unchanged by a late payment (decision
4). Every other paid lesson still counts by its lesson date (decision 2). The page labels the
amount (*"Includes $30 for 2025 lessons"*), and the summary download gives it a column of its own
(*~~"Of which for lessons in earlier years"~~ "Paid in 2026 for 2025 lessons"*, renamed
2026-11-25), so a tax preparer can see it. The page reads this
year's lessons and last year's; a lesson from further back marked paid now isn't counted
(implementation plan, Batch 12).

**Amended — 2026-11-16.** *Ruled by the owner 2026-11-13 (G-36, option c); built in Batch 26.*
**A closed year's figures are saved once, and read from then on.** When a year closes, its
month-by-month figures (paid lessons, gross, the part for earlier years' lessons, and the part
taken off for undone payments, each per currency) are saved on the coach's partition
(`CLOSEDYEAR#<year>`), written only if not already there. The January job saves them for every
coach; the first read of the closed year, or the first undo of one of its payments, saves them if
the job hasn't. The page and the summary download read the saved figures, so neither undoing a
payment nor old records being deleted (ADR-017; about 16 months after payment) changes a closed
year. **A payment undone after the year it counted in has closed counts in the year and month it's
undone**, as a late payment does: its amount comes off that month's gross, flagged as for an
earlier year (*"Less $50 for 2025 lessons marked unpaid"*), ~~and the download's earlier-years
column is net of it~~ *(ruled 2026-11-16: the download gives it a fifth column of its own,
decision 7)*. The undo writes a correction (`PAYCORRECTION#`) in the same transaction as
the seat. ~~An undo doesn't lower the count of paid lessons~~ *Ruled by the owner 2026-11-16: an
undo lowers that month's count of paid lessons too, but a month's count never goes below zero*
(decision 4; implementation plan, Batch 26).

**Amended — 2026-11-16.** *Ruled by the owner 2026-11-15 (G-39), with waive allowed 2026-11-16;
built in Batch 27.* **A lesson dated before January 1 of last year, in the coach's time zone, is
view only on Payments:** it can't be marked paid, have how they paid changed or be undone, so a
payment can only ever be recorded for a lesson in a year this page reads, and no payment counts in
no year. The server refuses each change (*"Lessons from before January 1, 2025 can be viewed but
not changed."*) and marks each row view only; the page shows *View only* in place of *Undo* and
hides *Change* on how they paid. **An unpaid one can still be waived** (it asks first, as always):
a waive never touches these figures, and it settles the lesson so the weekly unpaid reminder
(ADR-018) stops listing it and its record can expire (ADR-017).

**Amended — 2026-11-25.** *Ruled by the owner.* **The download's two earlier-years columns name
the years.** In the 2026 download: *"Paid in 2026 for 2025 lessons"* (was *"Of which for lessons
in earlier years"*) and *"Taken off in 2026 for 2025 lessons marked unpaid"* (was *"Taken off for
earlier years' lessons marked unpaid"*). One year is always right, because only last year's lessons
can be paid late or undone (the 2026-11-16 amendment above). What the columns hold is unchanged
(decision 7).

**Defines** MVP feature 16 (`architecture.md` §10), which so far had no ADR.

**Relies on** [ADR-003](ADR-003-lesson-pricing-and-payment.md) (price stamped on the booking,
paid and waived), [ADR-015](ADR-015-late-cancellation-and-no-show-charges.md) decision 4 (a
no-show is collected by marking it paid) and [ADR-017](ADR-017-data-retention-ttl-and-archive.md)
(retention).

**Note — 2026-10-13.** [ADR-031](ADR-031-lessons-and-seats.md) replaces the booking with a
**lesson time** (the coach's, `LESSON#`) and a **seat** for each skater (`SEAT#`). For this page:
a paid lesson counts at its ~~**seat's `shareMinor`**~~ ~~**seat's `amountMinor`**~~ **share** — the full price for a private lesson, the
skater's share for a shared one — and the year's figures are a range query on the coach's
`SEAT#<date>` items. Payment is per seat, so a shared lesson where one family has paid and the
other hasn't counts only the paid share. The ice type is stamped on the lesson time
(`iceType`). Decisions 1–7 are unchanged. *Revised 2026-10-13 (ADR-031 revision): a seat no longer stores `shareMinor`. Its share
is worked out from the lesson time ~~until it is fixed as `amountMinor` — at check-in, at a
no-show, or when marked paid or waived. A paid seat always has `amountMinor`, so gross uses it~~.*
*Revised 2026-10-13: no amount is copied onto a seat; it's worked out from the lesson time (ADR-031 d7).* *Gross works each paid seat's share out from its lesson time.*

---

**Amended — 2026-12-14.** *Decided by the owner.* [ADR-035](ADR-035-late-payment-fee-and-booking-block.md): gross includes paid late-payment fees, as part of each paid line; the page's breakdown gains a "Late Payment fee" column, and the summary download a sixth column, *Late Payment fee*: each month's paid late-payment fees, already included in *Gross received* (Late-Payment Fee.md d8, d30, d31, d43).

## Context

From talking with Kim on 2026-10-07 (`Talking with Kim:.md.md`): a coach needs one place to see
their year's figures for taxes (the product need, and Kim's background on rinks, are in
`FeatureDecriptions/Coach Financial Page.md`). Rinks charge in different ways, and the rate can
depend on the sport and on the ice the lesson is on, so a fee calculation may need facts about
each lesson that a price alone doesn't carry.

Two questions were open in `Open-Pending.md` §3: what counts as gross, and whether BladeBook
calculates rink fees or the coach types in what they paid. The owner settled both on 2026-10-12.

---

## Decision

### 1. The page shows year-to-date gross and rink fees *(rink fees: Phase 2, 2026-11-12)*

*Moved to `FeatureDecriptions/Coach Financial Page.md` ("The page shows") on 2026-11-08 — product content, not an architecture decision.*
The input that drives the design: figures are computed per **calendar year**, in the coach's
currency (ADR-016).

### 2. Gross is money received

*Decided by the owner, 2026-10-12.* Gross is money received: paid lessons and collected
missed-lesson fees, bucketed by lesson date (product rule — see
`FeatureDecriptions/Coach Financial Page.md`, "What counts as gross"). Technically:

- it sums items with `paymentStatus = PAID`, at the ~~booking's stamped `priceMinor`~~
  *seat's ~~`shareMinor`~~ ~~`amountMinor`~~ share, worked out from its lesson time (ADR-031 decisions 2 and 7, 2026-10-13; revised the
  same day by the ADR-031 revision)*;
- a collected no-show is a `PAID` seat like any other, at its share worked out from the lesson
  time *(Revised 2026-10-13 (ADR-031))* (ADR-015 decision 4); Phase 2's collected late-cancellation
  fees are `PAID` `CANCELLED#` lines;
- `WAIVED` and `UNPAID` items are excluded, so undoing a paid mark removes the item from gross
  with no extra bookkeeping;
- the figure is computed from current state, keyed by the **lesson date**, not `paidAt`;
  *except (2026-11-13) a lesson from a closed year marked paid later, which is keyed by `paidAt`
  in the coach's time zone and flagged as for an earlier year (decision 4).*

### 3. BladeBook calculates rink fees

*Decided by the owner, 2026-10-12.* The coach doesn't type in what they paid; BladeBook works it
out from the rink's terms and the coach's lessons. **How is open** (decision 8).

### 4. A finished year is closed

*Decided by the owner, 2026-10-12, for now.* Once a calendar year ends, its figures are fixed.
A lesson from that year marked paid afterwards doesn't change them~~, and under decision 2 it
doesn't count in the new year either~~. *Amended 2026-11-13 by the owner: it counts in the year
and month it was marked paid, flagged as for an earlier year.* A year closes at midnight starting
January 1 in the coach's time zone~~; nothing is stored when it closes, since the figures are
worked out from the seats each time~~. *Ruled 2026-11-13 by the owner: each year's figures will be
saved when it closes, so neither undoing a payment nor old records being deleted changes them
(implementation plan Batch 26; this decision is amended when it's built).*

*Amended 2026-11-16 (Batch 26):* **a closed year's figures are saved once and read from then
on.** The item is `CLOSEDYEAR#<year>` on the coach's partition: the year's twelve months, each with
`hasLessons`, `paidLessons`, `gross`, `earlierLessons`, `earlierGross`, `undoneLessons` and
`undoneGross` (amounts per currency, in minor units), with `savedAt` and `savedBy` (`JOB`, `READ`
or `UNDO`). It is written with a condition that it doesn't exist, so it is saved once and never
changed. `sched-year-close` saves it for every coach on January 1–7, once each coach's year has
closed; whichever comes first of that job, a read of the closed year (the download of last
year) and an undo of one of its payments saves it. "Still unpaid" is this year's figure only, so
it isn't saved. **A correction to a closed year counts in the year it's made:** a payment undone
after the year it counted in has closed writes a `PAYCORRECTION#<undoneAt>#<seatKey>` item
(`lessonDate`, `amountMinor`, `currency`, `forYear`, …) in the same transaction as the seat; it
takes its amount off that month's gross, flagged as for an earlier year, and ~~doesn't lower the
count of paid lessons~~ *(ruled by the owner 2026-11-16)* lowers that month's count of paid lessons
by one, never below zero; the year's count is the sum of its months', on a saved year as on a live
one. Marking the lesson paid again later counts as a late payment, so the two
cancel out. A payment counts in its lesson's year, or the next year when paid during it; one paid
later still counted in no year (G-39), and undoing it changes nothing. *Closed by Batch 27
(2026-11-16): such a lesson is view only, so it can't be marked paid or undone.* *Ruled by the owner
2026-11-16:* the Payments page asks before *Undo* on a payment that counted in a closed year
(*"Undo a payment from 2025?"*); the server marks those rows, working the year out in the coach's
time zone, so the page never does.

### 5. The page says what the figures are based on

*Moved to `FeatureDecriptions/Coach Financial Page.md` ("The note above the figures") on 2026-11-08 — product content, not an architecture decision.*

### 6. Rink terms are set by the developer; the page shows the calculated fee only

*Decided by the owner, 2026-10-12.* Rink terms are not coach-editable (product rule — see
`FeatureDecriptions/Coach Financial Page.md`, "Rink terms"; Q_Rink-Fees questions 18–19). So they
are developer-maintained configuration added when BladeBook reaches a new rink, and there is no
coach-writable fee, override or amount-paid data to store or validate.

### 7. A summary export in MVP; past years on screen and a detailed export in Phase 2

*Decided by the owner, 2026-10-12.*

What the export holds, and what is MVP or Phase 2, is product content — see
`FeatureDecriptions/Coach Financial Page.md` ("Export").

- **MVP: a summary export** (comma-separated values, CSV) of monthly aggregates. It has **no
  skater names and no personal data**, so it isn't a personally identifiable information (PII)
  read under [ADR-012](ADR-012-pii-access-logging.md). It reads live data only, filtered on
  `expiresAt` ([ADR-017](ADR-017-data-retention-ttl-and-archive.md) decision 1). *Since
  2026-11-16 (Batch 26), a closed year's download comes from its saved figures (decision 4).*
  *Amended 2026-11-16 by the owner:* **five columns**, one row per month and a totals row:
  *Month*, *Paid lessons* (net of undos, never below zero in a month), *Gross received* (net of
  undos), *Paid in 2026 for 2025 lessons* (late payments only, never net of undos, so never
  negative) and *Taken off in 2026 for 2025 lessons marked unpaid* (the undone amounts, as a
  positive figure). *(Headers as in the 2026 download; renamed 2026-11-25 from "Of which for
  lessons in earlier years" and "Taken off for earlier years' lessons marked unpaid".)* Amounts are in the coach's currency.
- **Phase 2: a detailed export** with skater names. It is mostly children's data leaving
  BladeBook in a file, so it is decided with the privacy rules; every such export would be a
  logged PII read (ADR-012).

### 8. Open: the rink-fee calculation

Not decided. The answers in `Q_Rink-Fees.md` decide:

- the model: a percentage, a flat fee or an hourly rate; whether the coach chooses or the rink
  charges whichever is higher; and the rates by ice type and sport (questions 1–2, 7–12, 15–17);
- what the percentage is taken from, and which month a lesson's fee falls into. This may differ
  from gross in decision 2 (questions 3–6);
- whether the rink bills the coach, and what happens when the figures differ (questions 13–14);
- how rate changes apply to past months, and what each booking must store (questions 20–22).

Until then, the Harbor design shows one reading (see `FeatureDecriptions/Coach Financial Page.md`,
"Rink fees until the calculation is decided"). *2026-11-12: rink fees are Phase 2; MVP shows no reading and no estimate.*

---

## Alternatives considered

*Moved to `FeatureDecriptions/Coach Financial Page.md` ("Options the owner rejected") on 2026-11-08 — product alternatives, not technical ones.*

---

## Consequences

- **The page reads the coach's bookings by lesson date.** A year's figures are a query on the
  coach's ~~`BOOKING#<date>`~~ range for that year, keeping those marked paid. No new index is needed.
  *Replaced by ADR-031 decision 2 (2026-10-13): the range is the coach's `SEAT#<date>` items,
  one per skater. Phase 2's collected late-cancellation fees are on `CANCELLED#` lines.*
- ~~**A lesson paid after its year has closed is in no year's gross** (decision 4).~~ *Amended
  2026-11-13: it is in the gross of the year it was marked paid, flagged as for an earlier year.*
  A December lesson marked paid in January is the usual case. Last year's summary export
  (decision 7) shows the closed figures, and this year's shows the flagged amount in its own
  column; revisit this when past years come on screen (Phase 2).
- **A closed year is read from its saved figures** (*amended 2026-11-16, Batch 26*), not the
  seats, so the seats' retention no longer limits last year's download. The saved item and the
  corrections hold no names or personal data. Phase 2's past years on screen can read the saved
  years, as far back as they go.
- **Retention keeps a year's paid lessons.** *Settled 2026-10-12:* every ADR-017 window holding
  lesson or payment records is at least **16 months**, so a calendar year's records stay live
  until the US and most Canadian filing deadlines (`Open-Pending.md` §8). Phase 2's past years
  on screen need longer, or a read from the archive.
- **Bookings will need what the calculation needs.** *Since ADR-031 (2026-10-13), these stamps
  belong on the lesson time, which already carries `iceType`.* The schedule builder already stamps an ice
  type per block (`FeatureDecriptions/Schedule Creater.md`); the rink and the sport may need
  stamping too (Q_Rink-Fees question 20). Stamped, like the price, so a rate or schedule change
  doesn't rewrite past months.
- **The figure is used for a tax deduction,** so a wrong calculation costs the coach. Until the
  model is confirmed with Kim, the page labels it an estimate (see
  `FeatureDecriptions/Coach Financial Page.md`, "Rink fees until the calculation is decided"). *2026-11-12: rink fees
  are Phase 2; MVP shows no reading and no estimate.*

---

## Open

- **Everything in `Q_Rink-Fees.md`**, Parts A and B.
- ~~**Which date puts a paid lesson in a year:** the lesson date, or the date it was marked
  paid.~~ **Settled 2026-10-12 by the owner:** the lesson date (decision 2). This matches the
  Harbor design.

---

## Revisit if

- Kim's answers or the owner's Part B answers land: amend decision 8 and the Consequences.
- Rink selection arrives (Phase 2), bringing rinks with other terms.
