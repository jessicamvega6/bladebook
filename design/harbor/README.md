# Harbor

**Harbor is the BladeBook theme.** Chosen 2026-10-01 from the five directions in
`design/redesign/`. Forest, the theme every earlier screen was drawn in, now lives in
`DecidedAgainst/forest-theme/`.

Figtree, deep teal (`#0E6C68`) for every action and selection, coral (`#C2513A`) for small
moments, warm sand neutrals, pill buttons and a centred pill navigation. Light-only by design.

## Files

| Path | What it is |
|---|---|
| `harbor.css` | The whole stylesheet: Harbor tokens on `:root` (WCAG AA checked), the shared component layer, form controls and phone-width rules. Wrap a page in `<div class="bb" data-layout="top">`. Taken from the schedule demo, which carries the contrast-checked tokens. |
| `shared.js` | What the three apps share: sample data (Coach Dana Whitfield; today is Wed, Oct 14, 2026), date and money helpers, controls bound to state, the modal overlay and the browser runtime. |
| `build-app.mjs` | Builds the client website or the rinkside app: `node design/harbor/build-app.mjs client` (or `rinkside`). |
| `library.js` | The component vocabulary (`card`, `row`, `badge`, `banner`, `stat`, `monthGrid`, …) and the 41 redesigned screens, extracted unchanged from `redesign/option-5-harbor.html`. |
| `coach/` | The coach website: 105 pages, as an interactive demo and as static designs. |
| `client/` | The family website: 101 pages. |
| `rinkside/` | The rinkside check-in app: 24 phone screens. |

## Coach website — `coach/`

**Open `coach/static/index.html`** for the gallery of every page, or **`coach/demo/index.html`**
for the clickable demo. Both are generated. Edit the sources and rebuild:

```
node design/harbor/coach/build.mjs
```

| Source | Covers |
|---|---|
| `app.js`, `app.css` | Sample data (coach Dana Whitfield; today is Wed, Oct 14, 2026, 8:15 AM), the shell and navigation, interactive helpers, log in, forgot password, sign-up, and the Today dashboard |
| `screens-calendar.*` | Month, week and day views, and the cancel preview (release or hold per lesson) |
| `screens-students.*` | Student list (each skater's organization and number from sign-up, ADR-029; contact details read-only, families edit their own; remove is Phase 2) and the pending list (each skater's number; approve, decline). Approving changes only the skater’s record; no shared lesson waits on it (ADR-033) |
| `screens-cancelled.*` | Cancelled lessons (Batch 36): the Lessons page's Attendance and Cancelled tabs (every cancellation, late ones marked, 50 to a page), and a late cancellation on Payments (unpaid, and waived). Its sample cancellations exist only in its own presets |
| `screens-payments-late-fee.*` | The late-payment fee (Batch 38; `FeatureDecriptions/Late-Payment Fee.md`, ADR-035): its settings at sign-up and on Profile → Payments, beside the booking block’s switch and days (one shared days field when both are on), with the sentences families will be told; on Payments a late lesson’s amount split out, *$60.00 ($50.00 + $10.00 late-payment fee)*, with *Waive $10 fee* and its confirmation; and the financial page’s Late Payment fee column (drawn in `screens-money-profile.*`). Field error wording is this design’s proposal |
| `screens-payments-paused.*` | Booking paused for an unpaid balance (Batch 39; `FeatureDecriptions/Prevent Booking.md`): on Payments, a banner per paused family asking to keep or cancel their upcoming lessons, above the date range; *Cancel lessons*’ confirmation, with a sentence when a lesson is shared; and the notes after a payment lifts the pause and after *Undo* brings it back. Paused families exist only in its presets. The confirmations after *Keep* and *Cancel* are this design’s wording |
| `screens-money-profile.*` | Lessons (attendance corrections), Payments, Profile (five tabs) and Email templates (Phase 2) |
| `screens-other-side.*` | A family who is also a coach (Batch 33): the question after a family logs in here (*Are you a skater or parent also signing up for BladeBook as a coach?*), the password typed again, No (logged out) and Yes (business details, the login email already verified) |
| `screens-support.*` | BladeBook Support (Batch 28): the signed-out page of frequently asked questions (FAQ) on passwords and two-step sign-in, the coach's form to turn two-step sign-in off, and sent. Static designs only; not wired into the demo |
| `screens-profile-mfa.*` | Two-step sign-in, a coach's multi-factor authentication (MFA) with an authenticator app (Batch 28): turning it on and off in Profile → Account, and the code at log-in |
| `schedule.html` | The schedule section: weekly editor, time off (new or edited), special schedules, review, the *Confirm it's you* box before a save (with the authenticator code when two-step sign-in is on) and save status. A copy of `redesign/harbor-schedule-creator-demo.html` with the shared navigation and October sample dates |
| `build.mjs` | Writes `demo/` and `static/`. Static pages are rendered from each screen file's `PRESETS` and from fixed states of `schedule.html` |

Navigation: **Today · Calendar · Schedule · Students · Lessons · Payments · Profile**.

### Pages

105 static pages. New means no design existed before; redesigned means a Forest screen existed.

| Group | Pages |
|---|---|
| Sign in | Log in, forgot password (email a code; code and new password) — new; the two-step sign-in code and a wrong code — new 2026-11-23 (Batch 28); a family logs in here — are you also signing up as a coach?, the password again, and No — new 2026-12-03 (Batch 33); BladeBook Support, its form and sent — new 2026-12-03 (Batch 28, static only) |
| Sign up | Account, verify login email, business details (different / same email), confirm business email, all set — redesigned; business details after a family's Yes, the login email already verified — new 2026-12-03 (Batch 33); business details with the late-payment fee not yet chosen, and with it on (one days field shared with pausing booking) — new 2026-12-16 (Batch 38) |
| Dashboard | Today — new (the Forest "dashboard" was the schedule hub); Today with the coach code not working yet — new |
| Calendar | Month — new; week — redesigned; day — new; cancel preview (release or hold per lesson) — redesigned; cancel preview for the rest of the week (everything held, no question; 2026-11-08) — new; cancelling a shared lesson — new; week after cancelling — new |
| Schedule | Hub, weekly editor (with skaters per lesson, rink and ice type on each block; a block with no ice type blocks review), editor with no ice type — new, editor with overlapping blocks, time off or special?, time off, time off overlap, review (schedule and time off), save status (applying, done) — redesigned; **special schedule dated form — new**; edit time off (opened with its saved dates; dates moved; already started) and its review listing only the lesson on an added date and the dates given back — new 2026-11-23 (G-30, Batch 21); *Confirm it's you* before a save, password only (as built in Batch 18), with the authenticator code, and with a wrong code — new 2026-11-23 (Batch 28) |
| Students | Student list, pending list, decline, nobody waiting — new |
| Lessons | Pick a range, attendance corrections — redesigned; the Cancelled tab, and the Cancelled tab with more than 50 — new 2026-12-06 (Batch 36) |
| Payments | Pick a range, unpaid, all — redesigned; mark paid with how they paid, mark paid with Other and what they used (2026-11-12), waive, lessons from before last year (view only), financial summary — new; a family reported paid, with Confirm paid — new 2026-12-03 (Batch 34); a late cancellation, unpaid and waived — new 2026-12-06 (Batch 36); lessons with a late-payment fee (split out, with Waive $10 fee), waiving the fee alone, all with a fee paid and a fee waived, and the financial summary’s Late Payment fee column — new 2026-12-16 (Batch 38); a paid late cancellation on the financial summary, in gross with nothing extra shown, and the download's Late cancellations paid column — new 2026-12-21 (Batch 36); a family’s booking paused, two families paused, cancel their lessons? (and with a shared lesson), lessons kept, lessons cancelled, paid and booking open again, and *Undo* pausing it again — new 2026-12-24 (Batch 39) |
| Profile | Details and coach code, details with the coach code not working yet (new, ADR-016 amended 2026-11-06), business email, visibility and texts — redesigned; payments, account — new; two-step sign-in on, turning it on (check it's you, add to the app, type a code, wrong code, done) and turning it off — new 2026-11-23 (Batch 28); late payments with the booking pause off, with the fee off, and a $0 fee refused — new 2026-12-16 (Batch 38); Payments now carries the Late payments card |
| Phase 2 | The coach's daily report (2026-11-11; tagged Phase 2 on Email templates). Email templates, with the shared-lesson invitation and its “no longer available” email — new; personal price and remove a student (moved to Phase 2, 2026-10-13). The consent-link invitation, the shared-lesson warning and the other emails ADR-033 moved to Phase 2 aren’t drawn |

### What the demo does not do

- The schedule section (`schedule.html`) keeps its own sample data. A change saved there
  doesn't appear in the calendar, and the other way round.
- Sign-in, sign-up and password reset accept anything; there is no Cognito behind them.
- What removing a student means is still open (`docs/Open-Pending.md`). The remove dialog shows
  one reading: upcoming lessons are cancelled and past ones are kept.

## Client website — `client/`

`client/static/index.html` (gallery) and `client/demo/index.html` (demo). Sources: `app.js`
(families, shell), `screens-booking.*` (book, pick times, confirm and repeat, results,
My bookings, cancel, change a repeating lesson, sharing a lesson, the share step refusing a skater who isn’t the coach’s student, a sibling not yet accepted, the share-check still checking or failing (Book stays off; the demo bar’s “Make the share-check fail” box shows the failure), and withdrawing an invitation) and `screens-account.*`
(log in, forgot password, sign-up with a coach code, home, profile with share codes (and adding a skater with "None of my coaches yet", ADR-025 item k), the shared-lesson invitation page and its accepted state),
`screens-other-side.*` (Batch 33: a coach logs in here and is asked *Are you a coach also signing up for BladeBook as a skater?*, the password again, No, and family sign-up opened already logged in; and the family log-in's two-step sign-in code, asked only of a coach's account with it turned on), `screens-support.*` (Batch 28: BladeBook Support, the family's form to turn two-step sign-in off, and sent; static designs only), `screens-late-fee.*` (Batch 38, 2026-12-16: Coach Dana’s late-payment warning in her rules card, under the cancellation notice, on the booking pages, with the booking pause on or off; on Payments a late lesson’s amount split out under it, and ticking it adds the whole amount; the fee rows exist only in its presets), `screens-paused.*` (Batch 39, 2026-12-24: booking paused for an unpaid balance: the message and *Go to Payments* in place of Coach Dana’s open times, the same page once the family has reported paying, a booking refused on a page left open, with one coach of two, the share step’s general message about a paused family’s skater, the warning with only the booking pause on, and the rules card with neither setting on; presets only), and `screens-pay.*` (Batch 34, 2026-12-03: Payments in the top navigation, one section per coach with checkboxes and a Pay button, the payment options, reported paid with Undo, a coach charging Canadian dollars, and the page opened from the payment-reminder email; static designs with fixed sample rows, replacing the Phase 2 Payments page). Since 2026-12-06, `screens-mfa.*` (Batch 35): two-step sign-in for families, a Signing in card on Profile, the same three setup steps as the coach's, a wrong code, and turning it off. Texts to families are Phase 2, so the SMS opt-ins show as Phase 2.

The demo bar switches between **Grace Chen** (approved; parent of Mia and Noah) and
**Sarah Park** (waiting for approval). A waiting family sees only Home and Profile: no
schedule, open times or coach contact details (ADR-022 d6). **Tom Okafor** is the invited family: his Zoe is already
Coach Dana's student, and Grace invited her to share Mia's Friday 8:30 lesson. The invitation waits on Tom's Home; See
the invitation, then Go ahead, and Zoe's seat is booked (invite → accept → booked). Grace's My bookings shows the
invitation until Tom answers.

**Shared lessons only with the coach's students (ADR-033).** Only a skater the coach has accepted can be invited or
added as a sibling. At the share step the site asks the share-check endpoint whether the code's skater is on the coach's
student list. In the demo, book a morning-ice time with Coach Dana and type `MIA-7R2LC` (Mia Reyes, who skates with
another coach) or a waiting skater's code such as `AVA-8TQWD`: the booking stops at the share step with "isn't one of
Coach Dana's students yet" and nothing is booked. The family's own skaters are listed under the share box; one the coach
hasn't accepted yet (add a skater under Profile to see it) is shown as not available to add and can't be picked. Inviting
a skater new to the coach, the consent link that joins them to the roster, a seat waiting for the coach and the red
shared-lesson banners are Phase 2 and aren't in these designs.

**More than one coach (ADR-025):** Grace's Mia and Noah also skate with **Coach Ben Ortiz** (power skating;
48-hour notice), and Noah is waiting for **Coach Lauren Hayes**. These coaches exist only in the family demo. The
booking pages have a Coach dropdown; picks are kept across coaches; clashes are warned about; the result has a
section per coach, including one where Coach Ben's booking didn't go through. The profile adds a coach with a code
(try `6P2D-NB4Y`), and adding a skater asks which coaches they join. Sign-up takes several coach codes
(`7K2Q-M9XT`, `4R8T-WH6C`, `3J9W-QZ7E`, `6P2D-NB4Y`). Home has one card per coach, and a family is "waiting" only
until any coach approves a skater.

The family profile has no Remove button and share codes can't be refreshed (owner, 2026-10-13). What removing a
skater means is still the open "delete a student" decision.

## Rinkside app — `rinkside/`

`rinkside/static/index.html` and `rinkside/demo/index.html`. A 390-pixel phone, centred on
wide screens and full-screen on a phone. Now is 6:35 AM at Pelham Civic Center. The demo bar
turns signal off and on, moves the clock to 5:45 or 8:40 AM, and opens the app with nothing loaded.
Today's 6:00 lesson is shared by Sam and Leo: one card, each skater with their own check-in, and cancelling it
cancels both (ADR-026 d6).
The demo bar's *Open after Safari cleared it* logs the coach out, as Safari's clearing does, and after log-in Today says the
page is saved for no signal again (G-32, Batch 25). The wording is true on a first visit too, so the page never has to tell
the two apart. A coach with two-step sign-in on types the authenticator code after the password (`signin-code`, Batch 28).
Entries made with no signal are saved on the phone and sent when signal returns; one is
cleared because the family cancelled meanwhile, and the lesson shows as cancelled on Today
(ADR-014 d4). Entries still waiting survive a log-out and send after the same coach logs in
again (owner, 2026-11-09). Cancelling always confirms and asks release or hold per lesson (ADR-009 d5a), except
*Cancel rest of week* on the Week tab, which holds every booked lesson and open time left (2026-11-08).

## Rebuilding

```
node design/harbor/coach/build.mjs
node design/harbor/build-app.mjs client
node design/harbor/build-app.mjs rinkside
```
