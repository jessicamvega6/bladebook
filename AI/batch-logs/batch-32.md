# Batch 32: API errors and telemetry

**Started:** 2026-12-08 · branch `feature/batch-32` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

The `| 32 |` row of `AI/implementation-plan.md` §4: the REST API's errors, request count and latency, and `api-coach`'s
and `api-client`'s errors and throttles on the morning dashboard; one paging alarm on the API's 5xx; a correlation ID
(`requestId`) on every item the APIs write, through every consumer and every log line, now JSON; `requestId` in every
error body, and *(ref …)* at the end of the coach website's server-error message. No X-Ray.

## Conflicts found before building (2026-12-08)

Found by surveying the code against the row. Each waits on the owner's ruling, except where ruled below.

1. Split into 32a (the dashboard and the 5xx alarm, infrastructure only) and 32b (the correlation ID).
2. Dev has no dashboard or alarms without `-c alarms=on` (`infra/lib/config.ts:105`, `infra/lib/app-stack.ts:151`).
3. "Compare the old and new images" can't be an EventBridge pattern: patterns match literal values only. A `requestId`
   on every write means an unchanged save now makes a stream record. `StudentChanged` already matches only a
   transition; `FamilyChanged`, `ScheduleChanged`, `LessonBooked` and `SharedLessonChanged` would fire again.
4. Error bodies outside `ApiExceptionHandler` (the token filters' 401s, `LiveSessionFilter`'s 503, `OriginCheck`'s 403)
   and API Gateway's own responses (502, 504, 429, its own 401) don't carry `requestId`.
5. Logs aren't JSON today, in three different ways; two alarms match exact text lines (`infra/lib/alarms.ts:43, 46`)
   and the jobs' completion metrics are EMF lines. The denylist is in the docs only, not enforced in code.
6. The operator commands (`reconcile-schedule`, `redrive-dlq`) don't exist as code yet.
7. The rinkside page is coach-side; the row names only the coach website for *(ref …)*.

## Log

- **Ruled by the owner, 2026-12-08:**
  2. **The morning dashboard is built in every environment, alarms on or not; only the alarms stay behind
     `-c alarms=on` in dev.** A dashboard is free (3 per account, 50 metrics each; about 32 after this batch), so dev
     keeps one to look at while testing. The Pages panel shows the paging alarms' state, so it's there only when the
     alarms are.
- **Built, ruling 2, 2026-12-08:** the dashboard moves out of `Alarms` into its own construct, `MorningDashboard`
  (`infra/lib/dashboard.ts`), which `AppStack` always builds; `fnMetric` is exported from `alarms.ts` for it. Test:
  *the morning dashboard is always built; its Pages panel only when the alarms are on* (`infra/test/stacks.test.ts`).
  `infra/README.md` says so.
