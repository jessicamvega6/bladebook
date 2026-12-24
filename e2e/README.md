# End-to-end flows (`e2e/`)

Six flows that drive BladeBook's real websites in a browser (Playwright), signed in through real Cognito, against
**dev**. The spec is [`docs/specs/mvp/end-to-end-flows.md`](../docs/specs/mvp/end-to-end-flows.md); each test is
numbered as the spec's examples are.

| Flow | What it does |
|---|---|
| 1 | A coach signs up with her login email as her business email, then builds a weekly schedule |
| 2 | A coach signs up with a separate business email and confirms it from the emailed link |
| 3 | A guardian signs up with the first coach's code and adds a child |
| 4 | An adult skater signs up with the same code |
| 5 | The coach approves both; each books a lesson and gets the confirmation email |
| 6 | The coach moves the lesson block to another day; both lessons are cancelled and each family is emailed once |

The flows are **one chain** (owner, 2026-12-24): each builds on the last, so a step that fails stops the run. Every
run signs up four new accounts, with the run's id in their addresses, and leaves dev's seeded coaches alone.

## Running them

**On GitHub Actions, by hand only** (owner, 2026-12-24): Actions → *End-to-end flows* → *Run workflow*
(`.github/workflows/e2e.yml`), from `main`: its GitHub environment, `dev-e2e`, refuses any other branch. Nothing
starts a run on a push, a merge or a deploy. A failed run keeps its screenshots
for 3 days.

From your own machine, with your `bladebook-dev` sign-in:

```sh
cd e2e
npm ci
npx playwright install chromium     # once
AWS_PROFILE=bladebook-dev npm run flows
```

A run takes about fifteen minutes, several of them spent waiting (see "The firewall" below). Dev's sign-up codes come from Cognito's own sender, which allows about 50 emails a
day; a run uses four, so about twelve runs fit in a day.

## What a run needs, and what it refuses

- **Dev, built from seed data.** Before any flow, the run reads the tags on dev's test mail bucket and stops unless
  they say `environment=dev` and `bladebook:table-source=seed` (`lib/target.ts`). The flows never run against
  production, or against a dev table loaded with masked production data.
- **The test email receiver** (`infra/lib/test-mail.ts`). Every address is on `e2e.dev.bladebook.org`. SES receives
  that domain's mail and stores each message in the bucket `bladebook-dev-test-mail-<account>`, which deletes it after
  2 days. The flows read their codes and links from there (`lib/mailbox.ts`, `lib/mime.ts`). No mailbox password
  exists anywhere.
- **AWS access to that bucket, and nothing else.** On GitHub Actions the run takes on `bladebook-dev-e2e-mail-reader`
  through OpenID Connect, from the GitHub environment `dev-e2e`. That role can list the bucket, read its tags and read
  its mail. The environment holds no secrets.
- **No stored password.** Each run makes up one password for its four accounts and keeps it in memory.

## The firewall

Dev's Web Application Firewall (WAF) is off by default and switched on to rehearse. One of its rules allows each
address 10 Cognito sign-up and sign-in calls every 5 minutes (`infra/lib/firewall.ts`, `rate-cognito-auth`). Every
browser in a run shares one address, and four sign-ups make about twelve of those calls, so an unpaced run would be
blocked part-way.

The run paces itself instead (`lib/pace.ts`): it counts the calls its browsers send and, before each sign-up, waits
until fewer than 8 fall in the last five and a half minutes. It does this whether the firewall is on or off, so a run
is the same either way, and the firewall has no rule that lets the flows past. An infra test fails if the firewall's
limit or its list of counted calls changes without the flows' following.

To run the flows with the firewall blocking, before launch:

```sh
cd infra
npx cdk deploy bladebook-dev-app --profile bladebook-dev -c waf=block   # with your usual deploy-time settings
```

Start the workflow, then deploy again without `-c waf=block`. If a step fails, the firewall's log group,
`aws-waf-logs-bladebook-dev`, holds every request it blocked, with the rule that blocked it.

## Cleaning up

The flows delete nothing (owner, 2026-12-24), so their AWS access never needs to. To remove the accounts they signed
up, with your own sign-in:

```sh
cd infra
npm run e2e-clean -- --list     # how many there are; deletes nothing
npm run e2e-clean               # deletes every user pool account on e2e.dev.bladebook.org, and no other
```

What those accounts wrote to dev's table stays until dev is next rebuilt from seed data.

## Its own checks

```sh
npm run typecheck
npm test            # how it reads an email, the dev-only check, the run's dates and addresses
```

The workflow runs these first, before it opens a browser. Nothing of the flows runs on a pull request (owner,
2026-12-24); run them yourself when you change `e2e/`. They don't open a browser or reach AWS.

## Not built yet

- **Production's receiver and the post-deploy check** (the spec's section 7): they wait for the production account
  and its sending domain (Batch 29).
