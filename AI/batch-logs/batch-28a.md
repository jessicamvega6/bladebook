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
- **Built, 2026-12-07:**
  - **The sign-in layer** (`web/src/shared/auth/`): `signIn` answers `'code'` when Cognito asks for the app's code
    (its TOTP step); `confirmSignInCode` sends it. `confirmPassword` takes the code too, still staged, so a wrong
    password or code leaves the tab signed in as it was. `mfaOn`, `startMfa` (Cognito's `AssociateSoftwareToken`
    through Amplify's `setUpTOTP`: always a new key), `finishMfa` (`verifyTOTPSetup`, then the preference on) and
    `turnOffMfa`. New messages: a wrong code, a wrong first code, and *That took too long. Log in again.* when the 3
    minutes after the password run out. Any other second factor still gets the plain message.
  - **Log in** (`coach/pages/SignIn.tsx`) and **the rinkside page's log-in** (`rinkside/App.tsx`): the code step, as
    designed (`login-code`, `signin-code`), with *Back to log in* and *Lost your phone?*.
  - **Profile → Account** (`coach/components/TwoStep.tsx`): the row in Signing in, the three-step *Turn on* with a
    real QR code (`qrcode-generator` 2.0.4, MIT, no dependencies, pinned; drawn as an SVG path, nothing injected) and
    the key in groups of four with Copy, and *Turn off* asking for the password and a code. Both password checks go
    through the website's wrong-password count (I33).
  - **Stay signed in?** and the schedule save's **Confirm it's you** ask for the code under the password when it's
    on (design: `reauthBox`). A wrong code isn't counted as a wrong password.
  - **The family Log in** says *This account uses two-step sign-in, which this page can't take yet. Contact BladeBook
    support.* and drops the half-finished sign-in (ruling 4).
  - `Field` takes `inputMode`, so a code field opens the number keypad.
- **Not linked yet:** *Lost your phone?* names BladeBook Support without a link; 28b builds the Support page and links
  it.
- **Checked:** the website's 399 tests (16 in the sign-in layer, 5 new on the coach website, 1 on the schedule save, 1
  on the rinkside page, 1 on the family Log in) and typecheck; the production build. Not yet tried against dev's real
  Cognito: turning it on with a real authenticator app, logging in with the code on the website and the rinkside page,
  signing in again before a save, and turning it off.
- **Tried on dev, 2026-12-07:** merged (PR #121) and deployed to dev as `v2026.12.07.365`. The owner tried it with a
  real authenticator app against dev's Cognito: turning it on, the code at log-in on the website and the rinkside page,
  *Confirm it's you* before a schedule save, and turning it off. All worked. **Batch 28a is done**; 28b (BladeBook
  Support) is next, and links *Lost your phone?* to its Support page.
