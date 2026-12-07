# ADR-023: Rinkside Check-in Joins the Coach Website

## Status

**Accepted** — 2026-10-05. *Decided by the owner.*

**Amended — 2026-10-05.** Decision **6** sets how long people stay signed in: **60 minutes**
on the coach and family websites, **4 hours** on the rinkside page. Settles the Open item on
the refresh-token lifetime.

**Supersedes** [ADR-014](ADR-014-check-in-app-and-offline-capture.md) decisions **10** (a
separate Cognito app client for check-in) and **11** (a separate API function,
`api-checkin`), and the parts of decision **11a** that describe `api-checkin`'s role.
**Supersedes** [ADR-001](ADR-001-backend-stack.md) amendment **A3**'s separate check-in
bundle on its own CloudFront origin path, and A5's `api-checkin` row.

**Amends** [ADR-021](ADR-021-tenant-isolation-at-the-database.md) decisions 1 and 2 (no
`checkin-tenant` role), [ADR-019](ADR-019-waf-in-mvp.md) decision 3 (its open item is
closed), [ADR-011](ADR-011-staging-environment.md) decision 6c (one coach app client to
disable, not two; *since decision 9, the coach and family app clients*), [ADR-012](ADR-012-pii-access-logging.md) decision 1 and
[ADR-013](ADR-013-testing-requirement.md) decision 4 (references to `api-checkin`; *since decisions 7 and 9, the group and
app-client tests*). *Since decision 9:* [ADR-019](ADR-019-waf-in-mvp.md) decision 3 (the
app-client check is in the API code). *Since decision 10:* [ADR-002](ADR-002-client-registration.md)
and [ADR-016](ADR-016-coach-signup.md) decision 9 (the group is added before the first
signed-in session).

**Keeps** every ADR-014 decision about working at a rink: offline capture and replay (1, 1a,
2a, 3, 4, 4a), loading with no signal (5, 5a), explicit no-show (6), the `PENDING` report
default (7), correction on the website only (8), and contact details fetched only with
signal and never cached (9b).

**Amended — 2026-10-07.** [ADR-027](ADR-027-on-demand-dev-environment.md): the rinkside page's lower-environment address is
`dev.<domain>/coach/rinkside`, on a dev stack built on demand.

**Amended — 2026-10-12.** *Decided by the owner.* BladeBook's users are older and **are not
expected to add the rinkside page to the home screen**. Decision 1's *"Add to Home Screen still
works"* is withdrawn as a design assumption: the page is built and tested as an ordinary
browser tab. A manifest may stay, but nothing may depend on it. The iPhone home-screen storage
check (Open) is dropped, and a browser-tab consequence is added (Open).

**Amended — 2026-10-13.** *Decided by the owner.* **The coach reaches the rinkside page two
ways**, and neither needs a home-screen icon or a bookmark: a link on the coach website's
Today page and a link in a new morning email to the coach (product rules — see
`FeatureDecriptions/Coach Dashboard on website.md`, "Heading to the rink?", and
`FeatureDecriptions/Email templates Needed:`, "Morning email"). The technical part:

- **The morning email is sent by the ~7:00am day-of reminder job**, which already reads every
  seat booked for the day. No new function or schedule.
- **The link is a plain address with no sign-in token in it;** the page asks the coach to sign
  in as usual.
- **The run stamps `morningEmailSentOn`** on the coach's profile, keyed on (coach, date), so a
  retry never sends the email twice.
- **Amends** [ADR-001](ADR-001-backend-stack.md) amendment **A6** and
  [ADR-010](ADR-010-availability-and-reliability.md) decision **3**.

**Amended — 2026-10-15.** *Decided by the owner.* The morning email goes to the coach's
**login email**, not the business email on the profile (product rule — see
`FeatureDecriptions/Email templates Needed:`, "Morning email"). **Amends**
[ADR-001](ADR-001-backend-stack.md) amendment **A6**.

**Amended — 2026-10-21.** *Decided by the owner.* The rinkside page is a page of the coach
website, not a separate app. Two decisions follow:

- **Decision 7:** the page and its routes need a coach's sign-in **and** a coach's account. A
  family's sign-in, from the same user pool, is refused. Until now this file said how the coach
  signs in, but not that only a coach may use the page.
- **Decision 8:** every rinkside screen has a link back to the coach website's Today page.
- **The same rule on the family side:** `api-client` refuses a token without the `Client` group
  (decision 7). *Decided by the owner, 2026-10-21.*

**Amended — 2026-10-22.** *Decided by the owner.* **Decision 9:** the family website gets its
own Cognito app client. Each API refuses a token issued to the other website's app client, as
well as one without its group. Settles the Open item on the family website's app client, and
amends ADR-011 decision 6c (two app clients to disable, not one).

**Amended — 2026-10-24.** *Decided by the owner.* Decision 7's checks cover **every route that
needs a sign-in**; the two routes that take no token are named. **Decision 10:** a Cognito
post-confirmation trigger gives a new account its group, chosen by the app client it signed up
through, so the first signed-in request already carries it.

**Amended — 2026-11-09.** *Decided by the owner.* **Decision 11:** every sign-in, sign-up,
verification, password and code form is **BladeBook's own page**, and the browser talks to
Cognito directly. Cognito's hosted sign-in pages ("managed login") aren't used. Decision 9's
first reason (separate sign-in return addresses) falls away, since nothing redirects; the
separation rests on the API checks. **Amends** [ADR-016](ADR-016-coach-signup.md),
[ADR-002](ADR-002-client-registration.md), and the domain reasons in
[ADR-011](ADR-011-staging-environment.md) decision 7a and
[ADR-027](ADR-027-on-demand-dev-environment.md).

**Amended — 2026-11-20.** *Decided by the owner (I31 in `AI/plan-history.md`).* **No sign-in stand-in in shipped
code.** From Batch 18 the websites sign in only through Cognito, locally too: local development signs in against dev's
real user pool with real passwords, and the local APIs accept that pool's tokens. The APIs' token stub and its
`/api/*/local/token` routes leave their shipped code; tests mint tokens from test-only code.

**Amended — 2026-11-20.** *Decided by the owner (I32 in `AI/plan-history.md`).* Decision 11's forms, narrowed for
Batch 18:
- **A coach's MFA code is its own batch, designed first** (Batch 28): turning MFA on with an authenticator app, its
  code at log-in and before a schedule save. Until then the forms don't ask for a code; if Cognito asks anyway, the
  form says so plainly and stops. *Built 2026-12-07 (Batch 28a) on the coach website and its rinkside page. The
  family website's log-in still says so plainly and stops until Batch 33 (owner, 2026-12-07).*
- **A family's login email can't be changed.** The family Profile shows it read-only, so `UpdateUserAttributes` and
  the changed-email code aren't used on the family website.
- **A family changes its password through forgot password,** linked from the log-in page as "Forgot/change
  password". Only the coach's Profile → Account has Change password (`ChangePassword`).
- **The seed generator signs its people in through a test-only token stub,** started from the APIs' test classpath,
  so I31's "nothing of it in a Lambda package" holds.

**Amended — 2026-11-12.** *Decided by the owner.* **Decision 11's sign-in library is AWS Amplify's
Auth module** (`aws-amplify` version 6, the sign-in part only), keeping SRP. It handles every Cognito
call the forms make, the MFA and new-password challenges, and token refresh. It is the free,
open-source library only: Amplify Hosting and the Amplify build tooling are not used; the sites stay
on S3 and CloudFront, deployed with CDK. Its drawbacks are mitigated as follows:
- **Behind BladeBook's own sign-in interface** in `web/src/shared/auth`, the one the local stand-in
  already implements. Only one file imports Amplify, so an upgrade, or a switch to another library or
  to plain password sign-in, touches that file alone, and tests mock the interface, not Amplify.
- **Pinned to an exact version** and upgraded on purpose, like the CI actions (ADR-032).
- **Tokens in tab storage** (`sessionStorage`), set explicitly, never Amplify's default `localStorage`.
  A test fails if a token lands in `localStorage`. They survive a reload and clear when the tab closes.
- **Page size measured** in the first build that uses it and recorded here, with the rinkside page
  checked on a slow connection. *Measured 2026-11-20 (Batch 18, `aws-amplify` 6.22.2): Amplify adds about 38 KB
  gzipped of script to each page. Each page's script, gzipped: coach website 149 KB (was 112), rinkside page 122 KB
  (was 84), family website 144 KB (was 106). The slow-connection check is with the click-through in dev.*
- **Decision 11's tests stay the assurance** that matters: no request to `api-coach` or `api-client`
  carries a password or a code, and both app clients allow only SRP and refresh.
Alternatives weighed: `amazon-cognito-identity-js` (little active development), AWS's plain Cognito
client with hand-written SRP (custom cryptography on the most sensitive path), and plain password
sign-in, `USER_PASSWORD_AUTH` (the password would leave the browser, reversing decision 11's SRP).

**Amended — 2026-11-16.** *Decided by the owner.* **The two websites are on separate hosts:** the
coach website at `app.bladebook.org`, with the rinkside page at `app.bladebook.org/rinkside`, and
the family website at `family.bladebook.org` (in dev, `app.dev.bladebook.org` and
`family.dev.bladebook.org`; [ADR-027](ADR-027-on-demand-dev-environment.md) amendment of the same
day). This replaces `<domain>/coach` and `<domain>/coach/rinkside` above, and settles where the
family website lives (Open). Separate hosts let the browser keep a coach's tokens out of reach of
the family site's pages. The coaches are the older users, so they get the plain `app.` address,
and the bare domain redirects there. The Vite builds move each site to the root of its own host,
and the rinkside service worker's scope becomes `/rinkside/`, with the deploy (Batch 17b).

**Amended — 2026-11-25.** *Decided by the owner.* **A signed-out session stops working at once.** Until now an ID
token kept working until it expired, up to 60 minutes after *Log out*. Found while testing ZAP's sign-in in dev: after
Cognito signed both test accounts out of every session, their ID tokens still got 200 from the API. API Gateway's
Cognito authorizer checks only a token's signature and expiry, and caches its answer for 5 minutes; Cognito offers no
way to ask whether an ID token has been revoked. It can only answer for an **access token**: revoking a refresh token,
which *Log out* already does, revokes the access tokens issued from it, and a global sign-out revokes all of them.
- **The websites send both tokens:** the ID token in `Authorization`, as now (the authorizer and decision 9's checks
  are unchanged), and the access token in an `X-BladeBook-Access` header. CloudFront already forwards every header to
  the API. Both come from the same session in the tab's own storage; nothing new is stored.
- **Every signed-in request asks Cognito whether the session is live.** After the existing checks, the API verifies
  the access token's signature and expiry against the pool's keys, requires `token_use = access`, its `client_id` to be
  that API's app client, and its `sub` to equal the ID token's; then calls Cognito's `GetUser` with it. A revoked token
  gets **401**, and the website shows its sign-in page, as for an expired one. A missing or mismatched access token gets
  401 too.
- **Fail closed.** If Cognito can't be reached or refuses the call for a rate limit, the request fails (503) rather
  than skip the check. Errors and throttles are counted and alarmed ([ADR-010](ADR-010-availability-and-reliability.md)).
- **What counts as signing out:** the website's *Log out*, the sign-out after three wrong passwords before a schedule
  save (I33), and any sign-out done in Cognito itself (an operator's global sign-out of a lost phone's account).
- **Cost:** `GetUser` is free; one call per signed-in request, tens of milliseconds, well inside Cognito's default
  request quota at this scale (checked when built). The API Lambdas already reach AWS services without a VPC.
- **What it can't cover:** a *Log out* tapped with no signal (the rinkside page at a rink). The tab's sign-in is
  cleared on the phone at once, but the revoke can't reach Cognito, so a copy of the token taken earlier works until
  it expires. Signing out from another device with signal (a global sign-out) closes it.
- **Turned down:** *BladeBook's own signed-out record in the table*, checked on every request: a new item type and
  new database-gate rows, and Cognito's own sign-outs wouldn't count. *Shorter tokens* (5 minutes, Cognito's least):
  narrows the window but doesn't close it.
- **Tests** (ADR-013 decision 4): a revoked access token gets 401 on every route of both APIs; another user's access
  token, the other website's, an ID token in its place, or none gets 401; Cognito unavailable gets 503, never a pass.

---

## Context

`FeatureDecriptions/Coach App` describes the rinkside check-in as a *"Seperate App from
bladebook website"*. The owner wrote that assuming a native phone app with its own sign-in.
The design that followed kept it a web page and built the separation in three layers instead:

1. **Its own Cognito app client** (ADR-014 d10), so `api-coach` could refuse a rinkside token
   and the rinkside session could expire sooner.
2. **Its own API function**, `api-checkin` (ADR-014 d11), with its own execution role and,
   since ADR-021, its own `checkin-tenant` role.
3. **Its own bundle on its own CloudFront origin path** (ADR-001 A3), with a subdomain under
   discussion on 2026-10-05.

On 2026-10-05 the owner confirmed there will be no native app for now. The store accounts,
review on every release, old versions in the field, yearly platform upkeep and a fourth test
package bought one thing: background sending of queued check-ins on iPhones. So check-in
stays a web page, and the question became whether the three layers earn their cost.

**What they cost.** Layer 1 is blocker #8 in `Blockers-Before-Coding.md`, the most-blocking
item on the map: once API Gateway became a REST API (ADR-019), its Cognito authorizer could
no longer tell app clients apart, so keeping d10 needs a custom Lambda authorizer in front of
every coach route. Layer 2 is a third Spring Boot artifact, a third tenant role and its own
database-gate tests. Layer 3 is a separate deploy target and, with a subdomain, DNS,
certificate and CORS work.

**What they protect against.** ADR-014 d10 names the threat: *a phone left signed in at a
public rink holds a token accepted on every coach route.* The separation answers that only
if the website is not also signed in on the same phone. For a web page, it almost certainly
is: the coach uses the same phone, the same browser and the same account. Someone holding
an unlocked phone can open the website directly. The separation protects the narrow case
where the rinkside page is signed in and the website is not.

The real risk is the schedule editor, where one save can cancel a year of lessons through
§6.5 (ADR-014 d10). That can be guarded directly, on every device, rather than only on the
one that happens to be at the rink.

---

## Decision

### 1. Rinkside check-in is a section of the coach website

It lives at ~~**`<domain>/coach/rinkside`**~~ **`app.bladebook.org/rinkside/`** *(since the 2026-11-16 amendment; in the code 2026-11-17, I14)*, under the coach website. ~~Production and staging
follow ADR-011 decision 7a's domains (`staging.<domain>/coach/rinkside`; *`dev.<domain>/coach/rinkside` since ADR-027*).~~ Dev's is `app.dev.bladebook.org/rinkside/`. The coach signs in
once with the coach website's sign-in. There is no subdomain and no separate origin path.

It is still built as **its own entry point** within `web/`'s coach site: a lightweight page
that loads today's lessons, attendance, contact reveal and cancellation, and not the
schedule editor. That keeps it small on a phone at the rink and lets it be cached for
offline use without caching the whole coach website. It ships with the coach website, not
on its own.

**Offline loading is unchanged in substance** (ADR-014 d5). The service worker is
registered ~~with scope `/coach/rinkside/`~~ at `/rinkside/sw.js` with scope `/rinkside/` *(I14, 2026-11-17)*, so it caches and serves only the rinkside page.
The rest of the coach website and the family website still get none.

~~**Add to Home Screen still works.** The rinkside page carries its own web app manifest
(`start_url` and `scope` set to the rinkside page's path), so the coach can put a BladeBook icon on
the phone that opens straight to it, full-screen. *Platform note, to verify on a device:* on
iPhones a home-screen web app keeps its own storage, separate from Safari, so the coach signs
in once inside it even if Safari is already signed in.~~ *Withdrawn 2026-10-12:* coaches are
not expected to add it to the home screen. They open it in Safari or Chrome.

### 2. One app client for the coach website

The rinkside page signs in through the **same Cognito app client** as the rest of the coach
website. ADR-014 decision 10's separate app client is withdrawn, and with it the per-client
refresh window it made possible.

### 3. Check-in routes move into `api-coach`

`api-checkin` is withdrawn. Its routes (today's bookings, one student's contact reveal,
attendance, and lesson, day or week cancellation with release or hold) become routes on
`api-coach`, under `/coach/…`. They run under ADR-021's `coach-tenant` role, which already
permits every action they need and pins every request to the signed-in coach's partition.

The replay rules move with them unchanged: the conditional write that makes replay
idempotent (ADR-014 d3), the device-timestamp check (d2a), and the rejection reasons the
phone lists (d4a). The contact reveal is still logged when it happens (ADR-012).

**What the coach-tenant role adds over `checkin-tenant`:** GSI3, the unpaid-lessons index,
and `CODE#` writes. Neither crosses tenants. `api-coach` already holds no GSI2, the one
index that does (ADR-001 A6), so ADR-014 decision 11's "substantial win" is kept.

### 4. Schedule saves require a recent sign-in

*Decided by the owner, 2026-10-05.* This replaces token separation as the guard on the most
destructive action in the system.

Saving a schedule change (the weekly schedule, a special schedule, or time off: anything
that goes through ADR-008's impact preview) is refused unless the coach **signed in within
the last 15 minutes**. The check uses the `auth_time` claim Cognito puts in the token, which
records when the person last entered their password and is not reset when a token is
refreshed. When it is too old, `api-coach` refuses the save with a specific error, and the
website asks for the password (and the MFA code, if the coach has MFA on), then retries the
save.

- **Where it is enforced:** in `api-coach`, as a shared check applied to the schedule-save
  route. The check is code, not infrastructure; that is the trade this ADR makes.
- **The window is configuration.** 15 minutes is the starting value.
- **The preview is not guarded,** only the save. The coach can review the impact without
  re-entering a password and is asked once, at the moment it matters.
- **Three wrong passwords sign the coach out** (*owner, 2026-11-20, I33*). A wrong password otherwise leaves the
  sign-in as it was, edits kept; the third in a row ends the session, and the unsaved changes are lost. Several wrong
  passwords suggest it isn't the coach at the keyboard, and the open session reaches every family's details. The box
  always warns that several wrong passwords sign you out and the changes aren't saved; no warning marks the last try.
  Cognito's own lockout (five wrong passwords) still applies on top.

### 5. The API Gateway authorizer stays Cognito's built-in one

With one coach app client there is nothing for API Gateway to tell apart, so ADR-019's open
item, *"How `api-coach` refuses the check-in app's tokens"*, is **closed**: no Lambda
authorizer. The REST API's Cognito authorizer checks every protected route, as ADR-019
decision 3 already describes.

*Amended 2026-10-22: decision 9 does tell the coach and family app clients apart, in the API
code rather than in API Gateway, so there is still no Lambda authorizer.*

---

### 6. How long people stay signed in

*Decided by the owner, 2026-10-05 (amendment).*

| Where | Signed in for | Counted from |
|---|---|---|
| Coach website | **60 minutes** | the last time the person entered their password |
| Family website | **60 minutes** | the same |
| Rinkside page (`/rinkside/`; its API routes `/api/coach/rinkside/…`) | **4 hours** | the same |

Both are measured from the `auth_time` claim, which Cognito sets when the password is entered
and doesn't reset when a token is refreshed. So these are limits from sign-in, not from the
last activity: a coach working steadily is still asked to sign in again after 60 minutes.

**How one app client holds two limits.** Cognito's refresh-token lifetime is set to
**4 hours**, the longest of the two, so Cognito itself ends every session by then. The
shorter limit is enforced by the API, using the same `auth_time` check as decision 4:

- `api-coach` refuses its coach-website routes when `auth_time` is more than 60 minutes old,
  and accepts its rinkside routes up to 4 hours.
- `api-client` refuses every route when `auth_time` is more than 60 minutes old.
- A refused request returns the same "sign in again" error as decision 4, and the site sends
  the person to sign-in.

*Amended 2026-10-22 (decision 9): this holds for the coach app client. The family website has
its own app client with a 60-minute refresh-token lifetime, so Cognito itself ends a family
session at 60 minutes; `api-client`'s `auth_time` check stays as a second guard.*

Decision 4 still applies inside these windows: a schedule save also needs a sign-in from the
last 15 minutes.

**What this means in practice:**

- **The rinkside page covers a session at the rink.** The coach signs in on arrival, with
  signal, and stays signed in for 4 hours. Check-ins recorded offline still queue on the phone;
  if the 4 hours run out first, the queue is sent after the coach signs in again (ADR-014 d1,
  d2a: a queued entry doesn't expire).
- **Logging out keeps the queue.** *Decided by the owner 2026-11-09 (R2).* Logging out ends
  the sign-in, so nothing sends until the next one, but the queued check-ins stay on the
  phone. Each entry is labelled with the ID of the coach who recorded it and is sent only
  after that coach signs in again; another coach signing in on the same phone leaves them
  waiting (the server would refuse them anyway, because the account comes from the token,
  ADR-021). If entries are waiting, logging out warns first: they're saved on this phone and
  send the next time you log in here. The skater's name and lesson time stay on the phone
  until then, the same as the "Not sent" list (ADR-014 d4a).
- **Opening the coach website from a rinkside sign-in asks for the password again** once that
  sign-in is more than 60 minutes old. The longer window applies only to the rinkside routes.
- **The website must not lose unsaved work to the 60-minute limit** (product rule — see
  `FeatureDecriptions/Non Functional Requirements.md`, "Staying signed in").
  *Amended — 2026-12-01 (owner, Batch 20 Q1–Q5):* on the **coach website only** (not the family
  website, not the rinkside page), the website reads `auth_time` from the ID token and, **5
  minutes before** the 60 run out, opens a box asking for the password to stay signed in
  (*Not now* closes it). Staying signed in can't be one click, since only a password entry
  resets `auth_time`; the box reuses decision 4's *Confirm it's you* password step, wrong-password
  limit included (three in a row sign the coach out, I33). **At 60 minutes**, or when a request
  is refused with "sign in again" while a page is open, the website **keeps the page and its
  unsaved edits** and opens the same box (*Log out* in it still signs out); the refused request
  isn't resent, so the coach presses Save again. A sign-in already past 60 minutes when the
  website opens still goes to Log in, as before. Built from this wording, with the *Confirm it's
  you* box's look; there is no Harbor design for it.
- **A token taken from the phone works on the rinkside routes for up to 4 hours:** today's
  lessons, attendance, contact reveal and cancellation. Everything else needs a sign-in from the
  last 60 minutes, and a schedule save one from the last 15.

**Tests** (ADR-013): each route group refuses a token past its limit and accepts one inside
it, and a refreshed token keeps its original `auth_time`.

---

### 7. Only a signed-in coach can use the rinkside page

*Decided by the owner, 2026-10-21 (amendment).*

**Authentication.** Nothing on the rinkside page is shown until the coach has signed in through
the coach website's sign-in (decision 2). Without a session, the page shows only the sign-in
screen. The page's files are public on CloudFront, like the rest of the website, but they hold
no lesson or family data. Every piece of that data comes from an `api-coach` route, and API
Gateway's Cognito authorizer checks the token on every request (decision 5).

**Authorization.** A valid token is not enough. Coaches and families sign in to **one user
pool**, so a family's token passes the authorizer too. Every `api-coach` route, the rinkside
routes included, also requires the **`Coach` group** in the token's `cognito:groups` claim. A
token without it is refused with **403 Forbidden** before any route code runs.

- **Where it is enforced:** in `api-coach`, as one shared check on every route, the same way
  decision 4's recent-sign-in check is. The REST API's Cognito authorizer only checks that the
  token is valid.
- **What it reaches once allowed:** only the signed-in coach's own partition. The
  `coach-tenant` role pins every request there (decision 3,
  [ADR-021](ADR-021-tenant-isolation-at-the-database.md)).
- **How long:** the 4-hour limit on rinkside routes (decision 6).

**The family side works the same way.** Every `api-client` route requires the **`Client`
group** and refuses a token without it with 403, in one shared check on every route. So a
coach's token can't use the family website's routes either. Once allowed in, a family reaches
only the skaters linked to it ([ADR-022](ADR-022-client-isolation-at-the-database.md),
[ADR-024](ADR-024-client-write-link-check.md)).

*Amended 2026-10-24 (owner): "every route" here means every route that needs a sign-in. Two
routes take no token, so neither check applies to them: `api-client`'s coach-code lookup before
sign-up (ADR-022's `code-lookup` role) and `/health`, the up-check (ADR-001).*

**Tests** ([ADR-013](ADR-013-testing-requirement.md)): every rinkside route refuses a request
with no token, refuses a family (`Client`) token with 403, and accepts a coach token; every
`api-client` route refuses a coach (`Coach`) token with 403 and accepts a family token; one
coach's token never reads another coach's lessons (already in ADR-021's tests).

### 8. A way back to the coach website

*Moved to `FeatureDecriptions/Coach App` ("Your dashboard" link) on 2026-11-08 — product
content, not an architecture decision.* The one technical consequence: following the link from
a rinkside sign-in more than 60 minutes old meets decision 6's coach-website limit, so the
website asks for the password first.

### 9. The family website has its own app client

*Decided by the owner, 2026-10-22 (amendment).*

The user pool has **two app clients**: one for the coach website (decision 2, rinkside page
included) and one for the family website. Cognito records in every token which app client
issued it (`client_id` on an access token, `aud` on an ID token).

**Why: what Cognito enforces, not our code.** These hold even if the API code has a mistake:

- ~~**Separate sign-in return addresses.** Each app client lists only its own website's addresses,
  so a family's sign-in can only land on the family website, and a coach's only on the coach
  website. A sign-in link that tries to send a family to the coach website is refused before
  sign-in.~~ *Withdrawn 2026-11-09 (decision 11): the websites use their own sign-in forms, so
  there are no sign-in redirects or return addresses. The separation rests on the two reasons
  below and on each API's app-client and group checks.*
- **The family session ends at 60 minutes in Cognito.** Each app client has its own
  refresh-token lifetime. The family app client's is set to 60 minutes (decision 6), so Cognito
  stops refreshing a family's tokens then. The coach app client stays at 4 hours for the
  rinkside page, and the coach website's shorter limit is still enforced by the API on
  `auth_time`.
- **One side can be turned off alone.** Disabling the family app client stops family sign-ins
  while coaches keep working, and the other way round.

**A small extra in the API code.** `api-coach` accepts only tokens from the coach app client,
and `api-client` only tokens from the family app client. A token from the other app client is
refused with **403**, in the same shared check as decision 7's group check. The REST API's
Cognito authorizer can't tell app clients apart (ADR-019 d3), so this check is in the API code;
no Lambda authorizer is needed. It catches a mistake in the group test itself (a wrong group
name, a reversed comparison). It does **not** add a separate layer against a route that skips
the shared check altogether, because both tests are in that one check. Decision 7's per-route
tests are what catch a skipped check.
- **Dev containment disables both** ([ADR-011](ADR-011-staging-environment.md) d6c), in one
  script, so a missed step can't leave families able to sign in.
- **A person in both groups** (a coach who is also a parent, see
  `FeatureDecriptions/Coach Who Is Also a Parent.md`) signs in on each website separately. Each
  token works on its own website's API only. *Owner, 2026-11-26:* neither website links to the
  other; the website signed in on decides the side.

**Tests** ([ADR-013](ADR-013-testing-requirement.md)): every `api-coach` route refuses a token
from the family app client with 403, even when it carries the `Coach` group; every
`api-client` route refuses a token from the coach app client with 403, even when it carries
the `Client` group.

### 10. A new account gets its group when its email is confirmed

*Decided by the owner, 2026-10-24 (amendment).*

Coach and family sign-up create the Cognito account first, then write the coach's profile or the
family's registration in the first signed-in session ([ADR-016](ADR-016-coach-signup.md) d9,
[ADR-002](ADR-002-client-registration.md), [ADR-022](ADR-022-client-isolation-at-the-database.md)).
Decision 7 refuses a token without a group, so the group must be on the account before then.

- **A Cognito post-confirmation trigger** runs once the person has verified their email. It adds
  `Coach` to an account confirmed through the coach app client and `Client` to one confirmed
  through the family app client (decision 9). The group comes only from the app client ID in the
  event, never from anything the person typed.
- **The website then refreshes its tokens**, so the first signed-in request carries the group.
- *Amended 2026-11-18 (owner, I27):* **Cognito confirms the account before the trigger runs**, so a failed trigger
  leaves the account confirmed with no group, and the person can't retry (found building it, Batch 17b). The trigger
  keeps its call inside Cognito's 5 seconds, its errors page the owner, and the owner adds the group by hand
  (`docs/runbooks/stuck-account.md`). A self-repair route was weighed and set aside: it would give an internet-facing
  API role a Cognito admin permission, for a failure expected to be rare at launch.
- **One small function with one permission:** `cognito-idp:AdminAddUserToGroup` on this user
  pool. It brings BladeBook to seventeen functions. *Sixteen in MVP since 2026-11-11 (ADR-001).*
- **A coach who is also a parent:** adding `Client` to an existing coach account is a separate
  step, after the person proves they own it (`FeatureDecriptions/Coach Who Is Also a Parent.md`).
  *Decided by the owner, 2026-11-30:* a **post-authentication trigger** does it, not an API route,
  so the group permission stays in a function only Cognito calls. It adds `Client` only when the
  sign-in carries the "add the family side" note, came through the family app client, ~~and the account
  has `Coach` and not `Client`~~. It runs on every sign-in, and a failure or a run past 5 seconds fails
  that sign-in, so it returns at once without the note, its errors page the owner, and its cold start
  is measured on dev before it is built on. *Owner, 2026-11-30:* the same `auth-post-confirmation`
  function serves both triggers, told apart by Cognito's `triggerSource`, so the count stays at
  sixteen and no second function holds `AdminAddUserToGroup`; each trigger has its own alarm.
  *Owner, 2026-11-30:* it works the other way round too: through the coach app client, with the
  note, it adds `Coach` to an account that has `Client` and not `Coach` (a family who starts
  coaching). The rule is written once: the group of the app client the sign-in came through.
  *Amended 2026-11-30 (owner): it reads no groups.* On a sign-in carrying the note it adds the group for the
  app client signed in through (coach → `Coach`, family → `Client`), whatever groups the account has: adding a
  group it already has changes nothing, so the function keeps its one permission. It runs on every sign-in, so a
  failure or a run past 5 seconds blocks that sign-in (`FeatureDecriptions/Coach Who Is Also a Parent.md`).

**Tests** ([ADR-013](ADR-013-testing-requirement.md)): an account confirmed through the coach app
client gets `Coach` only, and one confirmed through the family app client gets `Client` only; the
first registration or profile request after confirmation succeeds; nothing in the request can
change which group is added. *Amended 2026-11-30: the post-authentication branch is tested so that with the note it adds `Coach` only through the
coach app client and `Client` only through the family app client; nothing in the request can choose the group; it
returns at once without the note; and neither trigger's event can take the other's job.*

### 11. BladeBook's own sign-in forms, talking to Cognito directly

*Decided by the owner, 2026-11-09 (amendment).*

Every page that asks for an email, a password or a code is **BladeBook's own page**, in the coach
or family website's design: creating the account, verifying the email, logging in, forgot
password, the password asked again (decision 4's schedule save, and signing in again after
decision 6's limits), changing the password, and a coach's multi-factor authentication (MFA)
code. Cognito's hosted sign-in pages ("managed login") are **not** used.

- **The browser calls Cognito itself,** with the user pool's public calls: `SignUp`,
  `ConfirmSignUp`, `ResendConfirmationCode`, `InitiateAuth` and `RespondToAuthChallenge`,
  `ForgotPassword`, `ConfirmForgotPassword` and `ChangePassword`. **Passwords and codes go from
  the browser to Cognito only.** They never reach `api-coach`, `api-client`, a log or the table;
  the APIs only ever see the ID token Cognito returns.
- **Sign-in uses Secure Remote Password (SRP)** (`ALLOW_USER_SRP_AUTH`), so the password itself
  isn't sent even to Cognito, with `ALLOW_REFRESH_TOKEN_AUTH` for refreshing. Each app client is
  public (no client secret) and has no OAuth flows, no hosted domain and no callback or sign-out
  addresses.
- **Cognito still owns the credentials** (ADR-016): storing and checking passwords, the password
  policy, the lockout after repeated wrong passwords, the email verification and reset codes, and
  MFA. The forms only collect what Cognito asks for and show what it answers.
- **"Prevent user existence errors" is on** for both app clients, so logging in and forgot
  password don't reveal whether an email has an account. The forms word Cognito's answers in
  BladeBook's own language (the wording is product: the log-in, sign-up and forgot-password
  feature files).
- **Each website uses only its own app client ID.** The IDs are public, as any browser
  app's are. Someone could call `SignUp` with the other website's ID; decision 10 would then give
  that account the other group. That was equally true with Cognito's hosted pages, because the
  sign-up call is public either way, and coach sign-up is self-serve anyway (ADR-016 d1), so this
  opens nothing new.

**Why** (owner): sign-up stays one continuous flow in BladeBook's look. A family doesn't leave
mid-sign-up for a differently styled Cognito page and come back, which is one barrier fewer for
older users. It also matches the Harbor designs as drawn.

**What it changes:**
- Decision 9's first reason is withdrawn (above); its other reasons stand.
- The domains in [ADR-011](ADR-011-staging-environment.md) decision 7a and
  [ADR-027](ADR-027-on-demand-dev-environment.md) are no longer needed for Cognito's sign-in
  redirects; the cross-origin (CORS) rule and the custom domain still need them.
- The websites need a browser library that does SRP ~~(Open)~~ *: AWS Amplify's Auth module (2026-11-12, amendment above).*
- ~~Until the user pool exists, the local build's token stub stands in for these calls (the root
  `README.md`, shortcuts SC-1 and SC-10).~~ *Built 2026-11-20 (Batch 18); SC-1 and SC-10 closed.*

**Tests** ([ADR-013](ADR-013-testing-requirement.md)): no request to `api-coach` or `api-client`
carries a password or a code; both app clients allow only SRP and refresh, with no secret and no
OAuth; a wrong password and an unknown email get the same answer.

---

## Alternatives considered

- **Keep all three layers, on a subdomain** (`rink.<domain>`). Discussed with the owner on
  2026-10-05 and recommended at the time, because it would have extended the token
  separation to browser storage on the phone. Rejected once the separation itself was
  questioned: it keeps blocker #8 and adds DNS, certificate and CORS work to protect a case
  the website, signed in on the same phone, already undermines.
- **Keep the separate app client, drop `api-checkin`.** Still needs the Lambda authorizer to
  make the separate client mean anything. Most of the cost for little of the benefit.
- **Keep `api-checkin`, drop the separate app client.** An infrastructure boundary around the
  check-in code with nothing to stop a coach token from reaching `api-coach` directly. The
  separate function would protect against a defect in check-in code, which `coach-tenant`
  already confines to the coach's own partition.
- **A native app.** Ruled out for now (see Context).

---

## Consequences

- **Blocker #8 is gone.** No Lambda authorizer, nothing to build in front of `api-coach`,
  and one less decision before the API functions.
- **Twelve functions, not thirteen.** `api-checkin.jar` and the `checkin-tenant` role are
  removed. ADR-021's database-gate tests need only `coach-tenant`.
- **A stolen or unattended signed-in phone reaches more than before.** Without a recent
  sign-in it cannot save a schedule change, but it can read the roster, the payments view and
  the profile, reveal contact details, record attendance and cancel lessons. That was largely
  true already through the website on the same phone, but it is now true of the rinkside
  page as well. Coach MFA (§7) and a sensible session length are the remaining guards.
- **The rinkside session can't be made shorter than the website's.** One app client means
  one refresh window. Set it for the website; the rinkside page lives with it. *Amended
  2026-10-05: decision 6 gives the two different limits anyway, enforced by the API on
  `auth_time`, with the longer one (4 hours) on the rinkside page.* *Amended 2026-10-22: true of
  the coach app client only; the family website has its own (decision 9).*
- **The check-in code runs inside `api-coach`.** A defect there runs with `coach-tenant`'s
  actions rather than `checkin-tenant`'s narrower ones. ADR-021 still confines it to the
  signed-in coach's partition.
- **`web/` is simpler to deploy.** The coach website and the rinkside page ship together.
  The rinkside page is still its own entry point with its own service worker, so the testing
  ADR-014 asks of it (queue survives reload, duplicate replay dropped, and so on) is
  unchanged.
- **Staging containment disables one coach app client** (ADR-011 d6c), plus the family
  website's if it has its own. *Read "staging" as dev since ADR-027.* *Amended 2026-10-22:
  the family website has its own (decision 9), so containment disables two.*

---

## Open

- **The offline copy after the session ends.** *Added 2026-10-21 with decision 7.* With no
  signal, the page shows today's cached lessons without asking the server. Two questions
  follow. Should the page stop showing them once the 4 hours are up? Doing so would also stop
  offline check-ins, which decision 6 lets queue past the limit. And should logging out remove
  the cached lessons from the phone~~, along with the queue~~? *The queue half was settled
  2026-11-09 by the owner (R2): logging out keeps the queue (decision 6). Whether the cached
  lessons are wiped at logout is still open.*
- ~~**The same group check on `api-client`.** *Added 2026-10-21.* Decision 7 makes `api-coach`
  refuse a token without the `Coach` group. Whether `api-client` should refuse one without
  the `Client` group isn't yet written down.~~ **Settled 2026-10-21 by the owner:** yes.
  `api-client` refuses a token without the `Client` group with 403 (decision 7).
- ~~**Where the family website lives.** *Added 2026-10-22.* The coach website is at
  `<domain>/coach` and the rinkside page at `<domain>/coach/rinkside`, but no ADR says where
  the family website is served: `<domain>/`, `<domain>/family`, or a domain of its own. The
  answer sets its CloudFront path, its sign-in redirect addresses, and the links in family
  emails. *(No sign-in redirects since decision 11, 2026-11-09.)*~~ *Settled 2026-11-16 by the owner: `family.bladebook.org`, a host of its own (amendment above).*
- ~~**Which browser library does the Secure Remote Password (SRP) sign-in** for decision 11's
  forms, for example AWS Amplify's Auth module or `amazon-cognito-identity-js`. *Added
  2026-11-09.* It runs on both websites and the rinkside page, so its size and how it stores the
  tokens matter (the local build keeps them for one browser tab).~~ *Settled 2026-11-12 by the
  owner: Amplify's Auth module, wrapped, pinned, tokens in tab storage (amendment above).*
- ~~**Whether the family website has its own Cognito app client.** *Added 2026-10-22.* The
  Consequences above and [ADR-011](ADR-011-staging-environment.md)'s amendment of 2026-10-05
  both say "the family website's, if it has its own." With one shared app client, the sign-in
  redirect addresses and token settings are set once for both sites, and decision 7's group
  checks are the only thing keeping a coach's token off the family routes. With its own app
  client, each site's settings stay separate, and dev containment disables two app clients.~~
  **Settled 2026-10-22 by the owner:** it has its own (decision 9).
- **Whether other actions need a recent sign-in too.** Candidates: day or week cancellation
  (from the week view or rinkside), removing a student, approve and decline, and changing
  the coach's contact or payment details. Each is less destructive than a schedule save but
  still worth asking about. *2026-10-13: removing a student is Phase 2 (Blockers #17), so it is
  no longer an MVP candidate.*
- ~~**The website's refresh-token lifetime.**~~ **Settled 2026-10-05, decision 6:** 60 minutes
  on the coach and family websites, 4 hours on the rinkside page, from sign-in.
- ~~**Confirm the iPhone home-screen storage behaviour** in decision 1 on a real device.~~
  *Dropped 2026-10-12:* no home-screen use is assumed.
- ~~**Safari may clear the rinkside page's storage.** In an ordinary Safari tab, a site's
  stored data (the service worker's offline copy, ADR-014's offline queue, the sign-in) can be
  removed after 7 days of Safari use without a visit to the site. A coach back from a week off
  could reach a rink with no signal and find the page won't open offline. Decide what the page
  says, and whether anything else is needed. *Added 2026-10-12.*~~ **Settled 2026-10-13 by the
  owner:** offline capture stays and the gap is guarded. If the page opens with signal and its
  offline copy is gone, it says so and reloads it; queued entries are sent as soon as there is
  signal. See [ADR-014](ADR-014-check-in-app-and-offline-capture.md)'s amendment of 2026-10-13.
- ~~**How the coach gets to the rinkside page** without a home-screen icon: a link in the
  morning email, a large link on the coach website's home page, a bookmark. *Added 2026-10-12.*~~
  *Settled 2026-10-13 by the owner:* a large link on the Today page and a link in a new
  morning email to the coach (see the amendment of 2026-10-13).

---

## Revisit if

- Sign-in with another account (Google, Apple) is wanted: that needs Cognito's hosted pages, so
  decision 11 would be revisited. *Added 2026-11-09.*
- A native app is reconsidered. A native app with its own sign-in is the case the original
  separation fit, and ADR-014 decisions 10 and 11 are the starting point.
- A coach reports a lost or stolen phone being used against their account. That is the
  threat this ADR accepts more of, and the answer may be a shorter session or a wider
  recent-sign-in rule rather than a return to separate app clients.
