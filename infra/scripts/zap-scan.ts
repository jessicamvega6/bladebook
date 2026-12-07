// Runs ZAP against dev (ADR-032, amended 2026-11-25 and 2026-12-03; Batch 30c). From the owner's machine only: the
// repository is public, and a scan report is a map of what's weak.
//
//   npm run zap-scan [-- --pass all|websites|signed-out|family|coach|firewall] [-- --profile bladebook-dev]
//                    [-- --seed-confirmed]
//
//   all (the default)  websites (passive), then both APIs signed out, then as the test family, then as the test coach
//                      (D4: the family first). The firewall must be off. Dev is left damaged: rebuild it from seed.
//   firewall           D5: after `npx cdk deploy … -c waf=block`. Every route once, signed in, passive only; any
//                      request the firewall blocked is a finding. Then deploy again without the firewall.
//
// It refuses unless both dev stacks are in dev's AWS account and dev's table came from the seed file (D3; after
// DynamoDB's 90-day import record has gone, only with --seed-confirmed). Each signed-in pass signs in just before it
// starts and stops at 50 minutes. Its plan holds live tokens, so it's written to an owner-only temporary folder and
// deleted after the run; the run's folder keeps a copy with the tokens taken out. Reports go to .zap-reports/ at the
// repository's root (git-ignored, owner-only). False positives are recorded in infra/zap/false-positives.json.

import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_PREFIX } from '../lib/table.ts';
import { accountOf, DEV_ACCOUNT } from './zap-auth.ts';
import {
  ATTACK_PASSES, blockedRequests, falsePositives, findings, firewallMode, IN_CONTAINER, isPass, planFor, redacted,
  seedCheck, signInsFor, ZAP_IMAGE, type Hosts, type ImportRecord, type Pass, type Site, type Tokens, type WebAclRule,
} from './zap-plan.ts';

const infra = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(infra, '..');

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const profile = option('--profile', 'bladebook-dev');
const which = option('--pass', 'all');
if (which !== 'all' && !isPass(which)) throw new Error(`--pass must be all or one of the passes, not ${which}`);
const passes: readonly Pass[] = which === 'all' ? ATTACK_PASSES : [which];
const seedConfirmed = args.includes('--seed-confirmed');

const ENV = 'bladebook-dev';
const ACCOUNTS: Record<Site, string> = { family: 'dev-client-1', coach: 'dev-coach-a' };

const aws = (...cmd: string[]): unknown =>
  JSON.parse(execFileSync('aws', [...cmd, '--profile', profile, '--output', 'json'], { encoding: 'utf8' }));

function stack(name: string): { account: string; outputs: Record<string, string> } {
  const s = (aws('cloudformation', 'describe-stacks', '--stack-name', name) as {
    Stacks: { StackId: string; Outputs?: { OutputKey: string; OutputValue: string }[] }[];
  }).Stacks[0];
  const account = accountOf(s.StackId);
  if (account !== DEV_ACCOUNT) throw new Error(`${name} is in account ${account}, not dev's: refusing`);
  return { account, outputs: Object.fromEntries((s.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue])) };
}

// Dev, and only dev.
const identity = stack(`${ENV}-identity`);
const app = stack(`${ENV}-app`);
const hosts: Hosts = {
  coach: new URL(app.outputs.CoachSiteUrl).host,
  family: new URL(app.outputs.FamilySiteUrl).host,
};

// D3: seed data only.
const tableName = app.outputs.TableName;
const table = (aws('dynamodb', 'describe-table', '--table-name', tableName) as { Table: { TableId: string; TableArn: string } }).Table;
const imports = (aws('dynamodb', 'list-imports', '--table-arn', table.TableArn) as { ImportSummaryList?: { ImportArn: string }[] })
  .ImportSummaryList ?? [];
const seed = seedCheck({
  tableId: table.TableId,
  imports: imports.map((i) => (aws('dynamodb', 'describe-import', '--import-arn', i.ImportArn) as {
    ImportTableDescription: ImportRecord;
  }).ImportTableDescription),
  seedBucket: identity.outputs.SeedBucketName,
  seedPrefix: SEED_PREFIX,
  confirmed: seedConfirmed,
});

// The firewall: off for the attack passes (it would hide the app's own flaws), blocking for the firewall pass (D5).
const acl = ((aws('wafv2', 'list-web-acls', '--scope', 'REGIONAL') as { WebACLs: { Name: string; Id: string }[] }).WebACLs)
  .find((a) => a.Name === ENV);
const mode = acl
  ? firewallMode((aws('wafv2', 'get-web-acl', '--scope', 'REGIONAL', '--name', acl.Name, '--id', acl.Id) as {
    WebACL: { Rules: WebAclRule[] };
  }).WebACL.Rules)
  : 'off';
if (passes.includes('firewall') && mode !== 'block') {
  throw new Error(`the firewall is ${mode}: deploy dev with -c waf=block first (D5)`);
}
if (!passes.includes('firewall') && mode !== 'off') {
  throw new Error(`the firewall is on (${mode}): the attack passes run with it off (ADR-019 d4a). Deploy dev with -c waf=off`);
}

const fps = falsePositives(readFileSync(join(infra, 'zap', 'false-positives.json'), 'utf8'));
const commit = execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();

const reports = join(repo, '.zap-reports');
const run = join(reports, new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(run, { recursive: true, mode: 0o700 });
chmodSync(reports, 0o700);
chmodSync(run, 0o700);

const record: Record<string, unknown> = {
  started: new Date().toISOString(), commit, image: ZAP_IMAGE, profile, hosts, seedCheck: seed, firewall: mode, passes: {},
};
const saveRecord = (): void => writeFileSync(join(run, 'run.json'), JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
saveRecord();

console.log(`zap-scan: dev (${DEV_ACCOUNT}), seed data (${seed}), firewall ${mode}, commit ${commit}`);
console.log(`zap-scan: reports in ${run}`);
if (passes.some((p) => p !== 'websites' && p !== 'firewall')) {
  console.log('zap-scan: the active scans book, cancel, decline waiting students and rewrite the schedule in dev, and send to the '
    + 'test mailbox. Rebuild dev from seed afterwards, before anyone uses it (D4).');
}

/** Signs one account in (zap-sign-in.ts) into a private folder and reads its tokens back. */
function signIn(site: Site, dir: string): Tokens {
  const result = spawnSync('node', [join(infra, 'scripts', 'zap-sign-in.ts'), '--profile', profile, '--account', ACCOUNTS[site],
    '--out', dir], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (result.status !== 0) throw new Error(`signing ${ACCOUNTS[site]} in failed`);
  const env = Object.fromEntries(readFileSync(join(dir, `${ACCOUNTS[site]}.env`), 'utf8').split('\n')
    .filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const idToken = env.ZAP_AUTH_HEADER_VALUE?.replace(/^Bearer /, '');
  const accessToken = env.BLADEBOOK_ACCESS_HEADER_VALUE;
  if (!idToken || !accessToken) throw new Error(`${ACCOUNTS[site]}: the sign-in file has no tokens`);
  return { idToken, accessToken };
}

let failed = false;
for (const pass of passes) {
  const out = join(run, pass);
  mkdirSync(out, { mode: 0o700 });
  const secret = mkdtempSync(join(tmpdir(), 'bladebook-zap-'));
  chmodSync(secret, 0o700);
  const started = Date.now();
  try {
    const tokens: Partial<Record<Site, Tokens>> = {};
    for (const site of signInsFor(pass)) tokens[site] = signIn(site, secret);
    const plan = planFor(pass, hosts, fps, tokens);
    writeFileSync(join(secret, 'plan.yaml'), JSON.stringify(plan), { mode: 0o600 }); // JSON is YAML
    writeFileSync(join(out, 'plan.yaml'), redacted(plan, tokens) + '\n', { mode: 0o600 });

    console.log(`\nzap-scan: ${pass} pass, started ${new Date(started).toLocaleTimeString()}`);
    const zap = spawnSync('docker', ['run', '--rm', '--name', `bladebook-zap-${pass}`,
      '-v', `${join(secret, 'plan.yaml')}:${IN_CONTAINER.plan}:ro`,
      '-v', `${join(repo, 'docs', 'api')}:${IN_CONTAINER.api}:ro`,
      '-v', `${out}:${IN_CONTAINER.out}:rw`,
      ZAP_IMAGE, 'zap.sh', '-cmd', '-autorun', IN_CONTAINER.plan], { stdio: ['ignore', 'inherit', 'inherit'] });
    // The Automation Framework exits 1 on an error and 2 on a warning (a page that didn't answer 200, say).
    const ended = Date.now();
    const result: Record<string, unknown> = {
      started: new Date(started).toISOString(), ended: new Date(ended).toISOString(), zapExit: zap.status,
    };

    const json = join(out, `${pass}.json`);
    if (existsSync(json)) {
      const all = findings(readFileSync(json, 'utf8'));
      const count = (risk: string): number => all.filter((f) => f.risk === risk).length;
      result.alerts = { high: count('High'), medium: count('Medium'), low: count('Low'), informational: count('Informational') };
      console.log(`zap-scan: ${pass}: ${count('High')} high, ${count('Medium')} medium, ${count('Low')} low, `
        + `${count('Informational')} informational`);
      for (const f of all.filter((a) => a.risk === 'High' || a.risk === 'Medium')) {
        console.log(`  ${f.risk.padEnd(6)} ${f.ruleId} ${f.name} (${f.count}), e.g. ${f.example}`);
      }
      if (count('High') > 0) failed = true;
    } else {
      console.log(`zap-scan: ${pass}: no report was written`);
      failed = true;
    }

    if (pass === 'firewall') {
      // D5: every request the firewall blocked during the pass, from its own log.
      const events = (aws('logs', 'filter-log-events', '--log-group-name', `aws-waf-logs-${ENV}`,
        '--start-time', String(started), '--end-time', String(ended + 60_000),
        '--filter-pattern', '{ $.action = "BLOCK" }') as { events?: { message: string }[] }).events ?? [];
      const blocked = blockedRequests(events.map((e) => e.message));
      result.blocked = blocked;
      console.log(`zap-scan: firewall: ${blocked.length} request(s) blocked`);
      for (const b of blocked) console.log(`  ${b.rule}: ${b.method} ${b.uri}`);
      if (blocked.length > 0) failed = true;
    }
    if (zap.status === 1) failed = true;
    (record.passes as Record<string, unknown>)[pass] = result;
    saveRecord();
  } finally {
    rmSync(secret, { recursive: true, force: true });
  }
}

record.ended = new Date().toISOString();
saveRecord();
console.log(`\nzap-scan: done. Reports: ${run}`);
if (passes.includes('firewall')) console.log('zap-scan: now deploy dev again without the firewall (-c waf=off).');
else if (passes.some((p) => p !== 'websites')) console.log('zap-scan: now rebuild dev from seed (D4).');
console.log('zap-scan: fix every high before launch; fix or record each medium (root README.md gaps); record false '
  + 'positives with a reason in infra/zap/false-positives.json.');
process.exit(failed ? 1 : 0);
