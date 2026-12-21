# Spec: End-to-end flows (MVP)

**Status:** Draft — 2026-12-17
**Sources:** ADR-013 (decision 3c: the two Playwright flows), ADR-027 (decision 7 and the 2026-10-15 amendment:
the post-deploy check; decision 3: test accounts on the test mailbox), ADR-016 (the business email, amendments
2026-10-13, 2026-11-06, 2026-11-12), ADR-002 (decision 1: family registration), ADR-029 (skater numbers),
`FeatureDecriptions/Coach Sign Up`, `FeatureDecriptions/Client Sign Up`, `FeatureDecriptions/Bookings:`,
`FeatureDecriptions/Schedule Creater.md`, `FeatureDecriptions/Email templates Needed:`, Open-Pending (the
2026-10-12 cross-tenant canary ruling; the WAF block-mode to-do); the owner, 2026-12-17 (the four sign-up flows)
**Depends on:** coach sign-up, family sign-up, coach approval, the weekly schedule editor and its review page, booking,
the schedule-change email, and dev built from seed data (ADR-028)
**Out of scope:** component and API tests (ADR-013 decisions 1–3b); the ZAP scan (Batch 30c); repeating bookings,
shared lessons and the coach's calendar cancel. These are covered below the end-to-end level.

## Summary
Six flows that drive the real websites in a browser (Playwright), against a real stack, signed in through real
Cognito. They catch what component and API tests can't: the frontend sending a field the backend doesn't read, the
change-data-capture path stalling, and an email that never goes out. Flows 1–4 are sign-ups. Flows 5 and 6 are
ADR-013's two flows: booking a lesson, and saving a schedule change that cancels bookings. Flow 6 also runs once
against production after every approved deploy, as the post-deploy check.

## Assumed in every example
- **Where they run:** all six run against dev, built from seed data. Only flow 6 runs against production (ADR-027,
  amended 2026-10-15), and it uses the post-deploy check's standing test accounts (section 7), never accounts made by sign-up.
- **Email:** every address is on the test receiving domain, `e2e.dev.bladebook.org` in dev. SES (Simple Email
  Service) receives the mail and stores it in an S3 bucket, and the test reads it from there (ADR-027, amended
  2026-12-17). Each address carries the run's id, so every run signs up fresh accounts.
- **One chain in dev (proposed, owner to confirm; see Open questions):** flows run in order and each builds on the
  last. Flow 1's coach builds the schedule that flows 3–6 use, so the bookings are known exactly and the seed's
  coaches are left alone.
- **Now** is Monday 2026-12-21, 10:00 Central Time (CT). The first lesson date is **Wednesday 2026-12-23**, more than
  the 24-hour notice period away. In a real run, the dates are worked out from the day it runs.
- Password for every new account: one that meets all five of the user pool's rules: at least 8 characters, an
  uppercase letter, a lowercase letter, a number and a symbol (`infra/lib/identity-stack.ts`).

| Who | Role | Sign-in email |
| --- | --- | --- |
| Coach Lena Holt | Coach; business email = login email | `<run>-coach-login@e2e.dev.bladebook.org` |
| Coach Theo Grant | Coach; separate business email | login `<run>-coach-biz@e2e.dev.bladebook.org`, business `<run>-coach-biz-reply@e2e.dev.bladebook.org` |
| Pat Rowe | Guardian of **Nora Rowe** (a minor), U.S. Figure Skating member number `9100001` | `<run>-guardian@e2e.dev.bladebook.org` |
| Sky Brennan | Adult skating themselves, Learn to Skate USA member number `LTS9100002` | `<run>-adult@e2e.dev.bladebook.org` |

## 1. Coach sign-up, business email = login email

**1.1 Step 1 makes an unconfirmed Cognito login, and nothing in BladeBook yet**
- **Given** nobody has signed up as `<run>-coach-login@e2e.dev.bladebook.org`
- **When** Lena opens the coach website's `#/signup`, enters first name "Lena", last name "Holt", the login email
  and a password that passes all five rules in the checklist under it, and chooses "Create account"
- **Then** "Check your email" shows, with "Enter the 6-digit code we sent to" and the login email
- **And** a 6-digit code is emailed to the login email. 
- **And** Cognito holds an unconfirmed user for that email. It isn't in the Coach group yet, and BladeBook has no coach
  record or coach code for it
*(source: Coach Sign Up, steps 1–2; ADR-023 d11; `web/src/coach/pages/SignIn.tsx`, `SignupAccount`)*

**1.2 Step 2 verifies the login email**
- **Given** 1.1
- **When** Lena enters the emailed code and chooses "Verify email"
- **Then** Cognito confirms the email, and auth-post-confirmation adds her to the Coach group 
- **And** she is signed in, and "How families reach you" shows.
*(source: Coach Sign Up, step 2)*

**1.3 Step 3's page as it opens: "Use a different email" is selected**
- **Given** 1.2
- **When** "How families reach you" first shows, before Lena changes anything
- **Then** the stepper shows Account, Verify login email, Business details and Business email, with Business details
  current
- **And** under the heading it says "You can change any of this later from your profile."
- **And** there are no first and last name boxes, because the tab still holds the names from step 1
- **And** Business email offers "Use my login email" and "Use a different email", with "Use a different email" selected
- **And** under it is an empty "Business email address" box with the hint "We'll send a confirmation link to this
  address."
- **And** Phone is empty, with "Families see it only if you switch it on in your profile."; Time zone reads
  "Central — Chicago"; Currency has USD selected, with "Chosen once. Every lesson is priced in it."
- **And** "How families pay you" is empty, with "The below text is included in payment reminder emails." above it and
  "BladeBook doesn't take payments itself." below it
- **And** Payment types, marked Optional, lists Cash, Venmo, Cash App and PayPal, all switched off, with no handle
  boxes showing
- **And** the warning "Check your handles before you save" sits above the button
- **And** the button reads "Save and continue" and is disabled
- **And** beside the form, "Why a business email?" says emails go out as "Lena Holt via BladeBook" and that her login
  email stays private unless she chooses it here
*(source: `web/src/coach/pages/SignupBusiness.tsx`; Coach Sign Up, step 3)*

**1.4 Step 3's page with "Use my login email"**
- **Given** 1.3
- **When** Lena chooses "Use my login email"
- **Then** the "Business email address" box is replaced by her login email, which she can't edit, with a "Verified"
  badge and the hint "Same as your login email, so no extra check is needed."
- **And** the button reads "Finish setup", and stays disabled until Phone is filled in
- **And** the rest of the page is as in 1.3
- **And** if she chooses "Use a different email" again, the empty box and "Save and continue" come back
*(source: `web/src/coach/pages/SignupBusiness.tsx`; Coach Sign Up, step 3)*

**1.5 Step 3 saved with "Use my login email"**
- **Given** 1.4
- **When** Lena enters phone `(205) 555-0191`, "How families pay you" text and switches Cash on, leaves time zone
  Central and currency USD, and chooses "Finish setup"
- **Then** "You're all set" shows "Families will reach you at `<run>-coach-login@e2e.dev.bladebook.org`"
- **And** her coach code card reads "Families enter this to sign up with you.", with no "Not working yet" badge
- **And** no confirmation link is emailed
*(source: Coach Sign Up, step 3 and "Business email": "A coach who picks 'Use my login email' … is reachable straight
away")*

**1.6 Lena builds her weekly schedule**
- **Given** 1.5
- **When** Lena opens Schedule, adds a block "Morning freestyle" on Wednesdays 06:00–07:00 with 30-minute lessons at
  $40.00 for one skater, and saves
- **Then** the review page shows "No booked lessons are affected", with the button "Accept & save"
- **And** after she accepts, the save status reads "Saved" and "No families needed telling."
*(source: Schedule Creater.md, "What the review page shows"; C_Coach Schedule Save Status.md)*

## 2. Coach sign-up, a separate business email

**2.1 Steps 1–2 as for Lena**
- **Given** nobody has signed up as `<run>-coach-biz@e2e.dev.bladebook.org`
- **When** Theo completes steps 1 and 2 with that login email
- **Then** "How families reach you" shows
*(source: Coach Sign Up, steps 1–2)*

**2.2 Step 3 with "Use a different email"**
- **Given** 2.1
- **When** Theo chooses "Use a different email", enters `<run>-coach-biz-reply@e2e.dev.bladebook.org` with the other step 3
  fields filled in as in 1.5, and chooses "Save and continue"
- **Then** "Confirm your business email" shows, naming the business address
- **And** it says "Families can't reach you until this is confirmed. The link works for 3 days."
- **And** his code card shows the "Not working yet" badge and "Starts working once you confirm your business email."
- **And** a confirmation link (not a code) is emailed to the business address
*(source: Coach Sign Up, step 4; ADR-016, amended 2026-11-06 and 2026-11-12)*

**2.3 The code doesn't work before the address is confirmed**
- **Given** 2.2, with the link not yet opened
- **When** a family types Theo's coach code on step 1 of family sign-up
- **Then** it shows "That code doesn't match a coach. Check it with your coach. Codes are 8 letters and numbers."
- **And** Continue stays disabled
*(source: Coach Sign Up, "What it blocks"; Client Sign Up, step 1)*

**2.4 Opening the link confirms the address**
- **Given** 2.2, with Theo signed in
- **When** Theo opens the link from the business mailbox and chooses "Confirm"
- **Then** "Business email confirmed" shows, with "Your coach code works now. Families can sign up with it."
- **And** his profile's business email is the business address, and the code card has no "Not working yet" badge
*(source: Coach Sign Up, "Business email", built 2026-11-16)*

**2.5 The code works after confirmation**
- **Given** 2.4
- **When** a family types Theo's coach code on step 1 of family sign-up
- **Then** it shows "Code found" with Theo's card (initials "TG"), and the button reads "Continue with Theo"
*(source: Client Sign Up, step 1; ADR-022 d7)*

## 3. Family sign-up, a guardian with a minor

**3.1 Step 1, the coach code**
- **Given** flow 1 has run
- **When** Pat opens the family website's sign-up and types Lena's coach code
- **Then** "Code found" shows with Lena's card, and the button reads "Continue with Lena"
*(source: Client Sign Up, step 1)*

**3.2 Step 2, about you, as a guardian**
- **Given** 3.1, after "Continue with Lena"
- **When** Pat chooses "A child I'm guardian of", enters "Pat", "Rowe", mobile `(205) 555-0192`, the email, the
  password twice, and chooses "Create account"
- **Then** "Check your email" shows, and a 6-digit code is emailed to the address
*(source: Client Sign Up, step 2)*

**3.3 Step 3, verify the email**
- **Given** 3.2
- **When** Pat enters the emailed code and chooses "Verify email"
- **Then** "Who's skating?" shows
*(source: Client Sign Up, step 3)*

**3.4 Step 4, add the child**
- **Given** 3.3
- **When** Pat adds skater "Nora Rowe", U.S. Figure Skating, member number `9100001`, and chooses "Send to Coach Lena"
- **Then** before sending, Nora is listed as "Under 18 · your child", and the send button was disabled until she was
  added
- **And** "You're in" shows, with "One thing left: Coach Lena's approval." and Nora marked "Waiting for approval"
*(source: Client Sign Up, steps 4–5; ADR-002 d1, amended 2026-11-06)*

**3.5 Waiting, the family can't book**
- **Given** 3.4
- **When** Pat chooses "Go to my account" and the coach has not approved them yet
- **Then** only Home and Profile are offered, and Lena's times aren't shown
*(source: Client Sign Up, step 5; ADR-022 d6)*

## 4. Family sign-up, an adult skating themselves

**4.1 Steps 1–3 as for Pat, choosing "Me (18 or older)"**
- **Given** flow 1 has run
- **When** Sky enters Coach Lena's code, chooses "Me (18 or older)" on step 2, fills it in as in 3.2 with mobile
  `(205) 555-0193`, and verifies the email
- **Then** "You're the skater" shows, with Sky's name from step 2
*(source: Client Sign Up, steps 1–4)*

**4.2 Sending stays off until "I'm 18 or older" is ticked**
- **Given** 4.1, with Learn to Skate USA and member number `LTS9100002` entered
- **When** Sky has not ticked "I'm 18 or older"
- **Then** "Send to Coach Lena" is disabled
*(source: Client Sign Up, step 4, owner 2026-11-09)*

**4.3 Sending with the box ticked**
- **Given** 4.2
- **When** Sky ticks "I'm 18 or older" and chooses "Send to Coach Lena"
- **Then** "You're in" shows, with Sky marked "Waiting for approval"
*(source: Client Sign Up, steps 4–5)*

## 5. Coach approval, then booking a lesson (ADR-013 flow 1)

**5.1 Lena sees both waiting**
- **Given** flows 3 and 4 have run
- **When** Lena opens Students → waiting for approval
- **Then** the Students tab's title shows 2 waiting, and Nora Rowe and Sky Brennan are listed with their organization
  and number
*(source: Client Sign Up, "Coach approval"; ADR-029 Consequences)*

**5.2 Lena approves both**
- **Given** 5.1
- **When** Lena chooses "Approve" for Nora, then for Sky
- **Then** both move to her Students list, and nothing is emailed to either family
*(source: Client Sign Up, "Coach approval", owner 2026-11-06)*

**5.3 Pat books Nora's lesson: month to day**
- **Given** 5.2
- **When** Pat opens "Book a lesson" and picks Wednesday 2026-12-23
- **Then** the day shows 06:00, 06:30 open, in Coach Lena's time zone, Central
*(source: ADR-013 d3c flow 1; Bookings:)*

**5.4 Pat books Nora's lesson: pick, confirm, result**
- **Given** 5.3
- **When** Pat picks 06:00, chooses "Continue" and then "Book 1"
- **Then** the result shows Nora's lesson on Wednesday 2026-12-23 06:00–06:30 with Coach Lena, $40.00, as booked
- **And** it is listed under Pat's My Bookings
- **And** Pat's mailbox receives the booking confirmation email
*(source: ADR-013 d3c flow 1; Email templates Needed:, "Booking confirmation")*

**5.5 Sky books their own lesson**
- **Given** 5.4
- **When** Sky books Wednesday 2026-12-23 06:30 the same way
- **Then** it is booked, and 06:00 shows to Sky as taken, without naming Nora
*(source: Bookings:; Book.tsx header: "A family sees only open or taken, never who holds a time")*

## 6. A schedule change that cancels bookings (ADR-013 flow 2)

**6.1 The review page shows what will be cancelled**
- **Given** 5.5
- **When** Lena removes Wednesday from "Morning freestyle" and saves
- **Then** the review page shows "Cancelled: 2 lessons" and the card "2 lessons will be cancelled", listing Nora Rowe
  06:00 and Sky Brennan 06:30 on Wednesday 2026-12-23
- **And** the button reads "Accept & email 2 families"
*(source: ADR-013 d3c flow 2; Schedule Creater.md, "What the review page shows")*

**6.2 Accepting saves and emails each family once**
- **Given** 6.1
- **When** Lena chooses "Accept & email 2 families"
- **Then** the save status reaches "Saved" with "2 families emailed."
- **And** Pat's mailbox and Sky's mailbox each receive one schedule-change email saying the lesson is cancelled, with
  a link to book a different time
- **And** neither lesson is listed under the family's upcoming lessons on My Bookings any more
*(source: ADR-013 d3c flow 2; Email templates Needed:, "Schedule change" and "Cancelation from Coach")*

**6.3 A stalled save fails the test**
- **Given** 6.2's save
- **When** the save status hasn't reached "Saved", or either email hasn't arrived, within the test's time limit
- **Then** the test fails. This is the change-data-capture stall the post-deploy check is there to catch.
*(source: ADR-013 d3c, "The same tests double as the synthetic canary")*

## 7. The post-deploy check

*Called "the canary" in older docs (ADR-010, ADR-013, ADR-027 d7). Renamed 2026-12-20 (owner): it runs right after a
release, and BladeBook doesn't do canary releases. "Canary" is kept for the Phase 2 scheduled check.*

**7.1 Flow 6 after every approved production deploy**
- **Given** an approved production deploy has finished
- **When** the deploy job runs flow 6 against production as the post-deploy check's test coach and test family
- **Then** a failure fails the deploy job, with the owner there to roll back
- **And** it needs no second approval
*(source: ADR-027, amended 2026-10-15; ADR-032)*

**7.2 Cross-tenant reads are refused**
- **Given** the post-deploy check's test coach A, a second test coach B, and the test family
- **When** coach B tries to read coach A's students and bookings, and the test family tries to read a family that
  isn't theirs
- **Then** every attempt is refused
- **And** any attempt that succeeds pages the owner
*(source: Open-Pending, decided 2026-10-12; ADR-027 d7, ADR-021, ADR-022)*

**7.3 Sign-ups never run against production**
- **Given** a production run
- **When** the post-deploy check runs
- **Then** flows 1–4 are not run, and no account is created
- **And** the post-deploy check books its lesson as a test family (flow 5's steps), then cancels it with flow 6
*(source: ADR-027 d7, amended 2026-12-20: the post-deploy check uses standing test accounts, and books and cancels)*

**7.4 The seed resets the test data before the post-deploy check runs**
- **Given** an approved production deploy whose new code has gone out, and the test accounts as the last run left
  them
- **When** the production seed script runs, before the post-deploy check
- **Then** the three test coaches' schedules, the three test families (one adult skater; two guardians of minors, one
  with five skaters) and their links are as the seed defines them
- **And** every test lesson left booked and unpaid is cancelled
- **And** nothing was deleted, and it acted only as listed test accounts, through the APIs' real routes
*(source: ADR-027, amended 2026-12-20)*

**7.5 A test account can't link with a real one**
- **Given** a listed test family and an unlisted coach's code, or an unlisted family and a test coach's code
- **When** the family tries to sign up with, or add, that coach
- **Then** the server refuses it
- **And** the test coach's profile carries `testData = true`, and no request can set or clear it
*(source: ADR-027, amended 2026-12-20)*

## 8. Rules that must always hold
- Only flow 6 and section 7 run against production. Everything else refuses to start unless the target is dev and
  dev was built from seed data (as the ZAP scan does). *(ADR-027 d7; ADR-028 d3)*
- No real person's data, phone number or address is used. Phone numbers are in 555-01xx. *(ADR-028 d2)*
- Test email is read only from the receiving bucket, never from the owner's own mailbox, and the test's access
  reaches that bucket alone. The bucket deletes mail after 2 days. *(ADR-027, amended 2026-12-17)*
- The test passwords are never committed. They come from GitHub secrets or Secrets Manager. *(ADR-027 d7; ADR-032)*
- The flows also run before launch with dev's Web Application Firewall (WAF) in block mode. *(Open-Pending, "Turn on
  dev's WAF in block mode and re-test"; ADR-019 d4a)*

## Open questions
1. ~~**How do the tests read the mailbox?**~~ **Settled 2026-12-17 by the owner (ADR-027, amended):** SES receives
   mail for a test-only domain and stores it in an S3 bucket, and the test polls the bucket for the newest message to
   the address it's waiting on. The test domain is `e2e.dev.bladebook.org` in dev, and a production subdomain for the
   post-deploy check, chosen when production's sending domain is (Batch 29). The emails really get delivered, and no mailbox
   password is needed anywhere. Rejected: reading the owner's mailbox over IMAP (Internet Message Access Protocol),
   because its password would open the whole inbox; admin shortcuts, which can't show that the schedule-change email
   went out; a paid test-inbox service, which would send test mail to an outside company.
2. **Dev runs as one chain (flows 1–6 building on each other), or flows 5–6 on the seed's accounts?** The chain keeps
   the counts exact (two lessons, two families). The seed's coaches already hold bookings, so a change to their
   schedules would cancel an unknown number of lessons. (New; proposed in this spec)
3. ~~**What does the post-deploy check cancel?**~~ **Settled 2026-12-20 by the owner (ADR-027, amended):** a
   production seed script makes the test data and resets it on every deploy, and the post-deploy check books a lesson as a test
   family and then cancels it. Later the same day: three test coaches and three families (one adult skater; two guardians of
   minors, one with five skaters); the reset runs after the new code goes out, cancels test lessons left booked and
   unpaid, and never deletes (7.4). None left open.
4. **Cleaning up after a dev run.** Each run creates four Cognito accounts, and the account stack is kept between dev
   builds (ADR-027, revised 2026-11-17). Should they be deleted at the end of the run, or left for the next teardown?
   (ADR-027 d5 and Open)
5. **The late-payment fee and the booking block at sign-up.** Step 3 is to ask about both (Late-Payment Fee.md d2;
   Prevent Booking.md d5). The built page doesn't yet. Once Batches 38 and 39 add them, 1.3–1.5 and 2.2 must answer
   them. (Implementation plan, Batches 38–39)
6. **"You're all set"'s "Start" button** is still disabled and labelled "Next batch". Until it opens the weekly
   editor, 1.6 goes to Schedule from the dashboard. (`web/src/coach/pages/SignupDone.tsx`)
