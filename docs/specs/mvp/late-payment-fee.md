# Spec: Late-payment fee (MVP)

**Status:** Draft — 2026-12-14
**Sources:** `FeatureDecriptions/Late-Payment Fee.md` (decisions 1–25, all owner, 2026-12-14),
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
A coach can switch on a **late-payment fee**: one amount, charged once on each lesson line still unpaid a
coach-chosen number of days after the lesson ended. Each fee is its own line on the coach's Payments page,
marked paid or waived on its own. Families are warned in advance on the booking page and in the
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
*(source: Late-Payment Fee.md d26)*

## 2. When a fee is added

**2.1 An attended lesson still unpaid after the days gets one fee**
- **Given** Mia was checked in to her lesson and it is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** a $10.00 late-payment fee line is added for the Rossi family, linked to Mia's lesson, unpaid
- **And** Mia's lesson stays unpaid at $50.00, unchanged
- **And** nothing is sent to the Rossi family
*(source: Late-Payment Fee.md d3, d4, d6, d11, d17, d19)*

**2.2 A lesson paid in time gets no fee**
- **Given** Dana marked Mia's lesson paid on Friday 2026-12-18
- **When** Monday 2026-12-21 16:30 passes
- **Then** no late-payment fee line is added
*(source: Late-Payment Fee.md d1, d3)*

**2.3 A no-show still unpaid after the days gets one fee**
- **Given** Dana marked Mia absent for her lesson, and the no-show is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** a $10.00 late-payment fee line is added for the Rossi family, linked to the no-show
*(source: Late-Payment Fee.md d17, d19)*

**2.4 An owed late cancellation counts from the lesson's end, not the cancellation**
- **Given** the Rossi family cancelled Mia's lesson late on Monday 2026-12-14 at 10:00, and the cancellation
  line is still unpaid
- **When** Monday 2026-12-21 16:30 passes (the lesson's end, worked out from the line's `lessonDate`,
  `startTime` and `durationMinutes`, plus 7 days)
- **Then** a $10.00 late-payment fee line is added for the Rossi family, linked to the cancellation line
- **And** no fee had been added at Monday 2026-12-21 10:00 (7 days after the cancellation)
*(source: Late-Payment Fee.md d17, d19, d23; Family Pay Buttons.md, "What's owed")*

**2.5 A lesson with no attendance recorded gets no fee**
- **Given** Dana has recorded no attendance for Mia's lesson
- **When** Monday 2026-12-21 16:30 passes
- **Then** no late-payment fee line is added
*(source: Late-Payment Fee.md d17)*

**2.6 The fee is added once and never again**
- **Given** a late-payment fee was added for Mia's lesson on Monday 2026-12-21, and the lesson is still unpaid
- **When** Monday 2026-12-28 16:30 passes
- **Then** no second fee is added for Mia's lesson
*(source: Late-Payment Fee.md d4)*

**2.7 A fee never gets a fee of its own**
- **Given** the late-payment fee line for Mia's lesson has been unpaid since Monday 2026-12-21
- **When** Monday 2026-12-28 16:30 passes
- **Then** no late-payment fee is added for that fee line
*(source: Late-Payment Fee.md d16)*

**2.8 Each late line gets its own fee**
- **Given** Mia attended lessons on Monday 2026-12-14 and Wednesday 2026-12-16, 16:00–16:30, both still unpaid
- **When** Wednesday 2026-12-23 16:30 passes
- **Then** the Rossi family has two late-payment fee lines, $10.00 each, one for each lesson
*(source: Late-Payment Fee.md d4, d17)*

**2.9 In a shared lesson each late family pays the full fee**
- **Given** Mia and Leo shared Mia's lesson ($25.00 each), both were checked in, and neither family has paid
- **When** Monday 2026-12-21 16:30 passes
- **Then** the Rossi family has a $10.00 late-payment fee line and the Tran family has a $10.00 late-payment fee line
*(source: Late-Payment Fee.md d9)*

**2.10 In a shared lesson a family that paid gets no fee**
- **Given** Mia and Leo shared Mia's lesson, Dana marked Leo's seat paid, and Mia's seat is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** only the Rossi family gets a $10.00 late-payment fee line
*(source: Late-Payment Fee.md d9, d17)*

**2.11 With the fee switched off, nothing is added**
- **Given** Dana's late-payment fee is off, and Mia's lesson was checked in and is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** no late-payment fee line is added
*(source: Late-Payment Fee.md d2)*

## 3. Paying and waiving

**3.1 The fee is its own line on Payments**
- **Given** the Rossi family's $10.00 late-payment fee line for Mia's lesson is unpaid
- **When** Dana opens Payments with *Unpaid* selected
- **Then** she sees the fee as its own line, apart from Mia's $50.00 lesson line (label wording not yet fixed)
*(source: Late-Payment Fee.md d11)*

**3.2 Paying the lesson leaves the fee owed**
- **Given** Mia's lesson and its late-payment fee line are both unpaid
- **When** Dana marks Mia's lesson paid
- **Then** the fee line stays unpaid
*(source: Late-Payment Fee.md d12)*

**3.3 The coach marks the fee paid on its own**
- **Given** Mia's lesson and its late-payment fee line are both unpaid
- **When** Dana marks the fee line paid
- **Then** the fee line is paid and Mia's lesson stays unpaid
*(source: Late-Payment Fee.md d11)*

**3.4 The coach waives the fee, after confirming**
- **Given** the late-payment fee line for Mia's lesson is unpaid
- **When** Dana chooses *Waive* on it
- **Then** she is asked to confirm first, as for any lesson, and told it can't be undone
*(source: Late-Payment Fee.md d7; Coach Payment Section on Dashboard.md, R7)*

**3.5 A waived fee leaves its lesson unchanged**
- **Given** Dana is asked to confirm waiving the late-payment fee line for Mia's lesson
- **When** she confirms
- **Then** the fee line is waived, and Mia's lesson stays unpaid
*(source: Late-Payment Fee.md d7, d11)*

## 4. Changing the settings

**4.1 Switching off leaves charged fees in place**
- **Given** the Rossi family has an unpaid $10.00 late-payment fee line for Mia's lesson
- **When** Dana switches her late-payment fee off
- **Then** the fee line stays, unpaid, at $10.00
*(source: Late-Payment Fee.md d20)*

**4.2 After switching off, no new fee is added**
- **Given** Dana switched her late-payment fee off on Friday 2026-12-18, and Mia's lesson is still unpaid
- **When** Monday 2026-12-21 16:30 passes
- **Then** no late-payment fee line is added
*(source: Late-Payment Fee.md d2, d20)*

**4.3 A new amount applies only to later fees**
- **Given** the Rossi family has a $10.00 fee line for Mia's lesson of Monday 2026-12-14, and Mia's lesson of
  Wednesday 2026-12-16 is still unpaid
- **When** Dana changes the amount to $15.00 on Friday 2026-12-18
- **Then** the existing fee line stays at $10.00
- **And** the fee added at Wednesday 2026-12-23 16:30 for the Wednesday lesson is $15.00
*(source: Late-Payment Fee.md d20)*

**4.4 New days apply only to lessons not yet charged**
- **Given** the Rossi family has a fee line for Mia's lesson of Monday 2026-12-14, and her lesson of Friday
  2026-12-18, 16:00–16:30, is still unpaid with no fee
- **When** Dana changes the days from 7 to 14 on Monday 2026-12-21
- **Then** the existing fee line stays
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

**6.1 A paid fee counts in gross, in its own column**
- **Given** Dana marked the Rossi family's $10.00 late-payment fee line paid on Monday 2026-12-28
- **When** Dana opens the financial page for 2026
- **Then** December 2026's gross includes the $10.00
- **And** the breakdown shows it in a late-payment fee column of its own (column title not yet fixed)
*(source: Late-Payment Fee.md d8)*

**6.2 A waived fee doesn't count in gross**
- **Given** Dana waived the Rossi family's late-payment fee line
- **When** Dana opens the financial page for 2026
- **Then** gross doesn't include it
*(source: Late-Payment Fee.md d7; ADR-030 d2)*

## 7. Rules that must always hold
- **Only the coach sets a fee line's `paymentStatus`.** A family's report of payment never marks a lesson or a
  fee paid. *(ADR-003 d4; Family Pay Buttons.md)*
- **At most one late-payment fee per lesson line, and none on a fee line.** *(Late-Payment Fee.md d4, d16)*
- **A fee line, once added, keeps its amount.** Later setting changes never alter it; only the coach's paid or
  waive does. *(Late-Payment Fee.md d20)*
- **The fee and its lesson are settled apart.** Settling one never settles the other. *(Late-Payment Fee.md
  d11, d12)*
- **It is never the missed-lesson fee**, and the weekly unpaid reminder's "late fee" label still means a
  charged late cancellation. *(Late-Payment Fee.md d1, d10)*
- **Nothing is sent when a fee is added.** *(Late-Payment Fee.md d6)*

## Open questions
1. **The exact moment a line becomes late:** to the minute at the lesson's end plus the days, or at a set time
   of day (a nightly run, in the coach's time zone). The reminder's date wording works either way.
2. **What the amount and days accept:** whether $0.00, 0 days or a blank is refused, and that the amount is in
   the coach's sign-up currency.
3. **Waiving the lesson after its fee was added:** whether the fee stays owed, as for paying it (d12).
4. **Attendance recorded late:** a lesson with no attendance gets no fee (2.5); if Dana marks it checked in or
   absent after the days have passed, whether the fee is added at once.
5. **A family's report of payment before the days pass** (Family Pay Buttons): whether the fee is still added
   while the coach hasn't confirmed.
6. **No advance warning email for no-shows and late cancellations:** in the MVP the payment reminder goes out
   only after a check-in (`CheckInRecorded`), so those families get no dated warning.
7. **How fee lines appear on the family's Pay page**, and whether the family can report one paid.
8. **How a fee line is listed on Payments and in the weekly unpaid reminder** (label wording; the note's own
   section says this is open), and whether *Undo* applies to a paid fee line.
9. **The fee line's record:** its key, fields, and retention (Time to Live (TTL)), for the ADR.
