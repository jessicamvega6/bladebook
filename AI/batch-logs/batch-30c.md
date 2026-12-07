# Batch 30c: Security scanning, ZAP against dev

**Started:** 2026-12-03 · branch `feature/batch-30c-zap-dev` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**Security scanning: ZAP against dev** (ADR-032, amended 2026-11-25). A script that runs ZAP's container image, pinned
by digest, against dev: a passive scan of both websites, then an active scan of both APIs signed out and signed in as
the test coach and test family. It refuses to run unless the target is dev and dev was built from seed data. First
with the firewall off, then once with it on. Reports go to a git-ignored folder; the ZAP settings and the
false-positive rules file are committed. The sign-in (`zap-sign-in.ts`) was built 2026-11-25; the runner finds the
routes from 30d's OpenAPI documents.

**Checked by:** a full run against dev with no high or critical finding left open, and the firewall-on run showing
the app still works.

## Log

- **Ruled by the owner before building, 2026-12-03** (ADR-032 amended 2026-12-03):
  1. **D1, where it lives.** `infra/scripts/zap-scan.ts`, with the sign-in and its tests moved from `web/scripts/` to
     `infra/` so nothing is duplicated. (Recommended `web/scripts/`; the owner chose `infra/`.)
  2. **D2, how ZAP is driven.** The Automation Framework, one plan per pass; false positives filtered by rule and URL.
  3. **D3, seed only.** Asked first why masked data mattered (masking keeps lesson times, coach-family links and
     amounts; ZAP copies responses into reports on the owner's machine); the rule kept. Checked from DynamoDB's import
     record, with `--seed-confirmed` once the record has gone after 90 days.
  4. **D4, the signed-in passes.** Family before coach; each starts straight after its sign-in and stops at 50 minutes;
     no route left out; dev rebuilt from seed afterwards.
  5. **D5, the firewall-on run.** `-c waf=block`, every route once with the passive scan only, any block in the
     firewall's log a finding, then the firewall off again.
- **Moved, 2026-12-03 (D1):** `zap-sign-in.ts` and `zap-auth.ts` to `infra/scripts/`, their tests to
  `infra/test/zap-auth.test.ts` (vitest to `node:test`). `npm run zap-sign-in` now runs in `infra/`. infra pins
  `aws-amplify` 6.22.2, the websites' version; a new test fails if the two pins differ. Infra's 111 tests and the
  websites' 377 pass; Amplify loads from `infra/` (a real sign-in not run).
- **Built, 2026-12-03:**
  - `infra/scripts/zap-scan.ts` (`npm run zap-scan`): checks both dev stacks are in dev's account, dev's table came
    from the seed file (D3), and the firewall is off for the attack passes or blocking for the firewall pass; then runs
    each pass in ZAP's container, signing in just before each signed-in pass. Reports, the plan with its tokens taken
    out, and `run.json` go to `.zap-reports/<time>/` (git-ignored, owner-only). Exits 1 on a high alert, a firewall
    block or a failed pass.
  - `infra/scripts/zap-plan.ts`: ZAP 2.17.1 pinned by digest; each pass's Automation Framework plan (websites: spider
    and the pages, passive; signed-out: both APIs from 30d's documents, 20 minutes each; family and coach: both
    sign-in headers to the account's own host, active scan stopping inside 50 minutes; firewall: every route once and
    the pages, no attack); the seed check; the firewall's mode and its blocks from `aws-waf-logs-bladebook-dev`; the
    report's summary. 27 tests in `infra/test/zap-plan.test.ts`.
  - `infra/zap/false-positives.json`, empty: each entry needs a rule, a URL regex that isn't every URL, and a reason.
  - `infra/README.md`: *The ZAP scan*, with the rebuild and the firewall run.
  - **Found while building:** ZAP's replacer doesn't fill in `${…}` variables (tried against a local echo server: the
    literal `${T_ID}` arrived), so each signed-in plan is written with its tokens to an owner-only temporary folder and
    deleted after the pass. The same test showed a rule for one host sends nothing to another.
- **Checked:** infra's 138 tests pass and it typechecks. The websites pass run against dev: every check passed (dev's
  account, the seed file's import record, the firewall off), the plan ran, and the reports were written. It found
  0 high and 2 medium: *Content Security Policy (CSP) Header Not Set* on both websites, because dev still sends the
  policy as report-only. That is G-49, already due *before 30c's ZAP run*; it's a real finding, not a false positive.
  Not yet run: the signed-out, family, coach and firewall passes.
- **Before the full run, 2026-12-06:** dev deployed from `v2026.12.06.354` (`main` at `be85de3`, run 47707471412), so
  both websites send an enforcing Content Security Policy (G-49).
- **Full run, 2026-12-06** (`be85de3`, firewall off, seed import record found; 4:05 to 5:40 PM):

  | Pass | High | Medium | Low | Informational |
  |---|---|---|---|---|
  | Websites | 0 | 0 | 3 | 6 |
  | Signed out (both APIs) | 0 | 0 | 0 | 0 |
  | Family | 1 | 0 | 1 | 1 |
  | Coach | 1 | 0 | 0 | 0 |

  The two mediums from the websites-only run are gone. The run exited 1 on the two highs.
- **Triage, 2026-12-07** (owner agreed to all three; recorded in `infra/zap/false-positives.json`):
  - **SQL Injection (40018), high, both signed-in passes:** coach `payments/undo`, `schedule/preview`,
    `schedule/temps/preview` and `PUT schedule/temps/{id}`; family `bookings/invite`. A false positive. There's no SQL
    anywhere (DynamoDB key access only, no PartiQL), and ZAP only saw two responses differ. The coach API's log showed
    why: every request to these routes was rejected (400 with a fixed message that differs by field, 401 when the
    recent sign-in ran out, 415, and some 503 under load), never a 200.
  - **Timestamp Disclosure (10096), low, `/api/client/me`:** the 10-digit value is a family's phone number.
  - **Left as they are, not false positives:** `Server: AmazonS3` (no version), numbers in a JavaScript bundle read as
    timestamps, and the informational alerts (cache headers, a modern web app, the user-agent fuzzer).
- **Found while triaging:** the scan's warning said it would *remove students*. The only student delete,
  `DELETE /api/coach/students/{id}`, declines a skater still waiting and refuses an approved one, so the warning now
  says *decline waiting students*.
- **Not rebuilt from seed, owner 2026-12-07** (D4 said rebuild). Dev has two accounts added by hand (a coach with
  about 3,870 items and a family with 4) that aren't in the seed and would lose their data. Logins would survive (the
  user pool is in the identity stack). The scan signed in only as `dev-coach-a` and `dev-client-1`, so their data
  carries its changes: bookings, cancellations, schedule edits, contact details.
- **Moved, owner 2026-12-07:** the firewall-on run (D5) is the very last thing before launch, not the next step here.
