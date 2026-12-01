# Batch 20: A warning before the 60-minute sign-in runs out

**Started:** 2026-12-01 · branch `feature/batch-20-sign-in-warning` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**A warning before the 60-minute sign-in runs out** (G-7; ADR-023 d6; product rule in
`FeatureDecriptions/Non Functional Requirements.md`, "Staying signed in"). Today, at 60 minutes from the last password
entry, the next request is refused with `SIGN_IN_AGAIN` and the coach website signs the coach out, losing anything
unsaved.

- `web` only, coach website only; no backend change.
- A clock reads `auth_time` from the ID token, checks every 30 seconds and when the tab comes back into view.
- 5 minutes before the end, a box: *"Your sign-in runs out in 5 minutes. Enter your password to stay signed in. Your
  changes are kept."* with a password field, *Stay signed in* and *Not now*.
- At 60 minutes, or when a request is refused with `SIGN_IN_AGAIN` while a page is open, the page stays and the same
  box asks for the password (*Log out* in it still signs out). The refused request isn't resent.
- Both reuse the *Confirm it's you* password step (`confirmPassword`), three wrong passwords signing the coach out (I33).
  A fresh token restarts the clock without unmounting the page.

**Not in it:** the family website and the rinkside page; the multi-factor authentication (MFA) code in the box
(Batch 28).

## Log

- **Ruled by the owner before building, 2026-12-01** (each as recommended):
  1. **Q1, how early.** 5 minutes before the 60 run out.
  2. **Q2, staying signed in.** A password box in the warning, like *Confirm it's you*; one click can't reset
     `auth_time`.
  3. **Q3, at 60 minutes.** Keep the page and its edits and ask for the password; *Log out* in the box signs out.
  4. **Q4, where.** The coach website only; the family website and the rinkside page (4 hours) stay as they are.
  5. **Q5, design.** Built from the wording above, reusing the *Confirm it's you* look; the box's two states added to
     Harbor in the same batch.
  ADR-023 decision 6 amended 2026-12-01 with all five.
  *Changed 2026-12-01 (owner), after the build:* design files are changed only when the owner says so, so the two
  Harbor pages this batch drew were taken out again. There is no Harbor design for the box; ADR-023 d6 says so.
- **Built, 2026-12-01:**
  - `shared/logic/signInClock.ts`: `signInStage` (fine until 55 minutes, `warn` from 55, `over` from 60) and
    `minutesLeft` (rounded up). `shared/auth`: `signedInAt` reads `auth_time` from the ID token (display only; the APIs
    check the verified claim).
  - `coach/components/PasswordAgain.tsx`: `passwordAgain`, the one password step both boxes use (Cognito's
    `confirmPassword`, wrong passwords counted in the tab, the third signing the coach out, I33), and `StaySignedIn`,
    the box in its two states. `useGuardedSave` (*Confirm it's you*, `pages/Schedule.tsx`) now calls `passwordAgain`
    instead of its own copy; its behaviour and wording are unchanged.
  - `coach/App.tsx`: the clock is read every 30 seconds and when the tab comes back into view. *Stay signed in?* opens
    in the last 5 minutes (*Not now* closes it for that sign-in); *Sign in again* opens at 60 minutes, and a request
    refused with `SIGN_IN_AGAIN` while a page is open now opens it too, instead of signing out. The password sets a
    fresh token, so the clock restarts and the open page stays (as the schedule save's box already did). A sign-in
    already past 60 minutes when the website opens still goes to Log in. The family website and the rinkside page are
    unchanged.
  - Harbor: nothing (see the owner's change above). The design files are as they were on `main`.
- **Checked:** the website's 392 tests and `tsc --noEmit` pass. New: two clock tests (`signInClock.test.ts`), one for
  `signedInAt` (`auth.test.ts`), and five page tests in `coach/App.test.tsx`: the warning and *Not now*; a wrong then a
  right password restarting the clock on the same page; the clock looked at again when the tab comes back (warning,
  then *Sign in again*, then *Log out*); a preview refused with `SIGN_IN_AGAIN` in the weekly editor keeping the
  renamed block, then working after the password; three wrong passwords signing out with the reason on Log in. The
  existing *Confirm it's you* tests pass unchanged. The fake sign-in's tokens now carry `auth_time`. No backend
  change, so no Maven or mutation-testing run. Not done: a click-through of the running app against Cognito.
