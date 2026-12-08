# A support ticket: turn off two-step sign-in

*Decided by the owner 2026-12-03 (`FeatureDecriptions/Support.md`). Built in Batch 28.* *The form, the ticket and
its email are built (Batch 28b, 2026-12-07); the support admin role and dev's trail in Batch 28c (2026-12-08).
Production has neither until the central log bucket exists: until then, use this on dev only.*

## The quick way

Sign in once, then let `support-ticket.sh` do each step as `support-admin`. It finds the pool, the tables and the
ticket itself; there's nothing to fill in. `BB_ENV=prod` for production.

```sh
aws sso login --sso-session bladebook
docs/runbooks/support-ticket.sh list
docs/runbooks/support-ticket.sh check    <ticketId>
docs/runbooks/support-ticket.sh emailed  <ticketId>
docs/runbooks/support-ticket.sh turn-off <ticketId>
docs/runbooks/support-ticket.sh close    <ticketId> <OUTCOME>
```

| Command | Step | What it does |
|---|---|---|
| `aws sso login --sso-session bladebook` | — | Signs you in through IAM Identity Center (it asks for your multi-factor authentication (MFA) code) and opens a browser to confirm. Lasts the session's length; run it again when a command says you're not signed in. Changes nothing. |
| `list` | — | Takes on `support-admin` (every command does: the script reads the stack's outputs to find the role, the support table, the main table and the user pool), then lists every **open** ticket, oldest first: its ID, when it was sent, the side (`COACH` or `FAMILY`), when you emailed the login address (`-` if not yet), and the login email typed in the form. Reads only. Copy the ticket ID from here into the commands below. |
| `check <ticketId>` | 1–2 | **Step 1:** finds the Cognito account whose login email is the ticket's, and shows its ID, groups and real login email. If there's no account, it says to close as `NO_ACCOUNT`; if two-step sign-in isn't on, it says to close as `NOT_MFA` (point them to *Forgot password*). **Step 2:** reads that one account's records in the main table and prints a row per detail, the ticket's value beside the account's with `yes` or `NO`: the name, one skater's or student's name, how many (a coach's count may fall between active and active-plus-waiting), and the phone's last 4 digits (skipped when none is on file). It warns if the account's side isn't the ticket's. Then writes `detailsCheckedAt` on the ticket, and says what to do next. Changes nothing in Cognito. |
| `emailed <ticketId>` | 3 | Run it **after** you've sent the email yourself, from the support mailbox to the login email `check` showed. Writes `emailedAt` (now) on the ticket, which starts the 48 hours. Sends nothing itself. |
| `turn-off <ticketId>` | 4 | Only on a reply from that login email. Refuses if `emailed` wasn't run, or the email went more than 48 hours ago. Shows the account and asks you to type `yes`; anything else changes nothing. Then turns off two-step sign-in in Cognito, signs the account out of every session, checks Cognito no longer lists it (if it still does, it stops and leaves the ticket open), and closes the ticket as `TURNED_OFF`. Prints what to reply. |
| `close <ticketId> <OUTCOME>` | 5 | Closes the ticket without touching the account: sets `ticketStatus` to `CLOSED`, with `closedAt` and the outcome. `<OUTCOME>` is `DETAILS_DIDNT_MATCH`, `NO_REPLY`, `NO_ACCOUNT` or `NOT_MFA` (`TURNED_OFF` is `turn-off`'s alone). Fails if the ticket is already closed. |

Every command that writes (`check`, `emailed`, `turn-off`, `close`) does so only while the ticket is still open, and
each write is in the `support-changes` trail under your name. Writing the email itself is still yours (step 3). Closed
tickets wait in the table until `support-ticket.sh archive` (`support-ticket-archive.md`). The steps below are what
the script runs, for reference.

## The role

Run every command here as the **support admin role** (`<prefix>-support-admin`), which only the owner's IAM Identity
Center sign-in can take on (Identity Center asks for MFA). Set `<profile>` to an AWS CLI profile that assumes it;
`support-ticket.sh` takes it on for you. CloudTrail logs every change it makes, with who made it (ADR-012, amended
2026-12-03): dev's trail is `bladebook-dev-support-changes` (Batch 28c); production's goes to the central log bucket.

## When

A support ticket arrives by email from the BladeBook Support form (subject *Support ticket: turn off two-step sign-in
(coach)* or *(family)*), with the ticket ID and everything typed: someone can't log in because they've lost the
phone (or app) that gives their two-step sign-in code. Cognito has no backup codes, so only an operator can turn it
off.

**Never act on the form alone.** Its details (a skater's name, how many skaters, the last 4 digits of a phone) are
known to coaches, other families and people at the rink. The proof is a reply from the account's own login email.

## 1. Find the account

Search by the email in the ticket. Use the production pool (or dev's when testing).

```sh
aws cognito-idp list-users --user-pool-id <pool> --filter 'email = "<email from ticket>"' --profile <profile>
```

No account: reply to nobody, close the ticket. The person was already told the same thing either way.

From the result note the `sub` (the user's ID) and check two-step sign-in is actually on:

```sh
aws cognito-idp admin-get-user --user-pool-id <pool> --username <sub> --profile <profile>
aws cognito-idp admin-list-groups-for-user --user-pool-id <pool> --username <sub> --profile <profile>
```

`UserMFASettingList` should list `SOFTWARE_TOKEN_MFA`. If it doesn't, two-step sign-in isn't the problem: point them
to *Forgot password* instead.

## 2. Check the details

Read the account's records in the table (the app stack's `TableName` output). These are reads of personal data by
hand: read only this account's items, and note on the ticket that you did. (How such reads are logged is still open:
`FeatureDecriptions/Support.md`, Open 2.)

**A family** (group `Client`): `CLIENT#<sub>` / `PROFILE` has `clientName` and `clientPhone`; its `SKATER#…` items
have each `studentName`.

```sh
aws dynamodb query --table-name <table> --key-condition-expression 'PK = :pk' \
  --expression-attribute-values '{":pk":{"S":"CLIENT#<sub>"}}' --profile <profile>
```

Check: the name, at least one skater's name, the number of skaters (count the `SKATER#` items), and the last 4 digits
of `clientPhone`.

**A coach** (group `Coach`): `COACH#<sub>` / `PROFILE` has `firstName`, `lastName` and `phone`; its `STUDENT#…`
items have each `studentName` and `studentStatus`.

```sh
aws dynamodb query --table-name <table> --key-condition-expression 'PK = :pk AND begins_with(SK, :s)' \
  --expression-attribute-values '{":pk":{"S":"COACH#<sub>"},":s":{"S":"STUDENT#"}}' \
  --projection-expression 'studentName, studentStatus' --profile <profile>
aws dynamodb get-item --table-name <table> --key '{"PK":{"S":"COACH#<sub>"},"SK":{"S":"PROFILE"}}' \
  --projection-expression 'firstName, lastName, phone' --profile <profile>
```

Check: the name, one student's name, the number of students (count the `ACTIVE` ones; allow for a waiting one or
two), and the last 4 digits of `phone`. A coach who signed up before the phone was required may have none: then
check the other details only.

Any detail wrong: close the ticket and send nothing. Someone with the real account can send another.

## 3. Email the login address

Write from the support mailbox to the account's **login email from Cognito**, never an address typed in the ticket
(they're the same if the ticket is genuine). Say that someone asked to turn off two-step sign-in on this account, that
nothing changes unless they reply within 48 hours, and that if it wasn't them they should ignore this and change their
password. Note the time sent on the ticket.

## 4. Act on the reply

**A reply from that address within 48 hours:** turn two-step sign-in off, then sign out every session, so a lost
phone that's still signed in (up to 4 hours on the rinkside page) is cut off at once (each API checks the access token
with Cognito on every request, Batch 31).

```sh
aws cognito-idp admin-set-user-mfa-preference --user-pool-id <pool> --username <sub> \
  --software-token-mfa-settings Enabled=false,PreferredMfa=false --profile <profile>
aws cognito-idp admin-user-global-sign-out --user-pool-id <pool> --username <sub> --profile <profile>
```

Check `admin-get-user` no longer lists `SOFTWARE_TOKEN_MFA`, then reply: they can log in with their password, and can
turn two-step sign-in on again under Profile → Account. Turning it on sets it up from scratch with a new QR code, so
the lost phone's code no longer works.

**No reply within 48 hours:** change nothing. Close the ticket. They have to send a new one.

## 5. Close the ticket

Set `ticketStatus` to `CLOSED`, with `closedAt` and the `outcome`: `TURNED_OFF`, `DETAILS_DIDNT_MATCH`, `NO_REPLY`,
`NO_ACCOUNT` or `NOT_MFA`.

The ticket is in the support table (the app stack's `SupportTableName` output), not the main one (Batch 28c).

```sh
aws dynamodb update-item --table-name <support table> --key '{"PK":{"S":"SUPPORT"},"SK":{"S":"<ticket SK>"}}' \
  --update-expression 'SET ticketStatus = :c, closedAt = :t, outcome = :o' --condition-expression 'ticketStatus = :open' \
  --expression-attribute-values '{":c":{"S":"CLOSED"},":open":{"S":"OPEN"},":t":{"S":"<now, ISO 8601>"},":o":{"S":"<outcome>"}}' \
  --profile <profile>
```

Closed tickets stay in the table until you move them to the archive by hand: `support-ticket-archive.md`.
