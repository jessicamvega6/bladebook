# Batch 39: the booking block

**Started:** 2026-12-24 · branch `feature/batch-39-booking-block` (off `feature/batch-38-late-payment-fee`) · back to the [implementation plan](../implementation-plan.md)

## Log

- **Ruled by the owner before building, 2026-12-24** (`FeatureDecriptions/Prevent Booking.md`, decisions 4, 48 and 49):
  1. **A blocked family with no upcoming lessons** is blocked, but the coach is sent nothing and asked nothing.
  2. **A blocked family can't accept an invitation** made before the block; they can still decline.
  3. **A skater approved while the family is blocked** gets the block and the coach's earlier answer.
  4. **The server side is built first.** The screens and the two emails wait for a Harbor design the owner has approved.
- **Built (server side), 2026-12-24:**
  - **Starting:** the 2am run blocks every skater of a family with a line past the coach's days; attendance recorded late
    does it in the same transaction. A block and the lines behind it are re-read just before the write.
  - **Refusing:** every booking's transaction checks the skater isn't blocked, for each date of a series, and checks a
    sibling or invited skater too. The family's own refusal is a 409, `BOOKING_PAUSED`. The share-check answers
    `bookable: false` and says nothing about why.
  - **Keep or cancel:** `GET /api/coach/booking-blocks`, and `POST` to `/keep` and `/cancel`. *Cancel* is one change
    batch, never charged, and can be sent again if it stops part-way.
  - **Lifting:** marking paid or waiving the last overdue line lifts the block in the coach's API; *Undo* on that line
    brings it back in one transaction. The run clears any block left with nothing overdue.
- **Decided while building:**
  - `bookingBlockedDays` is stored with the block, so what is overdue can still be worked out once the coach switches
    blocking off.
  - The run lists every coach, not only those with unpaid lines; otherwise a block left after a family's last payment
    would never be cleared.
  - `client-tenant` has a Deny on writing `bookingBlockedAt`. The design promised this, but nothing enforced it.
- **Checked by:** the full core, API, consumer, website and infra test suites. Nothing has run on dev.
- **Designed 2026-12-24** (approved by the owner; `design/harbor/README.md`), then ruled the same day: every blocked
  family sees one message, whether or not they've reported paying (decision 21); the coach's side names the skaters with
  their number of lessons, not the family (decision 42); the coach's email has one line per weekly series (decision 51).
  The message is built; the rest is the second part ([plan](../implementation-plan.md), row 39).
- **Built (the second part), 2026-12-24,** on `feature/batch-39-screens-and-emails`:
  - **Emails:** `coach-booking-paused`, from the 2am run, once per block; `lessons-cancelled-unpaid`, from the change
    notifier, once per *Cancel*. Both templates are live, and the run's role may send its one template.
  - **Names:** `api-coach` returns each skater's display name with their number of upcoming lessons, never the parent's.
  - **Screens:** the booking page's pause, the refusal on the results page and on an invitation, the share step's general
    message, and the coach's Payments banners, *Cancel*'s confirm, and the notes after lifting and *Undo*.
  - **The coach's rules card** (`FeatureDecriptions/Bookings:`; added by the owner): cancelling and paying share one card on
    both booking pages. The time zone is under the months; the booking-window and more-than-one-coach tips are gone.
- **Decided while building the second part:**
  - Only skaters the coach has approved are named: a waiting one can't book either way.
  - How often a series repeats, in the coach's email, comes from the dates left, as a family can make it less frequent.
  - If SES refuses the coach's email, it isn't tried again; the Payments banner still asks. Any other failure is retried.
  - A *Cancel* that stops part-way still emails the family about the lessons it cancelled.
- **Checked by:** the full core, API, consumer, website and infra test suites. The screens haven't been looked at in a
  browser, and nothing has run on dev.
- **To try on dev:** gate rows 13e–13f and 18a–18e; a 2am run that starts a block and one that clears it; a blocked
  skater's booking sent straight to the API; both emails, received and read.
