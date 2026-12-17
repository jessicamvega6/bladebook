# Batch 33: a coach who is also a parent, both ways

**Started:** 2026-12-17 · branch `feature/batch-33-cold-start` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

From the plan's row 33 and `FeatureDecriptions/Coach Who Is Also a Parent.md` (every question ruled 2026-11-26 to
2026-12-03; question 8 is Phase 2 with account closing):

1. **The cold-start test on dev first** (owner, 2026-11-30): `auth-post-confirmation` also takes Cognito's
   post-authentication slot, doing nothing yet, and dev measures what a cold start adds to sign-in on the coach
   website, the family website and the rinkside page, against Cognito's 5 seconds. If it is too slow the owner picks
   the fix (SnapStart on the same function, or a lighter-language function). Nothing else is built until then.
2. Then the trigger's rule: by `triggerSource`; on sign-in it returns at once without the "add the other side" note,
   and with it adds the group of the app client signed in through (`groupFor`), reading no groups.
3. Its own errors alarm in `infra/lib/alarms.ts`, apart from post-confirmation's.
4. `web/src/shared/auth/cognito.ts` sends the note (`clientMetadata`) on every answer step of the sign-in.
5. Both websites' 403 ask the question (Harbor `screens-other-side.*`): No signs out; Yes signs in again with the
   note, refreshes, and opens family registration at coach codes, or the coach business sign-up.
6. The family log-in's two-step code step, which must ship with this batch.
7. Tests: both directions, every refusal, a group already held, the no-note path, both questions, and every API
   route with a token holding both groups.

## Log

- **Built, step 1, 2026-12-17** (branch `feature/batch-33-cold-start`):
  - `infra/lib/identity-stack.ts`: the pool's `LambdaConfig` names the same function for `PostAuthentication` as
    for `PostConfirmation`. The existing invoke permission (Cognito, this pool) already covers both slots.
  - `PostConfirmation.handle` already returned before reading anything when `triggerSource` isn't
    `PostConfirmation_ConfirmSignUp`; a new test pins that a sign-in reads no settings and calls nothing, on any app
    client, and the infra test checks both slots name the function and no third trigger is set.
  - Tests: infra 163 pass; `PostConfirmationTest` passes.
- **Still to do for step 1:** deploy `bladebook-dev-identity` and measure (below), then the owner rules whether it
  is fast enough.

### How to measure (dev)

1. Deploy the identity stack: merged to `main`, then Actions → Deploy, or by hand
   `npx cdk deploy bladebook-dev-identity --profile bladebook-dev`.
2. Force a cold start: change anything in the function's configuration (e.g. its description in the console), or
   leave it unused for about 20 minutes.
3. Sign in on one of the three pages with a test account, timing from the Log in tap to the page opening.
4. Sign out and sign in again at once (warm), timed the same way.
5. In CloudWatch Logs, `/aws/lambda/bladebook-dev-auth-post-confirmation`: each sign-in's `REPORT` line gives
   `Duration`, and a cold one adds `Init Duration`. Their sum is what the trigger added to that sign-in; record it
   against the 5-second limit.
6. Repeat steps 2–5 for the coach website, the family website and the rinkside page, and once with a coach who has
   two-step sign-in on (to see the trigger run once, after the code step).
