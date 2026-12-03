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

Still open (owner):
  4. Late cancellations: shown on the coach's Payments page too? Always the seat price, or ADR-015's missed-lesson
     fee? Should the cancel pop-ups change from "may incur" to "will be charged $X"?
  5. List a lesson later today before it starts (paying in advance)?
  6. Past lessons with no attendance recorded: listed as owed (recommended: yes)? And lessons with a coach the
     family is no longer linked to: left off, since their price can't be read?
  7. Lessons from before January 1 of last year: left off the family's list?
  8. Waived lessons, and ones the coach already marked paid: never listed?
  9. Checkboxes start all ticked, or all unticked?
  10. One section per coach, each with its own total and Pay button?
  11. Several skaters with one coach: one list and one total for that coach?
  12. Cash ("I paid cash", report only) and Other as options?
  13. A note with the payment where the app allows one (Venmo), e.g. "BladeBook: Mia, Oct 12 and Oct 19"?
  14. Coaches charging in Canadian dollars: hide Venmo and Cash App (US only)?
  16. The email's buttons: (a) open the app only, (b) open the Pay page with that lesson ticked, or (c) both?
  17. The email's buttons: this lesson only, or everything owed to this coach?
  18. When to build it, and does the family Payments page (Phase 2) become this Pay page, reached from Home?
  19. A Harbor design once answered?
