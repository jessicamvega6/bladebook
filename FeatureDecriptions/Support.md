BladeBook Support
(Decided by the owner 2026-12-03. Built in Batch 28, the coach's two-step sign-in. Runbook:
docs/runbooks/mfa-support.md.) *Built 2026-12-07 (Batch 28b): the pages, the form, the ticket, its email, the
ticket-writer role and the firewall rule. The support-admin role and its change log are Batch 28c.*

Why it exists: two-step sign-in (multi-factor authentication, MFA) uses a code from an authenticator app, and Cognito
has no backup codes. Someone who loses their phone can't log in until BladeBook support turns two-step sign-in off.
This page is how they ask.

Where it's reached from:
  A "BladeBook Support" link on Log in, on the coach website, the family website and the rinkside page.
  The code step's "Lost your phone?" box (coach website, rinkside page, and the family website once a coach's
    account can log in there, Batch 33) links to the same page.
  It works signed out: the person asking can't log in.

The Support page: frequently asked questions (FAQ)
  What to do for password problems: Forgot password on Log in emails a code; no ticket needed.
  What to do for two-step sign-in problems: a lost or replaced phone, a deleted authenticator app, codes that don't
    work (the phone's clock). The last one ends with the support form.

The support form (two-step sign-in only)
  Family:
    Name
    The email they log in to BladeBook with
    One skater's name (one box; no Add another skater, owner 2026-12-03)
    How many skaters they have in total
    The last 4 digits of the phone number on file
  Coach (owner, 2026-12-03):
    Name
    The email they log in to BladeBook with
    How many students they have in total
    One student's name
    The last 4 digits of their phone number on file (required since 2026-12-03; a coach who signed up before that
      has one after their next Details save)
  The coach website and the rinkside page show the coach questions; the family website shows the family ones.
  Sending it always shows the same message, whether or not the email has an account, so the form can't be used to
    learn which emails are registered. The message also says to expect an email from BladeBook support
    (bladebook+support, the support mailbox) with further instructions.

What happens to a ticket
  Saved in the table and emailed to the owner (owner, 2026-12-03). How reading one is logged: see Open.
  The owner checks the details against the account (the runbook lists the checks), then emails the account's login
  address, never an address typed in the form, asking the person to reply to confirm.
  A reply within 48 hours: two-step sign-in is turned off and every session is signed out. The person logs in with
  their password and can turn two-step sign-in on again; that sets it up from scratch with a new key, so the lost
  phone's code stops working.
  No reply within 48 hours: nothing changes, and the person has to send a new ticket.
  The owner marks each ticket closed with its outcome.

Keeping tickets (owner, 2026-12-03; ADR-017)
  A ticket has no expiry. Closed tickets stay in the table until the owner moves them by hand to the archive bucket
  in S3 Glacier Deep Archive (docs/runbooks/support-ticket-archive.md), which deletes them from the table.
  Open tickets are never moved.

The ticket item (built 2026-12-07, Batch 28b)
  PK SUPPORT, SK TICKET#<createdAt>#<ticketId>: one partition, so the open or closed ones are one Query.
  ticketId, createdAt, side (FAMILY or COACH), the form's fields as typed (firstName, lastName, loginEmail,
  memberName, memberCount, phoneLast4: one student or skater and how many), ticketStatus (OPEN or CLOSED),
  detailsCheckedAt (when the owner read the account's records, Batch 28c), emailedAt (when the owner emailed the login address), closedAt, outcome (TURNED_OFF, DETAILS_DIDNT_MATCH,
  NO_REPLY, NO_ACCOUNT, NOT_MFA). No expiresAt.
  *Ruled 2026-12-07 (owner), built in Batch 28c: tickets move to a table of their own, `bladebook-<env>-support`,
  so the main table's backups leave them out entirely. It has its own point-in-time recovery (35 days), apart from
  the main table's. Same keys and fields as above.*

Both websites (owner, 2026-12-03)
  The coach website and the family website each have their own Support page and form. A coach's ticket (coach
  website or rinkside page) goes to api-coach; a family's goes to api-client. Both save it the same way, marked
  with its side, and email the owner. The signed-out route can only create a ticket, never read one.
  **Needed (owner, 2026-12-03): a ticket-writer role**, `<prefix>-support-ticket-writer`, used only by the two
  signed-out support routes, like the coach-code lookup's role. It may only `PutItem`, in the support table (Batch 28c), a new item whose partition key is
  `SUPPORT` (`attribute_not_exists(PK)`): no read, update or delete, and no other key. Neither API's tenant roles can
  touch `SUPPORT` items.
  Designs (static, 2026-12-03): design/harbor/coach/screens-support.* and design/harbor/client/screens-support.*
  (support, support-form, support-sent), and a BladeBook Support link on every Log in and code step.

Who can handle tickets (owner, 2026-12-03)
One IAM role, `<prefix>-support-admin`, that only the owner can
take on: its trust policy names the owner's own AWS sign-in and nothing else (no function, API or other person), and
requires MFA to assume it. Everything the two support runbooks do runs under it:
  - Support tickets: read, create, update and delete items whose partition key is `SUPPORT`, in the support table (its own table since Batch 28c).
  - The identity checks: read only (`GetItem`, `Query`) on `CLIENT#…` and `COACH#…` items.
  - Cognito: find the account and its groups, turn two-step sign-in off, sign out every session.
  - The archive bucket: write, read and restore objects under `support-tickets/` only.
**Every change it makes is logged with who made it:** a CloudTrail trail records each write to the table by this role
(`PutItem`, `UpdateItem`, `DeleteItem`, and batch or transaction writes) as a data event, plus its Cognito and S3
changes, each naming the owner's session, the time and the item's key. The trail writes to a log bucket the role can't
write to or delete from, with log-file validation on, so a change can't be hidden afterwards. Reads by the role aren't
logged (the owner asked for modifications). *Only this role's writes: the owner ruled 2026-12-07 that CloudTrail
doesn't also log the app's own table writes.*

Spam: the firewall's rate limit on the form, as on the coach-code lookup (owner, 2026-12-03). *Its own rule: 5 sends
per address every 5 minutes, apart from the lookups' shared 20 (owner, 2026-12-07).* *Built as 10 per 10 minutes, the
same rate: AWS WAF can't count below 10 (Batch 28b).*

The email to the owner (owner, 2026-12-07): an SES template like every other email (`support-ticket`), holding the
ticket's full details, sent only to the support mailbox.

The emails to the account (owner, 2026-12-16; Batch 37): the two emails the runbook sends the account's login email,
asking to confirm and saying it's off, are SES templates too (`support-mfa-confirm`, `support-mfa-turned-off`), sent by
`support-ticket.sh` as support-admin. From `BladeBook Support <support@<email domain>>`, Reply-To the support mailbox,
so the person's reply reaches the owner.

Where the change log goes (owner, 2026-12-07): the central log bucket ADR-027 decision 4 plans in production's
data-loading stack, built first; not a trail of each account's own.
*Amended for dev (owner, 2026-12-08): dev gets a trail and log bucket of its own now, in dev's app stack, so
support-admin can be used on dev before the production account exists. They are deleted when dev is torn down.
Production still writes to the central log bucket.*

Open (owner):
  1. ~~What a coach gives on the form.~~ *Decided 2026-12-03, above.*
  2. ~~How long a ticket is kept (ADR-017)~~ *Decided 2026-12-03: until moved by hand, above.* ~~The access-log
     rule for reading one (ADR-012).~~ *Decided 2026-12-03: only the owner's support admin role handles tickets,
     and every change it makes is logged with who made it (above; ADR-012 amended).*
  3. The support mailbox's full address (owner decides later). This and two more (what the change log covers, and
     who may assume support-admin) are in docs/Open-Pending.md §1, to answer before Batch 28. It goes on the page and in the reply, so it's a deploy-time setting, not
     written in the repository (the repository is public).
  4. ~~Which API takes the form.~~ *Decided 2026-12-03: both, each for its own website (above).*
