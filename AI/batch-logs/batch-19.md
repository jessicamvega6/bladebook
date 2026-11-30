# Batch 19: The clash warning across coaches

**Started:** 2026-11-30 · branch `feature/batch-19-clash-warning` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**The clash warning across coaches** (G-22; ADR-025 d5; B7). On the family's booking pages, an open time that overlaps
the skater's lesson or pick with another coach is marked (*Overlaps Ben 7:30 AM* in place of its length), a clashing
pick in *Your picks* says *overlaps*, and the confirm pop-up lists every clashing date across the whole series, with
the banner *"N clashes with Ava's other lessons"* and the button *Book anyway · N lessons*. Booking still goes through.
Harbor: `design/harbor/client/screens-booking.js`, pages `book-confirm-two-coaches` and `book-confirm-many-clashes`.

- `core` (TDD): the booking page also returns the skater's lessons with every coach, from today to the end of stored
  seats (`Weeks.storeUntil`), read from the family's own seats through GSI1.
- `api-client`: a `skaterLessons` field on the booking page's response; no new route.
- `web`: the overlap check once, in `shared/logic/booking.ts`, tested; `Book.tsx` marks the times and picks and lists
  the clashes.

**Not in it:** travel time between rinks (Phase 3); telling the coach (ADR-025 f).

## Log

- **Ruled by the owner before building, 2026-11-30** (each as recommended):
  1. **C1, where the check runs.** On the family website, in the confirm pop-up before booking (ADR-025 d5 and the
     design), not in the booking response. ADR-025's testing line reworded to match.
  2. **C2, invited seats.** A seat the skater has only been invited to doesn't count until they say Go ahead; an
     accepted shared lesson does.
  3. **C3, time zones.** Each coach's local times are compared, since MVP coaches share one rink, as the shared-lesson
     invitation's check already does.
  ADR-025 decision 5 amended 2026-11-30 with all three.
