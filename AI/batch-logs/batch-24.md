# Batch 24: the rest of repeating bookings

**Started:** 2026-12-23 · branch `feature/batch-24-repeating-bookings` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**The rest of repeating bookings** (G-20): refuse a key seen again with a different request, and ask about a series an
earlier attempt booked that a resubmission drops (ADR-MASTER §7). *The coach's day view doesn't show how often a series
repeats now after a* Make it less frequent *(owner, 2026-12-06): dropped.* *Designed*
(`design/harbor/client/screens-booking.*`: `book-result-resubmit`).

## Log

- **Ruled by the owner before building, 2026-12-23:**
  1. **The key's record is its own item in the family's partition**, `BOOKREQUEST#<idempotencyKey>`: a hash of the
     request, kept 30 days, written before the first date. The booking marker is written last, so it would miss a try
     that died part-way.
  2. **The card warns when a lesson is inside the notice period**, naming it, in the Change page's words. *Cancel them*
     is still one tap. The design has no warning.
  3. **After a server or connection error the result page no longer says nothing was booked**: it says it couldn't
     confirm the booking and that some lessons may have been booked. A plain refusal still says nothing was booked.
  4. **Built off `docs/plan-2026-12-20`** (PR #172), not fresh `main`.
- **Built, 2026-12-23** (tests first in `core/`):
  - **The key** (`BookingRequest.fingerprint`, `BookingRepository.claimKey`, `BookingService`): one conditional write
    after every check that refuses a request, so a refused request leaves its key free. A different request with the
    same key gets 409 and books nothing. The share code is part of the hash. No role, event or allowlist change.
  - **`requestKey` on My bookings' series**: the key of the family's own request that booked it, never another
    family's. Header repair runs in the same call, so a series whose header was never written has one to cancel.
  - **The result page** (`family/earlierAttempts.ts`, `DroppedCard` in `family/pages/Book.tsx`): failed repeating
    requests are kept in the tab's session storage (IDs, dates and times). When a later booking with the same coach
    for the same skater goes through, a series one of them booked that it leaves out is asked about, once.
  - **Checked by:** six new `core/` tests, one new `api-client` test, five new website tests. The existing API retry
    test sent a shorter request with the old key, which is now refused; it resends the same request.
- **Worth knowing:**
  - Only repeating bookings are asked about, as the feature note says. A single lesson a failed attempt booked shows on
    My bookings with no question.
  - Closing the tab forgets the failed attempt; the lessons still show on My bookings.
- **To try on dev:** a repeating booking whose answer is lost (go offline just after *Book*), then a booking without one
  of its days: the card, *Keep them*, and *Cancel them* with a lesson under 24 hours away.
