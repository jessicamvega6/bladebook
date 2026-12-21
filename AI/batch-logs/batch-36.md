# Batch 36: cancelled lessons on the coach's Lessons and Payments pages

**Started:** 2026-12-21 · branch `feature/batch-36-cancelled` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

Lessons gets two tabs sharing its date range: **Attendance**, only lessons that took place, and **Cancelled**, every
cancellation in the range whatever cancelled it, late ones marked *Cancelled late*, in date order, 50 to a page with
Previous and Next. Payments shows only late cancellations, unpaid at the skater's seat price (their share in a shared
lesson), with *Mark paid* and *Waive*; the wording stays "may". The `CANCELLED#` line gains a payment status, paid date
and how paid like a seat's, and keeps no expiry while unpaid; `PaymentService` and the financial figures count a paid
late cancellation like a paid lesson (ADR-015 and ADR-MASTER "Charges", amended 2026-12-06; design
`design/harbor/coach/screens-cancelled.*`). Brings forward the coach's half of G-29.

**Found before building (2026-12-21):** a `CANCELLED#` line records no lateness, no payment fields and no expiry; its
key sorts by when it was cancelled, not by lesson date; `sched-unpaid-reminder` reads every GSI3 item as a seat; a
time off and a special schedule are both recorded as a date-override schedule change.

## Log

- **Ruled by the owner before building, 2026-12-21:**
  1. **ADR-015's 2026-12-06 amendment stands.** A family's late cancellation (`cancelledBy = CLIENT`, inside the
     notice period) is charged at the skater's seat price, their share in a shared lesson; `missedLessonFeeMinor` isn't
     used for it. ADR-MASTER's "Charges" rule and its late-leave line, which still named the fee, are corrected.
  2. **No separate "late" or "chargeable" value on the line, for now.**
  3. **No retroactive charges.** Lines written before Batch 36 are never charged.
  5. **The weekly unpaid email loses its total** and says nothing about late cancellations. Unpaid late cancellations
     count in the *Unpaid* figure on Payments and Today.
  4. **The cause labels as drawn**, *Time off: <its name>* included. A time off's name is on its schedule record, not on
     the cancellation, and that record goes when the coach deletes it or 30 days after its last day; so a lesson
     cancelled by a time off saves the time off's name on its line when it's cancelled.
  6. **A paid or waived late cancellation expires 16 months after it's settled**, like a paid or waived seat
     (`expiresAt`; the table deletes it and `consumer-ttl-archiver` keeps it in the archive). Every other
     cancellation line keeps no expiry, as before.
  5 and 7 (owner): **a static Harbor design first** for the weekly unpaid email without its total, and for paid late
     cancellations on the financial page and in its download.
- **Ruled by the owner on the designs, 2026-12-21:**
  5. **The weekly unpaid email without its total is approved** (`coach-unpaid-weekly-batch36`, design only until this
     batch sends it).
  7. **The financial page shows nothing extra for late cancellations:** a paid one is in that month's gross, and isn't
     counted as a paid lesson. **The download gets its own column**, *Late cancellations paid*, in the month of the
     lesson, already in gross (`finances-late-cancel`, `finances-export-late-cancel`).
