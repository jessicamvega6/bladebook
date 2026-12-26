Coach Payment Section on Dashboard
*Matches the Harbor design. The design is the source of truth.*

shows a list of students who had lessons by date range. Opens on every unpaid lesson (the last year, up to today). Buttons above the dates fill the range in one tap: Today, This week (Sunday to Saturday), This month and All unpaid; the coach can still type any dates. 
The coach will need the following abilities:
 To mark the lesson as paid. 
 To send a payment reminder. phase 2
 to mark a payment as waived.
 to filter by unpaid *(Design: an Unpaid / All switch.)*
 *Design: to undo a paid lesson back to unpaid. A waived lesson is final: no Undo, and Waive always asks first ("Waive this lesson? … This can't be undone.").*
 *Late-payment fee (see Late-Payment Fee.md):* a "Waive $10 fee" link beside a split-out amount waives the late-payment fee alone, after a confirmation ("Waive the $10.00 late-payment fee? … This can't be undone."; Waive fee / Go back). Like waiving a lesson, it's final: no Undo. The lesson stays owed at its own price.
 *Undo on a payment that counted in a year that has closed asks first ("Undo a payment from 2025?" — "2025 is closed, so its figures won't change. Undoing this takes $50 off 2026's figures, in this month."; Cancel / Undo payment). Other paid lessons undo at once. See Coach Financial Page.md.*
 *Batch 27: lessons from over a year back (dated before January 1 of last year, in the coach's time zone) are view only. They're listed with their status, but can't be marked paid, undone or have how they paid changed. A paid one shows "View only" where Undo would be (hover: "Lessons from before January 1, 2025 can be viewed but not changed."), and how they paid shows without Change. This year's and last year's lessons stay editable. See Coach Financial Page.md. Design: payments-view-only.html.*
 *An old unpaid lesson can still be waived (it asks first, as always), so it can be settled and leaves the Monday unpaid email. Its row shows Waive alone, with no Mark paid.*
 To record how the client paid. The coach enters this.
   *Design: payments-mark-paid.html; how they paid shows under each Paid badge and can be changed.*

How the client paid:
 The options are the payment types the coach has switched on in their profile (each type has its own switch),
   plus Other. A coach with only Cashapp switched on sees Cashapp and Other; a coach with none switched on sees only
   Other. Cash appears only when the coach has switched it on. No other types are added; cheques and Interac
   e-transfer are Other.
 Picking Other opens an optional box, "What did they use?" (e.g. Zelle or a check), up to 40 characters. It's kept
   only with Other: picking another type, undoing the payment or waiving clears it. The table and the confirmation
   show it as "Other: Zelle", and Change opens with it filled in. (Harbor payments-mark-paid-other.html)
 No tick icon above the dialog's title.
 Optional when marking paid, editable afterwards, and seen only by the coach. A waived lesson has none.

Waiving a lesson:
 A coach can forgive a charge — illness, a family emergency, a rink closure — and the
   dashboard gets a "mark as waived" action alongside "mark as paid". Waiving decides that money was never owed;
   it is not a refund.

Currency:
 Changing currency is Phase 2. Once it is allowed, a coach who moves from US dollars (USD) to Canadian dollars
   (CAD) has outstanding lessons in both, and the dashboard must show each lesson in its own currency and must
   not add a mixed list into a single total.

 Open questions are tracked in docs/Open-Pending.md §3.

*Design (payments-empty.html, payments.html, payments-all.html):*
  From and To dates come first; nothing is listed until both are set.
  Figures: unpaid total, no-shows (and how much of that is unpaid), lessons not recorded (with a link to Lessons),
  and paid total.
  Table: skater and family, lesson day and time, attendance, amount, payment status, and Waive and Mark paid (or Undo).
  A lesson with no attendance recorded is highlighted.
  A no-show shows what that skater owes (their share; the full price unless the lesson is shared) until it's marked paid or waived. Upcoming lessons aren't listed until they've
  happened. Amounts are in the coach's currency.
  "Send reminders" button, disabled and tagged Phase 2.
  How a lesson was paid is shown in one format, whoever recorded it: method · date ·
    action, under the badge that says who. Paid (the coach marked it): "Venmo · Oct 14 · Change" ("Oct 14 · Add how
    they paid" when no method was picked; no action on a view-only lesson). Reported paid (the family says so, Batch 34):
    "Venmo · Oct 14 · by the family", with Confirm paid, whose how-they-paid box starts on the reported method. Other
    shows "Other: Zelle" when the coach typed what was used, and just "Other" from a family. The family's own page
    uses the same form for its reports ("Venmo · Oct 14 · Undo"); families never see how the coach recorded a payment.
  *Batch 36:* a lesson a family cancelled **inside the notice
    period** appears here, unpaid at the skater's seat price, with Mark paid and Waive like any other. Charging it is
    the coach's choice: Mark paid if they charge, Waive if they don't. A lesson cancelled in time never appears on
    Payments.
  In a shared lesson each skater has their own row, with their own
  share of the price, attendance and payment status. Marking one skater paid or waived doesn't change the other.
  A late lesson's amount includes its late-payment fee,
    shown split out: "$60.00 ($50.00 + $10.00 late-payment fee)". Mark paid settles both.
  When a family is blocked (see Prevent Booking.md), a banner asks
    "Rossi family: booking paused for an unpaid balance. Keep or cancel their 2 upcoming lessons?" (Keep lessons /
    Cancel lessons) until answered or the block lifts. Cancel asks to confirm first ("This can't be undone."); after a
    Cancel answer, a note tells the coach the cancelled lessons can't be brought back. Wording: Prevent Booking.md d42.
 
