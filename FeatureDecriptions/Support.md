BladeBook Support
(Decided by the owner 2026-12-03. Built in Batch 28, the coach's two-step sign-in. Runbook:
docs/runbooks/mfa-support.md.)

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
    At least one skater's name
    How many skaters they have in total
    The last 4 digits of the phone number on file
  Coach: *open, see Open below.*
  Sending it always shows the same message, whether or not the email has an account, so the form can't be used to
    learn which emails are registered. The message also says to expect an email from BladeBook support
    (bladebook+support, the support mailbox) with further instructions.

What happens to a ticket
  Saved in the table and emailed to the owner (owner, 2026-12-03). Retention and the access-log rule: see Open.
  The owner checks the details against the account (the runbook lists the checks), then emails the account's login
  address, never an address typed in the form, asking the person to reply to confirm.
  A reply within 48 hours: two-step sign-in is turned off and every session is signed out. The person logs in with
  their password and can turn two-step sign-in on again; that sets it up from scratch with a new key, so the lost
  phone's code stops working.
  No reply within 48 hours: nothing changes, and the person has to send a new ticket.

Spam: the firewall's rate limit on the form, as on the coach-code lookup. No Completely Automated Public Turing test to tell Computers and Humans Apart (CAPTCHA) (owner, 2026-12-03).

Open (owner):
  1. What a coach gives on the form. Coaches have no skaters of their own. Suggested 2026-12-03: name and login
     email, how many students they have, one student's name, and the last 4 digits of their phone (required since
     2026-12-03, so every coach has one after their next Details save).
  2. How long a ticket is kept (ADR-017) once it's closed, and the access-log rule for reading one (ADR-012): a
     ticket holds names, a skater's name and phone digits.
  3. The support mailbox's full address. It goes on the page and in the reply, so it's a deploy-time setting, not
     written in the repository (the repository is public).
  4. Which API takes the form (a new public route, signed out), with its own firewall rule and tests.
