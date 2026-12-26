# Published terms and privacy policies

What the Terms and Privacy pages show, one file per published version: `<document>/<version>.md`. The documents are
`terms`, `privacy-coach` and `privacy-family`.

**Never edit or delete a published version.** People agreed to that exact text.

To publish a new version:

1. Finish the working copy in `docs/legal/` and copy it here without its "Before publishing" part, with its
   **Effective date** and **Version** filled in.
2. Add the version and its date to `backend/core/src/main/resources/bladebook/legal-versions.json`.
   A change accounts must be told about also needs a `notice` (`docs/runbooks/legal-notice.md`).
3. Run the backend and web tests: they fail if the list and the texts differ, or if a text uses Markdown the page can't show.
4. Deploy. The version takes effect at midnight Central on its date.

`0.1-draft` is the unreviewed draft, for dev only. Before launch, replace it with the attorney-reviewed first version.
