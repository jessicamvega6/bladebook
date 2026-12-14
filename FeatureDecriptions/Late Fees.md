Late Fees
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
  5. MVP, not Phase 2. (Pulls work into the Minimum Viable Product, so it needs an ADR and a plan entry.)

What it's charged for:
  A lesson left unpaid more than the coach's chosen number of days after it (decision 3), once (decision 4).

Where the coach turns it on and sets it:
  Coach sign-up and the coach's profile (decision 2).

How much, and how it's worked out:
  (to be decided)

What the family is told, and when:
  (to be decided)

On the coach's Payments page, reminders and the financial page:
  (to be decided)

Phase:
  MVP (decision 5).

Open:
  (filled in from the interview)
