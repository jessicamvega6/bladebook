# Batch 42: the email that the terms or a privacy policy is changing

**Started:** 2026-12-25 · back to the [implementation plan](../implementation-plan.md)

## Log

- **Built, 2026-12-25:**
  - **The email:** `legal-change`, one SES template with coach and family wording.
  - **The command:** `npm run legal-notice` in `infra/` (`docs/runbooks/legal-notice.md`), and the role it runs as.
  - **The record:** one item per login and version, in a partition of its own.
  - **The pages:** a published version not yet in force shows with its date and what's changing, beside the current one.
- **Decided while building:**
  - **The record isn't in the account's own partition.** The command's role then reaches nothing about any coach or
    family, one query says who was told, and a login with both sides is told once.
  - **From `support@`, Reply-To the support mailbox,** so "close my account" reaches the owner.
  - **Addresses on SES's suppression list are listed, not emailed:** SES accepts those emails and never delivers them.
  - **Recorded after the send, not before.** If the record fails, one account may be emailed twice; none is missed.
  - **At most 80% of the daily limit and half the rate,** since lesson emails share both.
  - **`design/harbor/email/`** also needed a header and footer for emails to any account (`build.mjs`) and a heading in
    the gallery (`gallery.html`).
- **Ruled by the owner, 2026-12-25:** someone who signs up during a notice period may get less than 30 days' warning. The
  page showing the coming version is enough.
- **Checked by:** infra's tests (the 30-day limit, who is emailed, a stop and a second run, refusals, the role) and web's
  (the coming version beside the current one); the command run against a stand-in for the AWS CLI; the email and page viewed
  in a browser. Nothing has been sent through SES.
- **To do on dev:** deploy, then the runbook's "Trying it on dev".
- **Production:** the role exists only where the support change log does, so it waits for production's, like `support-admin`.
