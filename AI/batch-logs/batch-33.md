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
- **Merged 2026-12-17 (#148)** and deployed to dev.
- **Measured on dev, 2026-12-17** (owner signing in; the function's `REPORT` lines; a cold start forced each time by
  changing the function's description, set back afterwards):

  | Sign-in | Cold: start + run = added | Warm | Browser, Cognito's request |
  |---|---|---|---|
  | Family website | 628–876 ms + 55–57 ms = 0.69–0.93 s (three runs) | 3–6 ms | cold 1.87 s, warm 0.37 s |
  | Coach website | 589 ms + 63 ms = 0.65 s | — | — |
  | Coach, two-step sign-in on | — | 3 ms | warm 0.35 s |
  | Rinkside page | 846 ms + 59 ms = 0.91 s | 3 ms | — |

  - **Worst cold start: 0.93 s in the function, about 1.5 s in the browser** (1.87 s against 0.37 s warm; the rest
    is Lambda setting up a fresh copy, which `Init Duration` doesn't count). Under a third of Cognito's 5 seconds.
    Memory used 110–114 MB of 2048.
  - **With two-step sign-in on, the trigger runs once**, after the code step (one `REPORT` line). This settles the
    feature note's open point on which answer step fires it; the note still goes on both steps.
  - Seen in passing, not this batch: the family API's first request after sign-in (`me`) took 6.83 s cold, 0.42 s
    warm.
- **Ruled by the owner, 2026-12-17:** fast enough to build on, as it is: no SnapStart, no change of language. Go on
  to step 2.
- **Merged in `lookRefactor`, 2026-12-17** (owner's ask): eight family-website polish commits (Polish List 5–13),
  carried on this branch.
- **Built, steps 2 and 3, 2026-12-17** (branch `feature/batch-33-other-side`):
  - **The note:** Cognito `clientMetadata` `addOtherSide: "yes"`, exactly. Any other key or value, or none, is a
    plain sign-in, handed straight back.
  - **`PostConfirmation.handle`:** a sign-in (`PostAuthentication_Authentication`) with the note adds the group of
    the app client signed in through (`groupFor`, the confirmation's own rule); through an unknown app client it
    throws, so that sign-in fails. It reads no groups (owner, 2026-11-30): adding one the account already has isn't
    an error in Cognito. A confirmation ignores the note.
  - **Each job pages apart:** a failure logs `post-authentication failed, the sign-in was refused` or
    `post-confirmation failed, the account has no group` (the error's type, never its message, per Batch 32b's
    denylist), then rethrows. `infra/lib/alarms.ts`: **`post-authentication-errors`** pages on the first sign-in line;
    **`post-confirmation-errors`** is now Lambda's `Errors` less those lines (metric math), so it still pages on a
    timeout or a failed start, which log no line. `docs/runbooks/stuck-account.md` says so, and now names the alarm
    correctly (it said `auth-post-confirmation-errors`).
  - Tests: `PostConfirmationTest` 11 (the note both ways, its exact value, the group never from the metadata, an
    unknown client, a group already held, the note on a confirmation, each job's failure line); infra 164 (the
    filter, both alarms, and that the Java lines match `alarms.ts`'s); backend core and consumers 1,168 pass.
- **Built, step 4, 2026-12-17:** `Auth.signIn` takes `{ addOtherSide: true }` (`web/src/shared/auth/index.ts`).
  `cognito.ts` then sends `clientMetadata: { addOtherSide: 'yes' }` on the password's answer and keeps it for that
  sign-in's code step (`confirmSignInCode`), since Cognito runs the trigger after the last answer (one `REPORT` line
  on dev with two-step sign-in on). Each new sign-in sets the note afresh; signing in again before a save
  (`confirmPassword`) never carries it. Checked in Amplify 6's code that SRP passes `clientMetadata` to
  `RespondToAuthChallenge` and `confirmSignIn` to its own. Tests: `auth.test.ts` (the note on both steps, none on the
  next sign-in or on `confirmPassword`, and its key and value match `PostConfirmation.java`'s); web 416 pass, `tsc`
  clean.
- **Ruled by the owner, 2026-12-17 (during the batch, not part of it):** the coming licence gate sits on the coach
  profile step in `api-coach`, not in the trigger, so a family adding the coach side passes it the same way
  (`docs/Open-Pending.md` §2; the feature note). No ADR (owner).
- **Built, steps 5 and 6, 2026-12-17:**
  - **One shared page, `web/src/shared/components/OtherSide.tsx`,** in each website's own shell, worded as the Harbor
    designs (`client/` and `coach/screens-other-side.*`; their CSS copied into `harbor.css`): the question, *Type
    your password again* (email locked), and the code step with *Continue* when two-step sign-in is on. No logs out
    with the API's reason; *Log out instead* on the later steps does the same. Yes signs in again with
    `{ addOtherSide: true }`, then takes a fresh token (`auth.refresh()`), which now carries the group.
  - **Asked only of an account holding the other website's group** (`groupsFromToken`, new in `shared/auth`): a
    403 for any other account (one that never got a group, say) logs out as before, so nobody is told "you have a
    coach account" wrongly. The rinkside page isn't touched and keeps today's refusal.
  - **Family website:** after Yes, the family API answers `NO_ACCOUNT` and sign-up opens at coach codes, logged in
    (the existing path), with the design's *You can now sign up as a family* banner above the card.
  - **Coach website:** after Yes, the coach API answers `NO_PROFILE` and step 3 (*How families reach you*) opens
    with *Your login email is already verified*. Names are asked there when step 1's aren't kept, as before.
  - **Step 6, the family log-in's code step** (design: client `login-code`): the password, then the app's code,
    with *Log in as someone else* and *Back to log in*; a wrong code clears the boxes, an expired one goes back to
    the password. It replaces the refusal ("can't take two-step sign-in yet"). Its help is the coach website's
    *Lost your phone?*, not the design's "turn it on under Profile", since families can't until Batch 35.
  - **Test stand-in** (`web/src/test/fakeAuth.ts`): tokens carry `cognito:groups`, and a sign-in with the note adds
    the website's group once its last step is done, as the trigger does.
  - Tests: web 427 pass (11 new: on each website the question, No, Yes, Yes with the code, and an account in neither
    group; the family log-in's code step and Back to log in), `tsc` clean, build passes.
- **Built, step 7, 2026-12-17:** tokens holding both groups, on both APIs.
  - `CoachTokenRulesTest`, `FamilyTokenRulesTest`: `Coach` and `Client` together pass through the website's own app
    client and are refused through the other's.
  - Each API's `LiveSessionFilterTest`, walking every route it serves: a token holding both groups through its own
    app client is never turned away (no 401, no group refusal); through the other website's app client it is on every
    route; and a token holding only the other group (the account asked the question, before Yes) is refused on every
    route, which also proves the first check can see a refusal.
  - Backend: 1,353 tests pass across all modules.
- **Next:** deploy to dev and try both directions with the test accounts, one with two-step sign-in on.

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
