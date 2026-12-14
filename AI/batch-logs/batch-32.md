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

Found by surveying the code against the row. Each waits on the owner's ruling until ruled below.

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
  1. **Split: 32a**, the dashboard's API panels and the 5xx alarm (infrastructure only), **then 32b**, the correlation
     ID: `requestId` on every write, JSON logs, `requestId` in error bodies, *(ref …)*, and the event rules.
  2. **The morning dashboard is built in every environment, alarms on or not; only the alarms stay behind
     `-c alarms=on` in dev.** A dashboard is free (3 per account, 50 metrics each; about 32 after this batch), so dev
     keeps one to look at while testing. The Pages panel shows the paging alarms' state, so it's there only when the
     alarms are.
  3. **The extra firings are accepted.** With a `requestId` on every write, an unchanged save makes a stream record, so
     `FamilyChanged`, `ScheduleChanged`, `LessonBooked` and `SharedLessonChanged` can fire again; no pattern compares
     old and new (EventBridge can't), and each consumer's re-read and guard keep it safe. 32b's check widens: saving
     the same thing twice runs every affected consumer safely, not only `consumer-family-sync`.
  4. **Every error body the app writes carries `requestId`**: `ApiExceptionHandler`'s, the token filters' 401s,
     `LiveSessionFilter`'s 503 and `OriginCheck`'s 403. **API Gateway's own error responses** (502, 504, 429, its own
     401) are set to include `$context.requestId`. The firewall's 403 can't carry it.
  5. **One JSON log format for all three ways the code logs** (core's `java.util.logging`, the APIs' SLF4J, the
     consumers' and jobs' Lambda logger). The two alarms' metric filters change to match the JSON `message` field;
     the EMF lines are left exactly as they are. **The denylist is enforced by a unit test** that fails if a log line
     contains a denylisted field name.
  6. **Scheduled jobs use `<function>:<Lambda request ID>`**, as the row says. **The operator commands are left out**
     (they don't exist as code yet): gap G-51 in the root `README.md`.
  7. **The rinkside page shows *(ref …)* too**, like the coach website; it uses the same shared error code.
- **Built, ruling 2, 2026-12-08:** the dashboard moves out of `Alarms` into its own construct, `MorningDashboard`
  (`infra/lib/dashboard.ts`), which `AppStack` always builds; `fnMetric` is exported from `alarms.ts` for it. Test:
  *the morning dashboard is always built; its Pages panel only when the alarms are on* (`infra/test/stacks.test.ts`).
  `infra/README.md` says so.
- **Built, 32a, 2026-12-08:** the morning dashboard gets four API panels (`infra/lib/dashboard.ts`): *API errors* (the
  REST API's 4xx and 5xx; one REST API serves both websites, so it can't split them), *API requests*, *API latency*
  (p50 and p99) and *Errors and throttles by API* (`api-coach` and `api-client`). All are metrics AWS already records,
  5-minute periods, no custom metrics. The alarm `<prefix>-api-5xx` (`infra/lib/alarms.ts`, `THRESHOLDS.api5xx`) pages
  on 5 or more of the REST API's 5xx in each of 2 running 5-minute periods, missing data not breaching. Tests: *the
  dashboard shows the API…* and *the API's 5xx pages…*; `api-5xx` added to production's list of paging alarms.
  `infra/README.md` lists it.
- **Checked on dev, 32a, 2026-12-08:** deployed by hand with `-c alarms=on` (and `--exclusively`, so the identity
  stack wasn't touched). The 5xx were forced by pointing `bladebook-dev-api-coach`'s handler at a class that doesn't
  exist (21:13–21:15 UTC), then putting it back; `/api/coach/health` answered 200 again at 21:15:44. Eight 502s in each
  of the 21:10 and 21:15 periods; `bladebook-dev-api-5xx` went to ALARM at 21:20:43 ("2 out of the last 2 datapoints
  [8.0, 8.0]") and published to `bladebook-dev-pages` successfully. Dev is then deployed again without the alarms.
