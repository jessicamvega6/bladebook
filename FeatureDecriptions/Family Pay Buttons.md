Family Pay Buttons
(Batch 34. Started 2026-11-16 as option 1 of two; reworked by the owner 2026-12-03. BladeBook still never moves
money: the family pays the coach in the coach's own app, ADR-003.)

Decided by the owner, 2026-12-03:
  Where: pay buttons in the payment-reminder email, and a Pay button on the family website.
  What's owed: each lesson's seat price (the skater's share), unless the lesson was cancelled outside the notice
    period. So a late cancellation owes its seat price too.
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

Late cancellations (question 4; decided by the owner 2026-12-06, ADR-015 amended):
  A family's cancellation inside the coach's notice period is owed at the skater's seat price (their share in a
  shared lesson). It shows on the family's Payments page as Owed ("Cancelled late"), on the coach's Payments page with
  Mark paid and Waive, and stays in the main list of the coach's Lessons page. A cancellation made in time is never
  charged: it sits in a separate Cancelled section of the Lessons page and never appears on either Payments page.
  This brings forward the coach's half of G-29 (showing cancellations afterwards), which was Phase 2.

Still open (owner, 2026-12-06):
  4a. Which cancellations go in the Lessons page's Cancelled section: the family's only, or the coach's own cancels
      and time off as well?
  4b. The cancel pop-ups and the coach's late-cancellation email say a fee "may" be charged. Change them to say the
      lesson will be charged (for example "Inside the 24-hour notice period. Coach Dana will charge $50.")?
  4c. Can a family still cancel late from My bookings, knowing it's charged, or should a late cancel need the coach?
      (Today a family can cancel any lesson until it starts.)
  4d. Is this Batch 34, or its own batch before it? The Lessons and Payments changes are useful without the family's
      Pay page.

Phase 2 (owner, 2026-12-03):
  A coach the family is no longer linked to: their prices can't be read once none of the family's skaters is that
  coach's accepted student, so their lessons can't be shown with an amount. It can't happen in MVP (removing a
  student is Phase 2); decide it with what removing a student means. Listed in docs/Open-Pending.md §3.
