import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ATTACK_PASSES, blockedRequests, falsePositives, findings, firewallMode, planFor, redacted, seedCheck,
  SIGNED_IN_MINUTES, signInsFor, ZAP_IMAGE, type FalsePositive, type Hosts,
} from '../scripts/zap-plan.ts';

const hosts: Hosts = { coach: 'app.dev.bladebook.org', family: 'family.dev.bladebook.org' };
const tokens = {
  coach: { idToken: 'coach-id', accessToken: 'coach-access' },
  family: { idToken: 'family-id', accessToken: 'family-access' },
};

type Plan = { env: { contexts: { name: string }[]; parameters: { maxDuration: number } }; jobs: Record<string, any>[] };
const plan = (...a: Parameters<typeof planFor>): Plan => planFor(...a) as unknown as Plan;
const jobs = (p: Plan, type: string): Record<string, any>[] => p.jobs.filter((j) => j.type === type);

describe('the passes', () => {
  it('run the family before the coach (D4)', () => {
    assert.deepEqual([...ATTACK_PASSES], ['websites', 'signed-out', 'family', 'coach']);
  });
  it('sign in only where they need to', () => {
    assert.deepEqual(signInsFor('websites'), []);
    assert.deepEqual(signInsFor('signed-out'), []);
    assert.deepEqual(signInsFor('family'), ['family']);
    assert.deepEqual(signInsFor('firewall'), ['family', 'coach']);
  });
  it('pin ZAP by digest', () => {
    assert.match(ZAP_IMAGE, /^zaproxy\/zap-stable@sha256:[0-9a-f]{64}$/);
  });
});

describe('planFor', () => {
  it('scans the websites passively, without their APIs', () => {
    const p = plan('websites', hosts, []);
    assert.equal(jobs(p, 'activeScan').length, 0);
    assert.equal(jobs(p, 'replacer').length, 0);
    assert.deepEqual(jobs(p, 'requestor')[0].requests.map((r: { url: string }) => r.url),
      ['https://app.dev.bladebook.org/', 'https://app.dev.bladebook.org/rinkside/', 'https://family.dev.bladebook.org/']);
    assert.ok(JSON.stringify(p.env.contexts).includes('/api/.*'));
  });

  it('attacks both APIs signed out, from 30d\'s documents, with no sign-in headers', () => {
    const p = plan('signed-out', hosts, []);
    assert.equal(jobs(p, 'replacer').length, 0);
    assert.deepEqual(jobs(p, 'openapi').map((j) => [j.parameters.apiFile, j.parameters.targetUrl]), [
      ['/zap/api/api-coach.openapi.yaml', 'https://app.dev.bladebook.org'],
      ['/zap/api/api-client.openapi.yaml', 'https://family.dev.bladebook.org'],
    ]);
    assert.equal(jobs(p, 'activeScan').length, 2);
  });

  it('sends both sign-in headers to the account\'s own host only', () => {
    const p = plan('family', hosts, [], tokens);
    const rules = jobs(p, 'replacer')[0].rules as { url: string; matchString: string; replacementString: string }[];
    assert.deepEqual(rules.map((r) => [r.matchString, r.replacementString]),
      [['Authorization', 'Bearer family-id'], ['X-BladeBook-Access', 'family-access']]);
    for (const r of rules) {
      assert.ok(new RegExp(r.url).test('https://family.dev.bladebook.org/api/client/me'));
      assert.ok(!new RegExp(r.url).test('https://app.dev.bladebook.org/api/coach/profile'));
      assert.ok(!new RegExp(r.url).test('https://family.dev.bladebook.org.evil.test/'));
    }
    assert.ok(!JSON.stringify(p).includes('coach-id'));
  });

  it('stops a signed-in pass inside the sign-in limit', () => {
    const p = plan('coach', hosts, [], tokens);
    assert.equal(p.env.parameters.maxDuration, SIGNED_IN_MINUTES * 60);
    assert.ok(SIGNED_IN_MINUTES < 60);
    assert.ok(jobs(p, 'activeScan')[0].parameters.maxScanDurationInMins < SIGNED_IN_MINUTES);
  });

  it('refuses a signed-in pass without its sign-in', () => {
    assert.throws(() => planFor('coach', hosts, []), /needs the coach account's sign-in/);
    assert.throws(() => planFor('firewall', hosts, [], { coach: tokens.coach }), /family/);
  });

  it('never attacks in the firewall pass (D5)', () => {
    const p = plan('firewall', hosts, [], tokens);
    assert.equal(jobs(p, 'activeScan').length, 0);
    assert.equal(jobs(p, 'spider').length, 0);
    assert.equal(jobs(p, 'openapi').length, 2);
    assert.equal(jobs(p, 'replacer')[0].rules.length, 4);
  });

  it('filters the recorded false positives by rule and URL, in the passes they name', () => {
    const fps: FalsePositive[] = [
      { ruleId: 10038, url: 'https://app\\.dev\\.bladebook\\.org/rinkside/.*', reason: 'rinkside has its own policy', passes: ['websites'] },
      { ruleId: 90004, url: 'https://family\\.dev\\.bladebook\\.org/', reason: 'served by CloudFront as intended' },
    ];
    assert.deepEqual(jobs(plan('websites', hosts, fps), 'alertFilter')[0].alertFilters.map((f: { ruleId: number }) => f.ruleId), [10038, 90004]);
    assert.deepEqual(jobs(plan('signed-out', hosts, fps), 'alertFilter')[0].alertFilters.map((f: { ruleId: number }) => f.ruleId), [90004]);
    assert.equal(jobs(plan('signed-out', hosts, []), 'alertFilter').length, 0);
  });

  it('writes both reports, leaving the false positives out', () => {
    const r = jobs(plan('websites', hosts, []), 'report');
    assert.deepEqual(r.map((j) => j.parameters.template), ['traditional-html', 'traditional-json']);
    assert.ok(r.every((j) => !j.confidences.includes('falsepositive')));
  });
});

describe('redacted', () => {
  it('takes every token out of the kept copy', () => {
    const text = redacted(planFor('firewall', hosts, [], tokens), tokens);
    for (const t of ['coach-id', 'coach-access', 'family-id', 'family-access']) assert.ok(!text.includes(t), t);
    assert.ok(text.includes('Bearer <id token>'));
  });
});

describe('falsePositives', () => {
  const file = (fps: unknown[]): string => JSON.stringify({ falsePositives: fps });
  const good = { ruleId: 10038, url: 'https://app\\.dev\\.bladebook\\.org/', reason: 'the policy is set by CloudFront' };

  it('reads the committed file', () => {
    falsePositives(readFileSync(new URL('../zap/false-positives.json', import.meta.url), 'utf8'));
  });
  it('accepts a good entry', () => {
    assert.equal(falsePositives(file([good])).length, 1);
  });
  it('refuses an entry without a reason', () => {
    assert.throws(() => falsePositives(file([{ ...good, reason: '' }])), /needs a reason/);
  });
  it('refuses an entry for every URL (D2)', () => {
    assert.throws(() => falsePositives(file([{ ...good, url: '.*' }])), /every URL/);
    assert.throws(() => falsePositives(file([{ ...good, url: '^.*$' }])), /every URL/);
  });
  it('refuses a bad rule ID, a bad regex or an unknown pass', () => {
    assert.throws(() => falsePositives(file([{ ...good, ruleId: '10038' }])), /rule number/);
    assert.throws(() => falsePositives(file([{ ...good, url: '(' }])));
    assert.throws(() => falsePositives(file([{ ...good, passes: ['prod'] }])), /passes must be/);
  });
});

describe('seedCheck (D3)', () => {
  const base = { tableId: 't1', seedBucket: 'seed-bucket', seedPrefix: 'seed/current/', confirmed: false };
  const seeded = { TableId: 't1', ImportStatus: 'COMPLETED', S3BucketSource: { S3Bucket: 'seed-bucket', S3KeyPrefix: 'seed/current/' } };

  it('passes on the seed file\'s import record', () => {
    assert.equal(seedCheck({ ...base, imports: [seeded] }), 'import record');
  });
  it('ignores another table\'s imports', () => {
    assert.equal(seedCheck({ ...base, imports: [seeded, { ...seeded, TableId: 'old', S3BucketSource: { S3Bucket: 'x' } }] }), 'import record');
  });
  it('refuses an import from anywhere else, even when confirmed', () => {
    const masked = { ...seeded, S3BucketSource: { S3Bucket: 'masked-bucket', S3KeyPrefix: 'masked/' } };
    assert.throws(() => seedCheck({ ...base, confirmed: true, imports: [masked] }), /not the seed file/);
    const otherPrefix = { ...seeded, S3BucketSource: { S3Bucket: 'seed-bucket', S3KeyPrefix: 'masked/' } };
    assert.throws(() => seedCheck({ ...base, imports: [otherPrefix] }), /not the seed file/);
  });
  it('refuses without a record unless the owner confirms', () => {
    assert.throws(() => seedCheck({ ...base, imports: [] }), /--seed-confirmed/);
    assert.equal(seedCheck({ ...base, confirmed: true, imports: [] }), 'confirmed by the owner');
  });
  it('refuses a dev with no seed bucket', () => {
    assert.throws(() => seedCheck({ ...base, seedBucket: undefined, confirmed: true, imports: [] }), /no seed bucket/);
  });
  it('refuses an import that never completed', () => {
    assert.throws(() => seedCheck({ ...base, imports: [{ ...seeded, ImportStatus: 'FAILED' }] }), /0 completed/);
  });
});

describe('firewallMode', () => {
  it('reads block, count, and refuses a mixture', () => {
    assert.equal(firewallMode([{ Name: 'a', Action: { Block: {} } }, { Name: 'm', OverrideAction: { None: {} } }]), 'block');
    assert.equal(firewallMode([{ Name: 'a', Action: { Count: {} } }, { Name: 'm', OverrideAction: { Count: {} } }]), 'count');
    assert.throws(() => firewallMode([{ Name: 'a', Action: { Block: {} } }, { Name: 'm', OverrideAction: { Count: {} } }]), /half/);
  });
});

describe('blockedRequests', () => {
  it('lists only the blocks', () => {
    const log = (action: string, uri: string): string =>
      JSON.stringify({ action, terminatingRuleId: 'rate-all', httpRequest: { httpMethod: 'POST', uri } });
    assert.deepEqual(blockedRequests([log('ALLOW', '/a'), log('BLOCK', '/prod/api/client/bookings')]),
      [{ rule: 'rate-all', method: 'POST', uri: '/prod/api/client/bookings' }]);
  });
});

describe('findings', () => {
  it('reads ZAP\'s JSON report, highest risk first', () => {
    const report = JSON.stringify({ site: [{ alerts: [
      { pluginid: '10021', alert: 'X-Content-Type-Options Header Missing', riskcode: '1', count: '3',
        instances: [{ method: 'GET', uri: 'https://app.dev.bladebook.org/' }] },
      { pluginid: '40018', alert: 'SQL Injection', riskcode: '3', count: '1',
        instances: [{ method: 'POST', uri: 'https://family.dev.bladebook.org/api/client/bookings' }] },
    ] }] });
    assert.deepEqual(findings(report).map((f) => [f.risk, f.ruleId, f.count, f.example]), [
      ['High', 40018, 1, 'POST https://family.dev.bladebook.org/api/client/bookings'],
      ['Low', 10021, 3, 'GET https://app.dev.bladebook.org/'],
    ]);
  });
  it('reads an empty report', () => {
    assert.deepEqual(findings('{"site":[]}'), []);
  });
});
