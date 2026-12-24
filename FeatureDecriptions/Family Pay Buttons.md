Family Pay Buttons
(Batch 34. BladeBook never moves money: the family pays the coach in the coach's own app.)

Decisions:
  Where: pay buttons in the payment-reminder email, and a Pay button on the family website.
  What's owed: each lesson's seat price (the skater's share), unless the lesson was cancelled outside the notice
    period. So a late cancellation owes its seat price too.
    *Late-payment fee (Late-Payment Fee.md, Prevent Booking.md):* a late lesson's amount
      includes any late-payment fee, shown split out: "$60.00 ($50.00 + $10.00 late-payment fee)". A family's report
      of payment neither stops the fee being added nor lifts a booking block; only the coach's marking does.
  The Pay page: the family's unpaid lessons up to and including today, each with a checkbox once it has started.
    Ticking one adds it to the total.
  Pay: shows the payment options the coach has turned on. Choosing one
    1. opens that payment app with the amount filled in, and
    2. records, on each ticked lesson, that the family reported it paid, when, and with which option.
  Reported, not paid (answer 1): the tap writes reportedAsPaid, reportedVia and reportedPaidAt on each lesson. It
    never sets paymentStatus: only the coach's confirmation does that, so the coach's figures stay the coach's.
  Undo (answer 2): the family can take back their own report at any time until the coach marks the lesson paid or
    waives it. No time limit.
  The coach (answer 3): sees a "reported as paid" indicator on the Payments page and confirms it, which sets
    paymentStatus. No email to the coach about it.
  No receipt email to the family (answer 3).
  Unpaid history is shown to the family.

Also decided:
  15. Report on the tap: the report is saved, then the app opens. No "Done, I paid" step: families who leave for
      Venmo often don't come back, and a wrong report changes nothing the coach relies on, can be undone, and the
      coach checks their own app before confirming. Back on the Pay page each reported lesson shows "Reported as
      paid with Venmo · Dec 3 · Undo" instead of a checkbox. Cash saves the report with no app to open.
  Undo after the coach confirms: once the coach has confirmed a lesson paid, the family's Undo goes away; the
      coach's record stands.
      If the coach undoes their own Mark paid, the family's report comes back, with Undo.

Permissions:
  Reading: the family already reads its own lessons through GSI1 (every field: attendance in seatStatus, and
    paymentStatus) and the coach's prices (priceMinor, shareCount) while one of its skaters is the coach's accepted
    student. The coach's payment note (paymentInstructions) is shown in the Pay dialog, so it joins the family read
    allowlist, for approved families only; that is part of the client-tenant role. A lesson with a coach the family is no
    longer linked to has no readable price.
  Writing: the report fields on the family's own lessons, in the coach's partition, behind the write link check
    (ADR-MASTER §16, the write link check: the lesson is the family's own), with a condition (still unpaid, already started, not from before last
    year). The database can't limit a write by family or by time, so another family's lesson, a waived or paid one,
    and one that hasn't started are refused in code and covered by its tests. The gate tests on dev cover the note:
    readable by an approved family, refused to a waiting one.

More decisions:
  5. A lesson later today is listed as Pending. It has no checkbox until it starts, so a lesson can't be paid in advance.
  6. A lesson that has started with no attendance recorded is listed as Pending too.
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
      ticked. The email goes when the coach checks the skater in, so if it's opened before the lesson starts, the page
      says the lesson can be paid for once it starts.
  16a. The email is still sent when the family reported the lesson paid before attendance was recorded: only the
      coach's marking it paid or waived stops it.
  17. The family can tick other lessons there too.
  18. Built after all the other ready batches. Payments joins the family website's top navigation, as on the coach
      website, replacing the Phase 2 Payments page.
  19. Designed (static): design/harbor/client/screens-pay.* (Payments, ticked, the options, reported, a
      Canadian-dollar coach, opened from the email), the coach's Payments page with Reported paid and Confirm paid
      (payments-reported), and the payment-reminder email with its Pay button.

  6a. A lesson that has started can be ticked and paid while it's still Pending because its attendance isn't recorded.
  7. Lessons from before January 1 of last year are left off the family's page. The
     coach can't mark them paid (Batch 27), so a report could never be confirmed; the coach can still waive them.
  7a. Paid, waived and reported lessons from the last 90 days are shown, with Show older reaching back to whatever
     is still kept (settled lessons are deleted 16 months after settling). Unpaid
     lessons are always shown, back to January 1 of last year.

Late cancellations (question 4; Batch 36):
  A family's cancellation inside the coach's notice period may be charged at the skater's seat price (their share
  in a shared lesson), at the coach's discretion: it's unpaid until the coach marks it paid or waives it. It shows on
  the coach's Payments page with Mark paid and Waive, on the coach's Lessons page's Cancelled tab marked Cancelled
  late, and on the family's Payments page. Any cancellation made in time, by anyone, and
  time off, is never charged: it's on the Cancelled tab and never appears on either Payments page.
  The wording stays "may incur" and "you may charge", since charging is the coach's choice. A family can still cancel
  late from My bookings; it may be charged.
  Batch 36 is its own batch, before Batch 34 (the coach's Lessons and Payments pages); Batch 34 then shows late
  cancellations on the family's page.

  4e. On the family's Payments page a late cancellation shows as Owed ("Cancelled late"), as designed. If the coach
      waives it, it shows as Waived.

Phase 2:
  A coach the family is no longer linked to: their prices can't be read once none of the family's skaters is that
  coach's accepted student, so their lessons can't be shown with an amount. It can't happen in MVP (removing a
  student is Phase 2); decide it with what removing a student means. Listed in docs/Open-Pending.md §3.
