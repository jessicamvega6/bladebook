Prevent Booking
(Started 2026-12-14 by the owner. Being worked out by interview; nothing below is decided until it says so.)

What the owner asked for, 2026-12-14:
  A way to prevent booking.

Related, already decided (read before changing anything here):
  Only accepted skaters can book (ADR-033); a skater who stops being bookable while the family has the page open
    is handled in Bookings:.
  Removing a skater from the coach (docs/specs/phase-2/removing-a-skater.md).
  Rink registration number expiry: settled 2026-10-16 (Kim), docs/Open-Pending.md.

Decided by the owner, 2026-12-14:
  1. Booking is stopped automatically when a family's unpaid lessons pass a limit. Not a hand-set block, not a
     coach-wide pause.
  2. When a family is blocked, the coach chooses whether their already-booked lessons (including recurring
     series) are kept or cancelled.
  3. The limit: any outstanding balance owed to the coach that is more than 24 hours old blocks booking.
  4. The whole family is blocked, with that coach only. Their booking with other coaches is unaffected.
  5. The coach has an on/off switch for it, on by default, at sign-up and on the profile beside the late fee.
  6. Only the coach confirming payment lifts the block. A family's "reported as paid" (Family Pay Buttons.md)
     does not.
  7. What counts toward the balance: owed lessons (attended, unpaid), no-shows and charged late cancellations,
     and late fees (Late Fees.md). Pending lessons (past, no attendance recorded) don't count.
  8. MVP, not Phase 2. (Pulls work into the Minimum Viable Product, so it needs an ADR and a plan entry.)

Who or what is stopped from booking:
  Every skater in the family, with the coach they owe (decision 4).

What turns it on:
  An outstanding balance to that coach more than 24 hours old (decision 3).

What it stops, and what it leaves alone (new bookings, existing bookings, recurring series):
  (to be decided)

What the family sees:
  (to be decided)

What the coach sees, and how it's lifted:
  (to be decided)

Phase:
  MVP (decision 8).

Open:
  (filled in from the interview)
