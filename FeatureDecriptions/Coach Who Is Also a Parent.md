Coach Who Is Also a Parent
(Requirements are still being gathered. Decided so far: one account; two separate sign-ins with no link between the
sites; the family side is added by a post-authentication trigger; a family can add the coach side the same way.)

The case: a coach also has a skater of their own, or skates themselves, and books lessons through BladeBook as a
family. This is a real case and it will be built. This page collects what is already known, the questions and their
answers, and how it is built.

What the design says today:
  One email, one account. The login email is the username in Cognito, the sign-in service (ADR-MASTER §15).
    Signing up as a family with an email that already has a coach account fails today.
  Two groups. A coach's account is in the Coach group and a family's account is in the Client group. Every coach
    page and route refuses an account without Coach, and every family page and route refuses one without Client,
    with a 403 (forbidden) error (ADR-MASTER §15).
  Separate data. A coach's records sit under COACH#<id> and a family's under CLIENT#<id> (ADR-MASTER §16), so
    one person could hold both without the records mixing.
  Two websites. The coach website and the family website are separate sites with separate sign-ins, built from
    one source tree (ADR-MASTER §1).
  Two app clients. Each website has its own Cognito app client, and each API refuses a token from the other
    website's (ADR-MASTER §15). So even with one account in both groups, the coach signs in on each website
    separately, and each sign-in works only on its own side.
  MFA (multi-factor authentication, a code as well as the password) is offered to coaches, not required.
    Families can turn it on too (Batch 35).
  Sessions: 60 minutes on both websites, 4 hours on the rinkside page (ADR-MASTER §15).

Questions for the owner, and the answers:
  1. One account or two? One account, way B below. Coaches and families are older, so the route with fewer
     barriers wins: one email, one password. A second email and a second password are barriers.
  2. How does the coach move between the two sides? Two separate sign-ins, and no link to the other site on
     either website. The website decides the side: signing in on app.bladebook.org opens the coach app, and
     signing in on family.bladebook.org opens the family app. Each website's token works only on its own API, so
     there is no switch to build.
  3. Which side is the default after sign-in? There is no default (question 2). Each sign-in opens the side of
     the website it was made on.
  4. Can a coach book lessons with themselves for their own skater? Yes, a coach can take their own skater as a
     student. They add their own coach code the usual ways: on family sign-up's coach-code step, alongside other
     coaches' codes, or later with Add a coach on the family Profile page. Their skater then goes through the same
     approval as any other student: the coach approves them on the Students page. Pricing and reminders work as
     normal: the lesson costs the schedule's price and gets the usual confirmations, reminders and unpaid reminder.
     If the coach doesn't want to charge themselves, they use Waive on the Payments page to keep their books right;
     that is up to them. Nothing new to build.
  5. Can a family account later become a coach (a parent who starts coaching)? Yes. It mirrors the coach-to-family
     path (see "Adding the coach side" below). Anyone can create a coach account (ADR-MASTER §4), so no vetting
     step is skipped.
     Code it needs, all small, so it stays in this feature rather than Phase 2:
       web/src/coach/App.tsx (the 403 at line 143): keep the sign-in, ask the question, sign in again with the
         note on Yes, sign out as today on No. The same component as the family website's question.
       The trigger's rule, written once for both directions: add the group for the app client the sign-in came
         through (the existing groupFor in PostConfirmation.java), only when the note is there. It reads no
         groups; adding a group the account already has changes nothing.
       Tests: the trigger adds Coach only through the coach app client, and never adds a group without the note;
         the coach website's question.
     Nothing else: the coach profile step, coach code and the coach's MFA option already exist.
  6. MFA: if the coach turned MFA on, does it also apply when they use the family side? Yes, and that's fine. A
     coach who turned MFA on is asked for the code on the family website too, including the sign-in that adds the
     family side. MFA belongs to the account in Cognito, so this is also how it would behave anyway. The family
     log-in therefore needs the code step that Batch 28 builds for the coach website, before this feature ships.
     Every family can turn MFA on (Batch 35), so the family log-in's code step serves them all.
  7. Emails: the coach gets the morning email and weekly unpaid reminder (the daily report is Phase 2) at their
     login email; the family side sends confirmations and reminders to the same address. One inbox is fine: both
     sides' emails go to the login email. Nothing to build.
  8. Deleting: if the coach closes their coach account, does the family side stay, and the other way round?
     Phase 2. There is no way to close an account today, on either website. This is answered when account
     closing is designed.
  9. Should other families or coaches ever see that a family is also a coach? No. Nothing shows another family
     or coach that an account is both.

How it is built (way B):
  One account in both groups. Family sign-up with an existing coach email asks the person to prove they own the
    account (sign in with the coach password and MFA) before adding the Client group. The account then has both a
    coach record and a family record. Needs: the "email already exists" handling done without revealing to
    strangers which emails have accounts. No way to switch sides is needed (question 2). How the person proves
    ownership and how Client is added: see "Adding the family side" below.
  Not chosen:
    A. Two accounts, two emails: a second email and password are barriers for older users.
    C. One person, two linked accounts (separate Cognito accounts behind the scenes, joined so one sign-in can
       reach both): the most work.

Adding the family side:
  Where it starts. A coach signs in on family.bladebook.org with their coach email and password (and the MFA code
    if they turned it on). Today the family API refuses that token with 403 and the website signs out. Instead,
    the website keeps the sign-in and asks: "Are you a coach also signing up for BladeBook as a skater?"
    No: it signs out with today's message. Yes: the steps below.
  Proof of ownership is the sign-in itself. The question only appears after a correct password (and MFA code),
    so no separate check is needed. A wrong password gets today's "That email and password don't match", the
    question never shows, and a stranger learns nothing about which emails belong to coaches.
  How Client is added: a Cognito post-authentication trigger, not an API route. On Yes, the website signs in
    again (the coach types the password a second time) with a note attached (Cognito's ClientMetadata, sent on
    every answer step of the sign-in: the password step and the MFA code step). The trigger adds a group only when
    the note is there, and then adds the group for the app client signed in through (callerContext.clientId;
    coach → Coach, family → Client), the same rule as post-confirmation. It doesn't read the account's groups.
    Adding a group the account already has changes nothing, and either group is open to anyone who signs up. The
    account comes from Cognito's event, never from anything typed. The website then refreshes its token, the
    family API answers NO_ACCOUNT, and today's family registration opens at its first step, coach codes, already
    logged in: the email is locked, no password is asked and the email-code step is skipped (as drawn in Harbor's
    signup-from-coach); the skater waits for approval like any other.
  Why a trigger: it keeps the Cognito admin permission (cognito-idp:AdminAddUserToGroup) inside a function only
    Cognito can call, as its post-confirmation job does (one function; ADR-MASTER §2). An API route holding that
    permission is the kind of route BladeBook avoids (it was set aside for the stuck-account repair too).
  The cost, accepted: the trigger runs on every sign-in, on both websites and the rinkside page. If it errors or
    takes longer than Cognito's 5 seconds, that sign-in fails (AWS: "If your Lambda function ... returns an
    error, the authentication event doesn't succeed"). So:
      Without the note it hands the event straight back, doing nothing that can fail.
      Its errors page the owner through an alarm of its own, separate from the post-confirmation alarm: a
        sign-in outage and an account left with no group are different emergencies.
      **Test cold starts on dev before building on it:** measure how much a cold start of the trigger adds to
        sign-in on both websites and the rinkside page, and how close it comes to the 5 seconds. The
        post-confirmation trigger is Java; if a cold start is too slow, the fix is chosen then.
  Checked against AWS docs and aws-amplify 6.22.2: ClientMetadata on InitiateAuth does not reach the
    post-authentication trigger, but on RespondToAuthChallenge it does; Amplify sends signIn's clientMetadata on
    the password step and confirmSignIn's on the MFA step. The docs don't say which answer step fires the trigger
    when there are two, so the note goes on both, and a test on dev confirms it. The trigger probably doesn't run
    on a token refresh (not stated outright). web/src/shared/auth/cognito.ts doesn't pass a note yet.
  Which function: the existing auth-post-confirmation function also takes the post-authentication slot, and tells
    the two jobs apart by Cognito's triggerSource. No new function (ADR-MASTER §2) and
    no second function holding AdminAddUserToGroup; one file and one set of tests decide which app client means
    which group; every sign-in keeps it warm, so sign-up confirmations rarely meet a cold start. Accepted cost: a
    bug in it can now block sign-in as well as strand a new account, so tests cover both slots and each trigger has
    its own alarm (see above). Not chosen: a new Java function, or a new function in a faster-starting language
    (which would break the all-Java backend). If the dev cold-start test shows it too slow, the fix is chosen
    then; SnapStart on the same function and a faster-starting language are the candidates.
  MFA on the family side (question 6): a coach with MFA on enters the code on the family website too, so the
    family log-in needs Batch 28's code step before this ships.

Adding the coach side: the mirror of the family side.
  A family signs in on app.bladebook.org with their family email and password. The coach API answers 403; instead
    of signing out, the website asks: "Are you a skater or parent also signing up for BladeBook as a coach?" It
    asks on the coach website's sign-in only, not on the rinkside page (which uses the same app client).
    No: it signs out with today's message. Yes: it signs in again with the note, the trigger adds Coach, the
    website refreshes its token, the coach API answers NO_PROFILE, and today's coach business sign-up
    (SignupBusiness) opens at the profile step with the login email already verified.
  Proof of ownership is the sign-in itself, as on the family side.
  The same trigger and the same rule: with the note, the group for the app client signed in through.
  When coach sign-up gains its licence gate, this path must pass it too. The gate sits on the coach profile step
    (sign-up's business details, in api-coach), not in the post-authentication trigger, so this path passes it the
    same way a new coach does (docs/Open-Pending.md §2).

What one account costs:
  Proof of ownership at family sign-up: an existing coach email must sign in (password, and MFA if on) before
    the Client group is added. The code that adds a group is powerful and must be tested so it can never add a
    group to an account the person doesn't own (see "Adding the family side" above).
  One password for both sides: a password stolen through family use also opens the coach side. MFA is the guard
    (question 6: it applies on both websites).
  Closing one side keeps the other: removing the coach side drops the Coach group and coach data but keeps the
    account and family data, and the reverse (question 8; docs/deletion needs these cases). Phase 2, with
    account closing.
  A new email or password changes both sides at once; the screens that change them should say so.
  Every check is tested with a token that has both groups.
  Two sign-ins: with two app clients the coach signs in on each website, with the same email and password, and
    there is no link between the sites (question 2).

Things to check:
  The "email already exists" message must not let someone test which emails belong to coaches. (The family
    sign-up banner "You already have an account with this email" already shows anyone that an email is in use.
    That isn't new with this feature; a separate fix.)
  The post-authentication trigger: tested so it adds a group only with the note; only the group of the app
    client the sign-in came through (Client through the family app client, Coach through the coach app client);
    it reads no groups; it returns at once without the note; and neither trigger's event can take the other's job.
  Group checks (ADR-MASTER §15) stay the gate: a token reaches the family routes only with the Client group, and
    the coach routes only with the Coach group.
  A coach's own skater must not appear differently to the coach from any other family's skater, unless the
    owner decides otherwise (question 4: same approval as any student).
  Erasing one side's data (docs/deletion) must not touch the other side's.

Related: ADR-MASTER §4 (coach sign-up, login email), §5 and §16 (family isolation and approval), §15 (group checks
and app clients), Client Sign Up, Coach Sign Up.
