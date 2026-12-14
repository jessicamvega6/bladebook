# Spec: Late-payment fee (MVP)

**Status:** Draft — 2026-12-14
**Sources:** `FeatureDecriptions/Late-Payment Fee.md` (decisions 1–31, all owner, 2026-12-14; 11 and 12 replaced by 27),
`FeatureDecriptions/Prevent Booking.md` (decisions 22–24), `FeatureDecriptions/Coach Payment Section on Dashboard.md`
(Waive, R7), `FeatureDecriptions/Family Pay Buttons.md` (what's owed; reported as paid),
`FeatureDecriptions/Email templates Needed:` ("Payment reminder"), ADR-003 (decision 4), ADR-030 (decision 2),
ADR-MASTER §3 Events, `docs/architecture.md` §5 (`CANCELLED_LESSON`)
**Depends on:** Minimum Viable Product (MVP) coach sign-up and profile; attendance on the rinkside page; the
coach's Payments page with mark paid and waive; the payment-reminder email; the financial page; Family Pay
Buttons (a late cancellation owes its seat price)
**Out of scope:** stopping a family from booking (`prevent-booking.md`); the missed-lesson fee, which is a
different charge (`../phase-2/missed-lesson-fee.md`); the data model and the job that adds the fee (to be
decided in an ADR (Architecture Decision Record)).

## Summary
A coach can switch on a **late-payment fee**: one amount, added once to each lesson still unpaid a
coach-chosen number of days after it ended. The lesson and its fee are then owed as one amount and paid
together, though the coach can waive the fee alone. Families are warned in advance on the booking page and in the
payment-reminder email. BladeBook still never moves money.

## Assumed in every example
- Coach Dana Park teaches in US dollars (USD), time zone `America/Chicago`.
- Dana's late-payment fee is **on**, at **$10.00**, after **7 days**. Her booking block is **on**, so the two
  share one days field set to 7 (Prevent Booking decisions 22, 23). A scenario that changes this says so.
- Skater Mia R. (the Rossi family) and skater Leo T. (the Tran family) are Dana's accepted skaters.
- "Mia's lesson" is a private 30-minute lesson on **Monday 2026-12-14, 16:00–16:30**, at $50.00. Its end plus
  7 days is **Monday 2026-12-21 16:30**.
- "Paid" means Dana has marked it paid (`paymentStatus = PAID`). A family's own report doesn't count.

## 1. Setting the fee

**1.1 Sign-up makes the coach choose, with nothing pre-selected**
- **Given** a new coach is signing up
- **When** they reach the late-payment fee setting
- **Then** neither on nor off is selected
- **And** they can't finish sign-up until they pick one
*(source: Late-Payment Fee.md d2, d14)*

**1.2 Switching it on asks for an amount and a number of days**
- **Given** a new coach has chosen *on* at sign-up
- **When** they enter $10.00 and 7 days and finish sign-up
- **Then** their late-payment fee is stored as on, $10.00, 7 days
- **And** BladeBook applies no minimum or maximum of its own to either value
*(source: Late-Payment Fee.md d2, d3, d15, d17)*

**1.3 Switching the fee on with the block on: one shared field, at the block's days**
- **Given** Dana's late-payment fee is off and her booking block is on, at 1 day
- **When** she switches the late-payment fee on in her profile
- **Then** her profile shows one days field for both settings, showing 1
- **And** the fee's amount is blank, for her to fill in
- **And** they can't finish until they fill in amount.
*(source: Prevent Booking.md d22, d23, d26; Late-Payment Fee.md d26)*

**1.4 Switching the block off leaves the fee's days, and the block with none**
- **Given** Dana's fee and block share one days field, set to 7
- **When** she switches the booking block off
- **Then** the late-payment fee keeps its own days field, set to 7
- **And** the block shows no days while it is off
*(source: Prevent Booking.md d23, d26)*

**1.5 Switching the block back on takes the fee's days**
- **Given** Dana's late-payment fee is on at 7 days and her booking block is off
- **When** she switches the booking block on
- **Then** her profile shows one days field for both settings, showing 7
*(source: Prevent Booking.md d26)*

**1.6 Switched off, the fee has no amount or days**
- **Given** Dana's late-payment fee is on at $10.00 and 7 days, and her booking block is off
- **When** she switches the late-payment fee off
- **Then** the fee shows no amount and no days while it is off
*(source: Late-Payment Fee.md d26)*

**1.7 Switching the fee back on, with the block off, starts blank**
- **Given** Dana's late-payment fee and booking block are both off
- **When** she switches the late-payment fee on
- **Then** its amount and days are both blank, for her to fill in
- **And** they can't finish until they fill both in
*(source: Late-Payment Fee.md d26)*

## 2. When a fee is added

**2.1 An attended lesson still unpaid after the days has the fee added to it**
- **Given** Mia was checked in to her lesson and it is still unpaid at $50.00
- **When** Monday 2026-12-21 16:30 passes
- **Then** Mia's lesson is owed as $60.00 ($50.00 plus the $10.00 late-payment fee), still unpaid
- **And** no separate line is added
- **And** no email is sent to the Rossi family
*(source: Late-Payment Fee.md d3, d4, d6, d17, d19, d27)*

**2.2 A lesson paid in time gets no fee**
- **Given** Dana marked Mia's lesson paid on Friday 2026-12-18
- **When** Monday 2026-12-21 16:30 passes
- **Then** no fee is added, and the lesson stays paid at $50.00
*(source: Late-Payment Fee.md d1, d3)*

**2.3 A no-show still unpaid after the days has the fee added to it**
- **Given** Dana marked Mia absent for her lesson, and the no-show is still unpaid at $50.00
- **When** Monday 2026-12-21 16:30 passes
- **Then** the no-show is owed as $60.00, still unpaid
*(source: Late-Payment Fee.md d17, d19, d27)*

**2.4 An owed late cancellation counts from the lesson's end, not the cancellation**
- **Given** the Rossi family cancelled Mia's lesson late on Monday 2026-12-14 at 10:00, and the cancellation
  line is still unpaid at $50.00
- **When** Monday 2026-12-21 16:30 passes (the lesson's end, worked out from the line's `lessonDate`,
  `startTime` and `durationMinutes`, plus 7 days)
- **Then** the cancellation line is owed as $60.00, still unpaid
- **And** it was still owed as $50.00 at Monday 2026-12-21 10:00 (7 days after the cancellation)
*(source: Late-Payment Fee.md d17, d19, d23, d27; Family Pay Buttons.md, "What's owed")*

**2.5 A lesson with no attendance recorded gets no fee**
- **Given** Dana has recorded no attendance for Mia's lesson
- **When** Monday 2026-12-21 16:30 passes
- **Then** no fee is added
*(source: Late-Payment Fee.md d17)*

**2.6 The fee is added once and never again**
- **Given** Mia's lesson has been owed as $60.00 since Monday 2026-12-21, still unpaid
- **When** Monday 2026-12-28 16:30 passes
- **Then** it is still owed as $60.00; no second fee is added
*(source: Late-Payment Fee.md d4, d16)*

**2.7 Each late lesson gets its own fee, on its own date**
- **Given** Mia attended lessons on Monday 2026-12-14 and Wednesday 2026-12-16, 16:00–16:30, both still unpaid
  at $50.00
- **When** Monday 2026-12-21 16:30 passes
- **Then** the Monday lesson is owed as $60.00
- **And** the Wednesday lesson is still owed as $50.00, because its 7 days aren't up
*(source: Late-Payment Fee.md d3, d4, d19, d27)*

**2.8 The next lesson's fee follows on its own date**
- **Given** Mia's Monday 2026-12-14 lesson has been owed as $60.00 since Monday 2026-12-21, and her Wednesday
  2026-12-16 lesson is still unpaid at $50.00
- **When** Wednesday 2026-12-23 16:30 passes
- **Then** the Wednesday lesson is owed as $60.00
- **And** the Monday lesson is still owed as $60.00, so the Rossi family owes $120.00 for the two
*(source: Late-Payment Fee.md d3, d4, d19, d27)*

**2.9 In a shared lesson each late family's seat has the full fee added**
- **Given** Mia and Leo shared Mia's lesson ($25.00 each), both were checked in, and neither family has paid
- **When** Monday 2026-12-21 16:30 passes
- **Then** Mia's seat is owed as $35.00 and Leo's seat is owed as $35.00
*(source: Late-Payment Fee.md d9, d27)*

**2.10 In a shared lesson a family that paid gets no fee**
- **Given** Mia and Leo shared Mia's lesson, Dana marked Leo's seat paid, and Mia's seat is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** Mia's seat is owed as $35.00, and Leo's stays paid at $25.00
*(source: Late-Payment Fee.md d9, d17, d27)*

**2.11 With the fee switched off, nothing is added**
- **Given** Dana's late-payment fee is off, and Mia's lesson was checked in and is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** Mia's lesson is still owed as $50.00
*(source: Late-Payment Fee.md d2)*

## 3. Paying and waiving

**3.1 Payments shows the lesson and its fee as one amount, split out**
- **Given** Mia's lesson is owed as $60.00 with its late-payment fee
- **When** Dana opens Payments with *Unpaid* selected
- **Then** Mia's lesson is listed once, as *"$60.00 ($50.00 + $10.00 late-payment fee)"*
*(source: Late-Payment Fee.md d27, d29)*

**3.2 The family's Pay page shows it the same way**
- **Given** Mia's lesson is owed as $60.00 with its late-payment fee
- **When** the Rossi family opens Payments on the family website
- **Then** Mia's lesson is listed as *"$60.00 ($50.00 + $10.00 late-payment fee)"*
- **And** ticking it adds $60.00 to the total
*(source: Late-Payment Fee.md d29; Family Pay Buttons.md)*

**3.3 Marking the lesson paid settles the fee with it**
- **Given** Mia's lesson is owed as $60.00 with its late-payment fee
- **When** Dana marks Mia's lesson paid
- **Then** the lesson is paid, fee included, and nothing is left owed for it
*(source: Late-Payment Fee.md d27)*

**3.4 The coach can remove the fee alone**
- **Given** Mia's lesson is owed as $60.00 with its late-payment fee
- **When** Dana waives the late-payment fee alone (control wording not yet fixed)
- **Then** Mia's lesson is owed as $50.00, still unpaid
*(source: Late-Payment Fee.md d7, d28)*

**3.5 Waiving the lesson waives the whole amount**
- **Given** Mia's lesson is owed as $60.00 with its late-payment fee, and Dana has chosen *Waive* on it
- **When** she confirms *"Waive this lesson? … This can't be undone."*
- **Then** the lesson is waived, fee included, and nothing is left owed for it
*(source: Late-Payment Fee.md d28; Coach Payment Section on Dashboard.md, R7)*

## 4. Changing the settings

**4.1 Switching off leaves fees already added in place**
- **Given** Mia's lesson is owed as $60.00 with its late-payment fee
- **When** Dana switches her late-payment fee off
- **Then** Mia's lesson is still owed as $60.00
*(source: Late-Payment Fee.md d20)*

**4.2 After switching off, no new fee is added**
- **Given** Dana switched her late-payment fee off on Friday 2026-12-18, and Mia's lesson is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** Mia's lesson is still owed as $50.00
*(source: Late-Payment Fee.md d2, d20)*

**4.3 A new amount applies only to later fees**
- **Given** Mia's lesson of Monday 2026-12-14 is owed as $60.00 with its fee, and her lesson of Wednesday
  2026-12-16 is still unpaid at $50.00
- **When** Dana changes the amount to $15.00 on Friday 2026-12-18
- **Then** the Monday lesson is still owed as $60.00
- **And** at Wednesday 2026-12-23 16:30 the Wednesday lesson becomes owed as $65.00
*(source: Late-Payment Fee.md d20, d27)*

**4.4 New days apply only to lessons not yet charged**
- **Given** Mia's lesson of Monday 2026-12-14 is owed as $60.00 with its fee, and her lesson of Friday
  2026-12-18, 16:00–16:30, is still unpaid at $50.00
- **When** Dana changes the days from 7 to 14 on Monday 2026-12-21
- **Then** the Monday lesson is still owed as $60.00
- **And** the Friday lesson's fee is added at Friday 2027-01-01 16:30, not Friday 2026-12-25 16:30
*(source: Late-Payment Fee.md d20)*

## 5. What families are told

**5.1 The booking page warns of the fee and the pause, with the block on**
- **Given** Dana's late-payment fee and booking block are both on, at $10.00 and 7 days
- **When** the Rossi family opens Dana's booking page
- **Then** it reads: *"Lessons unpaid 7 days after they end have a $10 late-payment fee, and booking with Dana
  pauses until they're paid."*
*(source: Late-Payment Fee.md d13, d21)*

**5.2 The booking page warns of the fee alone, with the block off**
- **Given** Dana's late-payment fee is on and her booking block is off
- **When** the Rossi family opens Dana's booking page
- **Then** it reads: *"Lessons unpaid 7 days after they end have a $10 late-payment fee."*
*(source: Late-Payment Fee.md d24)*

**5.3 The payment reminder warns of the date, with the block on**
- **Given** Dana's late-payment fee and booking block are both on, at $10.00 and 7 days
- **When** Dana checks Mia in to her lesson
- **Then** the Rossi family's payment-reminder email reads: *"If this is still unpaid on Mon, Dec 21, a $10
  late-payment fee will be added and booking with Dana will pause until it's paid."*
*(source: Late-Payment Fee.md d13, d22; Email templates Needed:, "Payment reminder")*

**5.4 The payment reminder warns of the fee alone, with the block off**
- **Given** Dana's late-payment fee is on and her booking block is off
- **When** Dana checks Mia in to her lesson
- **Then** the Rossi family's payment-reminder email reads: *"If this is still unpaid on Mon, Dec 21, a $10
  late-payment fee will be added."*
*(source: Late-Payment Fee.md d24)*

**5.5 With both off, no warning is shown**
- **Given** Dana's late-payment fee and booking block are both off
- **When** the Rossi family opens Dana's booking page
- **Then** the page carries no late-payment fee or booking-pause wording
*(source: Late-Payment Fee.md d6, d13; Prevent Booking.md d24)*

## 6. The financial page

**6.1 A paid lesson's fee counts in gross, in its own column**
- **Given** Dana marked Mia's lesson paid at $60.00 ($50.00 + $10.00 late-payment fee) on Monday 2026-12-28
- **When** Dana opens the financial page for 2026
- **Then** December 2026's gross includes the full $60.00
- **And** the breakdown shows the $10.00 in its own column, *"Late Payment fee"*
*(source: Late-Payment Fee.md d8, d30, d31)*

**6.2 A fee waived alone doesn't count in gross**
- **Given** Dana waived the fee alone on Mia's lesson, then marked the lesson paid at $50.00
- **When** Dana opens the financial page for 2026
- **Then** gross includes $50.00 for it, and the *Late Payment fee* column nothing
*(source: Late-Payment Fee.md d28; ADR-030 d2)*

## 7. Rules that must always hold
- **Only the coach sets `paymentStatus`.** A family's report of payment never marks a lesson paid.
  *(ADR-003 d4; Family Pay Buttons.md)*
- **At most one late-payment fee per lesson, seat or cancellation line**, never added twice. *(Late-Payment
  Fee.md d4, d16)*
- **A fee, once added, keeps its amount.** Later setting changes never alter it; only the coach's paid or
  waive does. *(Late-Payment Fee.md d20)*
- **The lesson and its fee are paid together**, never one without the other. The coach may waive the fee
  alone; waiving the lesson waives both. *(Late-Payment Fee.md d27, d28)*
- **It is never the missed-lesson fee**, and the weekly unpaid reminder's "late fee" label still means a
  charged late cancellation. *(Late-Payment Fee.md d1, d10)*
- **Nothing is sent when a fee is added.** *(Late-Payment Fee.md d6)*

## Open questions
1. **The exact moment a line becomes late:** to the minute at the lesson's end plus the days, or at a set time
   of day (a nightly run, in the coach's time zone). The reminder's date wording works either way.
2. **What the amount and days accept:** whether $0.00, 0 days or a blank is refused, and that the amount is in
   the coach's sign-up currency.
3. **Waiving the fee alone:** whether it asks to confirm and can't be undone, like waiving a lesson, and the
   control's wording.
4. **Attendance recorded late:** a lesson with no attendance gets no fee (2.5); if Dana marks it checked in or
   absent after the days have passed, whether the fee is added at once.
5. **A family's report of payment before the days pass** (Family Pay Buttons): whether the fee is still added
   while the coach hasn't confirmed.
6. **No advance warning email for no-shows and late cancellations:** in the MVP the payment reminder goes out
   only after a check-in (`CheckInRecorded`), so those families get no dated warning.
7. **The weekly unpaid reminder:** whether it shows the lesson's combined amount split out, as Payments does.
8. ***Undo* on a lesson paid with its fee:** whether undoing it brings back $60.00 owed.
9. **Where the fee is stored:** on the seat or cancellation line, which ADR-031 d7 ("no amount is ever copied
   onto a seat") doesn't yet allow. For the ADR.
   *Suggestion (Claude, 2026-12-14; not yet decided):* store it on the seat and amend d7 for this one value.
   - **Why d7 doesn't fit:** d7 holds because a share can always be worked out from the lesson time. The fee
     can't: it belongs to one family's seat, not the lesson time (2.10); it's fixed when added, not when the
     lesson is made, so later setting changes don't reach it (d20); and it can be waived alone (d28).
   - **Fields** on `SEAT#` and on a chargeable `CANCELLED#` line: `latePaymentFeeMinor` (copied from the coach's
     setting when added), `latePaymentFeeAddedAt`, and `latePaymentFeeWaivedAt` + `latePaymentFeeWaivedBy`
     (waiving the fee alone keeps a record rather than deleting it).
   - **What's owed** = the share, still worked out (`priceMinor ÷ shareCount`), plus `latePaymentFeeMinor`
     unless waived. The share is still never stored.
   - **Adding it** is one conditional update: only while `paymentStatus = UNPAID` and no `latePaymentFeeMinor`
     exists. That makes it once only (d4) even if the job runs twice, and it can't race the coach marking paid.
   - **Finding late seats** needs no new index: GSI3 sorts a coach's unpaid seats by date
     (`UNPAID#<date>#…`), so the job reads those dated up to today minus the coach's days.
   - **What follows:** one `paymentStatus` settles both (d27); *Undo* of a paid lesson brings back the full
     amount (question 8); the *Late Payment fee* column sums the fee on paid seats whose fee wasn't waived
     (d30, d31); prevent booking needs no change.
   - **Rejected:** stamping the fee on each lesson time when it's made, like the missed-lesson fee, because
     lesson times are made about 15 months ahead and would keep an old fee, against d20 and scenario 4.3; and a
     separate fee item linked to the seat, which is two items to keep in step on every paid, waive, undo and
     cancellation, the separate line d27 turned down.
   - **The ADR would** amend ADR-031 d7 to "No share of the price is ever copied onto a seat; the late-payment
     fee, which can't be worked out, is stored on the seat when it's added", and add the fields to
     `docs/architecture.md` §5.
