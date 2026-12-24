# ADR-032: Continuous Integration Runs on GitHub Actions, Locked Down Before the First Deployment

## Status

**Accepted** — 2026-10-15. *Decided by the owner.*

Settles the pending decision *"Which continuous integration (CI) system?"* in
`Open-Pending.md` §1. Names the system behind [ADR-013](ADR-013-testing-requirement.md)
decision 2 (the test gates run in CI) and Blockers-Before-Coding #3 (set up the first CI
pipeline).

~~**Leaves open** the infrastructure tool, AWS Cloud Development Kit (CDK) or Terraform
([ADR-001](ADR-001-backend-stack.md) amendment A4). Either one runs from this pipeline.~~
*2026-11-12: A4 is resolved: the infrastructure tool is AWS Cloud Development Kit (CDK) in
TypeScript, run from this pipeline through each account's CDK bootstrap and OIDC deploy role.*

**Amended — 2026-10-15.** [ADR-027](ADR-027-on-demand-dev-environment.md): the production deploy
job ends with the post-deploy check (ADR-013 decision 3c's second flow, once, against
production). The production deploy role may read the one Secrets Manager secret holding the
test accounts' passwords, and nothing else for it. The up-check runs in AWS, not in GitHub.

**Amended — 2026-10-15, later.** *Decided by the owner.*

- **The deploy doesn't build dev.** Testing in dev happens earlier, while the change is being
  worked on; by the time of a production deploy, dev is either still up or was recently torn
  down. Context's "build a dev stack to test in before deploying to production" means that
  testing comes first, not that each deploy run builds dev again.
- ~~**Production deploys only a commit that passed in dev.** A passing run of ADR-013's browser
  flows in dev is recorded against that exact commit. The production job checks for the record
  and refuses any commit without one. Dev doesn't have to be running at deploy time. How the
  record is written is Open.~~ *Withdrawn later the same day — see below.*
- **Dev stacks may be built by hand.** `build-dev` runs from the owner's machine with their own
  IAM Identity Center sign-in ([ADR-027](ADR-027-on-demand-dev-environment.md) decision 8), not
  only from a workflow. Decision 2 still applies to every workflow that deploys. A hand build
  only starts ADR-027 decision 9's masking workflow in the production account; no data passes
  through the owner's machine.

**Amended — 2026-10-15, last.** *Decided by the owner.* **The dev-pass gate is withdrawn.**
Merging changes the commit, and dev is gone by merge time, so a pass recorded in dev can't be
matched without extra machinery. Instead:

- **Every merge into `main` builds, tests and tags a version.** The build runs every test that
  needs no AWS: the Java tests, the website tests, ArchUnit and mutation testing. The booking and
  schedule logic is covered there by extensive unit tests.
- **Production deploys only a tagged build**, the exact package built from `main`, never a
  rebuild, after the owner's approval.
- **The browser flows check production right after**, as the post-deploy check, not before it.
  They still run in dev while the change is worked on, by habit, not enforced. If the check
  fails, the owner rolls back. The cost, accepted: a change that gets past the unit tests is
  live for the few minutes between the deploy and the failed check. *Revisit* when there are
  more coaches or more than one person merging.

**Amended — 2026-11-17.** *Decided by the owner (Batch 17b, conflict I13 in `AI/plan-history.md`).* **How deploy
roles are kept from personal data** (decision 2.7). CDK's default bootstrap gives CloudFormation's execution role
AdministratorAccess and its lookup role AWS's ReadOnlyAccess, which includes reading table items and log lines;
17a's GitHub role could assume the lookup role. Built in 17b, before the deploy workflow is first switched on:
- **GitHub's role no longer assumes the lookup role.** Lookup results are committed in `infra/cdk.context.json`, so
  CI needs no lookups; a new lookup is run once by hand and its result committed.
- **Each account is bootstrapped with a custom execution policy**: AdministratorAccess plus an explicit **deny** on
  reading or exporting the table's items (`GetItem`, `BatchGetItem`, `Query`, `Scan`, PartiQL reads,
  `ExportTableToPointInTime`, stream reads), on reading the access-log group, and on reading objects in the
  reports, archive and access-log buckets. An explicit deny wins over any allow. Dev's **seed bucket** is not
  denied, because the table import reads it through CloudFormation, and it holds only fake data.
- **The same denies on GitHub's own role**, as a second layer.
- An infrastructure test asserts the denies on GitHub's role and that it can't assume the lookup role; the
  bootstrap policy is a file in `infra/`, so the bootstrap command is repeatable.
- **Not closed, accepted:** a deploy can still *create* a function that reads the table, as BladeBook's own
  functions must. Decision 2's review, `main`-only deploys and production's approval guard that. The denies close
  the quiet path: reading data without a change that shows in the repo.
- Production's account is bootstrapped this way from its first deploy.

**Amended — 2026-11-19.** *Decided by the owner (Batch 17b, I29 in `AI/plan-history.md`).* **How the workflows are
built before production exists:**
- **Every merge into `main` tags a version** once its checks pass, and attaches the Lambda archives the checks
  built, with their SHA-256 sums, to that tag's GitHub Release. The deploy downloads them and checks the sums, so it
  ships exactly what was tested, never a rebuild.
- **The deploy workflow is started by hand** with a tag and an environment. Dev deploys any tag built from `main`.
  The production job is written but refuses to run until production's account exists.
- **Deploy-time settings** (the test mailbox, the page phone and email) are GitHub **environment secrets**, not
  variables, because a public repository's run logs are public and only secrets are masked in them.
- **The GitHub settings of decision 2** are set with `gh`: environments `dev` and `production`, both deploying from
  `main` only, production waiting for the owner's approval; and `main`'s ruleset with no bypass, so the owner too
  merges only by pull request.

**Amended — 2026-11-25.** *Decided by the owner.* **Security scanning of the code, its dependencies and the running
app.** Until now the pipeline checked the infrastructure (`cdk-nag`) and the planned structure (ArchUnit), but not the
application code for security flaws, not the dependencies for known vulnerabilities, not the commits for leaked
secrets, and not the running app under attack. The repository is public, so a committed secret is exposed the moment
it is pushed. Built in Batch 30 (`AI/implementation-plan.md` §4).
- **Secret scanning with push protection is on.** GitHub refuses a push holding a recognised credential, such as an
  AWS access key, before it reaches the public repository; anything that gets through raises an alert. A repository
  setting, set with `gh` like decision 2's. Free on a public repository.
- **Dependabot alerts and Dependabot security updates are on**, for the Maven build (`backend/`), both npm projects
  (`web/`, `infra/`) and the workflows' pinned actions. A dependency with a published vulnerability raises an alert,
  and Dependabot opens a pull request moving it to the fixed version. Those pull requests pass the same checks as any
  other and are merged by the owner. *This doesn't settle Open's question on version updates for pinned actions:
  security updates move a pin only when the action has a published advisory.*
- **Static application security testing (SAST) runs on every pull request and every merge into `main`**, with
  GitHub's **CodeQL** in its default setup (no workflow file to pin; GitHub runs it). It covers the Java, TypeScript
  and the workflows. `main`'s ruleset blocks a merge on a **high or critical** finding; lower ones are fixed or
  dismissed with a written reason. Free on a public repository.
- **Dynamic application security testing (DAST) runs against dev only, never production.** The tool is the Open
  Worldwide Application Security Project (OWASP) **Zed Attack Proxy (ZAP)**, its container image pinned by digest
  (decision 2, item 1's rule applied to images). It scans both websites and both APIs, signed in as dev's test coach
  and test family, and also signed out.
  - **When:** before launch, and before any release that changes sign-in, the database gate's roles or policies
    (ADR-021, ADR-022), the firewall (ADR-019), or a route's access checks. Not on a schedule and not on every pull
    request: dev exists only while there is work for it (ADR-027).
  - **On what data:** dev on **seed data only**, never a masked build (ADR-028). The scanner fills in every form, so
    it must never see anyone's data, even masked. Emails go to the test mailbox; dev has no SMS number (ADR-011).
  - **With the firewall off, then on** (ADR-019 d4a). Off, so the firewall doesn't hide the app's own flaws; on, once,
    to check its rules still let the app work.
  - **Run from the owner's machine, not a workflow.** The repository is public, so its run logs, job summaries and
    uploaded files are public too, and a scan report is a map of what's weak. Reports stay on the owner's machine,
    out of the repository. The scan's settings and its recorded false positives are committed; its findings are not.
  - **What a finding means:** high and critical are fixed before launch or before that release ships. Medium are fixed
    or recorded with a reason in the root `README.md`'s gaps. False positives go in the committed rules file with the
    reason.
- **Why never production:** the scanner sends thousands of hostile and malformed requests and submits every form. In
  production that would book and cancel real lessons, send real emails and texts to real families, put children's
  data into a scan report, set off the firewall and the alarms (ADR-010), spend SMS money, harm SES's sending
  reputation, and fill the personal-data access log (ADR-012) with noise.
- **Turned down:** *a separate dependency audit step (`npm audit`, OWASP Dependency-Check)*, which repeats Dependabot's
  alerts; *SpotBugs with FindSecBugs*, which repeats CodeQL's Java checks with another tool to maintain;
  *third-party scanners (Snyk, Semgrep's cloud service)*, which need another account and send the code elsewhere;
  *DAST in a workflow*, which publishes its findings (above); *a scheduled DAST*, which needs dev running all the time.
- **Cost:** none. Secret scanning, Dependabot and CodeQL are free on a public repository, and ZAP is free software.
  The scans add minutes to CI, which a public repository doesn't pay for. *If the repository is ever made private,
  secret scanning and CodeQL need GitHub Advanced Security, which is paid: revisit then.*

**Amended — 2026-12-03.** *Decided by the owner (Batch 30c, D1–D5).* **How the ZAP scan against dev runs.**
- **D1, where it lives.** `infra/scripts/zap-scan.ts` (`npm run zap-scan` in `infra/`). The sign-in it uses
  (`zap-sign-in.ts`, `zap-auth.ts`) moved there from `web/scripts/`, so nothing is in two places; infra pins the
  websites' Amplify version and a test fails if the two differ.
- **D2, how ZAP is driven.** ZAP's **Automation Framework**: one plan per pass, run in the container pinned by digest.
  The plans add both sign-in headers, each to its own dev host only; load 30d's OpenAPI documents; and filter false
  positives **by rule and by URL**, each with its reason, from the committed rules file. *Turned down:* ZAP's packaged
  scans, whose rules file silences a rule on every URL; driving ZAP's API from TypeScript, which is more code for the
  same result.
- **D3, seed data only, checked.** The rule above stands: never a masked build, because masking keeps the real lesson
  times, coach-family links and amounts, and ZAP copies what it reads into reports on the owner's machine. The runner
  checks it: dev's table must have been imported from the seed bucket's `seed/current/`, read from DynamoDB's import
  record. AWS keeps that record for 90 days, so once it has gone the runner refuses unless given `--seed-confirmed`,
  which it writes into the run's record.
- **D4, the signed-in passes.** The family's pass runs before the coach's, since the coach's routes (removing a
  student, rotating the code, replacing the schedule) damage the data the family's would use. Each signed-in pass
  starts straight after its sign-in and stops at 50 minutes, inside the 60-minute sign-in limit; a schedule save
  refused with `SIGN_IN_TO_SAVE` after 15 minutes is expected, not a finding. No route is left out of the attack.
  **Dev is rebuilt from seed afterwards**, before anyone uses it.
- **D5, the firewall-on run.** Dev deployed once with `-c waf=block`; every route sent once, signed in, with the passive
  scan only (no attack requests), and both websites loaded. Every request the firewall blocked in that window, read
  from its log, is a finding: the firewall would stop real use. Then dev is deployed with the firewall off again.
  *Turned down:* the full active scan with the firewall on, which its rate rules block within minutes; count mode,
  which never shows the app working through the firewall.

---

## Context

No ADR named a CI system. The pipeline has to:

- build the Java archive (JAR) files before every deploy, so a deploy never ships stale code;
- run ADR-013's ArchUnit and mutation-testing gates;
- build a dev stack to test in before deploying to production ([ADR-027](ADR-027-on-demand-dev-environment.md)); *(amended later 2026-10-15: testing in dev comes first; the deploy doesn't build dev — see Status)*
- reach AWS **without long-lived access keys**.

The code lives on GitHub. The two candidates were **GitHub Actions**, built into GitHub, and
**AWS CodePipeline with CodeBuild**, which keeps everything inside AWS.

GitHub Actions is less work for a one-person project and sits next to the pull requests. Its
drawback is that **the pipeline that deploys to production runs outside AWS**: anything that
can change or run a workflow in the repository can reach the AWS account. Third-party actions
are a known supply-chain risk. In March 2025 the widely used `tj-actions/changed-files`
action was compromised and leaked secrets from the pipelines that used it.

The owner chose GitHub Actions on the condition that its security setup is complete **before
the first deployment**.

---

## Decision

### 1. CI runs on GitHub Actions

Workflows live in `.github/workflows/` in the BladeBook repository. They build, test and
deploy to the dev and production accounts set up under ADR-027. *Amended later 2026-10-15:
dev may also be built by hand — see Status.*

### 2. Security setup required before the first deployment

*Decided by the owner, 2026-10-15.* **No workflow deploys anything to either AWS account until
every item below is in place.** This applies to the dev account as well as production: the
dev account holds a copy of the table (ADR-028), and a deploy role is the same way in for both.

*Amended later 2026-10-15, decided by the owner:* this rule covers workflows only. **Building dev
by hand is allowed from day one**, before this setup exists, because it rests on the owner's own
IAM Identity Center sign-in with multi-factor authentication (ADR-027 decision 8). And "holds a
copy of the table" overstates it: dev starts on seed data and **can hold masked production data
on request** (ADR-028 decision 2).

1. **Every action is pinned to a full commit hash.** Pin with
   `uses: owner/action@<40-character commit hash>`, never a tag such as `@v4` or a branch,
   with the version in a comment beside it. Use as few third-party actions as possible:
   prefer GitHub's own actions (`actions/*`) and plain shell steps.
2. **AWS is reached through OpenID Connect (OIDC) only.** The workflow asks AWS for
   short-lived credentials for each run. No AWS access keys are stored in GitHub secrets.
3. **The AWS trust rule is locked to this repository and branch.** The role's trust policy
   checks the token's `aud` (`sts.amazonaws.com`) and its `sub` exactly. For production,
   `sub` must match this repository's production environment
   (`repo:<owner>/<repo>:environment:production`; *2026-11-20: the repository uses GitHub's immutable subjects,
   so the trust names `repo:<owner>@<owner ID>/<repo>@<repo ID>:environment:production`, which a renamed or
   recreated repository can't match*). Wildcards that would admit another
   repository, a fork or any branch are not allowed.
4. **A production deploy waits for the owner's approval.** Production deploys run in a GitHub
   environment named `production` that requires a reviewer's approval and allows deploys only
   from `main`.
5. **`main` is protected.** No direct pushes and no force-pushes. Changes arrive by pull
   request with the ADR-013 checks passing. The GitHub account that owns the repository uses
   two-factor authentication.
6. **Workflows get the fewest permissions.** The default token permission is read-only. A job
   is granted `id-token: write` only when it needs to reach AWS, and is granted nothing else
   it doesn't use. Workflows triggered by `pull_request_target` aren't used. Pull requests
   from forks never receive AWS credentials.
7. **Deploy roles have the least privilege.** Dev and production have separate deploy roles,
   each in its own account. Each role can do only what deploying the stack needs (§7, "Least
   privilege").

The tool that checks infrastructure for least privilege (`cdk-nag`, or `checkov`/`tfsec`)
runs in this pipeline as a build gate once ADR-001 A4 is settled. *A4 settled 2026-11-12: CDK, so `cdk-nag`.*

---

## Alternatives considered

- **AWS CodePipeline with CodeBuild.** It keeps deploy access entirely inside AWS, under the
  same access rules and audit trail. It was rejected for now as more setup and further from the
  pull requests, for little gain once item 2's rules are in place. See *Revisit if*.
- **GitHub Actions with stored AWS access keys.** Rejected. It breaks the no-long-lived-keys
  requirement. A leaked key keeps working until someone notices.

---

## Consequences

- **The GitHub account is a way into production.** Decision 2's items 4 and 5 are what stop
  it from being an easy one.
- **Pinned actions don't update themselves.** Security fixes in an action arrive only when the
  pin is moved (Open).
- **Free minutes are capped.** Private repositories get a monthly allowance of build minutes.
  ADR-013's mutation testing is slow, so a busy month may cost a few dollars more. §12 costs
  should reflect it once the pipeline exists.
- **Deploy logs live in two places.** GitHub keeps run logs for a limited time (90 days by
  default), and AWS CloudTrail records each use of a deploy role. Tracing a deploy means
  looking at both.
- **A GitHub outage stops deploys.** No deploy is urgent enough in MVP for this to matter.

---

## Open

- **Keeping pinned actions current:** Dependabot can raise pull requests that move a pinned
  hash to a newer release. Decide whether to turn it on, or to check by hand on a schedule.
  *2026-11-25: Dependabot security updates are on (amendment above), so a pin with a published advisory is
  moved; version updates for the rest are still this question.*
- **How long to keep run logs**, and whether to copy them anywhere.
- **Keeping deploy roles away from personal data.** A deploy role is a new kind of AWS access
  ([ADR-012](ADR-012-pii-access-logging.md) lets only the owner's operator role read the
  personal-data access log). Deploy roles must not read the table's data or that log. If CDK is
  chosen (ADR-001 A4), narrow its default bootstrap execution role, which has full administrator
  access unless changed. *Added 2026-10-15.* *CDK was chosen 2026-11-12, so this applies.*
  **Settled 2026-11-17 by the owner (I13):** amendment above.
- ~~**How a passing dev run is recorded on the commit**, given that dev may be built by hand:
  for example, the dev flows run from a workflow against the dev stack the owner built, and
  set a commit status; or the owner's run sets it. *Added 2026-10-15.*~~ *Gone 2026-10-15: the
  gate was withdrawn (Status).*

---

## Revisit if

- An action the pipeline depends on is compromised, or GitHub changes how OIDC tokens are
  issued.
- Someone else gains write access to the repository. Item 4's approval and item 5's
  protections would then need a second reviewer.
- BladeBook's security requirements call for deploy access to stay inside AWS, which would
  favour CodePipeline.
- Coaches grow in number, or someone else merges: bring back a gate so the browser flows pass
  before production, not just after.
- The repository is made private: secret scanning and CodeQL then need paid GitHub Advanced
  Security (amendment of 2026-11-25).
