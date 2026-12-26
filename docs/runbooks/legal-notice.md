# Telling accounts the terms or a privacy policy is changing

The `legal-notice` command emails every account a change covers, at least 30 days before it takes effect, and records who
was told. New terms go to every account; a new privacy policy goes to its own website's accounts, and only when it changes
how information is used or shared. The owner runs it, never a schedule.

## Before

1. Choose the effective date. Leave a margin over 30 days: anyone not reached can be tried again only while the date is
   still 30 days away.
2. Publish the version (`docs/legal/published/README.md`). In
   `backend/core/src/main/resources/bladebook/legal-versions.json`, give it a `notice` with what's changing, one plain
   sentence each. They go in the email and on the page:

   ```json
   { "version": "1.1", "effectiveDate": "2027-03-01", "notice": { "changes": ["How we tell you about a price change."] } }
   ```

   Leave `notice` out of a privacy policy change that doesn't affect how information is used or shared.
3. Merge and deploy. From then the page shows the new version, with its date, beside the one in force. Sign-ups accept the
   one in force that day. Send the notice the same day.

## Send it

From `infra/`, on the commit you deployed:

```bash
aws sso login --sso-session bladebook
npm run legal-notice -- terms 1.1 --list     # counts only; sends nothing
npm run legal-notice -- terms 1.1            # counts, then asks before sending
```

The document is `terms`, `privacy-coach` or `privacy-family`. Add `--env prod` for production.

- **It won't run** if the version isn't in `legal-versions.json`, has no `notice`, or takes effect in less than 30 days.
- **To send, type the number of emails it shows.** Anything else sends nothing.
- **It skips** disabled accounts and sign-ups that were never confirmed.
- **Ctrl-C stops it** after the email in hand. Run it again to carry on: it emails only accounts not yet told.
- **It stops itself** after SES refuses three emails in a row. Fix the reason it prints, then run it again.
- **It lists anyone it couldn't reach.** An address SES refused is tried again on the next run. One SES has stopped
  delivering to (after a bounce or a complaint) isn't emailed; contact them another way.
- **It uses at most 80% of SES's daily limit** and half its rate, because lesson emails share both. If the rest need more
  days it says so; run it again each day.
- **"Emailed but couldn't be recorded"** stops the run. The next run emails that one account again.
- **Run it once more just before the date is 30 days away,** so people who signed up since the first run are told too.

Replies go to the support mailbox. Someone who doesn't agree asks there to close their account.

## The record

In the main table, `LEGALNOTICE#<document>#<version>` / `ACCOUNT#<sub>`: `sentAt`, `sesMessageId`, `effectiveDate`. It
means SES accepted the email, not that it arrived. The command runs as `bladebook-<env>-legal-notice`
(`infra/lib/legal-notice.ts`), which can reach those records and no other item, and each send is in the support change log.

## Trying it on dev

On a branch, publish a made-up `1.1-test` of the terms, dated 40 days ahead, with a `notice`. Deploy it, run the command,
and check the email in the test mailbox and the page. Then take the version out and deploy again.
