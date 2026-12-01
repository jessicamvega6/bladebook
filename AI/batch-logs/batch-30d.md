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
