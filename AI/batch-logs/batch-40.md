# Batch 40: the end-to-end flows and the test email receiver

**Started:** 2026-12-24 · branch `feature/batch-40-end-to-end-flows` · back to the [implementation plan](../implementation-plan.md)

## Log

- **Ruled by the owner before building, 2026-12-24** (`docs/specs/mvp/end-to-end-flows.md`, open questions 2, 4, 5 and 7):
  1. **Dev runs as one chain.** Flows 1–6 build on each other; the seed's coaches are left alone.
  2. **The flows delete nothing.** A separate script, run by the owner, removes the accounts they signed up.
  3. **Both coaches choose no late-payment fee and switch the booking pause off** at sign-up.
  4. **The flows run on GitHub Actions, and only when the owner starts them.**
- **Built, 2026-12-24: parts 1 and 2.** Part 3 (production's receiver, the production seed script and the post-deploy
  check) waits for the production account and Batch 29.
  - **Dev's receiver** (`infra/lib/test-mail.ts`): the Mail Exchange (MX) record for `e2e.dev.bladebook.org`; one SES
    receipt rule that stores that domain's mail, sent over TLS and scanned, in a bucket that deletes it after 2 days;
    a deploy-time call that makes the rule set the account's active one, and switches it off before the stack is deleted.
  - **The flows' AWS access:** the role `bladebook-dev-e2e-mail-reader`, taken on from the GitHub environment `dev-e2e`
    only. It can list that bucket, read its tags and read its mail.
  - **The flows** (`e2e/`, Playwright): the spec's examples 1.1 to 6.3 as 23 steps, in a real browser, each person in
    their own browser profile. Emails are read from the bucket: the four sign-up codes, the business-email link, the two
    booking confirmations and the two cancellations.
  - **The workflow** (`.github/workflows/e2e.yml`): started by hand only, from `main`. It checks the flows' own types
    and tests first. Nothing of the flows runs on a pull request (owner, 2026-12-24).
  - **The cleanup** (`npm run e2e-clean` in `infra/`): deletes every user pool account on the test domain and no other.
- **Decided while building:**
  - **The receiver is in the app stack, not the account stack,** so it is deleted with dev's build. Its bucket has a fixed
    name, so the flows find it without reading a stack.
  - **How the flows know it's dev on seed data:** the stack tags the bucket `bladebook:table-source=seed`, and the flows
    refuse any other value. The ZAP scan's check reads the table's import record, which would need wider access than
    the one bucket. A masked build must set a different value when it is built (`docs/Open-Pending.md` §11).
  - **The bucket is encrypted with S3's own keys,** not the `aws/s3` KMS key the data buckets use: SES writes as a
    service, and that key's policy can't be changed to let it.
  - **Its own GitHub environment, `dev-e2e`, with no secrets.** A run in the `dev` environment could take on the deploy
    role and read the deploy's settings.
  - **No stored password.** Each run makes up one password for its four accounts and keeps it in memory.
  - **No trace or video is kept.** A trace records what was typed and every token, and the repository's run files are
    public. A failed run keeps screenshots for 3 days.
  - **The lesson is three days out** where the coach is, so it is always outside the 24-hour notice period.
  - **Flow 6 moves the block to the next day** instead of removing its only day: the editor refuses a block with no
    days. The spec's 6.1 now says so.
  - **"Start" on the all-set page is still switched off,** so 1.6 goes to Schedule from the dashboard (the spec's open
    question 6).
- **The flows and the firewall, 2026-12-24** (branch `feature/batch-40-flows-with-firewall`): the firewall allows each
  address 10 Cognito sign-up and sign-in calls every 5 minutes, and a run's four sign-ups make about twelve from one
  address. The run now counts those calls and waits before a sign-up that would pass 8 in five and a half minutes
  (`e2e/lib/pace.ts`). It paces itself with the firewall on or off, and the firewall gains no rule to let the flows
  past. An infra test ties the flows' budget and counted calls to the firewall's. The other rate rules leave a run
  plenty of room: about 4 of the 20 public lookups, and well under the 1,000 requests.
- **Checked by:** infra's 181 tests (the receiver, the reader role's trust and policy, cdk-nag, and that the flows'
  target matches the stack) and the flows' own 34 tests (reading an email, the dev-only check, the run's dates and
  addresses, the pacing). Two signed-out pages on dev were opened in the flows' browser to check labels and messages: the coach's
  sign-up form, and the family's coach-code box with a code nobody holds. **The flows themselves have not run:** the
  receiver isn't on dev yet, so no step past the first form has been tried.
- **To do on dev, in order:**
  1. Check the account has no other active receipt rule set (`aws ses describe-active-receipt-rule-set`); a deploy
     would switch it off.
  2. Deploy. Check the MX record, and that SES stores a message sent to an address on the test domain.
  3. Start the workflow. The first run settles what couldn't be checked here: whether the sandbox delivers to the test
     subdomain without its own verification (the confirmation link, the booking confirmations and the cancellations
     depend on it), and every label and message past the first form.
  4. Run `npm run e2e-clean -- --list`, then `npm run e2e-clean`.
  5. Before launch: deploy with `-c waf=block`, start the workflow, and deploy again without it (`e2e/README.md`, "The
     firewall"). That run shows what can't be checked here: whether a managed rule group or the IP reputation list
     blocks anything a GitHub runner sends.
