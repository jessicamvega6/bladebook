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
- **Built, 2026-12-21** (`feature/batch-36-cancelled`; tests first throughout):
  - **The line** keeps a family's late cancellation owed: `paymentStatus = UNPAID` when it's written, so it's on GSI3,
    decided once from the notice period then (ruling 2). A staying family's *Cancel, no charge* is never owed. A line
    cancelled by a time off keeps the time off's name (ruling 4).
  - **The Cancelled tab:** `GET /api/coach/lessons/cancelled?from&to&page`. Every executed line in the range, joined to
    its header for the cause, in lesson-date order, 50 to a page. The coach's cancel of a day or the rest of a week is
    saved as time off named "Cancelled" (I35), so its cause reads from the batch (`DAY`/`WEEK`) as *You cancelled it*.
    Lines from before this batch that a time off cancelled have no name, so they read *Schedule change*.
  - **Payments:** an owed line is a row at the share its line saved, with *Cancelled late*, when and the notice. Mark
    paid, Waive and Undo work as for a lesson; the write names the line (`lateCancelKey`). Undo of a closed year's
    payment writes a `PAYCORRECTION#` that takes the amount off but no lesson. Settling sets `expiresAt` 16 months on;
    an undo removes it (ruling 6). It's owed from the moment it's cancelled, so it can show before the lesson's time.
  - **Today:** the unpaid figure counts every owed line still unpaid. **`sched-unpaid-reminder`** skips lines: the
    weekly email lists lessons only, and no longer sends a total (ruling 5). `coach-unpaid-weekly` is the approved
    no-total design; the design-only `-batch36` copy is gone.
  - **The financial figures:** a paid line counts in gross in the month of its lesson, never as a paid lesson; last
    year's paid this year counts in *Paid in … for … lessons*. The download's sixth column, *Late cancellations paid*, is
    an amount, like the columns before it. Closed years' saved figures keep it (`lateGross`; none in years saved
    before).
  - **Web:** Lessons has *Attendance* and *Cancelled · N* beside the date range; Payments shows the late rows.
  - **Permissions:** none changed. The family's role already writes any attribute in its linked coach's partition;
    the coach's role reads and writes its own. No event rule matches a `CANCELLED#` change, so settling one sends
    nothing; `consumer-ttl-archiver` archives an expired line like any item.
  - **Left for later:** the Batch 38 weekly email design (`coach-unpaid-weekly-batch38`) still shows a total; it should
    lose it too when Batch 38 is designed again. The family's own cancellation history is still Phase 2 (G-29).
  - **To try on dev:** a family's late cancel shows on Payments, Today and the Cancelled tab; mark it paid and check its
    `expiresAt`; the Monday email lists no late cancellation and has no total; the download's new column.
