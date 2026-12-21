# Batch 35: Two-step sign-in for families

**Started:** 2026-12-21 · branch `feature/batch-35-family-mfa` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**Two-step sign-in for families** (ADR-MASTER §2, amended 2026-12-03). Optional, by authenticator app, as for coaches.
A *Two-step sign-in* card on the family Profile with *Turn on* (the same three steps as Batch 28: check it's you, add to
the app, type a code) and *Turn off*, reusing Batch 28's pieces from `web/src/shared/auth`. The family log-in's code
step (drawn for Batch 33 in `design/harbor/client/screens-other-side.*`) then serves every family. No server or AWS
change: the user pool already allows it for every account, and turning it on and off goes from the browser to Cognito.
Updates `infra/lib/identity-stack.ts`'s comment that families aren't asked, and the family Support page's note that only
accounts that also coach have two-step sign-in. Lost phones go through BladeBook Support (Batch 28). **Checked by:**
turning it on, logging in with a code, turning it off, as a family, in tests and on dev. *Designed 2026-12-06*
(`design/harbor/client/screens-mfa.*`).

## Log

- **Ruled by the owner before building, 2026-12-21:**
  1. **Turning it off asks for the password and a code**, as the coach's does (Batch 28a, 2026-12-07). The design asks
     for a code only, but Cognito checks an authenticator code only as part of signing in, so the box signs in again
     behind the scenes with both.
  2. **Profile drops "On since <date>"**, as the coach's does: Cognito records whether it's on, not when.
  3. **Wrong passwords count as on the coach website** (I33): in these boxes the third wrong password in a row signs
     the family out, and every box warns that several wrong passwords do, worded for families.
  4. **Built off `docs/plan-2026-12-21`** (PR #170), not fresh `main`.
