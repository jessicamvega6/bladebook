# Batch 28a: A coach's two-step sign-in

**Started:** 2026-12-07 · branch `feature/batch-28a-mfa` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**A coach's multi-factor authentication (MFA)** (I32): turning it on in Profile → Account with an authenticator app,
its code at log-in and when signing in again before a save, and turning it off. *Designed 2026-11-23*
(`design/harbor/coach/screens-profile-mfa.*`): turning it on and off in Profile → Account, the code at log-in on the
website and the rinkside page, and the code in the *Confirm it's you* box before a schedule save. Batch 28 was split
2026-12-07 (owner): this is 28a; BladeBook Support is 28b.

## Log

- **Ruled by the owner before building, 2026-12-07:**
  1. **Batch 28 splits** into 28a (this) and 28b (BladeBook Support). The *Lost your phone?* links point at the
     Support page, which 28b builds.
  2. **Turning it off asks for the password and a code.** The design's box asks for a code only, but Cognito checks
     an authenticator code only as part of signing in, so the box signs in again behind the scenes with both. Losing
     the phone isn't this box: that coach can't log in, and goes through BladeBook Support (28b).
  3. **Profile drops "On since <date>".** Cognito records whether it's on, not when; storing the date could go stale
     when Support turns it off.
  4. **The family website's Log in is left for Batch 33.** One Cognito account serves both websites, so a coach who
     is also a parent and turns it on couldn't log in to the family website until it takes the code. Nobody can be
     both until Batch 33, which builds the family code step; it must ship in the same release as Batch 33's
     coach-and-family accounts.
