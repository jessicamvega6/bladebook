# Batch 28c: the support table, the central log bucket, the trails and `support-admin`

**Started:** 2026-12-07 · branch `docs/ruling-support-table` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

Split from 28b on 2026-12-07 (owner; [28b's log](batch-28b.md), ruling 5). **The central log bucket** in production's
data-loading stack (ADR-027 decisions 4 and 9), **each account's CloudTrail trail** into it, and **the `support-admin`
role** (`FeatureDecriptions/Support.md`, ADR-012 amended 2026-12-03), which isn't created before its trail exists.
The two support runbooks (`docs/runbooks/mfa-support.md`, `docs/runbooks/support-ticket-archive.md`) become usable.

## Log

- **Ruled by the owner before building, 2026-12-07:**
  1. **Support tickets get a table of their own**, `bladebook-<env>-support`, so the main table's backups leave them
     out entirely. It has its own point-in-time recovery, apart from the main table's. Same keys and fields as 28b's
     `SUPPORT` items. `support-ticket-writer`, `support-admin`, the gate checks and the support runbooks point at it.
  2. **Built whole, deployed in parts.** The production account doesn't exist yet, and the central log bucket lives
     in it (ADR-027 decision 9). So all of 28c is written and tested now; the support table deploys to dev at once;
     the data-loading stack, the trails and `support-admin` deploy once the production account exists.
- **Built, part 1 (the support table), 2026-12-07:**
  - **The table** (`infra/lib/table.ts`, `SupportTable`): `bladebook-<env>-support`, `PK` and `SK`, on demand, its own
    point-in-time recovery, deletion protection and kept in production. No stream, so no ticket reaches the event bus;
    no indexes, no TTL, no import. Its name is the app stack's `SupportTableName` output.
  - **`support-ticket-writer`** may put only in the support table now, never the main one; the tenant roles still can't
    reach it. Both APIs get `BLADEBOOK_SUPPORT_TABLE` (`bladebook.support.table`; locally `bladebook-support`, made at
    start by `LocalTable.ensureSupport`).
  - **The gate tests** (`docs/runbooks/database-gate-tests.sh`) run the 28b checks against the support table, add
    `28c-1i` (the writer can't put a ticket in the main table), and clean up both tables.
  - **The runbooks:** `support-ticket-archive.md` and `mfa-support.md` read and close tickets in the support table.
  - **Dev's old tickets:** any ticket sent on dev before this deploy stays in `bladebook-dev`'s `SUPPORT` partition;
    they're test data, deleted by hand.
- **Ruled by the owner, 2026-12-08:**
  3. **Dev gets its own trail now.** A CloudTrail trail and log bucket in dev's app stack, so `support-admin` exists on
     dev today and the support runbooks run without stand-ins. Both are deleted when dev is torn down. Production's
     trail still writes to the central log bucket in the data-loading stack (ADR-027 decision 9), built once the
     production account exists. This amends ruling 2 for dev only.
- **Built, part 2 (support-admin on dev), 2026-12-08:**
  - **Dev's trail** (`infra/lib/support-admin.ts`): `bladebook-dev-support-changes`, log-file validation on, into its
    own SSE-S3 bucket deleted with dev (CloudTrail can't write with the AWS-managed `aws/s3` KMS key). Advanced
    selectors, writes only: the support table's data events, the archive's `support-tickets/` objects, and the
    account's write management events (Cognito's admin calls among them). The support table's events include
    `support-ticket-writer`'s puts, a ticket each; CloudTrail can't select management events by role.
  - **`support-admin`** (`bladebook-dev-support-admin`), created after its trail: the support table (`SUPPORT` only);
    `GetItem` and `Query` on `CLIENT#…` and `COACH#…` in the main table; Cognito's `ListUsers`, `AdminGetUser`,
    `AdminListGroupsForUser`, `AdminSetUserMFAPreference`, `AdminUserGlobalSignOut`; the archive's `support-tickets/`
    objects. Nothing on the log bucket. One-hour sessions.
  - **Who may take it on:** the owner's IAM Identity Center sign-in, by permission set (`aws:PrincipalArn` like
    `…/AWSReservedSSO_<set>_*`), a deploy-time setting: the `dev` environment secret `SUPPORT_ADMIN_PERMISSION_SET`.
    *Differs from Support.md's "requires MFA to assume it":* Identity Center's sessions don't carry
    `aws:MultiFactorAuthPresent`, so the trust can't check it; the MFA is Identity Center's own, at sign-in.
  - **`docs/runbooks/support-ticket.sh`:** both support runbooks as commands (`list`, `check`, `emailed`, `turn-off`,
    `close`, `archive`, `restore`), run as `support-admin` from the owner's usual sign-in, every ID read from the app
    stack's outputs (new: `SupportAdminRoleArn`, `ArchiveBucketName`, `UserPoolId`). `check` writes
    `detailsCheckedAt` on the ticket; `turn-off` refuses past 48 hours and asks for *yes*.
  - **Not in it (part 3):** production's data-loading stack with the central log bucket, production's trail into it,
    and production's `support-admin`, once the production account exists.
