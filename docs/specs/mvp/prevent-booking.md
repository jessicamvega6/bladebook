# Spec: Prevent booking — pausing booking for an overdue balance (MVP)

**Status:** Draft — 2026-12-14
**Sources:** `FeatureDecriptions/Prevent Booking.md` (decisions 1–50, all owner),
`FeatureDecriptions/Late-Payment Fee.md` (decisions 19, 21, 22, 24, 25), `FeatureDecriptions/Family Pay
Buttons.md` (reported as paid; the Payments page)
**Depends on:** Minimum Viable Product (MVP) coach sign-up and profile; booking and recurring series; attendance
on the rinkside page; the coach's Payments page with mark paid; the family website's Payments page (Family Pay
Buttons); the late-payment fee (`late-payment-fee.md`)
**Out of scope:** a coach booking for a blocked family (Phase 2; Prevent Booking.md d20 and
`../phase-2/coach-books-for-family.md`); the late-payment fee itself (`late-payment-fee.md`); how the block is
stored and checked, which is in `docs/adr/ADR-MASTER.md` §12.

## Summary
A coach's booking block, on by default, stops a family from making new bookings with that coach once anything
they owe the coach is older than the coach's chosen number of days. Every skater in the family is blocked, with
that coach only. The coach is asked whether to keep or cancel the family's upcoming lessons. Only the coach
confirming payment lifts the block.

## Assumed in every example
- Coach Dana Park teaches in US dollars (USD), time zone `America/Chicago`.
- Dana's booking block is **on**, after **1 day** (the preset). Her late-payment fee is **off**. A scenario that
  changes this says so.
- The Rossi family has two skaters, Mia R. and Ava R., both Dana's accepted skaters. Mia is also coached by
  Coach Sam Lee.
- "Mia's lesson" is a private 30-minute lesson on **Monday 2026-12-14, 16:00–16:30**, at $50.00. Its end plus
  1 day is **Tuesday 2026-12-15 16:30**, so a block, if owed, starts at **the run at 02:00 Central Time (CT) on
  Wednesday 2026-12-16**. Blocks start only at this daily run, the same one that adds late-payment fees, except
  when attendance is recorded late (2.6).
- Mia has a weekly series with Dana on Thursdays at 17:00; her next lesson in it is Thursday 2026-12-17.
- "Paid" means Dana has marked it paid (`paymentStatus = PAID`). A family's own report doesn't count.

## 1. Setting the block

**1.1 Sign-up asks about the booking block, on by default at 1 day**
- **Given** a new coach is signing up
- **When** they reach the booking block setting
- **Then** it is shown switched on, with its days preset to 1
- **And** they can switch it off or change the days before finishing
*(source: Prevent Booking.md d5, d22)*

**1.1a Blocking can't be on until the coach acknowledges the shared-lesson cost**
- **Given** a new coach is signing up, with the booking block switched on
- **When** they try to continue without ticking the box under it
- **Then** they can't, and are told "Tick the box to turn on booking pauses, or turn them off."
- **And** ticking the box, or switching the block off, lets them continue
- **And** on the profile, switching the block back on shows the box unticked again, and saving waits for it
- **And** a save that turns the block on without the acknowledgement is refused by the server, and an accepted one
  records when the coach acknowledged it
*(source: Prevent Booking.md d45, d47)*

**1.2 The coach changes the days on her profile**
- **Given** Dana's block is on at 1 day and her late-payment fee is off
- **When** she changes the block's days to 3 on her profile
- **Then** her block is stored as on, 3 days
*(source: Prevent Booking.md d22)*

**1.3 The block works with the late-payment fee off**
- **Given** Dana's late-payment fee is off
- **When** she opens her profile
- **Then** the booking block's switch and days are shown and can be changed
*(source: Prevent Booking.md d22)*

**1.4 With both on, the block and the fee share one days field**
- **Given** Dana's block is on and she switches her late-payment fee on
- **When** she looks at her profile
- **Then** one days field is shown for both, so the block and the fee always use the same number of days
*(source: Prevent Booking.md d22, d23)*

**1.5 Switched off, the block has no days**
- **Given** Dana's block is on at 3 days and her late-payment fee is off
- **When** she switches the block off
- **Then** the block shows no days while it is off
*(source: Prevent Booking.md d26)*

**1.6 Switching the block back on, with the fee off, starts at the preset**
- **Given** Dana's block and late-payment fee are both off
- **When** she switches the block on
- **Then** its days start at 1, which she can change
*(source: Prevent Booking.md d22, d26)*

## 2. When a family is blocked

**2.1 An attended lesson unpaid past the days blocks the whole family**
- **Given** Mia was checked in to her lesson and it is still unpaid
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Rossi family is blocked from booking with Dana, for both Mia and Ava
- **And** nothing is sent to the Rossi family
*(source: Prevent Booking.md d1, d4, d7, d15, d19, d22)*

**2.2 A lesson paid in time doesn't block**
- **Given** Dana marked Mia's lesson paid on Tuesday 2026-12-15 at 09:00
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Rossi family is not blocked
*(source: Prevent Booking.md d1, d6)*

**2.3 An unpaid no-show blocks**
- **Given** Dana marked Mia absent for her lesson, and the no-show is still unpaid
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Rossi family is blocked from booking with Dana
*(source: Prevent Booking.md d7)*

**2.4 An owed late cancellation blocks, counted from the lesson's end**
- **Given** the Rossi family cancelled Mia's lesson late on Monday 2026-12-14 at 10:00, and the cancellation
  line is still unpaid
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Rossi family is blocked from booking with Dana
- **And** the 1 day is counted from the lesson's end (16:30, worked out from the line's `lessonDate`,
  `startTime` and `durationMinutes`), not from the 10:00 cancellation
*(source: Prevent Booking.md d7, d15; Late-Payment Fee.md d19, d23)*

**2.5 A lesson with no attendance recorded doesn't block**
- **Given** Dana has recorded no attendance for Mia's lesson
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Rossi family is not blocked
*(source: Prevent Booking.md d7)*

**2.6 Attendance recorded late blocks at once**
- **Given** Dana recorded no attendance for Mia's lesson, the run on Wednesday 2026-12-16 has passed, and the
  lesson is unpaid
- **When** Dana marks Mia checked in on Wednesday 2026-12-16 at 09:00
- **Then** the Rossi family is blocked from booking with Dana straight away, without waiting for the next run
- **And** the keep-or-cancel banner shows on Payments at once, and Dana is emailed at the 02:00 CT run on
  Thursday 2026-12-17
*(source: Prevent Booking.md d27, d46; Late-Payment Fee.md d35)*

**2.7 A family's own report of payment doesn't stop the block**
- **Given** the Rossi family reported Mia's lesson paid with Venmo on Tuesday 2026-12-15 at 10:00, and Dana
  hasn't confirmed it
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Rossi family is blocked from booking with Dana
*(source: Prevent Booking.md d6; Family Pay Buttons.md, "Reported, not paid")*

**2.8 Nobody is blocked between runs**
- **Given** Mia was checked in to her lesson and it is still unpaid
- **When** Tuesday 2026-12-15 16:30 passes (her 1 day is up)
- **Then** the Rossi family can still book with Dana until the 02:00 CT run on Wednesday 2026-12-16
*(source: Prevent Booking.md d27)*

**2.9 With the block off, nobody is blocked**
- **Given** Dana's block is off, and Mia's lesson was checked in and is still unpaid
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Rossi family is not blocked
*(source: Prevent Booking.md d5, d22)*

**2.10 Other coaches are unaffected**
- **Given** the Rossi family is blocked with Dana
- **When** the Rossi family books a lesson for Mia with Coach Sam Lee
- **Then** the booking is made as normal
*(source: Prevent Booking.md d4)*

**2.11 A skater approved while the family is blocked is blocked too**
- **Given** the Rossi family is blocked with Dana, she chose *Keep*, and a third skater, Leah R., is waiting for her
  approval
- **When** Dana approves Leah
- **Then** Leah is blocked from booking with Dana straight away
- **And** Dana isn't asked keep-or-cancel again
*(source: Prevent Booking.md d4, d50)*

## 3. What the blocked family sees

**3.1 Trying to book is refused, with a message and no amount**
- **Given** the Rossi family is blocked with Dana
- **When** they try to book an open lesson time with Dana for Ava
- **Then** the booking isn't made
- **And** they see: *"Booking with Dana is paused until your balance is paid."* with a *Go to Payments* button
- **And** no amount is shown in the message
*(source: Prevent Booking.md d4, d10, d18, d21)*

**3.1a Once they've reported it paid, the message says it's waiting for the coach**
- **Given** the Rossi family is blocked only by Mia's unpaid lesson, and has reported it paid with Venmo
- **When** they open Dana's booking page, or try to book with Dana
- **Then** they see: *"Waiting for Dana to confirm your payment."* with a *Go to Payments* button, in place of the
  message in 3.1
- **And** no booking is made: they're still blocked until Dana confirms
- **And** if another overdue lesson hasn't been reported, they see the message in 3.1 instead
*(source: Prevent Booking.md d6, d49)*

**3.2 The button opens what they owe**
- **Given** the Rossi family sees the paused-booking message
- **When** they choose *Go to Payments*
- **Then** the family website's Payments page opens, listing what they owe Dana
*(source: Prevent Booking.md d10; Family Pay Buttons.md)*

**3.3 The booking page warns of the pause, with the fee off**
- **Given** Dana's block is on at 1 day and her late-payment fee is off
- **When** the Rossi family opens Dana's booking page
- **Then** it reads: *"Unpaid balances will pause booking with Dana."*
*(source: Prevent Booking.md d24, d28)*

**3.4 The payment reminder warns of the date, with the fee off**
- **Given** Dana's block is on at 1 day and her late-payment fee is off
- **When** Dana checks Mia in to her lesson
- **Then** the Rossi family's payment-reminder email reads: *"If this is still unpaid on Tue, Dec 15, booking
  with Dana will pause until it's paid."*
*(source: Prevent Booking.md d19, d24)*

With the late-payment fee also on, the wording is `late-payment-fee.md` scenarios 5.1 and 5.3.

**3.5 A booking page left open when the block starts can't book**
- **Given** the Rossi family opened Dana's booking page on Tuesday 2026-12-15 at 23:00, before they were blocked
- **And** the 02:00 CT run on Wednesday 2026-12-16 has blocked them
- **When** they choose a time for Ava on that page at 02:30
- **Then** the booking isn't made
- **And** they see: *"Booking with Dana is paused until your balance is paid."* with a *Go to Payments* button
*(source: Prevent Booking.md d36)*

**3.6 A weekly series is refused for every date**
- **Given** the Rossi family is blocked with Dana
- **When** they try to book Ava into a weekly series on Fridays at 16:00
- **Then** no date in the series is booked
- **And** they see the paused-booking message once, not once per date
*(source: Prevent Booking.md d4)*

## 4. The coach's keep-or-cancel question

**4.1 The coach is emailed when a family is blocked**
- **Given** Mia's lesson is still unpaid
- **When** the Rossi family becomes blocked at the 02:00 CT run on Wednesday 2026-12-16
- **Then** Dana is emailed at her business email (or her login email, if she has set none), naming the Rossi
  family and their upcoming lessons with her, and asking whether to keep or cancel them
- **And** its subject is *"Rossi family: booking paused for an unpaid balance"*, it lists *"Thu, Dec 17, 5:00 PM —
  Mia R. (weekly until Dec 24)"* as one line for the series, whose last lesson is Thursday 2026-12-24, ends *"Do you want to keep these lessons or cancel them? If you don't choose, they stay
  booked."*, and its button *"Choose on Payments"* opens Payments
- **And** it doesn't show the amount owed
*(source: Prevent Booking.md d2, d9, d38, d42, d50)*

**4.1a A family with no upcoming lessons: nothing to ask**
- **Given** the Rossi family has no upcoming lessons with Dana
- **When** they become blocked
- **Then** they can't book with Dana, and Dana is sent no email and shown no banner
*(source: Prevent Booking.md d48)*

**4.2 The coach sees a banner on Payments**
- **Given** the Rossi family is blocked and Dana hasn't answered the keep-or-cancel question
- **When** Dana opens Payments
- **Then** a banner reads *"Rossi family: booking paused for an unpaid balance. Keep or cancel their 2 upcoming
  lessons?"*, with *Keep lessons* and *Cancel lessons* buttons
*(source: Prevent Booking.md d9, d42)*

**4.3 Keep: lessons and series carry on**
- **Given** the Rossi family is blocked and Dana is shown the keep-or-cancel question
- **When** Dana chooses *Keep*
- **Then** Mia's Thursday 2026-12-17 lesson stays booked
- **And** the rest of her weekly series stays booked
- **And** the banner is no longer shown
*(source: Prevent Booking.md d2, d17)*

**4.4 Cancel asks first, and says it can't be undone**
- **Given** the Rossi family is blocked and Dana is shown the keep-or-cancel question
- **When** Dana chooses *Cancel*
- **Then** she is asked: *"Cancel the Rossi family's lessons? This cancels all their upcoming lessons with you,
  including any later today. Any recurring lessons will end and need to be booked again. They won't be charged,
  and they'll get an email saying why. This can't be undone."*, with *Cancel lessons* and *Go back*
- **And** nothing is cancelled until she confirms
*(source: Prevent Booking.md d40, d42)*

**4.5 Cancel: upcoming lessons are cancelled, uncharged, and the series ends**
- **Given** the Rossi family is blocked, and Mia has a weekly Thursday series with Dana
- **When** Dana chooses *Cancel* and confirms on Thursday 2026-12-17 at 10:00
- **Then** every Rossi family lesson with Dana not yet started is cancelled, Mia's 17:00 lesson that same day
  included, as cancelled for an unpaid balance (`cancelledBy = UNPAID_BALANCE`)
- **And** none of them is charged
- **And** no lesson of Mia's weekly series remains booked, so it no longer shows under Repeating lessons on the
  family's My bookings
- **And** the banner is no longer shown
*(source: Prevent Booking.md d2, d40)*

**4.5a Cancel in a shared lesson leaves the other family's place**
- **Given** the Rossi family is blocked, and Mia shares Thursday 2026-12-17 17:00 with the Tran family's Leo
- **When** Dana chooses *Cancel* and confirms
- **Then** Mia's place in that lesson is cancelled under the ordinary leave rules
- **And** Leo's place stays booked
*(source: Prevent Booking.md d45)*

**4.6 The family is emailed the cancelled lessons and the reason**
- **Given** Mia's lessons on Thursdays 2026-12-17 and 2026-12-24 at 17:00 are booked with Dana
- **When** Dana chooses *Cancel* for the blocked Rossi family
- **Then** the Rossi family is sent one email, subject *"Your lessons with Dana have been cancelled"*, saying
  *"Dana has cancelled your upcoming lessons because of an unpaid balance:"*
- **And** it lists *"Thu, Dec 17, 5:00 PM — Mia R."* and *"Thu, Dec 24, 5:00 PM — Mia R."*
- **And** it says *"Any recurring lessons have ended and will need to be booked again. You won't be charged for
  these cancellations."* and *"Once your balance is paid, you can book with Dana again."*, without the amount
- **And** its *Go to Payments* button opens the family website's Payments page
- **And** nothing is sent to Dana
*(source: Prevent Booking.md d29, d42; Email templates Needed:, "Lessons cancelled for an unpaid balance")*

**4.7 No answer: lessons are kept and the question stays**
- **Given** the Rossi family has been blocked since Wednesday 2026-12-16 and Dana hasn't answered
- **When** Thursday 2026-12-17 17:00 arrives
- **Then** Mia's lesson goes ahead as booked
- **And** the banner is still shown on Payments
*(source: Prevent Booking.md d11)*

**4.8 No upcoming lessons: the coach isn't asked**
- **Given** the Rossi family has no upcoming lessons with Dana
- **When** they become blocked at the 02:00 CT run on Wednesday 2026-12-16
- **Then** they can't book with Dana
- **And** Dana is sent no booking-paused email, and Payments shows no banner for them
*(source: Prevent Booking.md d48)*

## 5. Lifting the block

**5.1 The coach confirming payment lifts it**
- **Given** the Rossi family is blocked only by Mia's unpaid lesson
- **When** Dana marks Mia's lesson paid
- **Then** the Rossi family can book with Dana again
*(source: Prevent Booking.md d6, d30)*

**5.2 The block stays until the whole overdue balance is $0**
- **Given** the Rossi family is blocked by two unpaid lessons, Mia's on Monday 2026-12-14 and Ava's on Monday
  2026-12-14 at 17:00, both past their days
- **When** Dana marks Mia's lesson paid
- **Then** the Rossi family is still blocked from booking with Dana, because Ava's lesson is still owed
*(source: Prevent Booking.md d30)*

**5.3 A lesson not yet overdue doesn't keep the block**
- **Given** the Rossi family is blocked only by Mia's lesson of Monday 2026-12-14, and Ava had a lesson on
  Tuesday 2026-12-15 at 17:00, checked in and unpaid, not yet past its 1 day
- **When** Dana marks Mia's lesson paid on Wednesday 2026-12-16 at 09:00
- **Then** the Rossi family can book with Dana again
- **And** if Ava's lesson is still unpaid at the 02:00 CT run on Thursday 2026-12-17, they are blocked again
*(source: Prevent Booking.md d30, d33, d37)*

**5.4 *Undo* on the payment that lifted it brings the block back at once**
- **Given** the Rossi family was blocked only by Mia's lesson, and Dana marked it paid, lifting the block
- **When** Dana chooses *Undo* on Mia's lesson
- **Then** Mia's lesson is unpaid again, and the Rossi family is blocked from booking with Dana straight away,
  without waiting for the next run
*(source: Prevent Booking.md d39; Late-Payment Fee.md d39)*

**5.4a *Undo* keeps the coach's earlier answer**
- **Given** the Rossi family was blocked, Dana chose *Keep*, and her marking Mia's lesson paid lifted the block
- **When** Dana chooses *Undo* on Mia's lesson
- **Then** the Rossi family is blocked again, and Dana isn't asked keep-or-cancel again: no email, no banner
*(source: Prevent Booking.md d41)*

**5.4b After *Cancel*, lifting the block says the lessons don't come back**
- **Given** the Rossi family was blocked and Dana chose *Cancel*, cancelling Mia's weekly series
- **When** Dana marks the family's last overdue lesson paid, lifting the block
- **Then** Dana is told: *"The Rossi family can book again. The lessons you cancelled can't be brought back. Any
  recurring lessons will need to be booked again."*
- **And** the cancelled lessons stay cancelled
*(source: Prevent Booking.md d41, d42)*

**5.4c After *Cancel*, *Undo* says it again**
- **Given** the situation in 5.4b, after Dana marked the lesson paid
- **When** Dana chooses *Undo* on it
- **Then** the Rossi family is blocked again, with Dana's earlier *Cancel* answer kept, so she isn't asked again
- **And** Dana is told: *"The Rossi family's booking is paused again. Undo doesn't bring back the lessons you
  cancelled. Any recurring lessons will need to be booked again."*
*(source: Prevent Booking.md d39, d41, d42)*

**5.4d *Undo* on a different line doesn't bring the block back**
- **Given** the Rossi family was blocked by Mia's lesson, and Dana's marking it paid lifted the block
- **And** Dana later marked Ava's overdue lesson paid
- **When** Dana chooses *Undo* on Ava's lesson
- **Then** Ava's lesson is unpaid again, and the Rossi family can still book until the next 02:00 CT run
- **And** that run blocks them as a new block, and Dana is asked keep-or-cancel again
*(source: Prevent Booking.md d33)*

**5.4e A block lifted by the nightly run shows no note and can't be undone back**
- **Given** the Rossi family was blocked, Dana chose *Cancel*, and the 02:00 CT run lifted the block because a
  payment Dana marked moments before hadn't yet reached the index
- **Then** no "lessons can't be brought back" note is shown for that lift
- **And** no *Undo* brings that block back
*(source: Prevent Booking.md d44)*

**5.5 Waiving the last owed line lifts it**
- **Given** the Rossi family is blocked only by Ava's unpaid lesson
- **When** Dana waives Ava's lesson and confirms
- **Then** the Rossi family can book with Dana again
*(source: Prevent Booking.md d30)*

**5.6 A block lifted before the coach answers takes the banner with it**
- **Given** the Rossi family is blocked, and Dana hasn't answered the keep-or-cancel question
- **When** Dana marks the family's last owed lesson paid
- **Then** the keep-or-cancel banner is no longer shown on Payments
- **And** the Rossi family's upcoming lessons stay as they are
*(source: Prevent Booking.md d11, d32)*

**5.7 A later block asks the coach again**
- **Given** the Rossi family was blocked in December, Dana chose *Keep*, and the block lifted when they paid
- **When** the Rossi family is blocked again at the 02:00 CT run on Wednesday 2027-01-13
- **Then** Dana is emailed and shown the banner again, asking whether to keep or cancel their upcoming lessons
*(source: Prevent Booking.md d9, d33)*

**5.8 A family's report doesn't lift it**
- **Given** the Rossi family is blocked only by Mia's unpaid lesson
- **When** the Rossi family reports it paid with Venmo on the Payments page
- **Then** the Rossi family is still blocked from booking with Dana
*(source: Prevent Booking.md d6)*

**5.9 Switching the block off leaves existing blocks in force**
- **Given** the Rossi family is blocked with Dana
- **When** Dana switches her block off
- **Then** the Rossi family is still blocked until Dana confirms payment
*(source: Prevent Booking.md d14)*

**5.10 After switching off, no new family is blocked**
- **Given** Dana switched her block off on Monday 2026-12-14 at 18:00, and the Tran family's lesson that day is
  still unpaid
- **When** the 02:00 CT run on Wednesday 2026-12-16 happens
- **Then** the Tran family is not blocked
*(source: Prevent Booking.md d14)*

## 6. Shared lessons

**6.1 Inviting a skater whose family is blocked is refused, giving nothing away**
- **Given** the Rossi family is blocked with Dana, and the Tran family has Mia R.'s share code
- **When** the Tran family tries to book a shared lesson with Dana for Leo, inviting Mia
- **Then** the booking isn't made
- **And** the Tran family sees: *"Problem with booking for Mia R. Please have them reach out to Coach Dana."*
- **And** nothing tells the Tran family about the Rossi family's balance or block
*(source: Prevent Booking.md d34)*

**6.2 The share code tells them at once, giving nothing away**
- **Given** the Rossi family is blocked with Dana, and the Tran family is booking a shared lesson with Dana for Leo
- **When** the Tran family enters Mia R.'s share code
- **Then** they see: *"Problem with booking for Mia R. Please have them reach out to Coach Dana."*, before they
  choose a time
- **And** nothing tells the Tran family about the Rossi family's balance or block
*(source: Prevent Booking.md d34)*

**6.3 A blocked family can't accept an earlier invitation**
- **Given** the Tran family invited Mia R. to a shared lesson with Dana, and the Rossi family was then blocked
- **When** the Rossi family accepts the invitation
- **Then** Mia's place isn't booked, and the invitation stays unanswered
- **And** they see: *"Booking with Dana is paused until your balance is paid."* with a *Go to Payments* button
- **And** they can still decline it
*(source: Prevent Booking.md d49)*

## 7. Rules that must always hold
- **A block is per family and per coach.** It covers every skater in the family, with the coach owed, and no
  other coach. *(Prevent Booking.md d4)*
- **A block lifts only when the family's overdue balance with the coach is $0**, through the coach marking lines paid or
  waived. Nothing the family does lifts it, and switching the block off doesn't either. *(Prevent Booking.md d6)*
- **Another family is never told why a booking with a blocked skater failed.** *(Prevent Booking.md d34)*
- **The block is enforced where a booking is written**, inside the booking's own transaction; the page only
  shows it. *(Prevent Booking.md d36)*
- **A block stops new bookings only.** Upcoming lessons and series change only when the coach chooses
  *Cancel*; nothing is cancelled without the coach saying so. *(Prevent Booking.md d2, d11, d17)*
- **Lessons cancelled for an unpaid balance are never charged**, and are recorded as `cancelledBy =
  UNPAID_BALANCE`, not as the coach's own cancellation. *(Prevent Booking.md d40)*
- **What counts:** unpaid attended lessons, unpaid no-shows and owed late cancellations, each with any
  late-payment fee added to it. Lessons with no attendance recorded never count. *(Prevent Booking.md d7, d25)*
- **Blocks start only at the 02:00 CT daily run** (every coach, whatever their time zone), or at once when
  attendance is recorded late on a lesson already past its days. *(Prevent Booking.md d27)*
- **The days count from the lesson's end**, and with the late-payment fee on they are the fee's days.
  *(Prevent Booking.md d15, d22)*
- **Nothing is sent to the family when a block starts.** The only advance warning is the booking page and the
  payment-reminder email. *(Prevent Booking.md d19)*

## Open questions
None.
