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
- **Built, 2026-12-07:**
  - **The ticket** (`core`): `SupportTicket` checks the form for shape only (names, an email, a count from 1 to 999,
    exactly 4 phone digits); `SupportRepository` puts `SUPPORT / TICKET#<createdAt>#<ticketId>` as a new item only
    (`attribute_not_exists(PK)`), `ticketStatus` `OPEN`, no expiry; `SupportService` saves it, then emails it. The
    answer is the same whether or not the email has an account (nothing looks one up). A ticket is kept even if its
    email fails; with no support mailbox set it's saved and not emailed.
  - **`support-ticket-writer`** (`infra/lib/tenant-roles.ts`, `TenantClients.forTicketWriter`): untagged, trusted by
    both API roles (and dev's gate-test role); one `PutItem` in `SUPPORT`, of a ticket's attributes only, returning
    nothing. The attribute list is one file both sides read (`bladebook/support-ticket-attributes.json`). Local mode
    plays the same policy (`LocalTicketWriterPolicy`). The coach and family tenant roles still can't reach `SUPPORT`.
    `docs/runbooks/database-gate-tests.sh` gains 13 checks (`28b-…`) for dev's real roles.
  - **The routes:** `POST /api/coach/support-tickets` (the coach website and the rinkside page) and
    `POST /api/client/support-tickets` (the family website), both signed out (no Cognito authorizer, `permitAll`),
    202 with `{"status":"received"}`; a field that isn't right is a 400 naming it. In both OpenAPI documents.
  - **The email:** the `support-ticket` SES template (`design/harbor/email/templates.mjs`, ruling 1; its own *To
    BladeBook Support* heading and footer in `build.mjs` and the gallery), from *BladeBook Support* to the support
    mailbox. `api-coach` may now send it and the business-email confirmation; `api-client` may send it only, and gets
    the sending addresses. **The support mailbox is a deploy-time setting**: the GitHub secret `SUPPORT_MAILBOX`
    (`-c supportMailbox=…`), never in the repository.
  - **The firewall:** `rate-support`, its own counter on `/support-tickets` (ruling 4). **AWS WAF can't count below
    10**, so it is 10 per address every 10 minutes: the owner's rate of 5 per 5 minutes over a longer window.
  - **The websites** (`shared/components/Support.tsx`): the FAQ, the form and sent, at `#/support`,
    `#/support/form` and `#/support/sent` on each website, in each one's words, signed in or out. A *BladeBook Support*
    link on the coach and family Log in; the rinkside page's Log in and code step open the coach website's page in its
    own tab; the coach code step's *Lost your phone?* links to it. The firewall's refusal (403) says to wait 10 minutes.
- **Not in it (28c):** the `support-admin` role, the central log bucket and the trails. Until then nobody can act on
  a ticket through the app's roles, and `docs/runbooks/mfa-support.md` waits for 28c.
- **Checked:** the backend build with every test (new: the ticket's rules, the repository and its local policy, the
  service, the writer's session, an HTTP test on each API); 143 infra tests (new: the writer role, the routes, both
  email permissions, the firewall rule, the mailbox kept out of the template); the website's 408 tests, typecheck and
  production build. Not yet tried on dev: the form end to end, the email arriving (dev's SES is in the sandbox, so the
  support mailbox must be a verified address there), the gate checks against the real role, and the firewall rule
  (dev runs without the firewall until the last pre-launch run).
