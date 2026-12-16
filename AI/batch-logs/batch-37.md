# Batch 37: the support emails for a lost two-step sign-in

**Started:** 2026-12-16 · branch `designWorkbatch37` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

Two SES templates in the Harbor style, `support-mfa-confirm` and `support-mfa-turned-off`, sent by
`support-ticket.sh emailed` and `turn-off` as `support-admin` to the account's login email from Cognito, so the owner
no longer writes them by hand (`FeatureDecriptions/Support.md`, `docs/runbooks/mfa-support.md` steps 3 and 4).

## Log

- **Ruled by the owner before building, 2026-12-16:**
  1. **From `BladeBook Support <support@<email domain>>`, Reply-To the support mailbox**, so the person's reply
     reaches the owner. (`support@` is on the SES domain identity, so SES can send as it with no new identity.)
  2. **The go-ahead to draw both emails in `design/harbor/email/`** and rebuild it.
  3. Built in its own worktree off `main`, leaving 32b's work where it was.
- **Built, 2026-12-16:**
  - **The emails** (`design/harbor/email/templates.mjs`): a new group, *From BladeBook Support*, whose footer says a
    reply goes to BladeBook Support (every other BladeBook email says replies aren't read). Both name the ticket ID
    and nothing typed in the form. The confirm email: if it was you, reply within 48 hours with the ticket number (owner, 2026-12-16, after seeing the screenshots), nothing changes otherwise,
    and if it wasn't you, don't reply and change your password through *Forgot/change password*. The turned-off email:
    it's off, every device is logged out, a *Log in to BladeBook* button to the account's own website, and how to turn
    it on again (*Profile → Account* for a coach, *Profile* for a family), from scratch with a new QR code.
  - **Infrastructure:** `support-admin` may send those two templates only, from `support@` only
    (`Email.sendOnly` takes a From address now). The `support-changes` trail gains a fourth selector: SES sends are
    data events logged against the template (`AWS::SES::Template`), for these two templates only. New app-stack
    outputs `SupportEmailFrom` and `SupportMailbox` for the script.
  - **`support-ticket.sh`:** `emailed` now sends the confirm email itself. It refuses unless `check` has run and the
    ticket hasn't been emailed, and records `emailedAt`, `emailedTo` and `emailedMessageId` only if SES accepted the
    send. `turn-off` sends the turned-off email once two-step sign-in is off and checked. If that send fails, it warns
    and still closes the ticket, because the account has already changed. The runbook keeps a plain-text copy of
    each email for sending by hand.
  - **Tests:** infra 162 pass, three of them new: the role's one SES statement, the trail's selector, and the
    outputs.
- **Still to do:** deploy to dev and run the batch's check: a ticket for the dev test mailbox's account, `emailed`,
  `turn-off`, a failed send, `support-admin` refused another template, both sends in the trail. In dev, SES is in its
  sandbox, so only verified addresses receive mail.
