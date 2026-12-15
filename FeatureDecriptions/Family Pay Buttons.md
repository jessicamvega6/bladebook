Family Pay Buttons
(Batch 34. Started 2026-11-16 as option 1 of two; reworked by the owner 2026-12-03. BladeBook still never moves
money: the family pays the coach in the coach's own app, ADR-003.)

Decided by the owner, 2026-12-03:
  Where: pay buttons in the payment-reminder email, and a Pay button on the family website.
  What's owed: each lesson's seat price (the skater's share), unless the lesson was cancelled outside the notice
    period. So a late cancellation owes its seat price too.
    *Added 2026-12-14 (owner; Late-Payment Fee.md d27, d29, d36; Prevent Booking.md d6):* a late lesson's amount
      includes any late-payment fee, shown split out: "$60.00 ($50.00 + $10.00 late-payment fee)". A family's report
      of payment neither stops the fee being added nor lifts a booking block; only the coach's marking does.
  The Pay page: the family's unpaid lessons up to and including today, each with a checkbox. Ticking one adds it
    to the total.
  Pay: shows the payment options the coach has turned on. Choosing one
    1. opens that payment app with the amount filled in, and
    2. records, on each ticked lesson, that the family reported it paid, when, and with which option.
  Reported, not paid (answer 1): the tap writes reportedAsPaid, reportedVia and reportedPaidAt on each lesson. It
    never sets paymentStatus: only the coach's confirmation does that, so the coach's figures stay the coach's
    (ADR-003 stands).
  Undo (answer 2): the family can take back their own report until a month after the lesson's date.
  The coach (answer 3): sees a "reported as paid" indicator on the Payments page and confirms it, which sets
    paymentStatus. No email to the coach about it.
  No receipt email to the family (answer 3).
  Unpaid history is now shown to the family: this settles Open-Pending §3's "Is unpaid history shown to the client".

Also decided by the owner, 2026-12-03 (recommended the same day, agreed):
  15. Report on the tap: the report is saved, then the app opens. No "Done, I paid" step: families who leave for
      Venmo often don't come back, and a wrong report changes nothing the coach relies on, can be undone, and the
      coach checks their own app before confirming. Back on the Pay page each reported lesson shows "Reported as
      paid with Venmo · Dec 3 · Undo" instead of a checkbox. Cash saves the report with no app to open.
  Undo after the coach confirms: once the coach has confirmed a lesson paid, the family's Undo goes away; the
      coach's record stands.

Permissions (worked out 2026-12-03):
  Reading: the family already reads its own lessons through GSI1 (every field: attendance in seatStatus, and
    paymentStatus) and the coach's prices (priceMinor, shareCount) while one of its skaters is the coach's accepted
    student. Code and ADR-022's documented list change; nothing in AWS. A lesson with a coach the family is no
    longer linked to has no readable price.
  Writing: the report fields on the family's own lessons, in the coach's partition, behind the write link check
    (ADR-024: the lesson is the family's own), with a condition (still unpaid, already ended, not from before last
    year). New gate tests on dev: allowed on its own lesson; refused on another family's, a waived or paid one,
    and one that hasn't happened.

More decided by the owner, 2026-12-03:
  5. A lesson later today is listed before it starts, so it can be paid in advance. It shows as Pending until it
     has started (owner, 2026-12-03).
  6. A past lesson with no attendance recorded is listed as Pending too.
  8. Every lesson shows one of four statuses: Paid, Owed, Pending or Waived (plus Reported paid while the coach hasn't
     confirmed). Paid and waived lessons stay on the page, below the ones to pay.
  9. Checkboxes start unticked.
  10. One section per coach, each with its own total and Pay button.
  11. Several skaters with one coach: one list and one total for that coach.
  12. Every payment type the coach has turned on is listed. Venmo, PayPal and Cash App open the app; Cash and Other
      are checkboxes that only save the report.
  13. No note is added to the payment.
  14. A coach charging Canadian dollars: Venmo and Cash App aren't offered (US only).
  16. The payment-reminder email's button opens the family website's Payments page, after log-in, with that lesson
      ticked.
  17. The family can tick other lessons there too.
  18. Built after all the other ready batches. Payments joins the family website's top navigation, as on the coach
      website, replacing the Phase 2 Payments page.
  19. Designed 2026-12-03 (static): design/harbor/client/screens-pay.* (Payments, ticked, the options, reported, a
      Canadian-dollar coach, opened from the email), the coach's Payments page with Reported paid and Confirm paid
      (payments-reported), and the email payment-reminder-batch34 (design only: not deployed until Batch 34 sends its
      Pay link).

  6a. A Pending lesson can be ticked and paid, whether it hasn't started or its attendance isn't recorded (follows
      from answer 5 and the Pending ruling, 2026-12-03).
  7. Lessons from before January 1 of last year are left off the family's page (owner, 2026-12-03, option a). The
     coach can't mark them paid (Batch 27), so a report could never be confirmed; the coach can still waive them.
  7a. Paid, waived and reported lessons from the last 90 days are shown, with Show older reaching back to whatever
     is still kept (settled lessons are deleted 16 months after settling) (owner, 2026-12-03, option a). Unpaid
     lessons are always shown, back to January 1 of last year.

Late cancellations (question 4; decided by the owner 2026-12-06, ADR-015 amended; built in Batch 36):
  A family's cancellation inside the coach's notice period may be charged at the skater's seat price (their share
  in a shared lesson), at the coach's discretion: it's unpaid until the coach marks it paid or waives it. It shows on
  the coach's Payments page with Mark paid and Waive, on the coach's Lessons page's Cancelled tab marked Cancelled
  late, and (once Batch 34 is built) on the family's Payments page. Any cancellation made in time, by anyone, and
  time off, is never charged: it's on the Cancelled tab and never appears on either Payments page.
  The wording stays "may incur" and "you may charge", since charging is the coach's choice. A family can still cancel
  late from My bookings; it may be charged.
  Batch 36 is its own batch, before Batch 34 (the coach's Lessons and Payments pages); Batch 34 then shows late
  cancellations on the family's page. Brings forward the coach's half of G-29.

  4e. On the family's Payments page a late cancellation shows as Owed ("Cancelled late"), as designed. If the coach
      waives it, it shows as Waived (owner, 2026-12-06).

Phase 2 (owner, 2026-12-03):
  A coach the family is no longer linked to: their prices can't be read once none of the family's skaters is that
  coach's accepted student, so their lessons can't be shown with an amount. It can't happen in MVP (removing a
  student is Phase 2); decide it with what removing a student means. Listed in docs/Open-Pending.md §3.
