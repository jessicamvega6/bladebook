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
