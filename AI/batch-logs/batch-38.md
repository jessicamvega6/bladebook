# Batch 38: the late-payment fee

**Started:** 2026-12-23 · branch `feature/batch-38-late-payment-fee` · back to the [implementation plan](../implementation-plan.md)

## Log

- **Ruled by the owner before building, 2026-12-23** (`FeatureDecriptions/Late-Payment Fee.md`, decisions 44–46):
  1. **Only lessons that end after the fee was switched on can get it.** Switching it off and on again starts this over.
  2. **A lesson priced at $0 gets the fee like any other**; the coach can waive it.
  3. **A payment reminder for attendance recorded late** drops the dated warning and shows the amount split out.
- **Built, 2026-12-23:**
  - **Settings:** the *Late payments* section at sign-up (the coach must choose the fee; the booking pause starts on at 1
    day) and on Profile → Payments, with one days field when both are on, the pause's acknowledgement box, and the exact
    sentences families will see. Existing coaches have both off.
  - **The 2am run** (`LatePaymentJob`, `sched-late-payment`): adds the fee once. Its role can name only the fee's
    attributes and the payment status its condition checks, and it sends no email. It pages after two missed nights.
  - **Attendance recorded late** adds the fee in the same transaction.
  - **Paying and waiving:** *Mark paid* and *Waive* cover the lesson and its fee; *Waive $10 fee* asks first and is final;
    *Undo* brings both back. Paying or waiving from a page that didn't show the fee yet is refused, as is a family's
    report whose total has changed.
  - **Families** see the amount split out on their Payments page, and the coach's terms on the booking pages.
  - **The financial page and its download** have a *Late Payment fee* column.
  - **The payment reminder and the Monday unpaid email** are given the warning and the split amount.
- **Emails, approved by the owner 2026-12-23:** the designs drawn for this batch are now the live `payment-reminder` and
  `coach-unpaid-weekly`. The reminder also shows the split amount when attendance was recorded late (ruling 3), which
  wasn't drawn.
- **Checked by:** the full core, API, consumer, website and infra test suites; the payment, financial, sign-up and profile
  pages looked at with sample data. Nothing has run on dev, and no email has been sent through SES.
- **Worth knowing:**
  - The booking pause is saved and families are told about it, but nothing pauses until Batch 39.
  - The acknowledgement box isn't in the Harbor design; it uses the wording of Prevent Booking.md, decision 47.
- **To try on dev:** the gate tests (the read allowlist changed: `022-5c`); a 2am run that adds a fee, then the same run
  again; the run's role; *Waive fee*; a family paying a lesson with its fee; the reminder and Monday emails.
