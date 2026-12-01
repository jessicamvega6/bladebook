# Batch 30d: Each API's OpenAPI document

**Started:** 2026-12-01 · branch `feature/batch-30d-openapi` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**Each API's OpenAPI document** (ADR-013, amended 2026-11-25), so 30c's ZAP runner can find every route.

- `springdoc-openapi-starter-webmvc-api` 3.1.1 (the line for Spring Boot 4.1) in `api-coach` and `api-client`, test
  scope only.
- A test-only configuration per API: keys sorted, a fixed server URL, `/api/*/local/**` left out, the sign-in described.
- A test per API starts its Spring context, fetches the document with a test sign-in and compares it with
  `docs/api/api-coach.openapi.yaml` or `docs/api/api-client.openapi.yaml`; a difference fails the build and names
  `-Dopenapi.update=true`, which rewrites the file.
- CI's package check fails on `springdoc` in a Lambda zip, beside the test-only sign-in check.

**Checked by:** both files committed; changing a route without updating the file fails `./mvnw verify`; no Lambda zip
holds springdoc.

## Log

- **Ruled by the owner before building, 2026-12-01** (each as recommended):
  1. **D1, the access token.** Both sign-in parts described as two required schemes: the bearer ID token and
     `X-BladeBook-Access`.
  2. **D2, public routes.** Listed, marked as needing no sign-in.
  3. **D3, error responses.** springdoc's generic error responses off; the shared error body and the 401 codes are
     described once in the document's description.
  ADR-013's 2026-11-25 amendment amended 2026-12-01 with all three.
- **Built, 2026-12-01:**
  - `backend/pom.xml`: `springdoc.version` 3.1.1. `api-coach` and `api-client`: `springdoc-openapi-starter-webmvc-api`
    in test scope.
  - `OpenApiDocumentTest` in each API's test sources holds the whole setup: springdoc switched on for that test only
    (`springdoc.api-docs.enabled=false` in each API's test-only `src/test/resources/config/application.properties`, so
    the other tests and the seed generator start as before), keys sorted, `/api/*/local/**` left out, generic error responses off, JSON as the
    response type, a fixed server (`https://app.bladebook.org`, `https://family.bladebook.org`), the two sign-in
    schemes, the public routes with `security: []` (`/api/coach/health`; `/api/client/health` and
    `/api/client/coach-codes/{code}`), and the description with the error body and codes. The test fetches
    `/v3/api-docs.yaml` with a stub sign-in and compares it with the committed file; on a difference it names the first
    differing line and the update command. `-Dopenapi.update=true` writes the file instead.
  - **Found while building:** springdoc names a second method with the same name `cancel_1`, and which one gets the
    suffix depends on the order the controllers are found, which can differ between machines. Each operation is named
    after its controller and method instead (`schedule_cancel`, `attendance_cancel`), so the file is the same everywhere.
  - `docs/api/api-coach.openapi.yaml` (44 operations) and `docs/api/api-client.openapi.yaml` (20 paths) committed.
  - CI: *No springdoc in the Lambda packages* fails on `springdoc` or `swagger` in any of the three zips.
- **Checked:** `./mvnw verify` passes, comparing both files in a fresh run. Renaming one route
  (`/api/client/me/contact`) for a single run failed the build at the changed line with the update command; the route
  was put back. The three Lambda zips hold no springdoc (the CI step's loop run locally). Not done: the CI step seen
  failing on a zip that does hold springdoc; no core code changed, so no mutation testing.
- **Changed after review, 2026-12-01 (owner):** the default-off first went in each `application-stub-tokens.properties`.
  That file is the token stub's and is read only with that profile, so it held the setting by accident (every Spring
  test happened to use the profile). Moved to `src/test/resources/config/application.properties` in each API: Spring
  Boot reads it beside the main `application.properties` (not instead of it) whatever the profiles, and it's on the
  test classpath only. Checked with a throwaway test, not committed: in an ordinary test `springdoc.api-docs.enabled`
  is `false`, `/v3/api-docs.yaml` is 404, and the main file's `bladebook.auth.sign-in-minutes` (60) still loads.
  `./mvnw verify` passes; neither Lambda zip holds the new file.
