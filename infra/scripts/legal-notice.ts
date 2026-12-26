// Emails accounts that the terms or a privacy policy is changing (docs/runbooks/legal-notice.md). The owner runs it,
// never a schedule.
//
//   npm run legal-notice -- <terms|privacy-coach|privacy-family> <version> [--list] [--env dev] [--profile <name>]
//
// It refuses a date less than 30 days away, says how many accounts it will email, and asks before sending. Each account
// is recorded once SES accepts its email, so a second run emails only the ones not yet told. `--list` sends nothing.
// It runs as the environment's legal-notice role, taken on with the owner's own sign-in.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  accountsFor, daysBetween, NOTICE_DAYS, pace, run, versionToAnnounce,
  type Account, type LegalDocument, type PoolUser, type PublishedVersion, type SendQuota,
} from './legal-notice-plan.ts';

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const position = args.indexOf(name);
  return position >= 0 && args[position + 1] ? args[position + 1] : fallback;
};
const [document, wanted] = args as [LegalDocument, string];
if (!['terms', 'privacy-coach', 'privacy-family'].includes(document) || !wanted || wanted.startsWith('--')) {
  console.error('usage: npm run legal-notice -- <terms|privacy-coach|privacy-family> <version> [--list] [--env dev]');
  process.exit(1);
}
const environment = option('--env', 'dev');
if (!['dev', 'prod'].includes(environment)) throw new Error('--env must be dev or prod');
const profile = option('--profile', `bladebook-${environment}`);
const listOnly = args.includes('--list');

let roleKeys: Record<string, string> | undefined;
/** The AWS CLI, as the owner until the role is taken on. In its own process group, so Ctrl-C never cuts a send short. */
const aws = (...command: string[]): Promise<any> => new Promise((done, fail) => {
  const child = spawn('aws', [...command, ...(roleKeys ? [] : ['--profile', profile]), '--output', 'json'], {
    detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: roleKeys ? { ...process.env, AWS_PROFILE: undefined, ...roleKeys } : process.env,
  });
  let out = '';
  let problem = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { problem += chunk; });
  child.on('error', fail);
  child.on('close', (code) => (code === 0 ? done(JSON.parse(out || 'null')) : fail(new Error(problem.trim() || `aws ended with ${code}`))));
});

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const published = JSON.parse(readFileSync(
  new URL('../../backend/core/src/main/resources/bladebook/legal-versions.json', import.meta.url), 'utf8')) as Record<LegalDocument, PublishedVersion[]>;
const version = versionToAnnounce(published[document], wanted, today);

const stackName = `bladebook-${environment}-app`;
const outputs = new Map<string, string>(((await aws('cloudformation', 'describe-stacks', '--stack-name', stackName)) as {
  Stacks: { Outputs?: { OutputKey: string; OutputValue: string }[] }[];
}).Stacks[0].Outputs?.map((output) => [output.OutputKey, output.OutputValue]));
const output = (name: string): string => {
  const value = outputs.get(name);
  if (!value) throw new Error(`${stackName} has no ${name} output: deploy it with the supportAdminPermissionSet and supportMailbox settings`);
  return value;
};
const [roleArn, table, pool, from, mailbox] = ['LegalNoticeRoleArn', 'TableName', 'UserPoolId', 'SupportEmailFrom', 'SupportMailbox'].map(output);
const site = { coach: output('CoachSiteUrl').replace(/\/$/, ''), family: output('FamilySiteUrl').replace(/\/$/, '') };

// The session is named after the owner, so the change log shows who sent it.
const me = ((await aws('sts', 'get-caller-identity')) as { Arn: string }).Arn;
const session = me.replace(/.*\//, '').replace(/[^\w+=,.@-]/g, '-').slice(0, 64);
const keys = ((await aws('sts', 'assume-role', '--role-arn', roleArn!, '--role-session-name', session)) as {
  Credentials: { AccessKeyId: string; SecretAccessKey: string; SessionToken: string };
}).Credentials;
roleKeys = {
  AWS_ACCESS_KEY_ID: keys.AccessKeyId, AWS_SECRET_ACCESS_KEY: keys.SecretAccessKey, AWS_SESSION_TOKEN: keys.SessionToken,
  AWS_REGION: process.env.AWS_REGION ?? 'us-east-1',
};

const inGroup = async (group: string): Promise<PoolUser[]> =>
  ((await aws('cognito-idp', 'list-users-in-group', '--user-pool-id', pool!, '--group-name', group)) as { Users: PoolUser[] }).Users;
const noticeKey = `LEGALNOTICE#${document}#${version.version}`;
const [coaches, families, toldItems, blocked, sesAccount] = await Promise.all([
  inGroup('Coach'),
  inGroup('Client'),
  aws('dynamodb', 'query', '--table-name', table!, '--consistent-read', '--key-condition-expression', 'PK = :notice',
    '--projection-expression', 'SK', '--expression-attribute-values', JSON.stringify({ ':notice': { S: noticeKey } })),
  aws('sesv2', 'list-suppressed-destinations'),
  aws('sesv2', 'get-account'),
]);
const accounts = accountsFor(document, coaches, families);
const told = new Set((toldItems as { Items: { SK: { S: string } }[] }).Items.map((item) => item.SK.S.replace('ACCOUNT#', '')));
// SES takes an email to one of these and never delivers it, so they count as not reached.
const undeliverable = new Set((blocked as { SuppressedDestinationSummaries?: { EmailAddress: string }[] }).SuppressedDestinationSummaries
  ?.map((entry) => entry.EmailAddress.toLowerCase()));
const waiting = accounts.filter((account) => !told.has(account.sub));
const unreachable = waiting.filter((account) => undeliverable.has(account.email.toLowerCase()));
const toEmail = waiting.filter((account) => !undeliverable.has(account.email.toLowerCase()));
const plan = pace((sesAccount as { SendQuota: SendQuota }).SendQuota, toEmail.length);
if (daysBetween(today, version.effectiveDate) - plan.moreDays < NOTICE_DAYS) {
  throw new Error(`SES's daily limit spreads this over ${plan.moreDays + 1} days, so the last accounts would get less than ${NOTICE_DAYS} days' notice. `
    + 'Publish it with a later date, or ask AWS for a higher limit.');
}

const isTerms = document === 'terms';
const name = isTerms ? 'Terms and Conditions' : 'Privacy Policy';
const date = new Date(`${version.effectiveDate}T12:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
const link = (coach: boolean) => `${coach ? site.coach : site.family}/#/${isTerms ? 'terms' : 'privacy'}/${version.version}`;

console.log(`${name}${isTerms ? '' : document === 'privacy-coach' ? ' for coaches' : ' for families'}, version ${version.version}, from ${date} (${environment})`);
version.notice.changes.forEach((change) => console.log(`  - ${change}`));
console.log(`${accounts.length} accounts: ${accounts.length - waiting.length} already told, ${toEmail.length} to email, ${unreachable.length} can't be reached.`);
const listUnreachable = () => {
  if (unreachable.length) console.log(`\nNot emailed: SES has stopped delivering to these addresses (a bounce or a complaint):\n${unreachable.map((account) => `  ${account.email}`).join('\n')}`);
};

if (listOnly || plan.today === 0) {
  if (toEmail.length && plan.today === 0) console.log('SES\'s daily limit leaves none for today. Run this again tomorrow.');
  listUnreachable();
} else {
  if (plan.moreDays) console.log(`SES's daily limit allows ${plan.today} today. Run this again on each of the next ${plan.moreDays} days for the rest.`);
  console.log(`\nFirst open the new version and check it's there:\n${[...new Set(toEmail.map((account) => link(account.coach)))].map((url) => `  ${url}`).join('\n')}`);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`\nThis emails ${plan.today} accounts and can't be undone. Type ${plan.today} to send: `);
  prompt.close();
  if (answer.trim() !== String(plan.today)) {
    console.log('Nothing sent.');
  } else {
    let stopAsked = false;
    process.on('SIGINT', () => { stopAsked = true; console.log('\nStopping after this email…'); });
    const result = await run(toEmail.slice(0, plan.today), {
      send: async (account: Account) => ((await aws('sesv2', 'send-email', '--from-email-address', `BladeBook <${from}>`,
        '--destination', JSON.stringify({ ToAddresses: [account.email] }), '--reply-to-addresses', mailbox!,
        '--content', JSON.stringify({ Template: { TemplateName: 'legal-change', TemplateData: JSON.stringify({
          coach: account.coach, terms: isTerms, documentName: name, effectiveDate: date,
          changes: version.notice.changes.map((line) => ({ line })), newVersionUrl: link(account.coach),
        }) } }))) as { MessageId: string }).MessageId,
      record: (account, messageId) => aws('dynamodb', 'put-item', '--table-name', table!, '--item', JSON.stringify({
        PK: { S: noticeKey }, SK: { S: `ACCOUNT#${account.sub}` }, sentAt: { S: new Date().toISOString() },
        sesMessageId: { S: messageId }, effectiveDate: { S: version.effectiveDate },
      })),
      wait: async () => { await sleep(plan.waitMs); },
      stopAsked: () => stopAsked,
    });
    console.log(`\nEmailed ${result.sent}. ${toEmail.length - result.sent} still to email.`);
    if (result.stopped) console.log(`Stopped early: ${result.stopped}.`);
    if (result.failed.length) console.log(`\nSES refused these; run this again to retry them:\n${result.failed.map((failure) => `  ${failure.email}: ${failure.reason}`).join('\n')}`);
    listUnreachable();
    if (result.stopped || result.failed.length) process.exitCode = 1;
  }
}
