import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  accountsFor, pace, run, versionToAnnounce, type Account, type PoolUser, type PublishedVersion,
} from '../scripts/legal-notice-plan.ts';
import { build, synthWithSecurityChecks, testDev } from './helpers.ts';

// The notice of a change to the terms or a privacy policy: the command's decisions, and the role it runs as.

const user = (name: string, more: Partial<PoolUser> = {}): PoolUser => ({
  Username: name, Enabled: true, UserStatus: 'CONFIRMED',
  Attributes: [{ Name: 'sub', Value: name }, { Name: 'email', Value: `${name}@example.com` }], ...more,
});
const account = (name: string): Account => ({ sub: name, email: `${name}@example.com`, coach: false });

describe('which version is announced', () => {
  const versions: PublishedVersion[] = [
    { version: '1.0', effectiveDate: '2027-01-01' },
    { version: '1.1', effectiveDate: '2027-03-03', notice: { changes: ['Prices.'] } },
  ];

  test('30 days away is enough; 29 is refused', () => {
    assert.equal(versionToAnnounce(versions, '1.1', '2027-02-01').version, '1.1');
    assert.throws(() => versionToAnnounce(versions, '1.1', '2027-02-02'), /29 days from today/);
  });

  test('a version nobody published, or one accounts aren\'t emailed about, is refused', () => {
    assert.throws(() => versionToAnnounce(versions, '2.0', '2027-01-01'), /no version 2\.0/);
    assert.throws(() => versionToAnnounce(versions, '1.0', '2026-01-01'), /no "notice"/);
  });

  test('every published change to the terms has a notice to send', () => {
    const published = JSON.parse(readFileSync(
      new URL('../../backend/core/src/main/resources/bladebook/legal-versions.json', import.meta.url), 'utf8'));
    for (const later of (published.terms as PublishedVersion[]).slice(1)) assert.ok(later.notice?.changes.length, later.version);
  });
});

describe('who is emailed', () => {
  const both = user('both');
  const coaches = [user('dana'), both];
  const families = [user('grace'), both];

  test('new terms: every login once, a coach who is also a parent too', () => {
    assert.deepEqual(accountsFor('terms', coaches, families).map((one) => [one.sub, one.coach]),
      [['dana', true], ['both', true], ['grace', false]]);
  });

  test('a new privacy policy: its own website\'s logins, in that website\'s wording', () => {
    assert.deepEqual(accountsFor('privacy-family', coaches, families).map((one) => [one.sub, one.coach]), [['grace', false], ['both', false]]);
    assert.deepEqual(accountsFor('privacy-coach', coaches, families).map((one) => [one.sub, one.coach]), [['dana', true], ['both', true]]);
  });

  test('not a login that was switched off or never confirmed its email', () => {
    assert.deepEqual(accountsFor('terms', [user('off', { Enabled: false }), user('new', { UserStatus: 'UNCONFIRMED' })], []), []);
  });
});

describe('how fast it goes', () => {
  test('half SES\'s rate, and most of the day\'s allowance, less what was already sent', () => {
    assert.deepEqual(pace({ Max24HourSend: 200, MaxSendRate: 1, SentLast24Hours: 10 }, 400), { today: 150, waitMs: 2000, moreDays: 2 });
    assert.deepEqual(pace({ Max24HourSend: 50000, MaxSendRate: 14, SentLast24Hours: 0 }, 400), { today: 400, waitMs: 143, moreDays: 0 });
  });

  test('none today when the allowance is used up; no limit when SES sets none', () => {
    assert.equal(pace({ Max24HourSend: 200, MaxSendRate: 1, SentLast24Hours: 190 }, 5).today, 0);
    assert.equal(pace({ Max24HourSend: -1, MaxSendRate: 14, SentLast24Hours: 0 }, 5).today, 5);
  });
});

describe('a run', () => {
  const accounts = ['a', 'b', 'c', 'd'].map(account);
  const harness = () => {
    const emailed: string[] = [];
    const told = new Set<string>();
    return {
      emailed, told,
      steps: {
        send: async (one: Account) => { emailed.push(one.sub); return `id-${one.sub}`; },
        record: async (one: Account) => { told.add(one.sub); },
        wait: async () => {},
        stopAsked: () => false,
      },
    };
  };

  test('stopped partway and run again, it emails each account once', async () => {
    const { emailed, told, steps } = harness();
    const first = await run(accounts, { ...steps, stopAsked: () => emailed.length === 2 });
    assert.equal(first.sent, 2);
    assert.equal(first.stopped, 'you stopped it');
    const second = await run(accounts.filter((one) => !told.has(one.sub)), steps);
    assert.equal(second.stopped, undefined);
    assert.deepEqual(emailed, ['a', 'b', 'c', 'd']);
  });

  test('an account SES refuses is listed, not recorded, and the rest still go', async () => {
    const { emailed, told, steps } = harness();
    const result = await run(accounts, { ...steps, send: async (one) => {
      if (one.sub === 'b') throw new Error('MessageRejected');
      return steps.send(one);
    } });
    assert.deepEqual(result, { sent: 3, failed: [{ email: 'b@example.com', reason: 'MessageRejected' }] });
    assert.deepEqual(emailed, ['a', 'c', 'd']);
    assert.ok(!told.has('b'));
  });

  test('it stops when nothing is getting through, and when a sent email can\'t be recorded', async () => {
    const { emailed, steps } = harness();
    const refused = await run(accounts, { ...steps, send: async () => { throw new Error('Throttling'); } });
    assert.equal(refused.failed.length, 3);
    assert.match(refused.stopped!, /three emails in a row/);

    const unrecorded = await run(accounts, { ...steps, record: async () => { throw new Error('denied'); } });
    assert.deepEqual(emailed, ['a']);
    assert.match(unrecorded.stopped!, /a@example\.com was emailed but couldn't be recorded/);
  });
});

describe('the legal-notice role', () => {
  const built = build(testDev, { supportAdminPermissionSet: 'AdministratorAccess' });
  type Statement = { Sid: string; Action: string | string[]; Resource: unknown; Condition?: Record<string, Record<string, unknown>> };
  const statements = Object.values(built.app.findResources('AWS::IAM::Policy'))
    .filter((policy) => (policy.Properties.Roles as { Ref: string }[]).some((role) => /^LegalNoticeRole/.test(role.Ref)))
    .flatMap((policy) => policy.Properties.PolicyDocument.Statement as Statement[]);
  const named = (sid: string) => statements.find((statement) => statement.Sid === sid)!;

  test('passes the security checks', () => {
    const problem = synthWithSecurityChecks([testDev], { supportAdminPermissionSet: 'AdministratorAccess' });
    assert.equal(problem, undefined, problem?.message);
  });

  test('only the owner\'s sign-in takes it on, after the change log exists; none without the setting', () => {
    const role = Object.values(built.app.findResources('AWS::IAM::Role')).find((one) => one.Properties.RoleName === 'bladebook-dev-legal-notice')!;
    assert.match(JSON.stringify(role.Properties.AssumeRolePolicyDocument.Statement), /AWSReservedSSO_AdministratorAccess_\*/);
    assert.ok((role.DependsOn as string[]).some((one) => one.startsWith('SupportAdminTrail')));
    built.app.hasOutput('LegalNoticeRoleArn', {});
    assert.deepEqual(build(testDev).app.findOutputs('LegalNoticeRoleArn'), {});
  });

  test('in the table it reaches the notices\' own records and nothing about a coach or a family', () => {
    assert.deepEqual(statements.map((statement) => statement.Sid).sort(), ['Logins', 'SendItsTemplatesOnly', 'SendLimitsAndBlockedAddresses', 'WhoWasTold']);
    assert.deepEqual(named('WhoWasTold').Action, ['dynamodb:Query', 'dynamodb:PutItem']);
    assert.deepEqual(named('WhoWasTold').Condition, { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['LEGALNOTICE#*'] } });
    assert.equal(named('Logins').Action, 'cognito-idp:ListUsersInGroup');
  });

  test('it sends one template, from support@', () => {
    assert.deepEqual(JSON.stringify(named('SendItsTemplatesOnly').Resource).match(/:template\/[\w-]+/g), [':template/legal-change']);
    assert.deepEqual(named('SendItsTemplatesOnly').Condition, { StringEquals: { 'ses:FromAddress': 'support@dev.bladebook.org' } });
  });
});
