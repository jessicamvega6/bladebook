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
- **Built, 2026-12-21:**
  - **Shared, from Batch 28a's coach-only pieces** (`web/src/shared/components/`): `TwoStep.tsx` holds the Signing in
    row, the three-step *Turn on* with its QR code, *Turn off*, and the code field; each website passes a `TwoStepSite`
    (its sign-in, whether it's on, its password check, and the five lines worded for it). `passwordAgain.ts` holds the
    wrong-password check (I33): the third wrong password in a row signs out with the website's own message; a wrong
    code isn't counted. The coach website's `coach/components/TwoStep.tsx` and `PasswordAgain.tsx` now use them, with
    the same words and behaviour as before (its 150 tests unchanged and passing).
  - **The family's Profile** (`family/components/TwoStep.tsx`, `family/pages/Profile.tsx`): a Signing in card at the
    foot, *You log in with … To change your password, use Forgot/change password on Log in.*, with the row: *Optional.*
    while off; *Turn on* tells a family who also coaches that it's the same setting there; *Turn off* asks for the
    password and a code and says it turns it off on the coach website too; every password box warns *several wrong
    passwords will sign you out*. After the third, Log in says *You were signed out after too many wrong passwords.*
    (`family/App.tsx`).
  - **Log in's code step** already served any family with it on (Batch 33); only its comment changed.
  - **Comments:** `infra/lib/identity-stack.ts` says families may turn it on too, in its user-pool comment and its
    `AwsSolutions-COG2` acknowledgement (no resource changes; the acknowledgement's reason is metadata only).
  - **Not changed:** the family Support page already said any family can turn it on under Profile.
  - **Checked by:** four new tests in `family/App.test.tsx` (turning it on, with a wrong first code; turning it off,
    with a wrong code; the third wrong password signing out with its message on Log in; three wrong codes not signing
    out), plus the existing Batch 33 test of a family's code at Log in. Web: 450 of 450, type check and build clean;
    infra: 166 of 166.
  - **To try on dev:** as a family, turn it on with a real authenticator app, log out and in with a code, then turn
    it off; with an account that also coaches, check the coach website then asks for the code too.
  - **Left for later:** the coach website asks Cognito once per page load whether two-step sign-in is on (Batch 28a).
    If a coach who is also a parent turns it on from the family website while a coach tab is open, that tab's
    password boxes don't show the code field until it's reloaded, and a password there is refused as a wrong code.
    Reloading fixes it.
