# Batch 31: A signed-out session stops working at once

**Built:** 2026-11-25 · branch `feat/batch-31-revoke-on-sign-out` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**A signed-out session stops working at once** (G-34; ADR-023, amended 2026-11-25). `web/src/shared/auth` hands the
API client the access token beside the ID token, sent as `X-BladeBook-Access`. In both APIs, after the existing token
rules: verify the access token (signature, expiry, `token_use = access`, that API's app client in `client_id`, the ID
token's `sub`) and call Cognito's `GetUser` with it; revoked, missing or mismatched → 401, Cognito unreachable or
throttled → 503. One shared piece both APIs use, with Cognito behind an interface so the tests fake it. The API roles
gain nothing: `GetUser` is authorized by the access token itself. A metric and alarm on `GetUser` errors and throttles
(ADR-010). **Checked by:** the ADR-023 tests in both APIs; in dev, *Log out* then the old tokens get 401 at once, and
an operator's global sign-out does the same.

## Log

- **Ruled by the owner before building, 2026-11-25:**
  1. Running the APIs locally now needs a network connection to Cognito, since local development signs in against
     dev's real user pool (I31) and every signed-in request calls `GetUser`. Expected; no local stand-in. The
     automated tests fake Cognito and need no network.
  2. Cognito's request quota for `GetUser`: check it when building and record it here (below).
- **Built:**
  - `core`, new package `core.auth`: `SessionCheck` (the shared rule: an access token, this API's `client_id`, the ID
    token's `sub`, then Cognito's answer; the header name `X-BladeBook-Access`) and `CognitoSessions` (`GetUser`,
    sent unsigned, in the user pool's own region read from the issuer URL, 3-second limit). Refused by Cognito
    (`NotAuthorized`, `UserNotFound`, `UserNotConfirmed`, `PasswordResetRequired`) → signed out; anything else (a
    throttle, an outage, no connection) → unavailable, logged as `session check: Cognito unavailable: <exception>`,
    never with the token. `core` gains the Cognito SDK (`cognitoidentityprovider`, as `consumers` already had).
  - `api-coach` and `api-client`: a `LiveSessionFilter` after each API's token filter. No access token, a forged or
    expired one, another person's, another app client's, or an ID token in its place → **401 `SIGNED_OUT`**, which
    both websites already treat as signed out (*Please sign in.* / *Please log in.*). Cognito can't answer, or the
    pool's keys can't be fetched → **503 `UNAVAILABLE`**, never a pass. `SecurityConfig` makes `CognitoSessions`
    except in the tests (`stub-tokens`).
  - Tests' token stub (test code only): issues each ID token's access token, fakes Cognito (`signOut(email)` is a
    global sign-out, `cognitoDown(true)` an outage), and `POST /api/*/local/token` returns both tokens. Every API test
    helper sends both headers.
  - `web`: `Auth.tokens()` returns the ID and access tokens of one session, refreshed together (a session missing
    either counts as signed out); every API call sends both; `TokenSource` accepts the pair. The rinkside queue's
    sends go through the same client; a 503 leaves an entry in the queue, as any server error does.
  - `web/scripts/zap-sign-in.ts` also writes the access token (`BLADEBOOK_ACCESS_HEADER`, `…_VALUE`): ZAP's own
    settings add one header, so 30c's runner must add this one, to the same host only.
  - `infra`: the seed generator sends both tokens; a metric filter on each API's log for the unavailable line, and a
    paging alarm, `session-check-unavailable`: 5 or more in 5 minutes. *The threshold is this batch's choice, not a
    ruling: a few in a row means people are being turned away, and one stray timeout shouldn't page.* No new
    permissions: `GetUser` is authorized by the access token.
- **Cognito's quota for `GetUser`** (ruling 2, checked 2026-11-25 on AWS's
  [Quotas in Amazon Cognito](https://docs.aws.amazon.com/cognito/latest/developerguide/quotas.html)):
  - **Per account, per Region:** `GetUser` is in the *UserRead* category, **120 requests a second**, shared by every
    user pool in the account and Region, adjustable. At BladeBook's scale (a handful of coaches and their families)
    that is far beyond any likely peak.
  - **Per user: 10 a second** (*Read user profile*: `GetUser`, `InitiateAuth`, `RespondToAuthChallenge`…; the page
    doesn't say it can be raised). This is the closer limit: every signed-in request is one `GetUser` for that
    person. The websites send at most two or three requests at once (the schedule pages' `Promise.all`), and the
    rinkside queue sends one at a time, so a normal page is well under it. A throttle is retried by the AWS SDK with
    backoff inside the 3-second limit, and only then becomes a 503.
  - For comparison: `RevokeToken` (what *Log out* calls) is *UserToken*, 120 a second; `GlobalSignOut` is
    *UserUpdate*, 25 a second, not adjustable.
- **Docs:** ADR-023's 2026-11-25 amendment already describes the design; the implementation plan, the root
  `README.md` (G-34) and this log.
- **Closed:** none yet. G-34 closes after the dev check below.
- **Shortcuts:** none new.
- **Gaps:** none new.
- **Checked:** `./mvnw -B verify`, every module passing, including the new `SessionCheckTest`, `CognitoSessionsTest`
  and each API's `LiveSessionFilterTest` (coach 10, family 11: a signed-out session gets 401 on every route each API
  serves; every refused shape gets 401; Cognito down gets 503). `web`: typecheck and 381 tests. `infra`: typecheck
  and 88 tests, including the new alarm's.
- **Still to check, in dev, after this merges and dev is deployed:** sign in, *Log out*, then the old tokens get 401 at
  once; sign in, an operator's `admin-user-global-sign-out`, then the same. Until then G-34 stays open.
