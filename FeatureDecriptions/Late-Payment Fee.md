Late-Payment Fee
(Started 2026-12-14 by the owner. Being worked out by interview; nothing below is decided until it says so.)

What the owner asked for, 2026-12-14:
  A late fee the coach can turn on or off, and set the amount of.

Related, already decided (read before changing anything here):
  Missed-lesson fee (MF): one amount per block in the schedule editor, charged for a no-show or a cancellation
    inside the notice period; 0 means no charge, and there is no separate on/off setting (ADR-015 decision 2;
    Schedule Creater.md, "(MF)"; cancelation.md, "Late-cancellation and missed-lesson fee";
    docs/specs/phase-2/missed-lesson-fee.md).
  BladeBook never moves money; only the coach sets paymentStatus (ADR-003).

Decided by the owner, 2026-12-14:
  1. It's a late-payment fee: charged when a lesson stays unpaid too long. It is not the missed-lesson fee, which
     stays as it is.
  2. One on/off switch and one amount per coach, applying to all of the coach's lessons. Set at coach sign-up and
     changeable on the coach's profile.
  3. The coach also sets how many days after the lesson an unpaid lesson becomes late.
  4. The fee is charged once per late lesson. It doesn't repeat however long the lesson stays unpaid.
  5. MVP, not Phase 2. (Pulls work into the Minimum Viable Product: it needs a plan entry, and an ADR for its code and data-model
     parts only.)
  6. Families are warned in advance: the fee and the number of days before it applies are shown to them before
     it's charged. No email is sent when a fee is added.
  7. The coach can waive a late fee on Payments, as for any lesson.
  8. A paid late fee counts in gross on the financial page, with its own column in the breakdown.
  9. Shared lessons: each late family pays the full fee, not a share. It's a charge for that family's lateness.
  10. Its name is the late-payment fee, everywhere. "Late fee" stays the weekly unpaid reminder's label for a
      charged late cancellation (ADR-018). This file was renamed from "Late Fees.md" for it.
  11. Each late-payment fee is its own line on Payments, marked paid or waived on its own, apart from its lesson.
      (Replaced by decision 27.)
  12. Paying the lesson after its fee was added doesn't clear the fee: it stays owed until the coach marks it paid
      or waived. (Replaced by decision 27.)
  13. Families are warned on the booking page and in the payment-reminder email.
  14. Sign-up has no default: the coach must choose on or off.
  15. BladeBook sets no range on the amount or the time: each coach chooses their own.
  16. A late-payment fee never gets a late-payment fee of its own.
  17. Confirmed after a check: one fee per late line (decision 4), not one per family balance. The time is set in
      days. The lines that can become late are attended lessons, no-shows and charged late cancellations.
  18. The same number of days also sets when booking is blocked (Prevent Booking.md, decision 12). (Replaced by
      decision 25.)
  19. The days count from the lesson's end time, for every kind of line, a charged late cancellation included (if
      its line can carry the end time: see Open).
  20. Changing the amount or days, or switching the fee off, never touches fees already charged. Only later fees
      follow the new setting; the coach can waive old ones by hand.
  21. Wording, booking page: "Lessons unpaid 7 days after they end have a $10 late-payment fee, and booking with
      Dana pauses until they're paid." (The coach's days, amount and name filled in.)
  22. Wording, payment-reminder email: "If this is still unpaid on Mon, Dec 21, a $10 late-payment fee will be
      added and booking with Dana will pause until it's paid." (The date is the lesson's end plus the coach's days.)
  23. A charged late cancellation's end time is worked out from its CANCELLED# line's lessonDate, startTime and
      durationMinutes (architecture.md §5), so decision 19 needs no new field. (Found in the data model, not a
      ruling.)
  24. When the coach has blocking switched off, the booking-pause clause is dropped from both messages:
      booking page: "Lessons unpaid 7 days after they end have a $10 late-payment fee."
      reminder email: "If this is still unpaid on Mon, Dec 21, a $10 late-payment fee will be added."
  25. The late-payment fee and blocking are separate settings, each with its own switch and days (Prevent
      Booking.md, decision 22). When both are on they must use the same number of days, so decisions 21 and 22's
      one-date sentences still hold.
  26. Switched off, the fee has no amount and no days. Switched back on, its amount starts blank and its days
      follow the block's if the block is on, otherwise start blank (Prevent Booking.md, decision 26).
  27. The fee is added to the late lesson's cost, and the two are paid together, not as separate lines (owner,
      2026-12-14, replacing decisions 11 and 12, which said what the owner typed but not what was meant). A $50
      lesson that goes late is owed as $60, and marking it paid settles both.
  28. The coach can waive the fee alone, leaving the lesson owed at its own price ($60 back to $50). Waiving the
      lesson waives the whole amount. (Decision 7, read with decision 27.)
  29. The combined amount is shown split out, on the coach's Payments page and the family's Pay page:
      "$60.00 ($50.00 + $10.00 late-payment fee)".
  30. Decision 8 stands: gross includes the whole $60 once paid, and the financial breakdown shows the $10 in its
      own late-payment fee column.
  31. That column is titled "Late Payment fee" (owner, 2026-12-14; first "Late fee totals", changed the same day
      so it isn't confused with the weekly reminder's "late fee", decision 10).
  Answers to the spec's open questions (owner, 2026-12-14; docs/specs/mvp/late-payment-fee.md):
  32. Fees are added by a run at a set time, 2am Central Time (CT) each day, not to the minute. A line whose end
      plus the coach's days has passed by the run gets its fee then.
  33. An amount of $0.00, 0 days, or either left blank is refused. The amount is in the coach's sign-up
      currency. (Narrows decision 15: still no maximum.)
  34. Waiving the fee alone asks the coach to confirm and can't be undone, like waiving a lesson.
  35. Attendance recorded late: if the coach records attendance after the days have passed and the lesson is
      still unpaid, the fee is added at once, not at the next run.
  36. A family's own report of payment (Family Pay Buttons.md) doesn't stop the fee: until the coach confirms,
      the fee is still added.
  37. No-shows and late cancellations get no dated warning email in the MVP (the payment reminder goes only after
      a check-in). That's fine: the booking page warns every family.
  38. The weekly unpaid reminder shows a lesson with its fee split out, as Payments does (decision 29).
  39. Undo on a lesson paid with its fee sets everything back to how it was: owed again, fee included.
  40. The fee is stored on the seat (and on a chargeable cancellation line), amending ADR-031 decision 7 for
      this one value, as the spec's question 9 suggested. This is a data-model change, so it needs an ADR:
      written as docs/adr/ADR-035-late-payment-fee-and-booking-block.md, decisions 1 to 3.
  41. The 2am run is in Central Time for every coach, whatever their own time zone (3am Eastern, midnight
      Pacific).
  42. Wording, waiving the fee alone (owner, 2026-12-14, as Claude suggested; settles the wording left open by
      decision 34). A link beside the split-out amount on Payments: "Waive $10 fee". Its confirmation:
        "Waive the $10.00 late-payment fee?
        Mia's lesson will still be owed at $50.00.
        This can't be undone."
        Buttons: "Waive fee" and "Go back".

What it's charged for:
  An attended lesson, no-show or charged late cancellation left unpaid more than the coach's chosen number of days
  after it (decisions 3, 17), once per line (decision 4).

Where the coach turns it on and sets it:
  Coach sign-up and the coach's profile (decision 2).

How much, and how it's worked out:
  The coach's one amount, in full, once per late lesson, for every late family in a shared lesson (decisions 2, 4, 9).

What the family is told, and when:
  Warned in advance on the booking page and in the payment-reminder email (decisions 6, 13). No email when it's added.

On the coach's Payments page, reminders and the financial page:
  Added to the lesson's cost and paid with it (decision 27), and shown split out on Payments, the Pay page and
  the weekly unpaid reminder (decisions 29, 38). The fee alone can be waived (decisions 28, 34). Counted in gross,
  with its own "Late Payment fee" column (decisions 30, 31).

Phase:
  MVP (decision 5).

Open:
  (none)
