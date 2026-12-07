# Batch 25: The rest of the rinkside page offline

**Started:** 2026-12-07 · branch `feature/batch-25` · back to the [implementation plan](../implementation-plan.md)

This file is a finished record, kept as it was written at the time. What's still open lives in the root
`README.md` (gaps and shortcuts) and `AI/implementation-plan.md` (what's left to build).

## The plan, as written before it was built

**The rest of the rinkside page offline** (G-32): a notice when Safari has cleared the page's offline copy (ADR-014
amendment of 2026-10-13), and a check on a real iPhone at a rink. *Designed 2026-11-23* (`design/harbor/README.md`):
Today says the page is saved for no signal again, worded to be true on a first visit too, so the page never has to
tell the two apart. The iPhone check can be done now: the site runs in dev.

## Log

- **Built, 2026-12-07:**
  - `web/src/rinkside/offlineCopy.ts`: registers the service worker. If no worker had the page as it loaded (a first
    visit, or Safari cleared it), then once the worker is ready, and so the copy is saved, it sets a flag in
    `sessionStorage`. The flag outlasts the log-in a cleared page asks for, and goes with the tab. `main.tsx` uses it in
    place of the bare `register`.
  - Today (`App.tsx`) shows the design's banner while the flag is set: **Saved for use without signal** · *It's saved
    on this phone now, so it works at the rink with no signal. Safari clears it after a week without a visit, which
    also logs you out, so open it with signal before you leave for the rink.* **Got it** clears it. Styles from the
    design's `rinkside/app.css` (`pbanner--info`, `rk-fresh`).
  - `docs/runbooks/rinkside-iphone-check.md`: the iPhone check, at home and at the rink.
- **Checked:** the website's 388 tests (3 new in `offlineCopy.test.ts`, 2 in `App.test.tsx`) and typecheck. In
  headless Chrome against the built site on localhost:

  | Visit | Flag set | Page controlled by the worker |
  |---|---|---|
  | 1. First visit | yes | yes |
  | 2. Next visit, copy already there | no | yes |
  | 3. After the site's data is cleared (worker, copy, storage) | yes | yes |
  | 4. The visit after that | no | yes |

  The banner itself sits behind a real log-in, so it was checked in tests, not in that browser.
- **Still to do:** the iPhone check (`docs/runbooks/rinkside-iphone-check.md`), by the owner. G-32 stays open until
  it's done.
