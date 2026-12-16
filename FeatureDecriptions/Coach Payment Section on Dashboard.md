Coach Payment Section on Dashboard
*Updated 2026-10-12 to match the Harbor design. The design is the source of truth.*

shows a list of students who had lessons by date range. Makes the coach select a date range before the list appears. 
The coach will need the following abilities:
 To mark the lesson as paid. 
 To send a payment reminder. phase 2
 to mark a payment as waived.
 to filter by unpaid *(Design: an Unpaid / All switch.)*
 *Design: to undo a ~~paid or waived~~ paid lesson back to unpaid. A waived lesson is final: no Undo, and Waive always asks first ("Waive this lesson? … This can't be undone."). Ruled by the owner 2026-11-09 (R7).*
 *Added 2026-12-14 (owner; Late-Payment Fee.md d28, d34, d42):* a "Waive $10 fee" link beside a split-out amount waives the late-payment fee alone, after a confirmation ("Waive the $10.00 late-payment fee? … This can't be undone."; Waive fee / Go back). Like waiving a lesson, it's final: no Undo. The lesson stays owed at its own price.
 *Ruled 2026-11-16 by the owner: Undo on a payment that counted in a year that has closed asks first ("Undo a payment from 2025?" — "2025 is closed, so its figures won't change. Undoing this takes $50 off 2026's figures, in this month."; Cancel / Undo payment). Other paid lessons undo at once. See Coach Financial Page.md.*
 *Decided 2026-11-15 by the owner, built in Batch 27: lessons from over a year back (dated before January 1 of last year, in the coach's time zone) are view only. They're listed with their status, but can't be marked paid, ~~waived,~~ undone or have how they paid changed. A paid one shows "View only" where Undo would be (hover: "Lessons from before January 1, 2025 can be viewed but not changed."), and how they paid shows without Change. This year's and last year's lessons stay editable. See Coach Financial Page.md. Design: payments-view-only.html.*
 *Ruled 2026-11-16 by the owner: an old unpaid lesson can still be waived (it asks first, as always), so it can be settled and leaves the Monday unpaid email. Its row shows Waive alone, with no Mark paid.*
 To record how the client paid (added 2026-10-07 from talking with Kim). The coach enters this.
   *Design: payments-mark-paid.html; how they paid shows under each Paid badge and can be changed.*

How the client paid:
 The options come from the payment types on the coach's profile, plus "Other". ~~There is no free text.~~
   *Decided by the owner 2026-11-12:* picking Other opens an optional box, "What did they use?" (e.g. Zelle or a
   check), up to 40 characters. It's kept only with Other: picking another type, undoing the payment or waiving
   clears it. The table and the confirmation show it as "Other: Zelle", and Change opens with it filled in. Seen
   only by the coach, like the rest of how they paid. *(ADR-003 d4, amended 2026-11-12; Harbor
   payments-mark-paid-other.html)*
   *Also 2026-11-12:* no tick icon above the dialog's title.
 Only the payment types on the coach's profile are listed, plus Cash if the coach turned on "I accept cash".
 e.g. a coach with only a Cashapp handle sees Cashapp and Other.
 Optional when marking paid, editable afterwards, and seen only by the coach. A waived lesson has none.
 *(Decided 2026-10-12, ADR-003 d4.)*

 *Moved from ADR-003 on 2026-11-08:*
 *Amended 2026-10-09, decided by the owner 2026-10-07 from talking with Kim:* the coach chooses how the client
   paid on the payment dashboard. ~~The options are the payment handles the coach has filled in on their profile
   (ADR-016 decision 7), plus Other. A coach with only a Cashapp handle sees Cashapp and Other; a coach with no
   handles sees only Other.~~ *Replaced by the later 2026-10-12 ruling below.* ~~There is no free text: a payment that matches no handle is Other.~~
   *Changed 2026-11-12:* a payment that matches no type is still Other, now with an optional note of what it was (above).
 *Amended 2026-10-12, decided by the owner:* Cash is not a fixed option. It's a payment type the coach turns on
   at sign-up or on their profile, and it appears in the list only when it's on. No other types are added;
   cheques and Interac e-transfer are Other. How-paid is optional when marking a lesson paid, editable afterwards,
   and seen only by the coach. A waived lesson has none.
 *Amended 2026-10-12, later, decided by the owner:* the how-paid options are the payment types the coach has
   switched on, plus Other. Each type has its own switch (ADR-016 decision 7, amended the same day), which
   replaces "Show my payment handles". *Ruled by the owner 2026-11-09.* The options are the types switched on, plus Other: a coach with only Cashapp
   switched on sees Cashapp and Other; a coach with none switched on sees only Other.
 *(from ADR-003 Status and §4 amendments of 2026-10-09 and 2026-10-12, moved 2026-11-08)*

Waiving a lesson:
 *Amended 2026-08-30.* A coach can forgive a charge — illness, a family emergency, a rink closure — and the
   dashboard gets a "mark as waived" action alongside "mark as paid". Waiving decides that money was never owed;
   it is not a refund.
 *(from ADR-003 §4, amendment 2026-08-30, moved 2026-11-08)*

Currency:
 Changing currency is Phase 2. Once it is allowed, a coach who moves from US dollars (USD) to Canadian dollars
   (CAD) has outstanding lessons in both, and the dashboard must show each lesson in its own currency and must
   not add a mixed list into a single total.
 *(from ADR-003 Open, "Currency", moved 2026-11-08)*

 Open questions are tracked in docs/Open-Pending.md §3.

*Design (payments-empty.html, payments.html, payments-all.html):*
  From and To dates come first; nothing is listed until both are set.
  Figures: unpaid total, no-shows (and how much of that is unpaid), lessons not recorded (with a link to Lessons),
  and paid total.
  Table: skater and family, lesson day and time, attendance, amount, payment status, and Waive and Mark paid (or Undo).
  A lesson with no attendance recorded is highlighted.
  A no-show shows what that skater owes (their share; the full price unless the lesson is shared) *(owner, 2026-11-12)* until it's marked paid or waived. Upcoming lessons aren't listed until they've
  happened. Amounts are in the coach's currency.
  "Send reminders" button, disabled and tagged Phase 2.
  *Decided by the owner 2026-12-06:* how a lesson was paid is shown in one format, whoever recorded it: method · date ·
    action, under the badge that says who. Paid (the coach marked it): "Venmo · Oct 14 · Change" ("Oct 14 · Add how
    they paid" when no method was picked; no action on a view-only lesson). Reported paid (the family says so, Batch 34):
    "Venmo · Oct 14 · by the family", with Confirm paid, whose how-they-paid box starts on the reported method. Other
    shows "Other: Zelle" when the coach typed what was used, and just "Other" from a family. The family's own page
    uses the same form for its reports ("Venmo · Oct 14 · Undo"); families never see how the coach recorded a payment.
  *Decided by the owner 2026-12-06 (Batch 36; ADR-015 amended):* a lesson a family cancelled **inside the notice
    period** appears here, unpaid at the skater's seat price, with Mark paid and Waive like any other. Charging it is
    the coach's choice: Mark paid if they charge, Waive if they don't. A lesson cancelled in time never appears on
    Payments.
  *Added 2026-10-13 (ADR-031 decisions 7 and 14):* in a shared lesson each skater has their own row, with their own
  share of the price, attendance and payment status. Marking one skater paid or waived doesn't change the other.
  *Added 2026-12-14 (owner; Late-Payment Fee.md d27, d29):* a late lesson's amount includes its late-payment fee,
    shown split out: "$60.00 ($50.00 + $10.00 late-payment fee)". Mark paid settles both.
  *Added 2026-12-14 (owner; Prevent Booking.md d9, d32, d40, d41, d42):* when a family is blocked, a banner asks
    "Rossi family: booking paused for an unpaid balance. Keep or cancel their 2 upcoming lessons?" (Keep lessons /
    Cancel lessons) until answered or the block lifts. Cancel asks to confirm first ("This can't be undone."); after a
    Cancel answer, a note tells the coach the cancelled lessons can't be brought back. Wording: Prevent Booking.md d42.
 
