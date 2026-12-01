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
- **Built, 2026-11-30:**
  - `core`: `BookingService.page` reads the family's seats once, from the window's first day to `Weeks.storeUntil`
    (about 14 months), leaving out invited seats (`lessonsOnly`). `familyLessons` stays as it was (this coach, every
    skater, inside the window); the new `skaterLessons` is this skater's lessons with every coach over the whole range,
    so a 12-month series is checked on every date. Test: `BookingServiceTest`
    `thePageListsTheSkatersLessonsWithEveryCoachPastTheWindowForTheClashWarning` (a Ben series to June, a Dana series
    to March, Jack's lesson left out).
  - `api-client`: `skaterLessons` on `GET /api/client/booking` (`BookingDtos.PageResponse`); `BookingApiTest` checks it.
    No new route, no new read beyond the family's own GSI1 partition.
  - `web`: `shared/logic/booking.ts` gains `overlaps`, `clashWith` (the skater's lesson first, then a pick, always with
    another coach) and `clashList` (every clashing date, each pair once, in date order). `Book.tsx` marks an open or
    picked time *Overlaps Ben 5:45 AM* (`bk-clash`), a clashing pick *overlaps* (`bk-pick--clash`), and the confirm
    pop-up lists the clashes after the past-three-months warning with *Book anyway · N lessons*. The CSS was already in
    `family/booking.css`. `skaterLessons` is optional in the type, so an older answer shows no warnings.
- **Checked:** `./mvnw verify` passes; the website's 391 tests and `tsc --noEmit` pass (new: five logic tests in
  `booking.test.ts`, two page tests in `Book.test.tsx`: a series clashing with a lesson with Ben on two of three dates,
  then booked anyway; a pick with Ben overlapping a pick with Dana). Mutation testing on `BookingService`: every mutant
  on the changed lines killed. Not done: a click-through of the running app; the page tests drive the real page
  against a fake API.
