// Writes out/dev-test-accounts.html: a page of dev's test accounts and what the seed gave each one.
// Reads only the local seed copy (out/seed/current/items.json.gz) and scenario.ts's account names, so it
// works offline. The output lands in out/, which git ignores, because it holds the test mailbox's
// addresses and the accounts' shared password (the repo is public). The password is read from Secrets Manager with
// the AWS CLI (the identity stack's TestAccountsPasswordSecret output), or from BLADEBOOK_TEST_PASSWORD if set; if
// neither works, the page shows the command to fetch it instead.
//
// With --upload, it also goes to the account stack's own private bucket for it, which dev's coach website serves at
// /test-accounts/ behind the page's own password (lib/test-accounts-page.ts). Never upload it anywhere else.
//
//   node seed/accounts-page.mjs [--profile bladebook-dev] [--stack bladebook-dev-identity] [--upload]   (from infra/)

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const seedFile = join(here, 'out/seed/current/items.json.gz');
const manifestFile = join(here, 'out/seed/current.manifest.json');
const outFile = join(here, 'out/dev-test-accounts.html');

const plain = (av) => {
  const [t, val] = Object.entries(av)[0];
  if (t === 'M') return Object.fromEntries(Object.entries(val).map(([k, x]) => [k, plain(x)]));
  if (t === 'L') return val.map(plain);
  if (t === 'N') return Number(val);
  return val;
};
const items = gunzipSync(readFileSync(seedFile)).toString('utf8').trim().split('\n')
  .map((l) => Object.fromEntries(Object.entries(JSON.parse(l).Item).map(([k, x]) => [k, plain(x)])));
let manifest = {};
try { manifest = JSON.parse(readFileSync(manifestFile, 'utf8')); } catch { manifest = { generatedAt: statSync(seedFile).mtime.toISOString() }; }

const idOf = (pk) => pk.split('#')[1];
const tagOf = (email) => { const m = email?.match(/(coach-[a-z]|client-\d+)@/); return m ? `dev-${m[1]}` : null; };
const sk = (it, p) => String(it.SK).startsWith(p);

const coaches = {}; const families = {};
for (const it of items) {
  if (String(it.PK).startsWith('COACH#') && it.SK === 'PROFILE') {
    coaches[idOf(it.PK)] = { id: idOf(it.PK), account: tagOf(it.loginEmail), email: it.loginEmail,
      name: `${it.firstName} ${it.lastName}`, phone: it.phone, code: it.coachCode, notice: it.requiredNoticeHours,
      payment: it.paymentInstructions, blocks: [], students: [], seats: [], cancelled: [] };
  }
  if (String(it.PK).startsWith('CLIENT#') && it.SK === 'PROFILE') {
    families[idOf(it.PK)] = { id: idOf(it.PK), account: tagOf(it.clientEmail), email: it.clientEmail,
      name: it.clientName, phone: it.clientPhone, relationship: it.clientRelationship, skaters: [], links: [], recurrences: [] };
  }
}
const DAY = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
for (const it of items) {
  const pk = String(it.PK); const owner = idOf(pk);
  if (pk.startsWith('COACH#') && sk(it, 'SCHEDULE#DEFAULT')) {
    for (const [d, list] of Object.entries(it.days ?? {})) for (const b of list) {
      const c = coaches[owner]; const ex = c.blocks.find((x) => x.seq === b.seq);
      if (ex) ex.days.push(DAY[d]); else c.blocks.push({ seq: b.seq, name: b.blockName, start: b.startTime, end: b.endTime,
        minutes: b.lessonMinutes, price: b.priceMinor, max: b.maxSkaters, days: [DAY[d]] });
    }
  }
  if (pk.startsWith('COACH#') && sk(it, 'STUDENT#')) coaches[owner]?.students.push({ name: it.studentName, status: it.studentStatus,
    clientId: it.clientId, org: it.skatingOrg, reg: it.registrationNumber, minor: it.isMinor });
  if (pk.startsWith('COACH#') && sk(it, 'SEAT#')) coaches[owner]?.seats.push({ date: it.lessonDate, time: it.startTime,
    minutes: it.durationMinutes, student: it.studentName, clientId: it.clientId, status: it.seatStatus, pay: it.paymentStatus });
  if (pk.startsWith('COACH#') && sk(it, 'CANCELLED#')) coaches[owner]?.cancelled.push({ date: it.lessonDate,
    student: it.studentName, by: it.cancelledBy, clientId: it.clientId, notice: it.noticeHours });
  if (pk.startsWith('CLIENT#') && sk(it, 'SKATER#')) families[owner]?.skaters.push({ id: it.studentId, name: it.studentName,
    org: it.skatingOrg, reg: it.registrationNumber, share: it.shareCode, minor: it.isMinor });
  if (pk.startsWith('CLIENT#') && sk(it, 'STUDENT#')) families[owner]?.links.push({ studentId: it.studentId,
    coachId: it.coachId, coach: `${it.coachFirstName} ${it.coachLastName}`, status: it.studentStatus });
  if (pk.startsWith('CLIENT#') && sk(it, 'RECURRENCE#')) families[owner]?.recurrences.push({ studentId: it.studentId,
    coachId: it.coachId, weekday: it.weekday, time: it.startTime, from: it.startedOn, to: it.endDate, status: it.recurrenceStatus });
}
const lessons = items.filter((it) => String(it.PK).startsWith('COACH#') && sk(it, 'LESSON#'));
const lessonRange = lessons.length ? [lessons.reduce((a, b) => a.lessonDate < b.lessonDate ? a : b).lessonDate,
  lessons.reduce((a, b) => a.lessonDate > b.lessonDate ? a : b).lessonDate] : [];

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
function readPassword() {
  if (process.env.BLADEBOOK_TEST_PASSWORD) return process.env.BLADEBOOK_TEST_PASSWORD;
  const profile = arg('--profile', 'bladebook-dev');
  const stack = arg('--stack', 'bladebook-dev-identity');
  const aws = (...a) => execFileSync('aws', [...a, '--profile', profile, '--output', 'text'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    const secretId = aws('cloudformation', 'describe-stacks', '--stack-name', stack,
      '--query', "Stacks[0].Outputs[?OutputKey=='TestAccountsPasswordSecret'].OutputValue");
    if (!secretId || secretId === 'None') throw new Error('no TestAccountsPasswordSecret output on ' + stack);
    return aws('secretsmanager', 'get-secret-value', '--secret-id', secretId, '--query', 'SecretString');
  } catch (e) {
    console.warn(`password not added (${String(e.stderr || e.message).trim().split('\n')[0]}); the page shows the command instead`);
    return null;
  }
}
const password = readPassword();

const sortTag = (a, b) => a.account.localeCompare(b.account, 'en', { numeric: true });
const data = {
  generatedAt: manifest.generatedAt, password, itemCount: items.length, lessonRange,
  coaches: Object.values(coaches).sort(sortTag), families: Object.values(families).sort(sortTag),
};

const template = readFileSync(join(here, 'accounts-page.template.html'), 'utf8');
writeFileSync(outFile, template.replace('/*__DATA__*/null', JSON.stringify(data).replace(/</g, '\\u003c')));
console.log(`wrote ${outFile} (${data.coaches.length} coaches, ${data.families.length} families, password ${password ? 'included' : 'not included'})`);

if (process.argv.includes('--upload')) {
  const profile = arg('--profile', 'bladebook-dev');
  const stack = arg('--stack', 'bladebook-dev-identity');
  const aws = (...a) => execFileSync('aws', [...a, '--profile', profile], { encoding: 'utf8' }).trim();
  const bucket = aws('cloudformation', 'describe-stacks', '--stack-name', stack, '--output', 'text',
    '--query', "Stacks[0].Outputs[?OutputKey=='TestAccountsPageBucket'].OutputValue");
  if (!bucket || bucket === 'None') throw new Error(`${stack} has no TestAccountsPageBucket output: deploy it first`);
  aws('s3', 'cp', outFile, `s3://${bucket}/index.html`, '--content-type', 'text/html; charset=utf-8', '--only-show-errors');
  console.log('uploaded: dev\'s coach website serves it at /test-accounts/');
}
