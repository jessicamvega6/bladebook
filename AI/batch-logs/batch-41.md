# Batch 41: accepting the terms and the privacy policy

**Started:** 2026-12-25 · branch `feature/batch-41-accept-terms` · back to the [implementation plan](../implementation-plan.md)

## Log

- **Ruled by the owner before building, 2026-12-25:** the box and pages are built from the websites' own components and
  reviewed on screen; no new screens are drawn in `design/harbor/`.
- **Built, 2026-12-25:**
  - **The pages:** `#/terms` and `#/privacy` on both websites, open signed in or out, each linking to the other
    website's policy. `#/terms/<version>` shows one version. Log in links to both.
  - **The box:** on the coach's step 1 and the family's step 2; also on the coach's step 3 for someone who hasn't ticked
    it in that tab.
  - **The record:** `ACCEPTANCE`, one per side, in the same transaction as the profile. The server refuses a missing or
    out-of-date version and stamps the time.
  - **The versions:** one list the APIs and the websites both read, and one text per version
    (`docs/legal/published/README.md`).
  - **The database gate:** a family can't write a coach's acceptance (`NeverWriteCoachAcceptance`; gate tests 022-19a to d).
- **Decided while building:**
  - **Its own item, not profile fields,** so saving a profile can't change it.
  - **The coach's ticked versions wait in the browser tab** from step 1 to step 3, tied to the login email. If they're
    missing, someone else's or out of date, step 3 asks again.
  - **A small Markdown renderer** instead of a library: it makes React elements only, and a test fails if a published
    text uses anything it can't show.
- **Checked by:** the backend, web and infra tests; the pages and boxes viewed in a browser at desktop and phone widths.
  The end-to-end flows and the gate tests are updated but have not run; both need dev.
- **To do on dev:** deploy, reload the seed, run the gate tests, then sign up a new coach and a new family. Accounts made
  before this have no record; dev's come from the seed, and production has none.
