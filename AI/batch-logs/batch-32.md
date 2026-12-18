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
- **Built, 32b part 1, 2026-12-16** (branch `feature/batch-32b`):
  - **`requestId` on every item written.** `RequestIds` (`core.accesslog`) holds the work's correlation ID;
    `RequestIdStamp`, an SDK interceptor on every client `TenantClients` builds, writes it as `requestId` on each put,
    update, transaction and batch write. Deletes and condition checks write no item and are left alone, as is any
    write made outside a request. Tests: `RequestIdsTest`, `RequestIdStampTest`, `RequestIdOnItemsTest` (DynamoDB
    Local), and every AWS-mode client carrying the stamp (`TenantClientsAwsTest`).
  - **`core.data` reorganised (owner, 2026-12-16, Option 1):** the access log (`AccessLog`, `CloudWatchAccessLog`)
    moves to `core.accesslog`, the local stand-ins (`LocalStream`, `LocalFamilyPolicy`, `LocalTicketWriterPolicy`) to
    `core.data.local`. `core.data` keeps the repositories and what they need, so only `core.data` can make a
    `LinkedCoach` or `LinkedSkater` (ADR-022 d2, ADR-024 d1) and that stays a compile error. `LocalTable` stays in
    `core.data`: the repositories use its index names. `ADR-MASTER.md` now says `core.accesslog.AccessLog`.
  - **IAM:** `requestId` is allowed on the two writes whose policies list their attributes:
    `support-ticket-writer` (`support-ticket-attributes.json`) and `consumer-invite` (`INVITE_ATTRIBUTES`).
    `LocalTicketWriterPolicy` checks a ticket with its `requestId` added, as AWS sees it.
  - **Still to come in 32b:** starting the ID in each API request, consumer and scheduled job; JSON logs and the
    denylist test; `requestId` in every error body and *(ref …)*; the repeated-save check; the dev checks.
- **Built, 32b part 3, 2026-12-16** (branch `feature/batch-32b-json-logs`): **one JSON log format** (ruling 5).
  - `core.logging`: `LogLine` writes a line as JSON (time, level, function, `requestId`, event type, internal IDs,
    message); `LogContext` holds a consumer run's event type and internal IDs (anything but an internal ID is refused);
    `JsonLogFormatter` formats core's `java.util.logging` lines; `JsonLogs` installs it in the consumer and job
    functions, writing to standard output.
  - **Errors give their type and where they were thrown, never their message** (a message can hold personal data:
    SES's refusal names the address it refused).
  - **The APIs**: `JsonLogFormat` (one in each API) hands logback's events to the same `LogLine`, set by
    `logging.structured.format.console`; core's lines reach it through Spring Boot's bridge. JSON in every profile,
    local included.
  - **The consumers' and jobs' summary lines** move into core, inside the run, so they carry its correlation ID and
    context; the jobs' EMF metric lines are left exactly as they were.
  - **The denylist**: `LogDenylist` (contact details, names, codes, registration numbers, payment instructions and
    handles); `LogDenylistTest` reads every log call in the backend's main code and fails if one names a field, as a
    word, a getter or a string. `email` and `phone` are also everyday words, so for them only a read of the value
    counts. Open-Pending section 9's to-do is done.
  - **Alarms**: `email-refused` and `session-check-unavailable` now match the JSON `message` field
    (`{ $.message = "<line>*" }`).
- **Built, 32b part 4, 2026-12-16** (branch `feature/batch-32b-error-bodies`): `requestId` in every error body.
  - **The APIs:** a new `RequestIdFilter` starts the request's correlation ID first of all, so even `OriginCheck`'s 403
    has it; `AccessLogging` reads it from there. Every error body is written by `ErrorBody` (`error`, `message`,
    `field` when one is to blame, `requestId`): the exception handler, the token filters' 401 and 403, the
    live-session 401 and 503, and `OriginCheck`'s 403, whose body now has `error: FORBIDDEN` too.
  - **API Gateway's own errors** (`DEFAULT_4XX`, `DEFAULT_5XX`: a throttle, the authorizer's 401, a function that
    failed or timed out) carry `$context.requestId`, with no error code (`infra/lib/api.ts`).
  - **The websites:** `ApiError` keeps `requestId`. The coach website and the rinkside page call `showReferences(true)`
    as they start, so a server error's (5xx) or an unexpected error's (no code) message ends with *(ref 7f3a2c1d)*.
    A validation message gets none, and the family website shows none (ADR-010 d8).
  - Tests: `ErrorBodyTest` and `RequestIdFilterTest` in both APIs; the origin check, live-session and support API
    tests check the body's `requestId`; five reference tests in `client.test.ts`; *API Gateway's own errors carry the
    request's ID too* in `infra/test/stacks.test.ts`. 1,333 backend, 161 infra and 413 website tests pass.
  - Still to do in 32b: the repeated-save check and the dev checks.
- **Built, 32b part 5, 2026-12-16** (branch `feature/batch-32b-error-bodies`): the repeated-save check (ruling 3).
  - `RepeatedSaveTest` (`backend/core/src/test/java/com/bladebook/core/service/`) plays the stream as DynamoDB writes
    it: a record only for an item that changed, with its old and new images, handed through `EventConsumers` to each
    consumer whose rule in `infra/lib/consumers.ts` matches. Each test makes a save as a request, then the identical save
    again as a new request, and checks which consumers the repeat reached, that it sent no email, and that no item changed
    but for its `requestId`.
  - Results: a family's unchanged details (`FamilyChanged`), the same week saved again (`ScheduleChanged`) and a shared
    booking sent again with the same key (`LessonBooked`, `SharedLessonChanged`) all run again to no effect; a check-in
    recorded again writes nothing, so makes no record. No consumer needed a change.
  - With `requestId` compared too, three of the four tests fail: the comparison sees a changed item.
  - Several writes to one item between two looks are one record in the test; on AWS each is its own record, and each
    consumer is already safe to run twice (ADR-010 decision 2).
  - Still to do in 32b: the dev checks, then the PRs once #140 merges.
- **Checked on dev, 32b, the Logs Insights query, 2026-12-17** (dev running main with 32b): the coach removed a
  weekly time a test family was booked into and saved (`PUT /api/coach/schedule`, request
  `f043b70d-7c73-4f69-a990-431d4444f255`).
  - **The consumers: passed.** One query on that `requestId` over the three log groups found
    `consumer-schedule-change` (*ScheduleChanged: 13 lessons cancelled or re-priced*, 16:35:03 Central) and
    `consumer-change-notifier` a second later (*LessonsChanged: 1 emails sent*). The change batch carried the save's
    ID to the notifier. The lines held counts and internal IDs only.
  - A pair a minute earlier (`2a44e9a6…`) had the notifier run before `consumer-schedule-change`, which then found 0
    to change. That's what a cancellation made in the API itself, then a date override, would look like: the second run
    finding nothing is the designed run-twice safety. Not traced further.
  - The ID in the browser's Network tab must come from the `PUT`, not the `GET` that reloads the page after it: each
    call has its own ID, and a read writes nothing, so no consumer ever carries it.
  - **The API: not passed, open.** On a successful request `api-coach` writes one line to its own log group, and it
    carries no `requestId`: it is aws-serverless-java-container's request log line (Apache combined format,
    `ApacheCombinedServletLogFormatter`), written outside `RequestIdFilter`. The row's "finds the API's line" can't pass
    as written. Owner to choose: give that line the ID, or reword the check to cover the consumers only.
  - **Personal data in that line: open.** Its message is the client's address (`getRemoteAddr()`, most likely
    CloudFront's rather than the person's), the signed-in user's Cognito `sub` (twice), the time, the method and path
    (no query string), the status and size, the **`Referer`** (the full page address, query string included, since
    the API is on the website's own origin) and the **`User-Agent`**. Lambda keeps it a month. `LogDenylistTest` reads
    BladeBook's own log calls only, so it doesn't see this line. Owner to choose whether to keep, trim or turn it off.
  - The trace query is now a panel and a saved query on the morning dashboard (PR #151).
  - Still to do in 32b: the two open items above, the forced-500 *(ref …)* check, and the repeated save on dev.
- **Built, 32b, the API's request line (owner, 2026-12-17; option 1 of four)** (branch `feature/api-request-line`):
  - The dev check found `api-coach`'s only line on a successful request was aws-serverless-java-container's Apache-format
    request line: no `requestId`, and it held the caller's address, the user's Cognito `sub`, the page's full address
    (`Referer`, query string included) and the browser (`User-Agent`). `LogDenylistTest` reads only BladeBook's own log
    calls, so it couldn't see it. The owner chose to replace it rather than trim it, turn it off or keep it.
  - **Off:** each `StreamLambdaHandler` calls `setLogFormatter(null)`.
  - **In its place:** each API's `RequestIdFilter` writes one line per request as it ends, while the ID is still set:
    `GET /api/client/coach-codes/{code} 404 in 12 ms` (`core.logging.RequestLine`). The route is the matched
    pattern, so no ID or code from the path is logged; a request no route matched gives its path, never its query
    string. The JSON line carries the `requestId`, so the row's check now finds the API's line as written.
  - Tests: `RequestLineTest`; in each API, `RequestIdFilterTest` checks the line carries the ID and the route and none
    of the address, path code, `Referer` or `User-Agent`, and that an unmatched path loses its query string.
    1,343 backend tests pass. ADR-010 d8 amended.
  - Still to check on dev: the trace query finding the API's line beside the consumers'.
