Coach Who Is Also a Parent
(Started 2026-10-22. Requirements are still being gathered. Decided so far: one account, 2026-10-23; two separate
sign-ins with no link between the sites, 2026-11-26; the family side is added by a post-authentication trigger,
2026-11-30; a family can add the coach side the same way, 2026-11-30.)

The case: a coach also has a skater of their own, or skates themselves, and books lessons through BladeBook as a
family. Settled by the owner on 2026-10-22: this is a real case and it will be built. This page collects what is
already known, the questions that need answers, and the ways it could be built.

What the design says today:
  One email, one account. The login email is the username in Cognito, the sign-in service (ADR-016). Signing up
    as a family with an email that already has a coach account fails today.
  Two groups. A coach's account is in the Coach group and a family's account is in the Client group. Since
    2026-10-21 every coach page and route refuses an account without Coach, and every family page and route
    refuses one without Client, with a 403 (forbidden) error (ADR-023 d7).
  Separate data. A coach's records sit under COACH#<id> and a family's under CLIENT#<id> (ADR-021, ADR-022), so
    one person could hold both without the records mixing.
  Two websites. The coach website and the family website are separate sites with separate sign-ins, built from
    one source tree (ADR-001 A3).
  Two app clients (ADR-023 d9, 2026-10-22). Each website has its own Cognito app client, and each API refuses a
    token from the other website's. So even with one account in both groups, the coach signs in on each website
    separately, and each sign-in works only on its own side.
  MFA (multi-factor authentication, a code as well as the password) is offered to coaches, not required
    (owner, 2026-10-23). ~~Families don't have it.~~ *Families can turn it on too (owner, 2026-12-03; Batch 35).*
  Sessions: 60 minutes on both websites, 4 hours on the rinkside page (ADR-023 d6).

Questions for the owner:
  1. ~~One account or two? Should the coach use one email and password for both websites, or is a second account
     with a different email acceptable?~~
     *Decided by the owner, 2026-10-23: one account, way B below.* Coaches and families are older, so the route
     with fewer barriers wins: one email, one password. A second email and a second password are barriers.
  2. ~~How does the coach move between the two sides? A "Switch to family" link, two separate
     sign-ins, or a choice after signing in?~~
     *Decided by the owner, 2026-11-26: two separate sign-ins, and no link to the other site on either website.*
     The website decides the side: signing in on app.bladebook.org opens the coach app, and signing in on
     family.bladebook.org opens the family app. Each website's token works only on its own API (ADR-023 d9), so
     there is no switch to build.
  3. ~~Which side is the default after sign-in?~~
     *Answered by question 2, 2026-11-26:* there is no default. Each sign-in opens the side of the website it was
     made on.
  4. ~~Can a coach book lessons with themselves for their own skater, or only with other coaches?
     If with themselves: does their skater go through the usual approval (ADR-022 d6), or is it approved
     automatically? Is the lesson priced and reminded like any other?~~
     *Decided by the owner, 2026-11-30: yes, a coach can take their own skater as a student.* They add their own
     coach code the usual ways: on family sign-up's coach-code step, alongside other coaches' codes, or later with
     Add a coach on the family Profile page. Their skater then goes through the same approval as any other
     student: the coach approves them on the Students page. Pricing and reminders work as normal: the lesson
     costs the schedule's price and gets the usual confirmations, reminders and unpaid reminder. If the coach
     doesn't want to charge themselves, they use Waive on the Payments page to keep their books right; that is up
     to them (owner, 2026-11-30). Nothing new to build.
  5. ~~Can a family account later become a coach (a parent who starts coaching), as well as the other way round?~~
     *Decided by the owner, 2026-11-30: yes.* It mirrors the coach-to-family path (see "Adding the family side"):
     a family signing in on app.bladebook.org gets today's 403, and instead of signing out the coach website asks
     "Are you a skater or parent also signing up for BladeBook as a coach?" On Yes it signs in again with the note, the same trigger
     adds Coach, the website refreshes its token, the coach API answers NO_PROFILE, and today's coach business
     sign-up (SignupBusiness) opens with the login email already verified. Anyone can create a coach account
     (ADR-016, 2026-09-22), so no vetting step is skipped.
     Code it needs, all small, so it stays in this feature rather than Phase 2:
       web/src/coach/App.tsx (the 403 at line 143): keep the sign-in, ask the question, sign in again with the
         note on Yes, sign out as today on No. The same component as the family website's question.
       The trigger's rule, written once for both directions: add the group for the app client the sign-in came
         through (the existing groupFor in PostConfirmation.java), only when the note is there~~ and the account
         has the other group and not this one~~. *Amended 2026-11-30 (owner): it reads no groups; adding a
         group the account already has changes nothing.*
       Tests: the trigger adds Coach only through the coach app client (~~only to a Client-only account~~, amended
         2026-11-30: it reads no groups), and never adds a group without the note; the coach website's question.
     Nothing else: the coach profile step, coach code and the coach's MFA option already exist.
  6. ~~MFA: if the coach turned MFA on, does it also apply when they use the family side? (With one account, it
     would.)~~
     *Decided by the owner, 2026-11-30: yes, and that's fine.* A coach who turned MFA on is asked for the code on
     the family website too, including the sign-in that adds the family side. MFA belongs to the account in
     Cognito, so this is also how it would behave anyway. The family log-in therefore needs the code step that
     Batch 28 builds for the coach website, before this feature ships. ~~Families without a coach account still
     aren't offered MFA.~~ *Since 2026-12-03 every family can turn it on (Batch 35), so the family log-in's code step
     serves them all.*
  7. Emails: the coach gets the morning email ~~and daily report~~ *and weekly unpaid reminder (the daily report is Phase 2, 2026-11-11)* at their login email; the family side sends
     confirmations and reminders to the same address. ~~Is one inbox for both fine, or should the family emails
     go elsewhere?~~
     *Decided by the owner, 2026-11-30: one inbox is fine.* Both sides' emails go to the login email. Nothing to
     build.
  8. ~~Deleting: if the coach closes their coach account, does the family side stay, and the other way round?~~
     *Moved to Phase 2 by the owner, 2026-11-30.* There is no way to close an account today, on either website.
     This is answered when account closing is designed (docs/adr/ADR-MASTER.md §24).
  9. ~~Should other families or coaches ever see that a family is also a coach? (Assumed no.)~~
     *Decided by the owner, 2026-11-30: no.* Nothing shows another family or coach that an account is both.

Questions for Kim (Kim list §13):
  How common is it for a coach to have a child who skates, or to take lessons themselves?
  Does their child usually take lessons with them, or with another coach?

Ways it could be built (B chosen 2026-10-23):
  A. ~~Two accounts, two emails. Nothing to build except a clear message when the email is already taken:
     "This email has a coach account. Use a different email for your family account." The coach keeps two
     logins.~~ *Not chosen: a second email and password are barriers for older users.*
  B. **Chosen.** One account in both groups. Family sign-up with an existing coach email asks the person to prove they own
     the account (sign in with the coach password and MFA) before adding the Client group. The account then has
     both a coach record and a family record. Needs: the "email already exists" handling done without revealing
     to strangers which emails have accounts. (Question 6 decided 2026-11-30.) (No way to switch sides is needed:
     question 2, 2026-11-26.) *How the person proves ownership and how Client is added: decided 2026-11-30, see
     "Adding the family side" below.*
  C. ~~One person, two linked accounts. Separate Cognito accounts behind the scenes, joined so one sign-in can
     reach both. Most work; listed for completeness.~~ *Not chosen.*

Adding the family side (decided by the owner, 2026-11-30):
  Where it starts. A coach signs in on family.bladebook.org with their coach email and password (and the MFA code
    if they turned it on). Today the family API refuses that token with 403 and the website signs out. Instead,
    the website keeps the sign-in and asks: "Are you a coach also signing up for BladeBook as a skater?"
    No: it signs out with today's message. Yes: the steps below.
  Proof of ownership is the sign-in itself. The question only appears after a correct password (and MFA code),
    so no separate check is needed. A wrong password gets today's "That email and password don't match", the
    question never shows, and a stranger learns nothing about which emails belong to coaches.
  How Client is added: a Cognito post-authentication trigger, not an API route. On Yes, the website signs in
    again (the coach types the password a second time) with a note attached (Cognito's ClientMetadata, sent on
    every answer step of the sign-in: the password step and the MFA code step). The trigger adds the Client
    group only when all of these hold: the note is there, the sign-in came through the family app client
    (callerContext.clientId), ~~and the account has Coach and not Client~~.
    *Amended 2026-11-30 (owner): it doesn't read the account's groups. With the note it adds the group for the
    app client signed in through (coach → Coach, family → Client), the same rule as post-confirmation. Adding a
    group the account already has changes nothing, and either group is open to anyone who signs up.* The account comes from Cognito's event,
    never from anything typed. The website then refreshes its token, the family API answers NO_ACCOUNT, and
    today's family registration opens ~~at the skaters step~~ *at its first step, coach codes, already logged in: the
    email is locked, no password is asked and the email-code step is skipped (owner, 2026-12-03, as drawn in Harbor's
    signup-from-coach)*; the skater waits for approval like any other.
  Why a trigger: it keeps the Cognito admin permission (cognito-idp:AdminAddUserToGroup) inside a function only
    Cognito can call, as its post-confirmation job does (ADR-023 d10; one function since 2026-11-30). An API route holding that permission
    was the kind of route set aside on 2026-11-18 (the stuck-account repair).
  The cost, accepted: the trigger runs on every sign-in, on both websites and the rinkside page. If it errors or
    takes longer than Cognito's 5 seconds, that sign-in fails (AWS: "If your Lambda function ... returns an
    error, the authentication event doesn't succeed"). So:
      Without the note it hands the event straight back, doing nothing that can fail.
      Its errors page the owner through an alarm of its own, separate from the post-confirmation alarm (owner,
        2026-11-30): a sign-in outage and an account left with no group are different emergencies.
      **Test cold starts on dev before building on it (owner, 2026-11-30):** measure how much a cold start of the
        trigger adds to sign-in on both websites and the rinkside page, and how close it comes to the 5 seconds.
        The post-confirmation trigger is Java; if a cold start is too slow, the fix is chosen then.
  Checked against AWS docs and aws-amplify 6.22.2 (2026-11-27): ClientMetadata on InitiateAuth does not reach the
    post-authentication trigger, but on RespondToAuthChallenge it does; Amplify sends signIn's clientMetadata on
    the password step and confirmSignIn's on the MFA step. The docs don't say which answer step fires the trigger
    when there are two, so the note goes on both, and a test on dev confirms it. The trigger probably doesn't run
    on a token refresh (not stated outright). web/src/shared/auth/cognito.ts doesn't pass a note yet.
  Which function (decided by the owner, 2026-11-30, option A): the existing auth-post-confirmation function
    also takes the post-authentication slot, and tells the two jobs apart by Cognito's triggerSource. No new
    function (the count stays at sixteen, ADR-001) and no second function holding AdminAddUserToGroup; one file
    and one set of tests decide which app client means which group; every sign-in keeps it warm, so sign-up
    confirmations rarely meet a cold start. Accepted cost: a bug in it can now block sign-in as well as strand a
    new account, so tests cover both slots and each trigger has its own alarm (see above). Not chosen: a new
    Java function (B), or a new function in a faster-starting language (C, which would break the all-Java
    backend). If the dev cold-start test shows it too slow, the fix is chosen then; SnapStart on the same
    function and option C are the candidates.
  MFA on the family side: decided 2026-11-30 (question 6). A coach with MFA on enters the code on the family
    website too, so the family log-in needs Batch 28's code step before this ships.
  The other direction (a family account becoming a coach): question 5, decided 2026-11-30. The same trigger and
    the same note, through the coach app client, add Coach~~ to an account with Client and not Coach~~.
    *Amended 2026-11-30 (owner): the trigger reads no groups; with the note it adds the group for the app client
    signed in through. Adding a group the account already has changes nothing, so it keeps one permission.*

Adding the coach side (decided by the owner, 2026-11-30): the mirror of the family side.
  A family signs in on app.bladebook.org with their family email and password. The coach API answers 403; instead
    of signing out, the website asks: "Are you a skater or parent also signing up for BladeBook as a coach?" It
    asks on the coach website's sign-in only, not on the rinkside page (which uses the same app client).
    No: it signs out with today's message. Yes: it signs in again with the note, the trigger adds Coach, the
    website refreshes its token, the coach API answers NO_PROFILE, and today's coach sign-up opens at the
    profile step (ADR-016).
  Proof of ownership is the sign-in itself, as on the family side.
  The same trigger and the same rule: with the note, the group for the app client signed in through.
  When coach sign-up gains its licence gate (ADR-016), this path must pass it too.
    *Decided by the owner, 2026-12-17: the gate sits on the coach profile step (sign-up's business details, in
    api-coach), not in the post-authentication trigger, so this path passes it the same way a new coach does
    (docs/Open-Pending.md §2).*

What one account costs (to design before building):
  Proof of ownership at family sign-up: an existing coach email must sign in (password, and MFA if on) before
    the Client group is added. The code that adds a group is powerful and must be tested so it can never add a
    group to an account the person doesn't own. *Decided 2026-11-30: see "Adding the family side" above.*
  One password for both sides: a password stolen through family use also opens the coach side. MFA is the guard
    (question 6: it applies on both websites, 2026-11-30).
  Closing one side keeps the other: removing the coach side drops the Coach group and coach data but keeps the
    account and family data, and the reverse (question 8; docs/deletion needs these cases). *Phase 2 with
    account closing (2026-11-30).*
  A new email or password changes both sides at once; the screens that change them should say so.
  Every check is tested with a token that has both groups.
  Two sign-ins: with two app clients (ADR-023 d9) the coach signs in on each website, with the same email and
    password. Accepted by the owner, 2026-11-26 (question 2): no link between the sites.

Things to check:
  The "email already exists" message must not let someone test which emails belong to coaches. (The family
    sign-up banner "You already have an account with this email" already shows anyone that an email is in use.
    That isn't new with this feature; a separate fix.)
  The post-authentication trigger: tested so it adds a group only with the note; only the group of the app
    client the sign-in came through (Client through the family app client, Coach through the coach app client);
    ~~only to an account that has the other group and not this one;~~ and returns at once without the note;
    and neither trigger's event can take the other's job. *Amended 2026-11-30 (owner): it reads no groups.*
  Group checks (ADR-023 d7) stay the gate: a token reaches the family routes only with the Client group, and the
    coach routes only with the Coach group.
  A coach's own skater must not appear differently to the coach from any other family's skater, unless the
    owner decides otherwise (question 4: same approval as any student, 2026-11-30).
  Erasing one side's data (docs/deletion) must not touch the other side's.

Related: ADR-016 (coach sign-up, login email), ADR-022 (family isolation and approval), ADR-023 d7 (group checks),
ADR-025 (many coaches per skater), Client Sign Up, Coach Sign Up.
