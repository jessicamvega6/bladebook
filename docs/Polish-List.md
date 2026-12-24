# BladeBook — Polish List

**Purpose:** Small things noticed while using the app that should change: wording, layout,
spacing, colours, button labels, ordering. One line per item. Anything that turns out to need a
real decision moves to `Open-Pending.md`; anything that needs a coach's view goes to
`Items to ask Kim About.md`.

**How to add an item:** put it under the app it's in, and say what bothers you. Add what you'd
prefer if you know.

**When it's done:** strike it through and add *Done <date>* (and the batch or pull request).

---

## Coach app

- [ ] Schedule, **Your teaching week**: remove "no dates, just the shape of your week" from the
  line under the heading, leaving "Repeats every week." (`web/src/coach/pages/Schedule.tsx:501`).
- [ ] **New feature:** Schedule: let the coach delete their normal (weekly) schedule. Doing so
  removes every lesson time from the calendar except the dates covered by a special schedule.
  Special schedules and time off can already be deleted one by one; the weekly schedule
  can't (`web/src/coach/pages/Schedule.tsx:128`). Booked lessons in the removed times: treat
  it like any other schedule change and reuse what exists today, i.e. the same review
  (`ChangeReview`, from `previewWeekly` with no blocks), cancellations, schedule-change emails
  and save status as editing the weekly schedule (owner, 2026-11-23).
- [ ] **Lessons** and **Payments**: picking a date a year or more ahead in the date range shows
  a full-page error with no way back. Handle it on the page instead (an inline message on the
  date field, like the existing range error) so the coach can just pick another date
  (`web/src/coach/pages/Lessons.tsx:87`, `web/src/coach/pages/Payments.tsx:92`).
- [ ] **Lessons** and **Payments**: when the "The end date is before the start date." error shows
  under **To**, the **From** field drops down out of line with it. The two date fields should
  stay level with each other whether or not an error is showing (line them up by their tops, and
  let the error sit below without pushing **From** around) (`web/src/coach/pages/Lessons.tsx:84`,
  `web/src/coach/pages/Payments.tsx:89`).
- [ ] Sign-up, **How families reach you**: when **Use my login email** is picked, remove the line
  "Same as your login email, so no extra check is needed." under the email box
  (`web/src/coach/pages/SignupBusiness.tsx:100`). The designs under `design/harbor/` say it too.
- [ ] Log in: remove the line "Sign-in is handled by Amazon Cognito. After five wrong passwords,
  wait a few minutes before trying again." under the form (`web/src/coach/pages/SignIn.tsx:163`)
  (owner, 2026-12-23).
- [ ] **Lessons** and **Payments**: add a **Today** button by the date range that picks today's
  date for the coach, filling both **From** and **To**
  (`web/src/coach/pages/Lessons.tsx:164`, `web/src/coach/pages/Payments.tsx:96`)
  (owner, 2026-12-23).

## Family app

- [x] ~~Book page: remove the **Taller = longer lesson** note from the legend
  (`web/src/family/pages/Book.tsx:452`).~~ *Done 2026-12-17 (branch `lookRefactor`)*
- [x] ~~Log in page: add more space between the **Password** field, the **Forgot/change password**
  link and the **Log in** button; they sit too close together (`web/src/family/pages/Login.tsx:62`).~~
  *Done 2026-12-17 (branch `lookRefactor`)*
- [x] ~~Home page: add padding to the bottom of the **Today** and **Coming up** cards
  (`web/src/family/pages/Home.tsx`).~~ *Done 2026-12-17 (branch `lookRefactor`)*
- [ ] My bookings: remove the **Shared lesson** badge from a lesson once the original invitee
  has left it, so it's no longer shown as "shared" as it is a private lesson now.
- [x] ~~Home page, **Today** card: remove any text about upcoming lessons (e.g. "Next: Sully, Wed,
  Nov 18 at 5am" under "No lessons today"). The Today card is only about what's happening
  today; upcoming lessons belong in **Coming up** (`web/src/family/pages/Home.tsx:144`).~~
  *Done 2026-12-17 (branch `lookRefactor`)*
- [x] ~~Profile, **Your coaches**: the dashed border around **Add a coach** is wonky. The dots
  are missing from the bottom-left and bottom-right corners (`web/src/family/pages/Profile.tsx`).~~
  *Done 2026-12-17 (branch `lookRefactor`): **Add a skater** had it too; both now sit inset from the card's edges.*
- [ ] Profile, **Add a coach**: if the code entered belongs to a coach this family is already
  with, say so plainly (a duplicate message, e.g. "You're already with Coach Kim"). Today it
  only shows "Already Coach Kim's student" beside each skater, which is easy to miss
  (`web/src/family/pages/Profile.tsx:275`).
- [x] ~~Profile: make the **Add a skater** and **Add a coach** buttons more distinct. Right now
  they're plain dashed add-rows that blend into the cards (`Profile.tsx:162`, `Profile.tsx:237`).~~
  *Not needed 2026-12-17 (owner): insetting them for the dashed-border fix above made them stand out enough.*
- [x] ~~Profile: move the **Save** button for the family's details (name, email, mobile) up to
  that part of the form. It currently sits at the very bottom beside **Log out**, far from the
  fields it saves (`Profile.tsx:135`).~~ *Done 2026-12-17 (branch `lookRefactor`)*
- [ ] **New feature:** let a family set a primary coach, so that coach is shown first on the
  **Book** page. Today the Book page starts on the skater's first approved coach, in the order
  the server sends them, and lists the coaches in that order in the **Coach** menu
  (`web/src/family/pages/Book.tsx:67`, `Book.tsx:263`) (owner, 2026-12-21).
- [ ] My bookings: list every approved coach in the **Coach** filter, even one the skater has
  nothing booked with at the moment. Today the filter lists only coaches with lessons coming up,
  and shows only once two or more have them (`web/src/family/pages/Bookings.tsx:91`,
  `Bookings.tsx:138`). This replaces the earlier ruling (owner, 2026-10-13) (owner, 2026-12-21).
- [ ] Book page, the result after booking: when a coach's booking didn't go through, remove the
  line "Each coach’s booking goes through on its own. Try again below for the one that didn’t."
  under the heading, and its "ones that didn’t" version (`web/src/family/pages/Book.tsx:626`)
  (owner, 2026-12-23).
- [ ] Payments page: create a better legend. Today it's one block of text: "Owed: the coach
  recorded the lesson, or it was cancelled inside the notice period. Pending: it hasn’t ended
  yet, or the coach hasn’t recorded attendance. You can pay for a lesson once it has ended.
  Lessons from before January 1 last year aren’t listed; ask your coach about those. Reported
  paid: you told the coach you paid; it shows as paid once they confirm."
  (`web/src/family/pages/Payments.tsx:196`, on `feature/batch-34-family-pay`) (owner, 2026-12-23).

## Rinkside app

- [ ] **Week** view: a day with no bookings says **No lessons** even when the coach is offering
  lesson times that day. Show **Open slots** when the coach is offering times but no one has
  booked, and **No lessons** only when the coach isn't offering any that day
  (`web/src/rinkside/WeekTab.tsx:108`).

## Shared / everywhere

- [ ] **New feature:** sign-up pages, coach and family: let the password be shown, not just
  dots, so people can check what they typed. Family sign-up has **Password** and
  **Confirm password**; coach sign-up has **Password** only
  (`web/src/coach/pages/SignIn.tsx:239`, `web/src/family/pages/Signup.tsx:260`).
- [ ] Change any text that says **No ice** to **Not available**. In the app today that's the
  day label on the family **Book** page for a day with no lesson times
  (`web/src/family/pages/Book.tsx:403`); the designs under `design/harbor/` and
  `FeatureDecriptions/Bookings` say it too. Leave "has no ice type" alone: that's a schedule
  error about a block with no ice type picked, not a day without lessons.
- [ ] **Support form**, coach and family: show a loading icon (spinner) on **Send** while the
  question is being sent. Today the button only greys out, so it isn't clear anything is
  happening (`web/src/shared/components/Support.tsx:187`).

## Code tidy-ups

- [ ] Logs: add the `coachId` to error and warning lines about one coach, in the line's `ids`, so
  the coach can be read straight off it. Today `email refused by SES, not retried: <template>`
  from a scheduled job names no one: on 2026-12-21 finding which coach's `coach-unpaid-weekly`
  SES refused took the trace, `consumer-invite`'s lines and each coach's profile
  (`Sending.java:32`). The internal ID only, never a name or address (ADR-MASTER §18).

- [ ] `CoachRepository` and `ScheduleRepository` each keep a private copy of the one-line
  `s(String)` helper (wraps a string as a DynamoDB string value). Every repository written
  since Batch 3 uses the shared `FamilyItems.s(...)` instead. Switch these two over and delete
  their copies (`CoachRepository.java:254`, `ScheduleRepository.java:432`).
- [ ] Emails: check the logic that builds each email. It may have drifted, with emails added
  later each getting their own way of doing things (wording, formatting, who gets it) instead of
  sharing the common logic. For each difference, decide whether it's warranted; fold back the
  ones that aren't (`NotificationService.java`, `BusinessEmails.java`, `EmailFormat.java`).
- [ ] Add Swagger to the running Lambda (owner, 2026-12-22). This goes against the current
  ruling: springdoc is a test-only dependency, never in a Lambda package, and CI fails the build
  if Swagger is found in one (`docs/adr/ADR-MASTER.md` §22, owner 2026-11-25;
  `.github/workflows/ci.yml:61`). Today each API's OpenAPI document is generated by a test and
  committed under `docs/api/`. Doing this means changing that ruling first, deciding which
  environments serve it (dev only, or prod too), and whether it needs signing in.
- [ ] Vite warns on every build and test run (owner, 2026-12-23):
  "(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`, which is
  planned to become the default in a future major version of Vite: `__dirname`
  (vite.config.ts:54:24). Use `import.meta.dirname` instead." Swap `__dirname` for
  `import.meta.dirname` on all three lines that use it (`web/vite.config.ts:54`, `:55`, `:56`);
  the warning names only the first. That fixes it, where `VITE_CONFIG_NATIVE_IGNORE_WARNING=true`
  would only hide it.

## Legal and licensing

- [ ] Send the code through a prompt to check which laws apply to this software, since the owner
  plans to sell licences for it (owner, 2026-12-21).
