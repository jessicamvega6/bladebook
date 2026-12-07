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
