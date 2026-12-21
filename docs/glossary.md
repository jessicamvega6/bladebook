# BladeBook — Glossary

Every acronym and abbreviation used in `architecture.md` and `adr/`. Where a term
carries a project-specific meaning, the third column says what it means *here*
rather than in general.

For domain terms that are **not** acronyms — student, client, `clientRelationship`,
`isMinor` — see §0 of [architecture.md](architecture.md). The **individual values** of the
model's enumerations are defined here, in [Enumerated values](#enumerated-values).

---

## Project & document conventions

| Term | Stands for | In BladeBook |
|---|---|---|
| **Coach website** | *(not an acronym)* | The coach's side of the BladeBook website, used at a desk: schedule editor, week and month views, student roster and `PENDING` approvals, payment dashboard, lesson list, profile. Calls `api-coach`. **Use this term, not "coach app"**, which the older documents used for both surfaces. |
| **Rinkside app** | *(not an acronym)* | The page a coach uses at the rink, at `/rinkside/` on the coach website's host, `app.bladebook.org` (ADR-023) — also called the **check-in app**. A web page, not a native app, opened in the phone's ordinary browser (Safari or Chrome) from a link or bookmark. *Since 2026-10-13 (owner): reached from a large link on the coach's Today page and from the coach's morning email (ADR-023).* *Users are not expected to add it to the home screen (owner, 2026-10-12): they are older, so nothing may depend on it.* and the subject of `FeatureDecriptions/Coach App`. Today's lessons, check-in and no-show, guardian contacts fetched on a tap when there is signal (never cached — ADR-014 decision 9b), and lesson cancellation; works offline (ADR-014). Uses the coach website's sign-in and calls `api-coach` (ADR-023, superseding ADR-014 decisions 10–11). |
| **Client website** | *(not an acronym)* | The client's side of the website: sign-up with a coach code, booking, My Bookings, cancellation and recurrence management, profile. Calls `api-client`. |
| **Dev environment** | *(not an acronym)* | A full second stack — its own table, functions, API, Cognito pool and site — built from the same infrastructure code as production **when there is work for it, and destroyed when that work is done** (ADR-027). One at a time. Its table is created from one import file when it is built: seed data by default, or a masked subset of production on request (`build-dev --masked`), under ADR-011's masking rules — never both (ADR-028). Replaced the long-running **staging** environment on 2026-10-07: production is the only long-running environment. Each masked file is prepared by an AWS Step Functions workflow in the data-loading stack (ADR-027, amended 2026-10-09). *Since 2026-10-15:* built by hand with `build-dev` or from a workflow (ADR-032). |
| **ADR** | Architecture Decision Record | A numbered document capturing one significant decision, why it was made, and what it costs. Append-only: a changed decision gets a new ADR marking the old one "Superseded," rather than an edit. Lives in `docs/adr/`. **`ADR-MASTER.md`** there merges every decision still in force into one current statement of what gets built; the individual ADRs stay authoritative. |
| **MVP** | Minimum Viable Product | Phase 1 in §10 — the features that must ship before anything else: seventeen: grown from the original eight to sixteen, fifteen after the end-of-day report moved to Phase 2 (2026-11-11), then seventeen with the late-payment fee and the booking block (2026-12-14). |
| **`missedLessonFeeMinor`** | *(not an acronym)* | *Formerly `lateFeeMinor`, renamed 2026-09-30.* The fee for a **missed lesson** — a no-show, or a client's cancellation inside the coach's notice period — one amount for both, in minor units, set **per block in the schedule builder** and ~~stamped on the booking at creation~~ set on each lesson time when it is made (ADR-031) beside `priceMinor` (ADR-015). In a shared lesson, the skater who leaves late or doesn't show may be charged their share of it (half, for two skaters; ADR-015, amended 2026-10-13). `0` means no charge — the amount is its own off switch. Stamped so a later policy change cannot rewrite what a client agreed to when they booked. |
| **Late-payment fee** | *(not an acronym)* | *Added 2026-12-14 (owner; `FeatureDecriptions/Late-Payment Fee.md`), MVP.* A fee a coach can switch on, with one amount for all their lessons, charged once on a lesson still unpaid a coach-chosen number of days after it ends. Added to the late lesson's cost and paid with it, shown split out ("$60.00 ($50.00 + $10.00 late-payment fee)"); the coach can waive the fee alone. Each late family in a shared lesson owes it in full. Added by a daily run at 2am Central Time, and stored on the seat as `latePaymentFeeMinor` (decision 40, amending ADR-031 d7). Not the **missed-lesson fee** (`missedLessonFeeMinor`), and not what the weekly unpaid reminder calls "a late fee", which is a charged late cancellation. |
| **`latePaymentFeeMinor`** | *(not an acronym)* | *Added 2026-12-14 (ADR-035 d1).* The late-payment fee on one seat or owed cancellation line, in minor units, copied from the coach's setting when `sched-late-payment` (or a late attendance write) adds it. The one amount ever stored on a seat; the share of the price is still worked out (ADR-031 d7 as amended). With `latePaymentFeeAddedAt`, and `latePaymentFeeWaivedAt` + `latePaymentFeeWaivedBy` when the coach waives the fee alone. |
| **`bookingBlockedAt`** | *(not an acronym)* | *Added 2026-12-14 (ADR-035 d4).* Set on every `STUDENT#` item of a family blocked from booking with a coach, and mirrored to the family's link item. Every booking transaction checks `attribute_not_exists(bookingBlockedAt)` on the skaters it books; cleared when the family's overdue balance with the coach reaches $0. |
| **`settleReminderSentOn`** | *(not an acronym)* | The date the coach was emailed that this lesson is still unpaid (ADR-018). Stamped on the ~~booking~~ *seat (ADR-031, 2026-10-13)* ~~so the weekly reminder lists each lesson once, when it first crosses the threshold, rather than every week~~. *Since 2026-11-12 a lesson is listed every Monday until it is settled; the stamp holds the Monday it was last listed, so a re-run for the same Monday doesn't list it twice.* |
| **`expiresAt`** | *(not an acronym)* | The table's Time to Live (TTL) attribute: when this item may be deleted, in seconds since 1970. Set per item from a per-item-type window in configuration; absent means never. Set on **settlement**, not creation, for bookings and chargeable cancellation lines, so an unpaid lesson never expires (ADR-017 decision 2). |
| **`bookedIntervalWeeks`** | *(not an acronym)* | The recurrence interval, in weeks, that a lesson was **booked under** — stamped on each occurrence at creation and never updated (ADR-006 decision 4b). **Not the current frequency:** after a client reduces weekly to fortnightly, the remaining lessons still say 1 and the `RECURRENCE#` header says 2. Read only to rebuild a header that was never written. Stamped for the same reason as `priceMinor` — a fact about the moment of booking. |
| **`requiredNoticeHours`** | *(not an acronym)* | *Formerly `lateCancellationHours`, renamed 2026-09-30.* The notice threshold below which a client's own cancellation is charged — from any screen — a coach-level policy, ~~stamped on the booking~~ set on each lesson time when it is made (ADR-031) alongside `missedLessonFeeMinor` (ADR-015 decisions 1a and 3). Stored with it because `noticeHours` alone is meaningless without the threshold it was judged against. Not to be confused with **`noticeHours`**, which nobody sets: it is measured on each cancellation as the gap between `cancelledAt` and the lesson's start. A cancellation is late when `noticeHours < requiredNoticeHours`. |
| **Redrive** | *(not an acronym)* | Sending a message from a dead-letter queue back to the function that failed on it. `redrive-dlq --function <name> [--dry-run]` does it per ADR-010 decision 2a's table — replay, discard, or re-run for the message's date. Never used for the schedule-change consumer, whose recovery is **Reconcile**. |
| **Reconcile** | *(not an acronym)* | `reconcile-schedule --coach <id> [--dry-run]`: the operator's recovery for a failed or lost schedule change (ADR-010 decision 5j). First finishes the coach's unfinished change batches, then checks the current schedule against every upcoming booking and fixes what doesn't match. Safe to run at any time; a second run does nothing. |
| **`WAIVED`** | *(not an acronym)* | A third `paymentStatus` beside `UNPAID` and `PAID` — the coach forgave the charge, so no money is expected (ADR-003, amended 2026-08-30). **Not a refund:** waiving decides money was never owed and is a state change on one booking; a refund returns money already received and would need the ledger this model deliberately does not have. Drops the booking out of the sparse unpaid index exactly as `PAID` does. |
| **PENDING** | *(not an acronym)* | A lesson with no recorded outcome, shown as *Not recorded* on Payments, the lesson list and the weekly unpaid reminder, and a bucket in the end-of-day report (Phase 2 since 2026-11-11); **not** a booking status — a lesson whose outcome the coach never recorded, or recorded on a phone that has not regained signal. Reported as unknown rather than as a no-show, so a phone that stops syncing is visible instead of silently accusing students of missing lessons (ADR-014 decision 7). |
| **Service worker** | *(not an acronym)* | A script the browser runs alongside a page, able to serve it from cache when the network is unavailable. ADR-014 decision 5 uses one so the check-in app **opens** inside a rink with no signal; without it, offline capture is pointless because the coach never reaches the page. Scoped to the rinkside page (`/rinkside/`) only. |
| **Offline queue** | *(not an acronym)* | Attendance outcomes recorded on the device while it has no connectivity, held in device storage and replayed when signal returns (ADR-014 decision 1). The only data in BladeBook that exists in exactly one place, on a phone. |
| **Idempotent** | *(not an acronym)* | Safe to apply more than once with the same result. Attendance replay is made idempotent by a conditional write requiring the ~~booking~~ *seat (ADR-031, 2026-10-13)* to still be `BOOKED` (ADR-014 decision 3), so a duplicated replay cannot send a family a second payment reminder. |
| **IaC** | Infrastructure as Code | Defining AWS resources in a programming language rather than clicking the console, so infrastructure is reviewable and reproducible. BladeBook uses **CDK** (TypeScript), decided 2026-11-12 (ADR-001 A4). |
| **EIN** | Employer Identification Number | A United States tax identifier. Considered as a gate on coach signup and **rejected** (ADR-016 decision 1): there is no public way to verify one, and a Canadian business has a Canada Revenue Agency Business Number instead. Not collected. |
| **Reply-To** | *(not an acronym)* | The email header naming where a reply goes, as distinct from who sent it. Set to the coach's `businessEmail` on every client-facing message (ADR-016 decision 8) so a family replying to an automated email reaches their coach. The envelope sender stays the application's verified domain. |
| **HCL** | HashiCorp Configuration Language | Terraform's language. Not a general-purpose one — repetition is `for_each` rather than a loop, which is the main ergonomic difference from CDK when standing up seventeen similar Lambda functions. Considered and **not adopted**: BladeBook uses CDK (ADR-001 A4, 2026-11-12). |
| **OIDC** | OpenID Connect | *Added 2026-10-15 (ADR-032).* How a GitHub Actions run gets short-lived AWS credentials without stored access keys: AWS trusts GitHub's signed token for that run, if it comes from this repository and branch. |
| **Canary** | *(not an acronym)* | *Added 2026-10-15.* An automated check that does a real task on the live system as fake test accounts, to show it still works, on a schedule. *Not* a canary release, which sends a small share of users to a new version first; BladeBook doesn't do those. *Narrowed 2026-12-20 (owner):* in BladeBook it means only Phase 2's scheduled check (ADR-027). The check that runs after each production deploy is the **post-deploy check**; older docs call it the canary. |
| **Post-deploy check** | *(not an acronym)* | *Added 2026-12-20.* The check the production deploy job runs right after the new version goes out: the seed resets the test accounts' data, a test family books a lesson, the test coach saves a schedule change that cancels it, the emails are checked, and the cross-coach reads must be refused. A failure fails the job (ADR-027 d7, amended 2026-10-15 and 2026-12-20; ADR-032). |
| **Up-check** | *(not an acronym)* | *Added 2026-10-15.* An always-on health check that calls the home page and the API's `/health` route about once a minute and pages if either stops answering (ADR-027, amended 2026-10-15). |
| **CI** | Continuous Integration | Automated build/test on push. BladeBook's runs on GitHub Actions (ADR-032). The least-privilege check (`cdk-nag`, or `checkov`/`tfsec`, per ADR-001 A4) runs there as a build gate. |
| **UI / UX** | User Interface / User Experience | UX appears in the ADR to distinguish "cold start is a latency problem the user feels" from "cold start is a cost problem," which it isn't. |
| **AI** | Artificial Intelligence | Used specifically to mean "how well an AI coding assistant can help with this framework," which the ADR treats as a real selection criterion for a solo developer. |
| **CSV** | Comma-Separated Values | The financial page's summary export: one row per month, no personal data (ADR-030 decision 7). |
| **CSP** | Content Security Policy | A response header telling the browser which sites a page may load scripts, styles, fonts and images from and send data to. BladeBook's allows only its own site, plus Cognito for sign-in, so an injected script can't run or send data away (ADR-MASTER §1; I17, 2026-11-17). |
| **CSS** | Cascading Style Sheets | The browser's styling language. Harbor's look is one stylesheet, `design/harbor/harbor.css`, copied into `web/src/shared/styles/` (Batch 1). |
| **TDD** | Test-Driven Development | Write a failing test first (red), then the least code that makes it pass (green). Required for `backend/core/` by the implementation plan's ground rules. |
| **TLA+** | Temporal Logic of Actions | A language for describing a system as states and the steps between them, so a tool can check rules against every order the steps can happen in. `docs/tla/` models BladeBook's state machines (email guards, lesson times, series, payments, the rinkside queue) with the bug as found and the fix (2026-11-21). |
| **TLC** | *(not an acronym — TLA+'s model checker)* | Runs a TLA+ model through every reachable state and prints the steps that break a rule. `docs/tla/check-all.sh` runs it on every model. |
| **YTD** | Year to Date | The financial page's totals for the calendar year: gross (money received) (MVP feature 16). Rink fees, calculated by BladeBook, join it in Phase 2 (owner, 2026-11-12; `Q_Rink-Fees.md`). |
| **PCC** | Pelham Civic Center | The one rink in Phase 1; the schedule builder's rink is fixed to it until rink selection ships (Phase 2). |
| **FAQ** | Frequently Asked Questions | *Added 2026-12-03.* The BladeBook Support page: answers on password and two-step sign-in problems, ending in the support form (`FeatureDecriptions/Support.md`). |
| **FS** | Figure Skating | Used beside hockey where the two are priced differently, as in rink fees (`Q_Rink-Fees.md`). |
| **BFSC** | Birmingham Figure Skating Club | The club whose freestyle ice is one of PCC's ice types. |
| **Booking marker** | *(not an acronym)* | *Added 2026-11-25.* One small record (`BOOKED#…` in the coach's partition) written after a booking request's lessons, listing the seats it booked. Its write is the `LessonBooked` event, so a family gets one confirmation email per booking rather than one per lesson; it also sends a booking's shared-lesson invitation, one email for every date. Accepting an invitation writes a **joined marker** (`JOINED#…`) the same way, so each family gets one "joined" email per answer; declining or withdrawing an invitation writes an **ended marker** (`ENDED#…`), so that email goes once too. Removed automatically after 30 days (ADR-MASTER §3). |
| **USFSA** | United States Figure Skating Association | The old name of US Figure Skating, still widely used. With USA Hockey and Learn to Skate USA, one of the three organisations whose number a skater can give in Phase 1 (ADR-029, amended 2026-10-16). Stored as `USFS`. |
| **S&P** | Stick and Puck | A hockey practice session; one of PCC's ice types, which can carry its own rink rate. |
| **SOD / EOD** | Start of Day / End of Day | Schedule-builder fields: the first and last time a block's lessons may run (ADR-008). |
| **LL / LC** | Lesson Length / Lesson Cost | Schedule-builder fields: a block's lesson length in minutes and its price (ADR-008). |
| **MF** | Missed-lesson Fee | Schedule-builder field: a block's charge for a no-show or late cancellation (ADR-008, ADR-015). |
| **SD / ED** | Start Date / End Date | Schedule-builder fields for a special (temporary) schedule (ADR-008). |
| **USD / CAD** | US Dollar / Canadian Dollar | The two currencies a coach can choose at sign-up; stamped onto every ~~booking~~ *lesson time (ADR-031, 2026-10-13)*. |
| **RFC** | Request for Comments | An internet standard; RFC 2606 reserves `example.com`, which masked emails use. |
| **HTML** | HyperText Markup Language | The format of the web pages and of BladeBook's emails. |
| **URL** | Uniform Resource Locator | A web address. |
| **PIT** | *(PITest, a tool name)* | The mutation-testing tool run on `core/` (ADR-013). Not to be confused with PITR. |
| **CLI** | Command-Line Interface | A program run by typing commands in a terminal, such as the operator's `reconcile-schedule` and `build-dev`. |
| **GB / MB** | Gigabyte / Megabyte | Units of data size, used in storage and cost estimates. |

---

## AWS platform

| Term | Stands for | In BladeBook |
|---|---|---|
| **AWS** | Amazon Web Services | The only cloud provider in the design. |
| **TTL** | Time to Live | DynamoDB's built-in expiry. The table names one attribute — here `expiresAt`, in seconds since 1970 — and DynamoDB deletes each item some time after the timestamp it carries, typically **within a few days**, at no write cost. Items without the attribute never expire. Unlike an S3 lifecycle rule, it is per item: changing a policy does not re-date items already written (ADR-017). |
| **Deep Archive** | *(S3 Glacier Deep Archive — a storage class, not an acronym)* | S3's cheapest, slowest storage. Reading an object needs a **restore taking up to 12 hours**, objects are billed for at least 180 days, and each is billed as at least about 40 KB. Used for the archive of expired items, for the friction rather than the price: archived children's data cannot be read casually (ADR-017 decision 6). |
| **IAM** | Identity and Access Management | AWS's permission system. §7 mandates one IAM **role** per Lambda, each granted only the actions that function needs — no wildcards. |
| **AWS Organization** | *(not an acronym)* | AWS's grouping of several accounts under one owner. BladeBook has two: production and dev (ADR-027 d8). |
| **App client** | *(not an acronym)* | A Cognito setting for one website's sign-in: which sign-in methods it allows and its token lifetimes. BladeBook's allow only SRP sign-in and refresh, with no return addresses, because the websites use their own sign-in forms (ADR-023 d11). BladeBook has two in one user pool, the coach website's (rinkside page included; refresh token 4 hours) and the family website's (60 minutes) (ADR-023 d9). Each API refuses the other's tokens with 403. |
| **Post-authentication trigger** | *(not an acronym)* | A Lambda function Cognito runs after every successful sign-in, before it hands out tokens. If it errors or takes over 5 seconds, the sign-in fails. BladeBook uses it only when a coach also signs up as a family, or a family as a coach: with the note, it adds the group for the website signed in on (owner, 2026-11-30; `FeatureDecriptions/Coach Who Is Also a Parent.md`). Served by `auth-post-confirmation`, which tells it from its post-confirmation job by `triggerSource`. |
| **`triggerSource`** | *(not an acronym)* | The field in a Cognito trigger event that names which trigger fired; `auth-post-confirmation` reads it to tell its two jobs apart (2026-11-30). |
| **SRP** | Secure Remote Password | A sign-in method where the browser proves it knows the password without sending it, even to Cognito. BladeBook's own sign-in forms use it (ADR-023 d11, 2026-11-09). |
| **Managed login** | *(not an acronym)* | Cognito's own hosted sign-in and sign-up pages, which a website redirects to. **Not used:** BladeBook's websites have their own forms and call Cognito directly (ADR-023 d11, 2026-11-09). |
| **Stack** | *(not an acronym)* | A group of AWS resources that the infrastructure code creates, updates and deletes together, as one unit, inside one account: a CloudFormation stack in CDK, a separate configuration with its own state in Terraform. A stack groups what changes together; it is **not** a security boundary — an account is. The production account holds the **application stack** (deployed often) and the **data-loading stack** (the masking workflow, transform Lambda, export and masked buckets, load log and dev's access-log bucket; deployed rarely, ADR-027 d9). The dev account holds an **account stack** (Cognito and test accounts) and an **application stack** built from the seed or masked file and destroyed afterwards (ADR-028). |
| **IAM Identity Center** | *(not an acronym)* | AWS's single sign-in across the accounts in an Organization, with multi-factor authentication (ADR-027 d8). |
| **DNS** | Domain Name System | Maps names to addresses. The domain's DNS is in Cloudflare; `dev.<domain>` and a production subdomain are delegated to Route 53 in the dev and production accounts (ADR-027 d8, amended 2026-11-16). |
| **ARN** | Amazon Resource Name | The unique identifier for any AWS resource. Relevant because invoking a Lambda's *unqualified* ARN silently bypasses SnapStart — always point at the alias. |
| **VPC** | Virtual Private Cloud | A private network inside AWS. BladeBook deliberately uses **no** VPC: it's what would force a NAT Gateway and blow the budget. |
| **NAT** | Network Address Translation | NAT Gateway lets resources inside a VPC reach the internet — ~$32/month, always on. Avoiding it is the single biggest cost decision in §2. |
| **S3** | Simple Storage Service | Object storage. Hosts the React build, the cancellation archive, the daily report archive (Phase 2), the TTL archive (ADR-017), and the dev load's export and masked buckets (ADR-027). |
| **SES** | Simple Email Service | Email delivery. The primary notification channel. |
| **SHA-256** | Secure Hash Algorithm, 256-bit | A one-way scramble of a value. The coach profile stores the business-email confirmation token only as its SHA-256 hash, so reading the table can't produce a working link (ADR-016, 2026-11-12). |
| **SNS** | Simple Notification Service | Used for SMS to families, opted into per phone number (ADR-007 decision 8a), and for the owner's pages (ADR-010 decision 4). |
| **KMS** | Key Management Service | Encryption key management. The table and every bucket use AWS-managed keys (`aws/dynamodb`, `aws/s3`). |
| **CMK** | Customer Managed Key | A KMS key you create and control, versus an AWS-managed default. §7 allows either. |
| **SSE-KMS** | Server-Side Encryption with KMS | Encryption-at-rest mode used for every S3 bucket, with the AWS-managed `aws/s3` key. |
| **WAF** | Web Application Firewall | **In MVP** (ADR-019): one web ACL on the REST API's stage and the Cognito user pool, with AWS managed rules (SQLi/XSS, known bad inputs, IP reputation) and per-address rate limits. The reason the API is a REST API: WAF cannot attach to an HTTP API. ~$12/mo per environment (7 rules, recounted 2026-10-20). |
| **IP** | Internet Protocol | A device's network address; the firewall rate-limits per IP address (ADR-019). |
| **CORS** | Cross-Origin Resource Sharing | The browser rule that a page on one domain may call an API on another only if the API says so. Needed because the site (CloudFront) and the API (API Gateway) are on different addresses (ADR-019). |
| **ACL** | Access Control List | Here, a WAF **web ACL**: the set of rules attached to the API's stage and the Cognito user pool (ADR-019). |
| **CDN** | Content Delivery Network | CloudFront — caches the static React site at edge locations. |
| **ACM** | AWS Certificate Manager | Issues the websites' HTTPS certificates. CloudFront reads them only from `us-east-1`, so they are made there, checked by a DNS record in the site's Route 53 zone (`infra/`, 2026-11-16). |
| **OAC** | Origin Access Control | How CloudFront reads a website's private S3 bucket: the bucket allows only that one distribution, and nothing is public. It can't decrypt with the AWS-managed `aws/s3` key, so the website buckets use S3's own encryption (SSE-S3); the data buckets keep `aws/s3` (`infra/`, 2026-11-16). |
| **HSTS** | HTTP Strict Transport Security | A response header telling the browser to use only HTTPS for the site from then on. Both websites send it (`infra/`, 2026-11-16). |
| **DKIM** | DomainKeys Identified Mail | Signatures that let a receiving mail server check an email really came from the domain it claims. SES publishes its DKIM records in the sending domain's zone (dev: `dev.bladebook.org`). |
| **DMARC** | Domain-based Message Authentication, Reporting and Conformance | A DNS record on the sending domain telling receiving mail servers what to do with an email claiming to be from it that fails DKIM: deliver it anyway and report (`p=none`), send it to spam (`p=quarantine`) or refuse it (`p=reject`). It covers the domain's subdomains too. Gmail and Yahoo require one. `bladebook.org`'s starts at `p=none` and tightens once its reports show only SES sending (I34, 2026-11-20). |
| **MAIL FROM** | *(not an acronym — the SMTP envelope sender)* | The hidden return address bounces go to, separate from the From a reader sees. A custom MAIL FROM subdomain would let SPF (Sender Policy Framework) line up with the From domain too; BladeBook skips it, since DKIM alone satisfies DMARC (I34, 2026-11-20). |
| **SPF** | Sender Policy Framework | A DNS record listing the servers allowed to send mail for a domain. Checked against the MAIL FROM domain, so without a custom MAIL FROM it checks Amazon's domain, not `bladebook.org`; DMARC is satisfied by DKIM instead (I34, 2026-11-20). |
| **CDK** | Cloud Development Kit | AWS's IaC framework. ADR-001 chose the **TypeScript** binding; re-opened against Terraform by A4, and confirmed by the owner 2026-11-12. |
| **L2** | CDK "Level 2" construct | An opinionated, high-level CDK class with sensible defaults. For some runtimes it also builds your code: `NodejsFunction` takes a `.ts` entry point and runs esbuild for you. **No `JavaFunction` L2 exists in any CDK language** (`aws-lambda-java-alpha` is not published), so for Java you run Maven yourself and hand `Code.fromAsset()` a path to the built JAR. That cost is identical in CDK-Java and CDK-TypeScript, so it can't favour either — but it's why `cdk.json` has to invoke Maven, or CDK will happily deploy a stale JAR. |
| **jsii** | JavaScript Interop Interface | The tool that generates CDK's Java/Python/.NET bindings from the TypeScript source. Why TypeScript is the most mature CDK language: it's the original, the rest are generated. |
| **cdk-nag** | *(not an acronym — a tool name)* | Rule packs that fail a CDK build on wildcard IAM actions, unencrypted buckets, missing Block Public Access. Automates most of §7's checklist. |
| **Synth** | *(not an acronym — short for "synthesize")* | The CDK step that turns the TypeScript in `infra/` into CloudFormation templates. It creates nothing in AWS; `cdk deploy` synths first, then deploys. Every synth runs `cdk-nag`, and any finding without a written reason fails it, so `npm test` in `infra/` catches a least-privilege break before deploy (ADR-001 A4, ADR-032). Run alone with `npm run synth`. |
| **SAM** | Serverless Application Model | An AWS IaC alternative to CDK, considered and not chosen. |
| **SSM** | AWS Systems Manager | Parameter Store — holds the default coach timezone used to pre-fill onboarding. |
| **PITR** | Point-in-Time Recovery | A DynamoDB feature that continuously captures changes and lets a table be restored to any second in the last **35 days**. **On**, with deletion protection (ADR-010 d7). It is the only thing that would recover from a bug in the schedule-change cancellation consumer, whose job is to delete bookings in bulk. Restores to a **new** table, never in place, so using it is a runbook rather than a button. |
| **DLQ** | Dead-Letter Queue | Where a message goes after its retries are exhausted. ADR-010 gives one to every asynchronous consumer except the TTL archiver, `sched-lesson-roller` and `sched-deadline-sweep`; the archiver reads the stream directly. The unit is *queue + depth alarm*, never the queue alone — a dead-letter queue nobody drains is a silent failure with extra steps. |
| **Dead man's switch** | *(not an acronym)* | Named for the train control that brakes when the driver lets go: **inaction produces the safe outcome**. In ADR-010 it is how a cron that fails to fire is detected — a job that does not run emits no error and no metric datapoint, so there is nothing to alarm on. Instead the alarm watches for *evidence of life* (an `Invocations` datapoint) and fires when the heartbeat stops. |
| **Correlation ID** | *(not an acronym)* | One ID that follows a request through every log it touches. Here it is API Gateway's request ID, stored as `requestId` on each item written so it crosses the stream to the consumers; a scheduled job uses its Lambda request ID with its name in front. The coach website shows its first 8 characters as an error reference (ADR-010 decision 8). |
| **`treatMissingData`** | *(CloudWatch alarm setting)* | How an alarm reads an absence of data. Must be **`breaching`** for a dead man's switch. The default, `missing`, ignores gaps — producing an alarm that is visible, configured, and structurally incapable of firing, which is worse than no alarm because it looks like coverage. |
| **RDS** | Relational Database Service | Managed Postgres/MySQL. Not used — it's the ~$20–45/mo option DynamoDB replaced. Appears in the ADR because AWS's headline SnapStart benchmarks were measured against it, on a data path BladeBook doesn't have. |
| **EC2** | Elastic Compute Cloud | Ordinary virtual machines. Relevant only as the billing model behind Lambda Managed Instances, which is disqualified on budget. |
| **EFS** | Elastic File System | Network filesystem for Lambda. Foreclosed by SnapStart. |
| **AZ** | Availability Zone | One of the separate data centres within an AWS region; AWS services such as DynamoDB and Lambda spread across several (ADR-010). |
| **STS** | Security Token Service | The AWS service that issues temporary credentials. Each API request assumes a tenant role through it (ADR-021, ADR-022). |
| **SLA** | Service Level Agreement | A published guarantee. Cited as *absent*: AWS documents no frequency for the environment recycle that can invalidate a SnapStart snapshot. |
| **`$LATEST`** | *(Lambda's reserved version name)* | The unpublished working version of a function. **SnapStart does not apply to `$LATEST`** — it silently does nothing, with no error. Seeing `[$LATEST]` in CloudWatch logs means the alias wiring broke and users are waiting seconds to book. |
| **Alias** | *(not an acronym)* | A named pointer to a published Lambda version (`live`). API Gateway must integrate with the **alias**, never the unqualified function ARN — this is what makes SnapStart apply and what keeps the previous version serving during a snapshot build. |
| **λ** | *(symbol, not acronym)* | Denotes a Lambda function in the §3 architecture diagram. |

---

## Data layer

| Term | Stands for | In BladeBook |
|---|---|---|
| **DDB** | DynamoDB | Shorthand in diagrams. (DynamoDB itself is a product name, not an acronym.) |
| **PK** | Partition Key | First half of a DynamoDB primary key; determines which physical partition an item lives on. Ours is `COACH#<coachId>`, which is what structurally isolates one coach's data from another's. |
| **SK** | Sort Key | Second half. Enables range queries like `begins_with(SK, "STUDENT#")`. |
| **GSI** | Global Secondary Index | An alternate key layout over the same table, enabling queries the main keys can't serve. |
| **GSI1** | — | "By client" — client-facing views. `GSI1PK = CLIENT#<clientId>`. Keyed by student until ADR-022 re-keyed it so the database can hold a client to their own bookings. *Since ADR-031 (2026-10-13) it indexes seats: `GSI1SK = SEAT#<date>#<startTime>`, for My bookings and Home.* |
| **GSI2** | — | "By date, global" — the one that makes cross-coach "everyone with a lesson today" a single query instead of a table scan. `GSI2PK = DATE#<yyyy-mm-dd>`. This index is the reason DynamoDB is viable here. *Since ADR-031 (2026-10-13), one entry per seat.* |
| **GSI3** | Global Secondary Index 3 | "Unpaid", sparse. An item carries `GSI3PK`/`GSI3SK` only while its `paymentStatus` is `UNPAID`, so the coach's outstanding-lessons view never grows with history. *Since ADR-031 (2026-10-13), it indexes unpaid seats.* |
| **ID** | identifier | A value that names one record, such as `coachId`, `studentId` or `clientId`. |
| **GSI4** | — | *Added 2026-10-13 (ADR-031 decision 12).* "Deadlines", sparse. `GSI4PK = DUE`, `GSI4SK = <dueAtUtc>#<coachId>#<~~seatKey~~ itemKey>`. A ~~seat~~ record sits in it only while it has a pending deadline (`EXPIRE` or `ANSWER`; `WARN` and `INVITER_LEFT` are Phase 2 since ADR-033, 2026-10-20); the **hourly deadline sweep** queries it for what's due. *Revised 2026-10-13 (ADR-031 revision): `WARN` and `EXPIRE` sit on the invited seat; `ANSWER` sits on the lesson time's **pending leave**.* *Revised 2026-10-13 (option B): a fourth kind, `INVITER_LEFT`, ~~sits on an accepted invited seat~~ whose inviting family cancelled first, due at once (ADR-031 decisions 5 and 12).* *Revised 2026-10-13 (ADR-031 d5, d12): `INVITER_LEFT` sits on the **lesson time**, naming the accepted invited seat — so `WARN` and `EXPIRE` are on the invited seat, `ANSWER` and `INVITER_LEFT` on the lesson time.* |
| **CDC** | Change Data Capture | Deriving events from committed database writes rather than publishing them separately. DynamoDB Streams → EventBridge Pipe → bus. Avoids the dual-write problem where the DB write succeeds and the event publish fails. |
| **`COACH#` / `STUDENT#` / `LESSON#` / `SEAT#` / `SEATEND#` / `CANCELLED#` / `REPRICED#` / `CHANGEBATCH#` / `RECURRENCE#` / `DATE#` / `SCHEDULE#` / `CLOSEDYEAR#` / `PAYCORRECTION#` / `BOOKED#` / `JOINED#` / `ENDED#`** ~~/ `SLOT#` / `BOOKING#`~~ | *(key prefixes)* | Type tags on composite keys — the convention that lets one table hold several entity types. *Since ADR-031 (2026-10-13), bookings are `LESSON#` (lesson times) and `SEAT#` (seats); an ended invitation is `SEATEND#`.* *Revised 2026-10-13 (ADR-031): `LESSON#`, `SEAT#`, `SEATEND#`, `CANCELLED#` (one line per cancelled seat), `REPRICED#` (one line per re-priced seat), `CHANGEBATCH#` (a change batch's header) and `RECURRENCE#` (a series header) are the current prefixes; `SLOT#` and `BOOKING#` are retired and kept here only as history.* `BOOKED#` is the booking marker (2026-11-25), not the retired `BOOKING#`. |
| **Schedule-change lease** | *(not an acronym)* | The `SCHEDULE#APPLYING` item that lets one run of a coach's schedule change go at a time; `rerun` marks that another save arrived meanwhile (ADR-MASTER §9, 2026-11-23). |
| **Closed year** | *(not an acronym)* | A coach's year's figures, saved once each January by `sched-year-close` as a `CLOSEDYEAR#` item, so later changes don't rewrite them (ADR-MASTER §12, 2026-11-16). |
| **Payment correction** | *(not an acronym)* | A `PAYCORRECTION#` item written when a payment in a closed year is undone, instead of changing the saved year (ADR-MASTER §12, 2026-11-16). |

---

## API & authentication

| Term | Stands for | In BladeBook |
|---|---|---|
| **API** | Application Programming Interface | The backend contract the React app calls. |
| **API GW / APIGW** | API Gateway | The AWS service fronting our Lambdas. We use the **REST API** flavour (~$3.50/M requests) rather than the cheaper HTTP API, because only a REST API can take a Web Application Firewall (ADR-019, ADR-001 A7). |
| **HTTP** | Hypertext Transfer Protocol | — |
| **REST** | Representational State Transfer | A style of web API built on resources and HTTP methods. Here it also names API Gateway's **REST API** flavour, chosen because only it can take a Web Application Firewall (ADR-001 A7, ADR-019). |
| **JSON** | JavaScript Object Notation | Wire format for the API and for `report.json`. |
| **OpenAPI** | *(not an acronym)* | *Added 2026-11-25 (ADR-013).* The standard format for describing an HTTP API's routes, parameters and responses. Each BladeBook API's document is generated from its Spring controllers by **springdoc-openapi** in a test, committed in `docs/api/`, and the build fails if it falls out of date. ZAP reads it to find every endpoint. |
| **JWT** | JSON Web Token | Cognito's signed token. Critically: `coachId`/`clientId` is read from the **verified JWT claim**, never from the request body — that's what makes tenant isolation structural rather than a code convention. |
| **Token stub** | *(not an acronym)* | *Added 2026-11-08 (Batch 1); test code only since 2026-11-20 (Batch 18, I31, I32).* `TestTokenStub`, in each API's test code: it signs ID tokens with the claims Cognito's carry (`sub`, `email`, `cognito:groups`, `aud`, `token_use`, `auth_time`), so the real group, app-client and sign-in-time checks run against them. Used by the API tests and by the seed generator, which starts the APIs from their test classpath (`stub-tokens` profile). Never in a Lambda package. |
| **Tenant role** | — | An IAM role an API function assumes **per request**, tagged with the caller's identity (`coachId`, or `clientId` + `coachId` + `linkStatus`), whose policy uses `dynamodb:LeadingKeys` so DynamoDB itself refuses any other coach's or client's partition. The database half of the two-gate isolation in ADR-021 (`coach-tenant`; `checkin-tenant` withdrawn by ADR-023) and ADR-022 (`client-tenant`). |
| **TLS** | Transport Layer Security | Encryption in transit; `aws:SecureTransport` is enforced on the reports bucket. |
| **MFA** | Multi-Factor Authentication | Offered to coaches, who hold the most sensitive data, ~~and not families~~ *and to families too (owner, 2026-12-03; Batch 35)*. Optional, by authenticator app; the screens call it two-step sign-in. |
| **RW** | Read/Write | Permission shorthand in the ADR's IAM table. |
| **4xx / 5xx** | HTTP status classes | Client errors / server errors. The ADR requires the React client to retry once on 5xx for idempotent GETs, because a SnapStart snapshot in the wrong state returns an *error*, not a slow response. In production, 5 or more 5xx in each of 2 running 5-minute periods pages the owner; 4xx never pages (ADR-010, amended 2026-11-30). |
| **401 / 408 / 409 / 500** | Specific status codes | Unauthorized / Request Timeout / Conflict / Internal Server Error. Each maps to a named SnapStart failure mode in the ADR. |

---

## Java & runtime

| Term | Stands for | In BladeBook |
|---|---|---|
| **JVM** | Java Virtual Machine | The Java runtime. Its startup cost is the entire reason SnapStart, Quarkus, and Micronaut were debated at all. |
| **JDK** | Java Development Kit | Compiler + tooling. We target **Java 17** (ADR-001 A10, 2026-11-06; was Java 25). |
| **AL2 / AL2023** | Amazon Linux 2 / Amazon Linux 2023 | The operating systems under Lambda's managed runtimes. BladeBook uses `java17.al2023`, on AL2023; the plain `java17` runtime is on AL2, which reached end of life on 2026-06-30 (ADR-001 A10). |
| **JAR** | Java ARchive | The deployable artifact. Three of them: `api-coach.jar`, `api-client.jar`, `consumers.jar`. |
| **SDK** | Software Development Kit | Usually "AWS SDK v2 for Java" — the library our code uses to call DynamoDB, SES, and SNS. |
| **DI** | Dependency Injection | How a framework supplies collaborators to your classes. Spring does it at runtime via reflection; Quarkus and Micronaut do it at compile time, which is most of their startup advantage — and most of what SnapStart makes moot. |
| **SnapStart** | *(not an acronym)* | A Lambda feature that snapshots a function's initialized memory and restores it on cold start. Free. Its documented caveat is central to ADR-001: it "works best... at scale," and BladeBook is low-traffic by design. |
| **CRaC** | Coordinated Restore at Checkpoint | The OpenJDK API SnapStart builds on. Gives you `beforeCheckpoint` (run before the snapshot — where priming goes) and `afterRestore` (run on wake — hard 10-second ceiling). |
| **Priming** | *(not an acronym)* | Doing real work in `beforeCheckpoint` so it's already done at restore. We prime at the **SDK level**: a real DynamoDB query against a synthetic empty partition. Rejected: *invoke* priming, which would require fabricating an authenticated identity and freezing it into a persisted snapshot. |
| **AOT** | Ahead-Of-Time compilation | Doing at build time what a JVM normally does at startup. Micronaut's core technique. |
| **GraalVM** | *(product name)* | Compiles Java to a native binary — fastest cold start, but shifts JVM CVE patching from AWS to you. That's what disqualified the Quarkus-native path. |
| **Jakarta EE** | Jakarta Enterprise Edition | The renamed Java EE spec. Version 11 comes with Spring Boot 4 and is part of why Boot 3-era examples won't copy-paste. |
| **LTS** | Long-Term Support | A release line with a published support window. |
| **EOL** | End of Life | No more security patches. Micronaut's *lack of a published* EOL policy is what eliminated it — not its performance. |
| **CVE** | Common Vulnerabilities and Exposures | The public vulnerability catalogue. "Who responds to a JVM CVE" is a first-order question here because §7 commits to child-data obligations. |
| **OSS** | Open Source Software | As in "all Spring Boot 3.x lines lost OSS support at end of 2025." |
| **al2023** | Amazon Linux 2023 | The OS behind Lambda runtimes. `provided.al2023` means a custom runtime — i.e. patching is yours. |
| **arm64** | *(architecture, not acronym)* | AWS Graviton processors — cheaper per ms than x86 and our build target. |
| **UUID** | Universally Unique Identifier | Must be generated **inside the handler**, never at init: snapshots are cloned across environments, so anything created pre-checkpoint is reused everywhere. |
| **npm** | node package manager | JavaScript dependency tool. `web/` and `infra/` are npm workspaces. |
| **TS** | TypeScript | Frontend language and the chosen CDK binding. |
| **DOM** | Document Object Model | The browser API surface. Cited as why `web/` and `infra/` need separate `tsconfig.json` files. |

---

## Performance & measurement

| Term | Stands for | In BladeBook |
|---|---|---|
| **p50 / p99** | 50th / 99th percentile | Median and near-worst-case latency. The ADR's spike gate is stated in p99 because the number that matters is the unlucky booking, not the typical one. |
| **Cold start** | *(not an acronym)* | The delay when a request hits a Lambda with no warm execution environment. Constant at BladeBook's traffic, which is exactly why it's a UX concern. |
| **ms** | milliseconds | — |
| **KB** | kilobyte | 1,024 bytes. DynamoDB's 400 KB item size limit is the bound that matters here. |
| **req/s** | requests per second | Sustained traffic. ~9 req/s is the threshold above which Lambda Managed Instances becomes worth revisiting. |

---

## Time & scheduling

| Term | Stands for | In BladeBook |
|---|---|---|
| **tz** | timezone | Stored per coach as a required IANA identifier from the first write. |
| **IANA** | Internet Assigned Numbers Authority | Publisher of the canonical timezone database — `America/New_York`, not `EST`. The distinction matters: IANA identifiers survive DST, fixed offsets don't. |
| **UTC** | Coordinated Universal Time | ~~`Booking.startsAtUtc`~~ *`startsAtUtc` on the lesson time (ADR-031, 2026-10-13)* — the unambiguous instant, stored alongside local-date keys so no historical row becomes ambiguous when a second timezone appears. |
| **DST** | Daylight Saving Time | Handled by EventBridge Scheduler's native IANA support rather than by our own arithmetic. |
| **ISO-8601** | *(ISO standard 8601)* | The date/time format standard — `2026-07-29T14:30:00Z`. |
| **cron** | *(from "chronos")* | Recurring schedule syntax. Drives the 7am reminders, the 9pm reports (Phase 2), the weekly unpaid reminder, the nightly drift check and lesson roller, the hourly deadline sweep and the monthly table export. |
| **Lesson time** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 1).* One bookable time on a coach's calendar, stored ahead of time from the schedule. It is free (`OPEN`), taken (`BOOKED`) or held (`HELD`), and carries the lesson's price, length, notice period, ice type and how many skaters it can take. It belongs to the coach; each skater in it has a **seat**. A nightly job keeps lesson times stored about 15 months ahead. *Revised 2026-10-13 (ADR-031 revision): its `priceMinor` is the lesson's total price and the only place the price is stored. It also carries `shareCount`, how many ways the price is split, `joinOrder` (for odd cents), and a **pending leave** while a staying family has a question to answer.* |
| **Held lesson time** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 1).* A lesson time the coach kept closed after cancelling (ADR-009 decision 5). It has no seats and families see it as taken. Replaces the `COACH_HELD` booking. |
| **Seat** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 2).* One skater's place in a lesson time. A private lesson has one seat, a shared lesson two. It holds ~~the skater's share of the price,~~ their attendance and their payment. *Revised 2026-10-13 (ADR-031 revision): the share isn't stored; it is worked out as the lesson time's `priceMinor ÷ shareCount`, odd cents to the earliest-joined seats. ~~The seat gets a fixed `amountMinor` only at check-in, at a no-show, or when marked paid or waived.~~ An invited seat belongs to the inviting family until the invited family accepts it; it has no `clientId` until then, but `consumer-invite` adds `invitedClientId` so the invited family can see it.* *Revised 2026-10-13: no amount is copied onto a seat; it's worked out from the lesson time (ADR-031 d7).* An invited skater's seat holds the place from the moment of booking. A seat that ends becomes a cancellation line or an ended-invitation record. |
| **Freed place** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 10).* A shared lesson the staying family kept at the full price after the other skater left in time. Only a freed place shows **Invite a skater** in My bookings, and that invitation covers that one lesson only. |
| **Remaining dates** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 9).* The dates the staying family still has to answer for after the other skater left a shared lesson or series in time: freed by that leave, not yet answered, not started, answer-by not passed and not cancelled by the coach. Shown on one card per series, with *Keep all remaining dates* and *Cancel all remaining dates*. |
| **Answer-by** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 8).* When the staying family must choose keep or cancel after the other skater leaves in time: whichever comes first, the start of the lesson's notice period or 7 days after the leave. ~~No answer by then cancels the lesson with no charge.~~ Stored as `answerBy` on the ~~seat~~ lesson time's **pending leave**. *Revised 2026-10-13 (ADR-031 revision): the staying family's seat isn't touched.* *Amended 2026-11-23 (owner, I36): the leave makes the staying skater's lesson private at the full price at once, and no answer keeps it; nothing is cancelled.* |
| **Pending leave** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 revision, decision 8).* What a lesson time records when one skater leaves a shared lesson in time: a `leaveId`, who left, when, which skater stays, and `answerBy`. `consumer-invite` copies its `answerBy` onto the staying family's seat as `choiceAnswerBy`, and their *Keep or cancel?* screens read that copy. Keeping or cancelling is the staying family's own write, which clears it. ~~No answer by `answerBy` and the hourly deadline sweep cancels with no charge.~~ *Amended 2026-11-23 (owner, I36): the leave makes the staying skater's lesson private at the full price at once, and no answer keeps it; nothing is cancelled.* |
| **Share count** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 revision, decision 7).* `shareCount` on a lesson time: how many skaters the price is split between. It goes up when a skater joins and is set to the remaining skaters when the staying family keeps a lesson. A late leave doesn't change it. Each share is `priceMinor ÷ shareCount`. |
| **Join order** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 1 and 7).* `joinOrder` on a lesson time: the skater IDs sharing the price, earliest first. When the price doesn't split evenly, the odd cents go one each to the earliest skaters in it. |
| **choiceAnswerBy** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 6).* A read-only copy of the pending leave's `answerBy`, put on the staying family's own seat by `consumer-invite` and cleared once they answer. It lets their screens show *Keep or cancel?* without reading the lesson time's pending leave. |
| **invitedClientId** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 6).* A read-only copy on an invited seat naming the invited family, added by `consumer-invite` with their GSI1 keys, so the invitation shows on their Home and My bookings before they accept. It isn't ownership: the seat stays the inviting family's until accepting sets `clientId`. |
| **Hourly deadline sweep** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decision 12).* `sched-deadline-sweep`, run every hour (replacing ADR-026's nightly sweep). It reads what's due from **GSI4**, checks each ~~seat~~ record again, then acts: ~~sends the shared-lesson warning (at the 9pm run before it's due),~~ expires invitations whose lesson has started~~, and cancels unanswered choices at their **answer-by** time~~ *(not since 2026-11-23, I36: no answer keeps the lesson)*. *Revised 2026-10-13 (option B): it also ends an accepted invitation as `WITHDRAWN` when the inviting family cancelled first (`INVITER_LEFT`), and is the one function that can delete records across coaches.* *Revised 2026-10-13 (ADR-031 d5, d12): it reads `INVITER_LEFT` from the lesson time, ends the seat it names, and — that being the last seat — the lesson time goes back to `OPEN`.* *Revised 2026-10-20 (ADR-033 d5): no warning and no `INVITER_LEFT` in MVP; it handles `EXPIRE` and `ANSWER` only. It is one of three functions whose execution role can delete in any coach's partition, with `consumer-schedule-change` and `consumer-student-link`.* A missed hour catches up on the next run. It sends no email itself and holds no `ses:SendEmail` (owner, 2026-10-20): `consumer-invite` and the change notifier send its emails. |
| **Share code** | *(not an acronym)* | *Added 2026-11-17.* A code every skater has, used to invite them to a shared lesson (ADR-MASTER §5, "Share code"; ADR-026). The first 3 letters of the skater's first name, a dash, then 5 random characters, for example `MIA-4K7QX`; typed ignoring case and the dash. Issued once when the skater is added and never changes, even on a rename. The family sees it on their profile; a lookup shows the other family only the display name (*"Mia R."*). |
| **`SKATERCODE#`** | *(not an acronym)* | *Added 2026-11-17.* The database item that stores a share code: partition key `SKATERCODE#<code>`, sort key `CODE`, holding the skater's `studentId` and display name. Written by `consumer-family-sync` only if the code isn't taken, and copied onto the skater's `SKATER#` item. Read only by a signed-in family's own session (`client-tenant`), and only those two fields; the `studentId` never reaches the browser (ADR-022; ADR-MASTER §16). Not the coach code's `CODE#` item, which the before-sign-in `code-lookup` role reads. |
| **Share-check** | *(not an acronym)* | `POST /api/client/share-check` on `api-client` (ADR-033 d2a). Given a share code and the lesson's coach, it answers `{ displayName, onCoachRoster }`, true only when the skater is `ACTIVE` with that coach. Advice for the screen; the booking transaction's `ConditionCheckItem` stays the authority. Rate-limited by the firewall's code-lookup rule, shared with sign-up and the coach-code lookup (ADR-019). |
| **Consent link** | *(not an acronym)* | *Phase 2 since ADR-033 (2026-10-20).* The shared-lesson invitation that also added a skater new to the coach to the coach's roster as `PENDING` (ADR-026 d5). In MVP a share code reaches only a skater already `ACTIVE` with the coach. |
| **Lesson-time roller** | *(not an acronym)* | *Added 2026-10-13 (ADR-031 decisions 1 and 12).* `sched-lesson-roller`, a nightly scheduled job that keeps lesson times stored to the end of the booking window plus 12 months, about 15 months ahead. It creates only lesson times that don't exist, so it is safe to run twice and has no dead-letter queue; it shows on the dashboard after one missed night and pages after 3. |
| **Lesson-record window** | *(not an acronym)* | *Added 2026-11-17 (ADR-017).* How long a settled lesson or payment record (a paid or waived seat, a payment correction, a recurrence header after its end date) is kept before Time to Live (TTL) deletes it: **16 months**, never less. Not the same as the three-month **booking window** a family books within. |
| **Date-override window** | *(not an acronym)* | *Added 2026-11-17 (ADR-017).* How long schedule records with no booking in them (date overrides, time off and special schedules, held lesson times, past lesson times nobody booked) are kept after their date: **30 days**. |

---

## Privacy, security & compliance

| Term | Stands for | In BladeBook |
|---|---|---|
| **PII** | Personally Identifiable Information | Names, emails, phone numbers. §7 minimizes collection to what scheduling, contact and the skater's registration number for the rinks (ADR-029) actually require. |
| **PCI** | Payment Card Industry (Data Security Standard) | The card-data security standard. BladeBook takes no card payments, so it stays out of scope (ADR-003). |
| **TIN** | Taxpayer Identification Number | A United States tax identifier, of which the EIN is one kind (ADR-016). Not collected. |
| **COPPA** | Children's Online Privacy Protection Act | US federal law governing data about children under 13. Applies where `isMinor = true`. §7 flags it for legal review before launch — it is not a hand-wave. |
| **SQLi** | SQL injection | A WAF-blocked attack class. Largely inapplicable to DynamoDB, but the managed rule set covers it anyway. |
| **SQL** | Structured Query Language | Relational query language. Not used — DynamoDB isn't relational. |
| **XSS** | Cross-Site Scripting | Injecting script into a page another user views. Covered by WAF managed rules. |
| **SAST** | Static Application Security Testing | *Added 2026-11-25 (ADR-032).* Scanning the source code for security flaws without running it. BladeBook's is GitHub's **CodeQL**, on every pull request and merge into `main`; a high or critical finding blocks the merge. |
| **DAST** | Dynamic Application Security Testing | *Added 2026-11-25 (ADR-032).* Attacking the running app from outside, as an attacker would, to find flaws the code alone doesn't show. BladeBook runs it **against dev only, never production**, on seed data, from the owner's machine (ZAP). |
| **OWASP** | Open Worldwide Application Security Project | A non-profit that publishes web-security guidance and free tools, ZAP among them. |
| **ZAP** | Zed Attack Proxy | *Added 2026-11-25 (ADR-032).* OWASP's free DAST scanner. BladeBook runs its container image, pinned by digest, against dev before launch and before security-relevant releases. |

---

## Messaging

| Term | Stands for | In BladeBook |
|---|---|---|
| **SMS** | Short Message Service | Text messages, via SNS. **Opt-in per phone number** (ADR-007 decision 8a), both for cost and for consent. In MVP the only text is the coach's late-cancellation alert, which opens `BladeBook:`; texts to clients are **Phase 2** and open `<Coach name> via BladeBook:` (ADR-007, amended 2026-10-12). |
| **10DLC** | 10-Digit Long Code | The US registration regime for application-to-person SMS on a normal-looking number. ~$2/mo plus one-time registration — required before any text can send. |
| **A2P** | Application-to-Person | Messages sent by software rather than a human — the category 10DLC registration governs. |
| **TCPA** | Telephone Consumer Protection Act | United States law on consent for automated texts and calls. ADR-007 notes it does not require opt-out wording in every message; carrier and CTIA rules are what bite. |
| **CTIA** | Cellular Telecommunications Industry Association | The wireless industry body whose messaging guidelines carriers enforce (ADR-007). |
| **RCS** | Rich Communication Services | Richer messaging that may succeed SMS. Not used; its arrival is a revisit trigger for ADR-007. |
| **GSM-7** | GSM 03.38 7-bit alphabet | The default SMS character set: **160 characters per segment**, which is the budget every BladeBook SMS is built against (ADR-007). Its *extension table* (`[ ] { } \ ~ ^ \|` and `€`) costs two characters each. |
| **UCS-2** | Universal Coded Character Set, 2-byte | The fallback encoding the moment a message contains *any* non-GSM-7 character. Drops the segment to **70** characters — which is why ADR-007 restricts the character set and not just the length. The usual culprits are a typographic apostrophe `’`, an em dash, or an accented name. |
| **Segment** | *(not an acronym)* | One billable SMS unit. Longer messages are split by the carrier, billed per segment, and reassembled with no ordering guarantee. ADR-007 permits exactly one. |
| **MX** | Mail Exchange | *Added 2026-12-17.* The DNS record naming which server receives a domain's email. `e2e.dev.bladebook.org`'s points at SES's receiving endpoint, so the end-to-end tests' email lands in an S3 bucket they can read (ADR-027, amended 2026-12-17). |
| **IMAP** | Internet Message Access Protocol | *Added 2026-12-17.* How a program reads a mailbox. Considered for the end-to-end tests and **rejected**: its password would open the owner's whole inbox (ADR-027, amended 2026-12-17). |

---

## Enumerated values

The model's enums, value by value. Where two enums sit on the same item and are easily
confused, the distinction is stated rather than left to be inferred.

### `CLIENT.clientRelationship` — who the client is to the student

A **client** books, is billed, and is notified. This records why they hold that role.

| Value | Meaning |
|---|---|
| `SELF` | The student is an adult booking for themselves. The client and the student are the same person, and the `client*` contact fields hold that person's own details. |
| `GUARDIAN` | The client books for a student who is a minor: a parent or anyone else responsible for them. *Until 2026-10-01 there was also `PARENT`; it was removed because nothing in the system treated the two differently.* |

> Only `isMinor` gates the child-data obligations in §7. `clientRelationship` never does —
> booking and notification code reads the `client*` fields the same way regardless of value,
> which is the point of having the field at all.

### `STUDENT.studentStatus` — whether this student may book

| Value | Meaning |
|---|---|
| `PENDING` | Created by a client who entered the coach's `coachCode`~~, or who followed a shared-lesson invitation's consent link and confirmed (ADR-026 d5)~~ (*the consent link is Phase 2 since ADR-033, 2026-10-20*), and **not yet confirmed** by the coach. **Cannot book.** |
| `ACTIVE` | The coach has confirmed them. They can book. |

> Denormalized onto the `CLIENT#…/STUDENT#…` link item as well, so a client's own roster
> renders without a second read.

### ~~`INVITATION.inviteStatus`~~ — where a shared-lesson invitation stands (ADR-026 d5)

*Superseded 2026-10-13 by ADR-031: the invitation's state is now the invited seat's `seatStatus` (`INVITED`, `AWAITING_COACH`, `BOOKED`); declined, withdrawn and expired invitations end the seat. See `SEAT.seatStatus` below.*

| Value | Meaning |
|---|---|
| `SENT` | Family B has been emailed and hasn't answered. Family A can still withdraw it. |
| `AWAITING_COACH` | Family B confirmed, but skater B isn't yet the coach's student: they're in the coach's pending list. Once the coach accepts, the coach's Accept joins skater B automatically. |
| `CONFIRMED` | Skater B has joined the lesson. |
| `DECLINED` | Family B said no, or the coach declined skater B. |
| `WITHDRAWN` | Family A took the invitation back before Family B confirmed. *Revised 2026-10-20 (ADR-033): no `AWAITING_COACH` seat or `INVITER_LEFT`; once the invited family accepts, the inviting family's cancel is an ordinary leave.* |
| `EXPIRED` | Family B confirmed, but skater B never joined: the lesson passed before the coach acted, or the coach accepted and the join failed (cancelled, started or full). Family B is told. |

> Not the same as `STUDENT.studentStatus` `PENDING`: an invitation's `AWAITING_COACH` is the
> moment the invited skater has a `PENDING` student record with the coach.

### `LESSON.lessonStatus` — whether a lesson time is free (ADR-031 decision 1)

*Added 2026-10-13.*

| Value | Meaning |
|---|---|
| `OPEN` | Free. Families can book it. |
| `BOOKED` | At least one seat is taken. Families see it as taken. |
| `HELD` | The coach kept it closed after cancelling. No seats; families see it as taken. |

### `SEAT.seatStatus` — where one skater's place in a lesson stands (ADR-031 decision 2)

*Added 2026-10-13. Takes over from `BOOKING.bookingStatus` and `INVITATION.inviteStatus`.*

| Value | Meaning |
|---|---|
| `INVITED` | Another family invited this skater. The place is held; the skater pays nothing yet. *Revised 2026-10-13 (ADR-031 revision): the seat is the inviting family's until the invited family accepts.* |
| ~~`AWAITING_COACH`~~ | ~~The invited family accepted, but the skater isn't yet the coach's student. The coach's Accept makes it `BOOKED`.~~ *Phase 2 since 2026-10-20 (ADR-033): only a skater `ACTIVE` with the coach can be invited, so `seatStatus` is `INVITED \| BOOKED \| CHECKED_IN \| NO_SHOW`.* |
| `BOOKED` | The skater is in the lesson and pays their share. *Revised 2026-10-13 (ADR-031 revision): the share is worked out from the lesson time ~~until fixed as `amountMinor`~~.* *Revised 2026-10-13: no amount is copied onto a seat; it's worked out from the lesson time (ADR-031 d7).* |
| ~~`YOUR_CHOICE`~~ | ~~The other skater left in time. This family must choose keep at the full price or cancel with no charge by the **answer-by** time.~~ *Revised 2026-10-13 (ADR-031 revision): not a seat status any more. The question comes from the **pending leave** on the lesson time; the staying family's seat stays `BOOKED`.* |
| `CHECKED_IN` | The coach marked the skater present. |
| `NO_SHOW` | The skater didn't come. Charged as under `BOOKING.bookingStatus` below. |

### `SEATEND.seatOutcome` — how an invitation ended (ADR-031 decision 14)

On a `SEATEND#` record, written when an invited seat ends without joining.

| Value | Meaning |
|---|---|
| `DECLINED` | The invited family said no. *(The coach declining an invited skater is Phase 2 since ADR-033.)* |
| `WITHDRAWN` | The booking family withdrew the invitation while it was still `INVITED`. *Revised 2026-10-13 (option B): also when the booking family cancels their own seat — their cancel ends a seat still `INVITED` in the same transaction, and the hourly sweep ends one already `AWAITING_COACH` (`INVITER_LEFT`, `endedBy = SWEEP`).* *Revised 2026-10-13 (ADR-031 d5, d12): that cancel never touches the `AWAITING_COACH` seat; it records `INVITER_LEFT` on the lesson time, naming the seat, and the sweep ends it.* *Revised 2026-10-20 (ADR-033 d4): no `AWAITING_COACH` seat or `INVITER_LEFT` in MVP. WITHDRAWN comes only from the inviting family while the seat is `INVITED`; once accepted, their cancel is an ordinary leave.* |
| `EXPIRED` | The lesson started while the seat was still `INVITED`; the hourly sweep moved it (`endedBy = SWEEP`). |

`endedBy` on a `SEATEND#` record: the family or `SWEEP`; the coach from Phase 2, in two cases: when the coach can decline an invited skater (the consent-link roster join, ADR-033 d7, owner 2026-10-20), and when the coach's cancel ends an invitation still `INVITED` (ADR-MASTER §8, "Ending an invitation", owner 2026-11-08; `docs/specs/phase-2/coach-cancel-ends-invitation.md`). *Revised 2026-12-16: the coach's cancel added, and the reference corrected from d6 to d7.*

### `dueKind` — which deadline a record is waiting on (ADR-031 decision 12)

On a record in GSI4, beside `dueAt`. The hourly deadline sweep acts on it when it falls due. *Revised 2026-10-20 (ADR-033 d5): `EXPIRE | ANSWER` only.*

| Value | Meaning |
|---|---|
| ~~`WARN`~~ | ~~The shared-lesson warning, due 24 hours plus the notice period before the lesson; on the invited seat.~~ *Phase 2 (ADR-033).* |
| `EXPIRE` | An invitation still `INVITED` at the lesson's start; on the invited seat. |
| ~~`ANSWER`~~ | ~~The staying family's `answerBy`; on the lesson time's pending leave.~~ *Removed 2026-11-23 (I36): nothing is due when the staying family doesn't answer.* |
| ~~`INVITER_LEFT`~~ | ~~An accepted invitation whose inviting family cancelled first, due at once; on the lesson time, naming the invited seat.~~ *Phase 2 (ADR-033): once the invited family accepts, the seat is `BOOKED` and an inviting family's cancel is an ordinary leave.* |

### ~~`BOOKING.bookingStatus`~~ — what this slot actually is

*Superseded 2026-10-13 by ADR-031: see `SEAT.seatStatus` and `LESSON.lessonStatus` above. The meanings below still apply per seat.*

| Value | Meaning |
|---|---|
| `BOOKED` | A real lesson, claimed by a client, not yet happened. |
| `CHECKED_IN` | The coach marked the student present. |
| `NO_SHOW` | The lesson time passed and the student did not appear. **Charged the lesson's `missedLessonFeeMinor`** (in a shared lesson, the skater's share of it, half for two skaters) under the same rule as a late cancellation, since a no-show is a cancellation with zero notice (ADR-015). That fee is `0` in MVP, but the no-show still stays `UNPAID` until the coach marks it paid or waived (ADR-015 decision 4, amended 2026-09-30). **Coach-marked, explicitly** — the check-in app offers present/absent as two buttons (ADR-014 decision 6); it is never inferred from a booking simply sitting unrecorded. What it costs the family is set per block by the coach: it emits its own event, which drives the payment reminder (ADR-015 decision 5). |
| ~~`COACH_HELD`~~ |  A slot the coach kept unbookable after cancelling: *now a held lesson time, `LESSON.lessonStatus` `HELD` (ADR-031, 2026-10-13).* |

### `BOOKING.paymentStatus` — whether the money arrived

*Since ADR-031 (2026-10-13), on each seat: in a shared lesson each skater's payment is tracked on its own.*

| Value | Meaning |
|---|---|
| `UNPAID` | The state at creation. While unpaid, the item carries `GSI3PK`/`GSI3SK`, so it appears in the coach's outstanding-lessons view. |
| `PAID` | The coach marked it paid. This is the **only** way it changes — nothing else in the system observes money changing hands. Marking it paid `REMOVE`s the GSI3 attributes, so the row drops out of the sparse index entirely and the index never grows with history. |

> Distinct from `paymentReminderSent` / `paymentReminderCount`, and deliberately so: those record that we **asked**,
> the other records that they **paid**.

### `BOOKING.paidVia` — how the client paid

Set by the coach when marking a lesson paid (ADR-003 decision 4, amended 2026-10-12). Only the
payment types the coach has on their profile are offered, plus `OTHER`; no free text. Optional,
editable afterwards, seen only by the coach; a waived lesson has none.

| Value | Meaning |
|---|---|
| `CASH` | Paid in cash; offered only if the coach turned on *I accept cash* (`acceptsCash`). |
| `CASHAPP` | Paid to the coach's Cashapp handle. |
| `VENMO` | Paid to the coach's Venmo handle. |
| `PAYPAL` | Paid to the coach's PayPal handle. |
| `OTHER` | Any other way: cheque, Interac e-transfer, or a payment type the coach has since removed. |

### `SKATER.skatingOrg` — which organisation issued the skater's number (ADR-029)

| Value | Meaning |
|---|---|
| `USFS` | US Figure Skating (formerly USFSA). A member number; Learn to Skate USA numbers are a separate series. |
| `USA_HOCKEY` | USA Hockey. A 14-character registration number, new every season. |
| `LEARN_TO_SKATE_USA` | Learn to Skate USA, for beginners. Accepted since 2026-10-16 (ADR-029); format not yet known. |

Phase 2 adds `SKATE_CANADA` and `HOCKEY_CANADA`.

### `CHANGE_BATCH.cancelledBy` — *who* cancelled

| Value | Meaning |
|---|---|
| `CLIENT` | A client cancelled their own booking, or shortened / ended a recurrence. |
| `COACH` | The coach cancelled from the week view. |
| `SCHEDULE_CHANGE` | Nobody cancelled these directly — a schedule save made them impossible. |
| `UNPAID_BALANCE` | The coach chose *Cancel* for a family blocked from booking: every lesson of theirs not yet started, and their recurring series ended. Never chargeable (ADR-035 decision 4a). |
| `NO_ANSWER` | The hourly deadline sweep cancelled it because the staying family in a shared lesson didn't answer by `answerBy`. Never chargeable (ADR-031 decision 14). *Older records only: no longer written since 2026-11-23 (I36).* |

### `CHANGE_BATCH.batchSource` — *what kind* of action produced the batch

*`CHANGE_BATCH` was `CANCELLATION_BATCH` (header `CANCELBATCH#`) until 2026-09-30, when a
batch began to hold re-priced lessons as well as cancelled ones (ADR-020). A direct
cancellation still produces a change batch — one holding only cancellation lines.*

Sits alongside `cancelledBy` and answers a different question: `cancelledBy` says who acted,
`batchSource` says what they did. A coach cancelling one lesson is `COACH` + `LESSON`; a coach
saving a temp that wipes out a week is `SCHEDULE_CHANGE` + `DATE_OVERRIDE`.

| Value | Meaning |
|---|---|
| `DEFAULT` | A change to the coach's default weekly pattern. |
| `DATE_OVERRIDE` | A change to one or more specific dates — a camp, a blackout, a temporary schedule. Bounded by the date range it covers. |
| `LESSON` | A single lesson was cancelled on its own — by the coach, or by a client from My Bookings. |
| `DAY` | The coach cancelled everything remaining on one day |
| `WEEK` | The coach cancelled a whole Sun–Sat week  |
| `UNPAID_BALANCE` | The coach chose *Cancel* for a family blocked from booking (with `cancelledBy = UNPAID_BALANCE`; ADR-035 decision 4a). |
| `RECURRENCE` | A client moved a recurrence's end date earlier, reduced its frequency, or cancelled all future lessons in it. An occurrence inside the late-cancellation threshold is charged like any late client cancellation (ADR-015 decision 1a); `source` itself plays no part in whether a line is charged. |

### `executionStatus` — whether the cancellation has been carried out

Carried by the `CHANGEBATCH#` header and by each `CANCELLED#` and `REPRICED#` line (ADR-010 decision 5f, ADR-020).
It is a different question from `notificationStatus` below: this one asks whether the
booking has been deleted, that one asks whether anyone has been told.

| Value | Meaning |
|---|---|
| `PLANNED` | Written as part of the plan (ADR-010 decision 5c); the booking has not been deleted yet. |
| `EXECUTED` | On a line: the booking is deleted. On the header: every line is `EXECUTED` or `SKIPPED` — this transition is what triggers the notifier. |
| `SKIPPED` | Lines only. When re-checked just before being carried out, the record no longer applied — see `skippedReason` below (ADR-010 decision 5i). Not notified, except `LESSON_PASSED`, which is reported to the coach. |

### `CHANGE_BATCH.planStatus` — whether the plan is fully written (ADR-010 decision 5h)

| Value | Meaning |
|---|---|
| `WRITING` | The header exists and plan records are being written. **No booking is changed while the plan is in this state.** A resume fills in only the missing records. |
| `COMPLETE` | Every record of the plan is written; carrying it out may begin. |

### `skippedReason` — why a planned record was not carried out (ADR-010 decision 5i)

On `CANCELLED#` and `REPRICED#` lines marked `SKIPPED`.

| Value | Meaning |
|---|---|
| `BOOKING_GONE` | The booking no longer exists — usually the family cancelled it, which produced its own record and message. |
| `NO_LONGER_NEEDED` | The coach's current schedule no longer calls for the change — they restored the slot, or a later batch set a different price. The coach's latest intent wins. |
| `LESSON_PASSED` | The lesson's time passed before the change could be applied. For a cancellation this is the one unrecoverable case — the family was never told — so the coach is told instead. |
| `CHECKED_IN` | Someone in the lesson is checked in or marked a no-show, so the change keeps the lesson (a bulk action never cancels one under way). Shown on the coach's save status, not emailed (2026-11-21). |

### `REPRICED_LESSON.direction` — which way the price moved (ADR-020)

| Value | Meaning |
|---|---|
| `INCREASE` | The block's price or fee went up. Applied only to lessons beyond the booking's `requiredNoticeHours` when the change was carried out. |
| `DECREASE` | The price or fee went down. Applied to every upcoming lesson, including tomorrow's; the family's message is framed as good news. |

### `CANCELLED_LESSON.notificationStatus` — whether the person was told

*The same values are used on `REPRICED_LESSON` lines (ADR-020).*

Recorded per lesson even though the message is sent once per client per batch, because the
question a coach actually asks is *"was this client told about this lesson?"*

| Value | Meaning |
|---|---|
| `PENDING` | The cancellation is recorded; the notifier has not run yet, or is retrying. Not the same as `executionStatus = PLANNED` above. |
| `SENT` | SES (and SNS, where the client opted in) **accepted** the message. It does **not** mean delivered, and it does not mean read. |
| `FAILED` | We tried and could not reach them — a bounced address, an unregistered number.  |
| `SUPPRESSED` | We were **not permitted** to try. The client has texted `STOP`, so the SMS was never attempted. Not a failure — it is the client's own choice. |

---

## Names that look like acronyms but aren't

**DynamoDB**, **CloudFront**, **Cognito**, **EventBridge**, **Lambda**, **Quarkus**,
**Micronaut**, **Spring Boot**, **Maven**, **Vite**, **React**, **Jest**, **JUnit**,
**Glacier**, **Athena**, **Stripe**, **SnapStart**, **GraalVM** — product or project
names. Expanding them is a category error.

**S3** is genuinely "Simple Storage Service" (three S-words → S3), and **EC2** is
"Elastic Compute Cloud" by the same trick. **SES** and **SNS** follow the same
pattern and do expand.
