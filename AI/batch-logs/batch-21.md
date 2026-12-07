# Batch 21: Editing time off

**Built:** 2026-12-07 · branch `feature/batch-21-edit-time-off` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**Editing time off** (G-30): *Edit* on each time off in the schedule hub's list, like a special schedule's. Change the
dates, review only the dates added or removed, save. Families hear only about lessons that actually change.
*Designed 2026-11-23* (`design/harbor/coach/schedule.html`): *Edit* on each time off, the form opened with its saved
dates (the first day locked once it has started), the dates added and the dates given back, and *Nothing has changed
yet*. The server side is built: `PUT /api/coach/schedule/temps/{tempId}` takes time off, and its preview compares the
old dates with the new; the website is what's left (`TimeOffForm` makes new time off only).

## Log

- **Built, 2026-12-07:**
  - **The hub** (`web/src/coach/pages/Schedule.tsx`, `ScheduleHub`): *Edit* on every time off, to
    `#/schedule/time-off/{tempId}` (`web/src/coach/App.tsx`).
  - **`TimeOffForm` with a `tempId`** edits saved time off, as the design's `timeOff()` draws it:
    - *Edit <name>*, the *Now <dates>* badge, back to *Your schedule*.
    - The form opens with its saved name and dates. *Nothing has changed yet* and *Review changes* stays off until
      the name or a date changes.
    - A first day of today or earlier is locked: *Already started, so the first day stays.*
    - The booked-lesson count names the dates added (*On the dates you've added (Nov 20 – 21).*), and the dates
      taken away show as *Nov 27 – 28 go back to your weekly schedule. Families can book those dates again. Nobody is
      emailed.* Only dates from today on count either way.
    - The save sends `PUT /schedule/temps/{tempId}` with the same id.
  - **The review** (`ScheduleReview.tsx`, `ChangeReview`): the line reads *… · was Nov 22 – 28*, and a *Dates given
    back* card lists each run, *Open to book*.
  - **Shared logic** (`web/src/shared/logic/schedule.ts`): `onlyIn` and `runsText`, as the design's; `tempProblems`
    gains the two edit rules below.
- **Found while building:** the server didn't enforce the design's two rules for editing time off, so a direct API
  call could move a started first day, or the last day into the past. Both added to `TempRules.problems`
  (`backend/core`), in the website's words, for time off only (a special schedule's edit rules are unchanged):
  - time off that has begun (first day today or earlier) keeps its first day: *This time off has already started, so
    its first day stays.*
  - an edit's last day can't be before today: *The last day can't be before today.*
- **Checked:** the website's 383 tests (4 new in `Schedule.test.tsx`, 2 in `schedule.test.ts`) and typecheck; the
  backend's 1,245 (1 new in `TempRulesTest`). Not yet run in dev.
