# Batch 28b: BladeBook Support

**Started:** 2026-12-07 · branch `feature/batch-28b-support` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**BladeBook Support** (`FeatureDecriptions/Support.md`, runbooks `docs/runbooks/mfa-support.md` and
`docs/runbooks/support-ticket-archive.md`): a signed-out Support page of frequently asked questions (FAQ) and a
two-step sign-in form on each website, a ticket saved through a `support-ticket-writer` role and emailed to the owner,
the firewall's limit on the form, the owner's `support-admin` role, and CloudTrail logging every change it makes.
*Designed 2026-12-03* (`design/harbor/coach/screens-support.*`, `design/harbor/client/screens-support.*`). Split from
Batch 28 on 2026-12-07 (owner); 28a was the coach's two-step sign-in.

## Log

- **Ruled by the owner before building, 2026-12-07:**
  1. **The ticket email is an SES template** like every other email: a `support-ticket` template added to
     `design/harbor/email/templates.mjs` (the owner's go-ahead to change that design file) and built into its SES
     file.
  2. **The email holds the ticket's full details**: the side, name, login email, the skater's or student's name, the
     count and the last 4 phone digits, so the runbook can start from it. It goes only to the support mailbox.
  3. **CloudTrail waits for the central log bucket.** No trail exists yet; ADR-027 decision 4 plans the trail's log
     bucket in production's data-loading stack, which isn't built. The owner chose to build that first rather than
     give each account a trail of its own.
  4. **The form has its own firewall limit: 5 sends per address every 5 minutes**, apart from the public lookups'
     shared 20.
  5. **28b splits again (owner, 2026-12-07):** 28b builds the Support pages and forms, the links, the two signed-out
     routes with the `support-ticket-writer` role, the `support-ticket` email and the firewall rule. **28c** builds the
     central log bucket in production's data-loading stack, each account's trail into it, and the `support-admin`
     role, which isn't created before its trail exists. Until 28c, tickets are saved and emailed but no role acts on
     them; the two support runbooks are usable after 28c.
