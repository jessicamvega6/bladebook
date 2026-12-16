# ADR-035: The Late-Payment Fee Is Stored on the Seat, and the Booking Block Is Enforced in the Booking Transaction

## Status

**Accepted** — 2026-12-14. *Decided by the owner*, who accepted both designs as Claude suggested them on
2026-12-14 (`FeatureDecriptions/Late-Payment Fee.md` decision 40; `FeatureDecriptions/Prevent Booking.md`
decision 36), with the rulings that followed the same day (Prevent Booking.md decisions 37–41).

*Numbering:* ADR-034 was used by a draft that was never adopted ("Business emails are unique", see ADR-016's
amendment of 2026-11-30), so this record is ADR-035.

**Covers** only the code and data-model parts of two MVP (Minimum Viable Product) features. Their product rules
stay in the feature notes and specs: `FeatureDecriptions/Late-Payment Fee.md`, `FeatureDecriptions/Prevent
Booking.md`, `docs/specs/mvp/late-payment-fee.md` and `docs/specs/mvp/prevent-booking.md`.

**Amends** [ADR-031](ADR-031-lessons-and-seats.md) decision 7 (one stored amount on a seat) and decision 4 (one
more condition in the booking transaction); [ADR-033](ADR-033-invite-only-accepted-skaters.md) decisions 2 and
2a (the condition and the share-check answer); [ADR-022](ADR-022-client-isolation-at-the-database.md) decision
6 (one more attribute on the family's read allowlist); [ADR-021](ADR-021-tenant-isolation-at-the-database.md)
decisions 6 (`consumer-student-link` mirrors one more attribute) and 7, and [ADR-013](ADR-013-testing-requirement.md)
decision 4 (gate tests); [ADR-001](ADR-001-backend-stack.md) (one more function, `sched-late-payment`); [ADR-030](ADR-030-financial-page-gross-and-rink-fees.md)
(the "Late Payment fee" column, on the page and in the download); and
[ADR-009](ADR-009-cancellation.md)'s `cancelledBy` values (`UNPAID_BALANCE`, decision 4a).

## Context

The owner decided two MVP features on 2026-12-14:

- **A late-payment fee.** Each coach can switch on one amount, added once to each owed line (an attended lesson,
  a no-show or a charged late cancellation) still unpaid a coach-chosen number of days after the lesson ended.
  It is added to that line's cost and paid with it, shown split out ("$60.00 ($50.00 + $10.00 late-payment
  fee)"); the coach can waive the fee alone. A setting change never reaches a fee already added. Fees are added
  by a daily run at 2am Central Time (CT) for every coach, or at once when attendance is recorded late.
- **A booking block.** On by default, with its own days (shared with the fee's when both are on). Once anything
  the family owes the coach is past those days, every skater in the family is stopped from making new bookings
  with that coach. It starts at the same 2am run, lifts only when the coach's marking brings the family's
  overdue balance to $0, and a shared-lesson booking that invites a blocked family's skater is refused with a general
  message that tells the inviting family nothing.

Two things in the current design don't fit:

1. **ADR-031 decision 7 says "no amount is ever copied onto a seat"**, because a share can always be worked out
   from the lesson time and a past lesson's share never changes. The fee can't be worked out: it belongs to one
   family's seat, not the lesson time; it is fixed when added, not when the lesson is made; and it can be
   waived alone.
2. **A block checked only on the page isn't a block.** A booking page left open, or a direct call to
   `api-client`, would still book. The refusal has to be made where the booking is written.

## Decision

### 1. The fee is stored on the seat and the chargeable cancellation line

`SEAT#` items, and `CANCELLED#` lines that are owed, gain:

| Attribute | Meaning |
|---|---|
| `latePaymentFeeMinor` | The fee, in minor units, copied from the coach's setting when it is added. Absent means no fee. |
| `latePaymentFeeAddedAt` | When it was added (the run, or the late attendance write). |
| `latePaymentFeeWaivedAt`, `latePaymentFeeWaivedBy` | Set when the coach waives the fee alone. The fee stays recorded. |

**What's owed** for a line = its share, still worked out (`priceMinor ÷ shareCount`, ADR-031 d7), plus
`latePaymentFeeMinor` unless `latePaymentFeeWaivedAt` is set. Every reader that shows an amount (Payments, the
family's Pay page, the weekly unpaid reminder, the financial page) adds it the same way, through one shared
`core/` function.

**ADR-031 decision 7 now reads:** "No share of the price is ever copied onto a seat; the late-payment fee, which
can't be worked out, is stored on the seat when it's added." Nothing else on a seat holds an amount.

**Paying, waiving and *Undo* need nothing new.** One `paymentStatus` covers the line and its fee. Waiving the
line waives both. *Undo* returns the line to `UNPAID` with its fee in place. Waiving the fee alone is its own
`UpdateItem` (condition: `paymentStatus = UNPAID`, fee present and not waived), and has no undo.

**The financial page's "Late Payment fee" column** sums `latePaymentFeeMinor` on lines marked paid in the period
whose fee wasn't waived. Gross includes it as part of each paid line. The summary CSV download gains a sixth
column, *Late Payment fee*: each month's paid late-payment fees, already included in *Gross received*
(Late-Payment Fee.md d43).

### 2. The coach's settings

The coach's `PROFILE` item gains `latePaymentFeeOn`, `latePaymentFeeMinor` (in the coach's `currency`),
`latePaymentFeeDays`, `bookingBlockOn` and `bookingBlockDays`. A switched-off setting stores no amount or days.
`api-coach` refuses a save where both are on and the two days differ, or where an amount or days is 0 or
missing, so the shared field on the page can't be bypassed.

### 3. The 2am run: `sched-late-payment`

A new scheduled Lambda, on an EventBridge Scheduler cron at **02:00 `America/Chicago`** every day.

1. It reads the unpaid index (GSI3) across every coach, as the weekly unpaid reminder already does (ADR-018;
   GSI3 holds only outstanding lines, so it stays small), grouped by coach, and reads each coach's `PROFILE`
   once.
2. **Fee.** For each owed line (`CHECKED_IN` or `NO_SHOW` seat, or owed `CANCELLED#` line) whose lesson end
   plus `latePaymentFeeDays` has passed, with the fee on, it writes the fee with one conditional `UpdateItem`:
   `paymentStatus = UNPAID AND attribute_not_exists(latePaymentFeeMinor)`. That makes it once only even if the
   run repeats, and it can't race the coach marking the line paid. The lesson end comes from the seat's copied
   `startsAtUtc` and `durationMinutes`, or the cancellation line's `lessonDate`, `startTime` and
   `durationMinutes`.
3. **Block.** For each family with a line past `bookingBlockDays`, with the block on, it sets
   `bookingBlockedAt` on the `STUDENT#` item of **every skater in that family with that coach** (decision 4),
   if not already set, removing any `bookingBlockAnswer`, `bookingBlockEmailedAt` and `bookingBlockLiftedBy`
   left from an earlier block, since a new block asks
   again (Prevent Booking.md d33). For every blocked family without `bookingBlockEmailedAt` (a new block, or
   one set since the last run by late attendance), it emails the coach the keep-or-cancel question, to their
   `businessEmail` if set, otherwise their `loginEmail` (Prevent Booking.md d38), and sets
   `bookingBlockEmailedAt`.
4. **Backstop.** It clears `bookingBlockedAt` from any family whose overdue balance with the coach is now $0
   (see decision 5's note on the index), keeping `bookingBlockAnswer`. It shows no "lessons can't be brought
   back" note, since no coach is on screen, and sets no `bookingBlockLiftedBy`, so no *Undo* brings that block
   back (Prevent Booking.md d44).

A failed line is logged and retried by the next run, so the job has **no dead-letter queue**: each step is safe
to run twice, and a missed night is caught by its alarm instead, as for ADR-031's two jobs. The run shows on
the dashboard after one missed night and pages after two (ADR-010).

**Late attendance.** When the coach records attendance on a line already past its days, `api-coach` writes the
fee in the same transaction as the attendance, and sets `bookingBlockedAt` the same way (removing any earlier
answer, `bookingBlockEmailedAt` and `bookingBlockLiftedBy`), without waiting for the run (Late-Payment Fee.md
d35, Prevent Booking.md d27). The Payments banner shows at once; the keep-or-cancel email goes at the next 2am
run (step 3), since `api-coach` sends no such email (Prevent Booking.md d46).

### 4. The block is a marker on the family's student records

The block is per family and per coach, and a booking names a skater, so the marker sits where a booking already
looks: **`bookingBlockedAt` on each `COACH#<coachId>/STUDENT#<studentId>` item** of the blocked family's
skaters. With it, `bookingBlockAnswer` (`KEEP` or `CANCEL`) records the coach's answer to the keep-or-cancel question, so
the Payments banner shows only while a blocked family has no answer; `bookingBlockEmailedAt` records that the
coach has been emailed about this block (decision 3); and `bookingBlockLiftedBy` records the sort key of the
line whose marking lifted it (decision 5, *Undo*). A new block removes all three.

`consumer-student-link` already mirrors each `STUDENT#` item onto the family's own link item
(`CLIENT#<sub>/STUDENT#<coachId>#<studentId>`, ADR-021 d6). It mirrors `bookingBlockedAt` too, so the family's
booking page can show "Booking with Dana is paused until your balance is paid." before they try. **The page
only shows the block; the transaction enforces it.**

### 4a. What *Cancel* writes

After the coach confirms (the page says it can't be undone), `api-coach` cancels every lesson the blocked family
has with the coach that hasn't started yet, one later the same day included (unlike a family's own series
cancel, ADR-009 d4), through one change batch, as every cancellation does (ADR-009): a `CHANGEBATCH#` header
and one `CANCELLED#` line per seat, with **`cancelledBy = UNPAID_BALANCE`** and **`batchSource =
UNPAID_BALANCE`**, so these batches stay apart from a coach's own one-lesson cancels (`LESSON`). Such lines are **never chargeable**,
whatever their notice (Prevent Booking.md d40). *Cancel* writes nothing to the family's `RECURRENCE#` headers, since only the family's side touches them (ADR-022 d5). Every date of a series is booked when it's made, so cancelling every future seat ends it, and the series drops off the family's My bookings as one with no lessons left. The family is sent the one "Lessons cancelled
for an unpaid balance" email (Prevent Booking.md d29); the coach is sent nothing. **In a shared lesson**, the
blocked family's seat goes as an ordinary leave (ADR-031 d8): the other family keeps their place (Prevent
Booking.md d45).

### 5. The booking transaction checks it

Every booking transaction (ADR-031 d4) gains a **`ConditionCheckItem` on the booking skater's own
`STUDENT#` item: `attribute_not_exists(bookingBlockedAt)`**. The check ADR-033 already makes on an invited
skater's or sibling's `STUDENT#` item (`studentStatus = ACTIVE`) gains the same condition.

- **A page left open, or a direct call, can't book**: the condition and the writes succeed or fail together, so
  a block that starts mid-booking still applies.
- **Attribution.** The transaction's cancellation reasons say which condition failed. A failure on the booking
  skater's own item returns the blocked message. A failure on an invited skater's item returns Prevent Booking.md decision 34's
  general message, "Problem with booking for Mia R. Please have them reach out to Coach Dana.", and as ADR-033
  d2 already does, nothing about the item.
- **Repeating bookings** stay one transaction per date (ADR-006 d4). Once blocked, every remaining date fails
  the same way and the family is shown the blocked message.
- **The share-check** (ADR-033 d2a) reads `bookingBlockedAt` with `studentStatus`, by key only, and answers
  `{ displayName, onCoachRoster, bookable }`. `bookable: false` shows the same general message, so the inviting
  family learns it as soon as the code is entered, and learns nothing more.

**Lifting.** When the coach marks a line paid or waived, `api-coach` works out the family's remaining
**overdue** balance with that coach from GSI3 (filtered on `clientId`, counting only lines whose lesson end plus
`bookingBlockDays` has passed), leaving out the line it has just written, since the index may not show that
write yet. Lines not yet overdue don't count (Prevent Booking.md d37). At $0, it clears `bookingBlockedAt` from the family's
`STUDENT#` items, sets `bookingBlockLiftedBy` to the line's sort key, and **keeps `bookingBlockAnswer`**, so *Undo* can bring the block back with it (Prevent Booking.md
d41). If that answer is `CANCEL`, the Payments response tells the coach the cancelled lessons can't be brought
back and to reach out to the family about rebooking the series. Another line marked moments earlier may also lag; the 2am run's backstop corrects that by the
next morning.

**Undo.** *Undo* returns a paid or waived line to `UNPAID` (ADR-003). Only if that line is the one in
`bookingBlockLiftedBy` does `api-coach` set `bookingBlockedAt` on the family's `STUDENT#` items again, in the same
transaction, so the block is back at once rather than at the next run (Prevent Booking.md d39, d43). Any other
*Undo* leaves the block to the next run, which treats it as a new block and asks again (Prevent Booking.md d33). It leaves `bookingBlockAnswer` as it was, so
the coach isn't asked again; if it is `CANCEL`, the coach is told again the lessons can't be brought back (d41).

### 6. Permissions

- **`sched-late-payment`**: `Scan` on GSI3; `GetItem` on `PROFILE`; `Query` on `STUDENT#` items by coach;
  `UpdateItem` on `SEAT#` and `CANCELLED#` limited by `dynamodb:Attributes` to the fee attributes, and on
  `STUDENT#` limited to `bookingBlockedAt`, `bookingBlockEmailedAt`, and `bookingBlockAnswer` and
  `bookingBlockLiftedBy` (removed on a new block); SES send to coaches.
- **`api-coach`**: its existing writes to seats and `STUDENT#` items, plus the fee and block attributes above.
- **`client-tenant`** (ADR-022 d6): the read allowlist gains `bookingBlockedAt` on `STUDENT#` items (by key
  only, for the share-check) and on the family's own link item. It gains no write.
- **`consumer-student-link`**: mirrors one more attribute.

### 7. Tests

Gate tests on dev (ADR-021 d7, ADR-013 d4): a booking for a blocked family's skater is refused at the database
with the request sent straight to the API; a shared booking inviting a blocked skater is refused and returns
nothing about the item; the share-check answers `bookable: false`; `client-tenant` can't write
`bookingBlockedAt`; the run adds a fee once when run twice; the run's role can't write any other seat attribute.

## Alternatives considered

- **Stamp the fee on each lesson time when it's made**, like the missed-lesson fee (ADR-015 d3). Rejected:
  lesson times are made about 15 months ahead, so they would keep an old fee, against Late-Payment Fee.md d20
  and spec scenario 4.3. And the fee is one family's, not the lesson's.
- **A separate fee item linked to the seat.** Rejected: two items to keep in step on every mark paid, waive,
  *Undo* and cancellation, the separate line the owner turned down (Late-Payment Fee.md d27).
- **Add up the family's unpaid lines at booking time.** Rejected: GSI3 can't be read inside a transaction and
  may lag the latest write, so the run and a booking could race.
- **One `BLOCK#<clientId>` item per family per coach.** Rejected: to check it, the inviting family's booking
  would need the invited skater's family ID, which they must never see. The `STUDENT#` item is already checked
  by key from the skater's ID.
- **Check on the page only.** Rejected: a page left open, or a direct call, would book.

## Consequences

- One more scheduled Lambda and one more alarm; a few more attributes on four item types. Cost is a nightly
  scan of a small index; no new index.
- The family's booking page knows of a block before booking, through the mirror, without reading the coach's
  partition.
- `docs/architecture.md` §5 (Seat, `CANCELLED_LESSON`, Coach profile, Student, Client→student link), the
  booking sequence diagram, the permissions tables and ADR-MASTER need updating to match (`doc-audit`,
  `diagram-sync`).

## Open

None.

## Revisit if

- GSI3 grows large enough that a nightly scan across every coach costs more than a few cents, or runs long.
- A coach outside Central Time reports that 2am CT lands at a bad hour for them.
- Payments move inside BladeBook, so a payment's amount is recorded rather than worked out.
