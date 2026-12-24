# BladeBook infrastructure (`infra/`)

BladeBook's AWS infrastructure, written with the AWS Cloud Development Kit (CDK) in TypeScript.
Node runs the TypeScript directly, so there is no build step. `cdk-nag` checks
every synth against the AWS Solutions rules and fails it on any finding that has no written
reason.

**Status (Batch 17b, under way, 2026-11-17):** in dev, `bladebook-dev-identity` and
`bladebook-dev-app` are deployed: the account stack with the test accounts, and the app stack with
both websites (uploaded by the stack since 17c: the coach site at `/` with rinkside at `/rinkside/`, the family
site at `/`), the table built from the seed file, the tenant roles, and the API
(`api-coach` and `api-client` behind API Gateway, served under `/api/*` on each site's host). The
event backbone, the scheduled jobs, the firewall, the alarms and `auth-post-confirmation` followed.
Piece 9 adds the deploy workflow, the bootstrap's data denies and `bladebook-dev-deploy-access`
(see "The deploy workflow" below).

## Stacks

Each environment in `lib/config.ts` that has an account ID gets three stacks. Production's
account doesn't exist yet, so only dev's are built.

| Stack | Holds | Lifetime |
|---|---|---|
| `bladebook-dev-identity` | The account stack: the Cognito user pool, the `Coach` and `Client` groups, the `coach-web` and `family-web` app clients, and in dev the test accounts (3 coaches, 10 families) and the seed file's bucket | Built first; kept between dev builds (I16) |
| `bladebook-dev-app` | The table (in dev, created from the seed bucket's `seed/current/`), both websites (S3 + CloudFront + certificate + DNS records), the data buckets (archive, reports, access-log archive), the access log and its Firehose stream, SES for `dev.bladebook.org`, the tenant roles (`coach-tenant`, `client-tenant`, `code-lookup`) and the API functions' execution roles, the event bus, its Pipe and the seven consumers with their dead-letter queues, the scheduled jobs and their schedules, the Web Application Firewall (WAF) when switched on, and in dev the test email receiver for the end-to-end flows | Destroyed when dev's work is done |
| `bladebook-dev-deploy-access` | GitHub's OpenID Connect (OIDC) provider and the deploy role | Kept between dev builds |

| Website | Dev | Production |
|---|---|---|
| Coach (rinkside at `/rinkside/`) | `https://app.dev.bladebook.org/` | `https://app.bladebook.org/` |
| Family | `https://family.dev.bladebook.org/` | `https://family.bladebook.org/` |

## Commands

```sh
cd infra
npm ci
npm test            # 31 tests, including a cdk-nag synth of dev and production
npm run typecheck
```

Deploying to dev by hand (allows it, with the owner's own sign-in; the deploy workflow below is the
other way in):

```sh
aws sso login --sso-session bladebook

# Once per account, before the first deploy: ask AWS Support to verify the account for CloudFront
# (see "New account: CloudFront verification" below).

# Once per account, and again whenever lib/data-deny.ts changes: the roles CDK deploys through, with
# AdministratorAccess plus the managed policy that denies reading table items, the access log and the
# data buckets (I13). --dry-run prints the policy and the command.
node bootstrap/bootstrap.ts dev --profile bladebook-dev

npx cdk deploy bladebook-dev-identity --profile bladebook-dev
node seed/seed.ts                      # the seed file (needs Docker and Java 17; see "The seed file")
npx cdk deploy bladebook-dev-app --profile bladebook-dev
node seed/check-import.ts              # destroy the app stack if this fails
npx cdk deploy bladebook-dev-deploy-access --profile bladebook-dev   # GitHub's role: always by hand

# Tear down (deletes dev's data; dev's teardown rules apply first). The identity stack is kept.
npx cdk destroy bladebook-dev-app --profile bladebook-dev
```

### The deploy workflow (I13, I29)

- **The websites (17c):** `npm run build` in `web/` assembles `web/dist-sites/coach/` and `web/dist-sites/family/`
  (`web/scripts/sites.mjs`), and `cdk.json` runs it before each synth, as it runs Maven. The app stack uploads them
  itself (`lib/website.ts`, CDK's `BucketDeployment`): `assets/` with `public, max-age=31536000, immutable`, then the
  pages and rinkside's service worker with `no-cache`, then CloudFront's copies are cleared. Nothing is pruned. GitHub's
  role gets no new permission: the upload runs as CloudFormation. A merge's release carries `websites.tar.gz`, which
  the deploy unpacks into `web/dist-sites/`.
  With the pages goes each website's `config.json` (Batch 18): the region, the user pool and that website's own app
  client, for its sign-in forms (`siteConfig`). One build serves every environment, so these come from the stack, not
  the build. Locally, `npm run dev-pool` here writes dev's to `~/.bladebook/`, for the APIs' local profile and the Vite
  dev server (I31).

- **Every merge into `main`** runs `.github/workflows/ci.yml`'s checks (backend, web, infra) and then tags a
  version, `v<year>.<month>.<day>.<run>`. The tag's GitHub Release holds the three Lambda archives those
  checks built and their `SHA256SUMS`.
- **`.github/workflows/deploy.yml` is started by hand** from `main` (Actions → Deploy → Run workflow) with a
  tag and an environment. It refuses a tag that isn't on `main`, downloads the tag's archives and checks
  their sums, signs in to AWS through OpenID Connect as `<prefix>-github-deploy`, and runs
  `cdk deploy <prefix>-identity <prefix>-app` with `--app 'node bin/bladebook.ts'` (no Maven build).
  Production's run refuses until production's account ID is in `lib/config.ts`.
- **It never deploys `<prefix>-deploy-access`**, which holds its own role: that stack is deployed by hand.
- **What CDK may do** is set by the bootstrap (above): AdministratorAccess plus `<prefix>-cdk-deny-data`
  (`lib/data-deny.ts`). GitHub's role carries the same denies, and can't assume the lookup role: lookups are
  committed in `cdk.context.json`, and a new one is run once by hand.
- **GitHub settings** (set with `gh` on 2026-11-19):
  - environments `dev` and `production`, each deploying from `main` only; `production` waits for the
    owner's approval;
  - environment secrets: `dev` has `TEST_MAILBOX`, `SUPPORT_MAILBOX` (Batch 28b; since Batch 37 also the
    app stack's `SupportMailbox` output, the Reply-To of the support emails `support-ticket.sh` sends) and `SUPPORT_ADMIN_PERMISSION_SET`
    (Batch 28c: the owner's IAM Identity Center permission set, which may take on `support-admin`; without it no
    role is made); `production` will have `PAGE_PHONE` and `PAGE_EMAIL`;
  - `main`'s ruleset `protect-main`: pull requests only, the `backend`, `web` and `infra` checks, no force
    pushes, and no bypass, the owner included;
  - workflow tokens read-only by default; every action pinned to a full commit hash.

### The owner's test mailbox (dev's test accounts)

Dev's test accounts are tagged addresses on the owner's test mailbox (I15). The repo is
public, so the address is **never written into it**, including `cdk.json` and `cdk.context.json`.
Give it to CDK as context instead: in your own `~/.cdk.json` (`{ "context": { "testMailbox": "…" } }`),
or with `-c testMailbox=…` on each command. The deploy workflow passes it from the `dev` environment's
secret `TEST_MAILBOX`: a secret, not a variable, because a public repository's run logs are public and only
secrets are masked (the workflow masks the mailbox's domain too). Without it, the account stack builds no test accounts and synth prints a warning.

After the first deploy with it set:

- the accounts' shared password is in Secrets Manager (output `TestAccountsPasswordSecret`);
- add the three DKIM CNAME records printed as `TestMailboxDkim1`–`3` on the mailbox's domain, by
  hand, so dev's SES can send to the tagged addresses. Add them **within 72 hours** of that deploy:
  SES looks for them for 72 hours and then marks the domain's DKIM `FAILED`. If that happens, add
  the records, then restart the check without changing the keys (the key length must be passed, or
  the call is refused; give the current one):

  ```sh
  aws sesv2 put-email-identity-dkim-signing-attributes --email-identity <the mailbox's domain> \
    --signing-attributes-origin AWS_SES --signing-attributes NextSigningKeyLength=RSA_2048_BIT
  ```

  The tokens stay the same, so the records already added still hold. `aws sesv2 get-email-identity`
  shows the status reach `SUCCESS`, usually within a few minutes.

**Build order:** the identity stack, then the seed script writes `seed/current/` in the
seed bucket, then the app stack, whose table is created from that file. Deploying the app stack
before a seed file exists fails.

### The seed file

`seed/seed.ts` writes the one file dev's table is created from. It doesn't write items
itself: it starts both APIs from `backend/` against a fresh `bladebook-seed` table on DynamoDB
Local (ports 18080 and 18081, so it doesn't clash with a local run), and the people in
`seed/scenario.ts` sign up, post schedules, link, get approved and book through the real routes.
They sign in through the APIs' test-only token stub (ruling I32): the APIs start from their test
classpath (`spring-boot:test-run`, profiles `local,stub-tokens`), so the stub is never in a Lambda
package, and CI checks that. The stub is given the test accounts' real Cognito `sub`s, read by
email from the user pool (`bladebook.local.subs-file`), so every item belongs to an account you
can sign in as. The table is then scanned into `seed/current/items.json.gz` (gzip DynamoDB JSON), its items
are counted into `seed/current.manifest.json`, and both are uploaded to the seed bucket, replacing
the last seed. `--no-upload` stops before the upload; `--skip-build` skips the backend's `install`.

What's in it: three coaches (one with two-skater lessons), ten families (guardians and adult
skaters, one with two coaches), 18 lessons booked, two weekly series, one cancellation, and two
families left waiting for approval. Payments and attendance need lessons in the past, so the seed
has none yet. Its local copy is in `seed/out/`, which git ignores: it holds the test mailbox's
addresses.

`seed/check-import.ts` then compares the table's import with the manifest: the import must be
complete, with no errors, and must have read and imported exactly the manifest's item count. It
exits 1 otherwise, and the app stack must be destroyed.

### The test accounts page

`https://app.dev.bladebook.org/test-accounts/` lists dev's test accounts, their shared password, the coach codes and
what the seed gave each account. **Dev only**: `testAccountsPage` in `lib/config.ts` switches it on, and a build with it
on for production is refused.

The page has its own user name, `bladebook`, and its own password, in Secrets Manager. Copy it with:

```sh
aws secretsmanager get-secret-value --profile bladebook-dev --region us-east-1 --query SecretString --output text --secret-id "$(aws cloudformation describe-stacks --profile bladebook-dev --region us-east-1 --stack-name bladebook-dev-identity --query "Stacks[0].Outputs[?OutputKey=='TestAccountsPagePasswordSecret'].OutputValue" --output text)" | tr -d '\n' | pbcopy
```

Every seed rebuilds the page and uploads it; `npm run accounts-page` does it by hand, from the local seed copy in
`seed/out/`. The page and its password are in the account stack, so they outlive a rebuild of the app stack. A
CloudFront Function checks the password (`lib/test-accounts-page.ts`), and the page is in a private bucket of its own, not
the website's.

### The test email receiver (the end-to-end flows)

The end-to-end flows ([`e2e/README.md`](../e2e/README.md)) sign up accounts on `e2e.dev.bladebook.org` and read their
codes and links from a bucket. `lib/test-mail.ts` builds it, in dev's app stack:

- the Mail Exchange (MX) record for `e2e.dev.bladebook.org` in the dev zone, pointing at SES's receiving endpoint in
  `us-east-1`;
- an SES receipt rule set, `bladebook-dev-test-mail`, with one rule: mail to that domain, over TLS, scanned, stored
  under `mail/` in the bucket `bladebook-dev-test-mail-<account>`. The bucket deletes every message after 2 days;
- a deploy-time call that makes the rule set the account's **active** one. An account has one active rule set at a
  time, so another active set in dev's account would be switched off by a deploy. Deleting the stack switches this one
  off first;
- the role `bladebook-dev-e2e-mail-reader`, which GitHub Actions takes on from the GitHub environment `dev-e2e` only.
  It can list the bucket, read its tags and read its mail. `dev-e2e` holds no secrets, runs from `main` only, and
  isn't the deploy's environment, so a flows run can't take on the deploy role.

The bucket carries the tag `bladebook:table-source`: `seed` when the stack creates the table from the seed file. The
flows refuse to start on any other value.

`npm run e2e-clean` deletes the user pool accounts the flows signed up: every account on the test domain, and no other
(`-- --list` counts them and deletes nothing). It refuses unless the account stack is in dev's AWS account.

### The ZAP scan (Batch 30c; and 2026-12-03)

`scripts/zap-scan.ts` runs ZAP's container (pinned by digest in `scripts/zap-plan.ts`) against dev, from your machine
only: never in a workflow, since the repository is public and a report is a map of what's weak. It needs Docker and
your `bladebook-dev` sign-in. Run it before launch, and before any release that changes sign-in, the database gate,
the firewall or a route's access checks.

```sh
aws sso login --sso-session bladebook
npm run zap-scan                        # websites (passive), the APIs signed out, as the family, as the coach
npm run zap-scan -- --pass family       # one pass: websites, signed-out, family, coach or firewall

# The rebuild afterwards: the active scans book, cancel, remove students and rewrite the schedule (D4).
npx cdk destroy bladebook-dev-app --profile bladebook-dev
npx cdk deploy bladebook-dev-app --profile bladebook-dev     # the table is imported from the seed file again
node seed/check-import.ts

# The firewall check (D5), once: every route once, signed in, passive only. Any block is a finding.
npx cdk deploy bladebook-dev-app --profile bladebook-dev -c waf=block
npm run zap-scan -- --pass firewall
npx cdk deploy bladebook-dev-app --profile bladebook-dev -c waf=off
```

- **It refuses** unless both dev stacks are in dev's account, and unless dev's table was imported from the seed
  bucket's `seed/current/`, read from DynamoDB's import record (D3: never a masked build). DynamoDB keeps that record
  for 90 days; on an older dev it refuses until you add `--seed-confirmed`, which the run's record notes. The attack
  passes refuse while the firewall is on; the firewall pass refuses unless it's blocking.
- **Signing in:** each signed-in pass runs `npm run zap-sign-in` for its account just before it starts and stops at 50
  minutes, inside the API's 60-minute sign-in limit. Both headers go to that account's own host only. ZAP's replacer
  doesn't fill in `${…}` variables, so the plan with the live tokens is written to an owner-only temporary folder and
  deleted after the pass; the run's folder keeps a copy with the tokens taken out. `npm run zap-sign-in` also works on
  its own, writing to `~/.bladebook/zap/`.
- **Reports** go to `.zap-reports/<time>/` at the repository's root (git-ignored, owner-only): an HTML and a JSON report
  per pass, the plan, and `run.json` (commit, image, seed check, firewall mode, each pass's times and alert counts,
  and the firewall's blocks). It exits 1 on any high alert, any firewall block, or a pass that failed.
- **What a finding means**: high is fixed before launch or before that release ships; medium is fixed or
  recorded with a reason in the root `README.md`'s gaps; a false positive goes in `zap/false-positives.json` with its
  rule, a URL regex (never every URL) and the reason. `test/zap-plan.test.ts` checks the file.

### New account: CloudFront verification

A new AWS account can't create CloudFront distributions until AWS Support verifies it. Without that
verification, `bladebook-<env>-app` fails with `Your account must be verified before you can add new
CloudFront resources` (403) and rolls back. The identity stack has no CloudFront resources, so it
deploys without verification.

Dev's account (793581837527) was asked on 2026-11-16 (case 179485860000682) and verified by
2026-11-17, when `bladebook-dev-app` first deployed. **Production's
account needs the same step as soon as it is created, a day or more before its first deploy.**

1. Open AWS Support Center in the new account and choose **Create case**.
2. Choose **Account and billing**, then service **Account** and category **Other Account Issues**
   (or **Activation**). Severity is **General question**.
3. Ask for the account to be verified for CloudFront. Give the account ID, the region (`us-east-1`)
   and the full error message with its request ID. Say what it's for: two static websites in
   private S3 buckets, served through Origin Access Control with ACM certificates.
4. Wait for AWS to confirm, then deploy. A stack that failed and rolled back is
   `ROLLBACK_COMPLETE`, and the next `cdk deploy` replaces it.

The first synth with a sign-in looks up the `dev.bladebook.org` hosted zone and saves the answer
in `cdk.context.json`. Commit that file, so later synths (and CI) don't need the lookup.

### New account: Lambda concurrency limit

A new AWS account can start with a Lambda concurrency limit of **10**, shared by every function in the
account, instead of the usual 1,000. BladeBook goes past 10 in normal use. Each attendance mark publishes
two events (`CheckInRecorded` and `SharedLessonChanged`), and each event starts a Java consumer that runs
3–5 seconds. When a coach marks a few students in a row, the consumers use the whole limit. API Gateway
then gets a throttle for the coach's next request and returns a 500, and the mark isn't saved. Nothing
appears in `api-coach`'s log, because the function never ran; only the API's access log and the account's
`Throttles` metric show it. Reserved concurrency can't help while the limit is 10, because AWS keeps at
least 10 unreserved.

Dev hit this on 2026-12-21: two attendance marks failed, request `6d8a6366…` among them. Dev asked for
1,000 the same day (Service Quotas request `5c7d6b28648b4a2690a05c95d2a72032GDgJI2e2`). **Production's
account needs the same request as soon as it is created, along with its CloudFront verification, and
approved before launch.**

```bash
aws lambda get-account-settings --query AccountLimit.ConcurrentExecutions   # 10 means ask
aws service-quotas request-service-quota-increase \
  --service-code lambda --quota-code L-B99A9384 --desired-value 1000
aws service-quotas list-requested-service-quota-change-history --service-code lambda   # its status
```

## Choices made here that no ADR states

Change any of these in `lib/` and its test together.

- **The tenant roles' policies (`lib/tenant-roles.ts`) are what the gate tests test**
  (`docs/runbooks/database-gate-tests.sh`, run against dev's deployed roles through the dev-only
  `bladebook-dev-gate-test` role, I11; 76 of 76 on 2026-11-20). Change a policy, then re-run them. The allowlists themselves live in one file,
  `backend/core/src/main/resources/bladebook/client-read-allowlist.json`: this stack builds the role from it,
  and core.data's local mode enforces it (`LocalFamilyPolicy`), so a family read or write AWS would refuse
  fails in the backend's tests too (17c, I30). The coach-side writes IAM holds to a list of attributes
  (`coach-tenant`'s `CODE#` write, `consumer-invite`'s updates) live the same way in
  `write-attribute-lists.json`, built into the roles by `lib/write-lists.ts` and enforced locally by
  `LocalRolePolicy`, with the lesson roller's keys-only table scan (2026-12-17). Two details no ADR names: the trust policies also allow
  `sts:SetSourceIdentity`, so each session carries the person's `sub` as its source identity; and
  `coach-tenant` may `BatchGetItem` in its own partition, as `client-tenant` may in its own.
  ADR-MASTER §16 says the policy also refuses `ReturnValuesOnConditionCheckFailure` on the client
  path, but IAM has no condition key for it, so only the ArchUnit rule holds that.
- **`cdk.json`'s app command runs `./mvnw -q -DskipTests package` in `backend/` first**, so every synth, diff and deploy packages the current code: `api-coach` and
  `api-client` are deployed from `backend/<module>/target/<module>-lambda.zip`
  (`backend/lambda-zip.xml`). The tests use a stand-in package instead (`bladebook:placeholderCode`).
- **Email (`lib/email.ts`):** every template in `design/harbor/email/ses/` is loaded into SES under its
  own name, unprefixed (one environment per account). A role's SES permission names its templates one
  by one, is held to the From address (`ses:FromAddress`), and covers any identity, because the
  sandbox also checks the recipient's. `api-coach` may send only `business-email-confirmation`
  (ADR-MASTER §2, I9). Checked in dev, 2026-11-17: SES accepted that template sent to SES's test
  address, and IAM's policy simulator refused another template, another From address, and an
  untemplated `ses:SendEmail`.
- **The access log (`lib/api.ts`):** both API functions get the group's name
  (`BLADEBOOK_ACCESSLOGGROUP`) and `logs:CreateLogStream` and `logs:PutLogEvents` on that group
  only, never a read (ADR-MASTER §18, I12). Each container writes its own stream,
  `<date>/<function>/<random>`. Checked in dev, 2026-11-17: a coach's Students page writes one line
  with API Gateway's request ID, the visitor's address and the field names; the coach's own profile
  writes none.
- **The event backbone (`lib/consumers.ts`):** one Pipe reads the table's stream and puts each record,
  unchanged, on the `<prefix>-events` bus, dropping TTL removals; its own dead-letter queue catches what it
  couldn't put. One rule per named event (`EVENT_PATTERNS`, each tested against sample records and near
  misses) invokes its consumer from `consumers-lambda.zip`. Each consumer has its own role (no
  `AWSLambdaBasicExecutionRole`: its own log group only), DynamoDB actions held by leading key to the
  partitions it touches (ADR-MASTER §2, I22), SES for its own templates only, and one dead-letter queue
  for both the rule and the function (two Lambda retries). 1,024 MB; one minute, five for
  `consumer-schedule-change`.
- **The scheduled jobs (`lib/jobs.ts`):** EventBridge Scheduler runs each `sched-*` function in
  `America/Chicago` with the time it's for (`<aws.scheduler.scheduled-time>`); the job takes that time's
  date. `sched-year-close` is a second schedule on the roller's function. The two reminders and the drift
  check have a dead-letter queue; the roller, year close and sweep report a completion metric instead (CloudWatch's
  embedded metric format, namespace `BladeBook`, by `Function`). The unpaid threshold is the Parameter
  Store setting `/<prefix>/unpaid-reminder/threshold-days`, read on every run; a deploy sets it back
  to `config.ts`'s value. Roles: ADR-MASTER §2, I23.
- **The drift check (`sched-drift-check`, 3:00 AM Central):** reads only (GSI2, and `GetItem` and `Query`
  in each coach's partition). A coach with a batch stuck for over an hour is handed to
  `consumer-schedule-change` (`{"reconcile": "<coachId>"}`, the role's one `lambda:InvokeFunction`),
  which settles the batch and writes any difference as a `RECONCILE` batch. What's left goes out as metrics
  (`DriftReconcileFailed`, `DriftMissedCancellations`, `DriftOutstandingReprices`, `DriftCheckCompleted`)
  for piece 7's alarms; it publishes to no SNS topic itself (owner, 2026-11-18, I25).
- **The TTL archiver (`consumer-ttl-archiver`):** the stream's second reader (with the Pipe), filtered to
  removals by the DynamoDB service. Each old image goes to the archive bucket at
  `coach=<id>/student=<id|none>/type=<itemType>/<date>/<sha256 of the key>.json`, tagged `itemType`, so a
  retried batch rewrites the same objects. Its role may put and tag objects there and read the stream,
  nothing else; it writes no access-log lines, since it reads no one's data for anyone. No dead-letter
  queue (ADR-MASTER §19): Lambda retries a batch until it succeeds, halving it on an error.
  A new archiver's stream connection starts at the stream's newest record and takes a few minutes to
  begin, so a TTL removal in those first minutes isn't archived (seen in dev, 2026-11-18; the second
  test item was archived). Production has no item due that early.
- **The firewall (`lib/firewall.ts`):** one web ACL on the user pool and the API's stage. A request is the
  API's when its Host is API Gateway's (`.execute-api.`); otherwise Cognito's. The API's rules count by the
  visitor's address from `x-bladebook-viewer-ip`; Cognito's by the connecting address; the IP reputation
  list sees Cognito only. `origin-header` refuses any API request without CloudFront's secret, first. The
  `/health` limit is 100 per 5 minutes per address. Dev's is off: `-c waf=block` switches it on for one
  deploy, to rehearse (ADR-MASTER §17); production's can't be switched off. Cognito's side has no country rule; the
  websites and the API refuse visitors outside the US at CloudFront (I1).
- **The alarms (`lib/alarms.ts`):** one paging topic, `<prefix>-pages`. Its phone (`-c pagePhone=…`) and,
  until US texts work, its email (`-c pageEmail=…`) are deploy-time settings (I26). On in production; in dev
  `-c alarms=on` switches them on for one deploy, to prove they fire. They page on:
  - a job that didn't run, by its invocations or its completion metric; missing data counts as not run;
  - the drift check's failed finish or missed cancellation (I25);
  - the notifier's and schedule-change's dead-letter queues;
  - the Pipe's queue and its failed runs (Pipes publishes no iterator age), and the archiver falling behind
    the stream (I28);
  - SES bounce and complaint rates;
  - the API's 5xx: 5 or more in each of 2 running 5-minute periods, missing data not breaching (Batch 32a);
  - the never-linked counts (a metric filter for the day; a Contributor Insights rule by family, fixed 15 minutes);
  - and, in production, the up-check: two Route 53 health checks from US locations only.

  Everything else is on the `<prefix>-morning` dashboard, the year close included: it doesn't page, and a
  missed one is run by hand (I28). The dashboard is built in every environment, alarms on or not (owner,
  2026-12-08; Batch 32; `lib/dashboard.ts`): dashboards are free up to 3 per account. Its Pages panel, the
  paging alarms' state, is there only when the alarms are. Batch 32a added the API: the REST API's 4xx, 5xx,
  requests and latency (p50, p99), and `api-coach`'s and `api-client`'s errors and throttles, all metrics AWS
  already records.
  **Trace a request** (owner, 2026-12-17): paste a request ID, or the 8 characters of a coach's *(ref …)*, into
  the *Request ID or ref* box at the top, and the panel at the bottom lists every log line carrying it from
  both APIs, every consumer and every job (not the TTL archiver: a TTL removal has no request ID). The box
  starts at `none`, which finds nothing. The panel's Logs Insights query runs each time the dashboard loads and
  is charged by the log data it reads. The same query is saved in Logs Insights as `<prefix>/Trace a request`.
  Each API writes one line per request with its `requestId` (method, route, status, time taken; owner,
  2026-12-17), so a trace shows the API's line beside the consumers' and jobs'.
- **`auth-post-confirmation` (identity stack):** adds `Coach` or `Client` by the app client a new account
  confirmed through, never by anything the person typed. The pool names it by the ARN its
  fixed name gives, so the function can hold both clients' IDs without a dependency loop. One permission,
  `cognito-idp:AdminAddUserToGroup` on this pool; only Cognito, for this pool, may invoke it. 2,048 MB and
  5 seconds, Cognito's own wait, with its call held to 3.5 seconds. Cognito confirms first, so a failure
  leaves the account with no group: its errors page (`post-confirmation-errors`) and the owner adds the group
  by hand (`docs/runbooks/stuck-account.md`, I27). *Since Batch 33 it is also the post-authentication trigger,
  on every sign-in: without the "add the other side" note it hands the event straight back; with it, it adds the
  group of the app client signed in through. A failed sign-in logs its own line and pages through
  `post-authentication-errors`; `post-confirmation-errors` takes every other error (Lambda's errors less those
  lines), so a timeout or a failed start still pages.*
- **The API functions:** 1,536 MB (memory also buys CPU, which Spring's start needs) and a 29-second
  timeout, API Gateway's own limit. Their logs and the API's access log are kept 30 days.
- **API Gateway's account-wide logging role** is created by this stack and kept when it's destroyed
  (it holds no data, and a rebuilt dev needs it again). Without it the stage can't write access logs.
- **Both API roles may read the origin secret** (`secretsmanager:GetSecretValue` on that one secret,
  ADR-MASTER §2's role table). It's how each API checks CloudFront's header.
- **"United States only" means the 50 states and DC** (CloudFront's `US`). The territories (Puerto
  Rico, Guam, the US Virgin Islands, American Samoa, the Northern Mariana Islands and the minor
  outlying islands) have their own country codes and are refused (owner, 2026-11-17). A visitor
  with no country header is refused too, so a configuration mistake shows at once.
- **No CORS on the API**: the sites call it on their own host through CloudFront.
- **Region `us-east-1`.** The cost model and the gate tests already assume it, and CloudFront's
  certificates must be there.
- **Cognito's Lite plan.** Threat protection (the Plus plan) is replaced by the WAF's rate rules.
- **Dev's verification codes are sent by Cognito's own sender**, not SES. Dev's SES stays in the
  sandbox, which can only send to verified addresses. Production's sender waits on its email domain.
- **MFA is optional, by authenticator app only** (no text messages).
- **ID and access tokens last 60 minutes.** Refresh tokens: 4 hours for coaches, 60 minutes for
  families (ADR-MASTER §2).
- **Website buckets use SSE-S3, not `aws/s3`.** CloudFront's Origin Access Control (OAC) can't
  decrypt with an AWS-managed key. Data buckets keep `aws/s3` (architecture.md §7).
- **Security headers on both sites:** HTTP Strict Transport Security (HSTS) for two years,
  `nosniff`, no framing, `strict-origin-when-cross-origin`, and a `Permissions-Policy` that turns
  off the camera, microphone and location. Dev adds `X-Robots-Tag: noindex`.
- **The Content Security Policy** (I17, ADR-MASTER §1; `contentSecurityPolicy()` in `lib/website.ts`): only
  BladeBook's own files, plus Cognito for sign-in; Figtree is served from the site. `config.ts`'s `csp` sets it per
  environment. Both enforce it. Dev sent it as `Content-Security-Policy-Report-Only` until every page had been
  clicked through with nothing reported (the sign-in screens on 2026-11-20, every signed-in page on 2026-12-03,
  G-49); `report-only` stays available for proving a policy change in dev first.
- **The access-log archive moves to Deep Archive after 30 days**, to match the data archive
  (ADR-MASTER §20). The personal-data access-logging decisions don't give a day.
- **The WAF matches Cognito's sign-up and sign-in calls by their `X-Amz-Target` header**
  (`SignUp`, `InitiateAuth`, `RespondToAuthChallenge`). Prove it in the block-mode rehearsal.
- **The dev deploy role trusts the GitHub environment `dev`** (`repo:jessicamvega6@167584982/bladebook@1315357281:environment:dev`:
  the repository uses GitHub's immutable subjects, which carry the owner's and repository's ID numbers).
  Production's trusts `production`. The role can only assume CDK's deploy and file-publishing roles,
  and carries the data denies too (I13).

## Still open

- **A run with dev's firewall on.** The firewall is built, but dev has only ever run with it off. Before launch:
  deploy with `-c waf=block`, go through the websites and run the ZAP firewall pass ("The ZAP scan" above), then deploy
  again with `-c waf=off` (`docs/Open-Pending.md` §9).
- **CloudTrail data events.** Dev's trail writes to production's data-loading stack,
  so it is built with production.
- **The archive's expiry** (legal review; at least 210 days) and **the reports bucket's lifecycle**.
- **Production's email domain** and its account ID. Once the account exists, ask for its CloudFront
  verification and its Lambda concurrency increase first (above).
