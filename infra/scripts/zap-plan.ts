// The parts of zap-scan.ts that need no AWS and no Docker (ADR-032, amended 2026-12-03; Batch 30c): each pass's ZAP
// Automation Framework plan, the seed-data check, the firewall's mode, its blocks, and a report's summary. Kept apart so
// they can be tested (test/zap-plan.test.ts).

/** ZAP 2.17.1, pinned by digest (ADR-032 decision 2's rule, applied to images). Move it on purpose, never by tag. */
export const ZAP_IMAGE =
  'zaproxy/zap-stable@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c';

/** The passes, in the order `--pass all` runs them (D4: the family's before the coach's). */
export const ATTACK_PASSES = ['websites', 'signed-out', 'family', 'coach'] as const;
export type AttackPass = (typeof ATTACK_PASSES)[number];
/** D5: run on its own, after a deploy with `-c waf=block`. */
export type Pass = AttackPass | 'firewall';
export const PASSES: readonly Pass[] = [...ATTACK_PASSES, 'firewall'];

export function isPass(name: string): name is Pass {
  return (PASSES as readonly string[]).includes(name);
}

/** D4: a signed-in pass stops inside the API's 60-minute sign-in limit, counted from the sign-in just before it. */
export const SIGNED_IN_MINUTES = 50;

export type Site = 'coach' | 'family';
export type Hosts = Record<Site, string>;
export interface Tokens {
  readonly idToken: string;
  readonly accessToken: string;
}

/** Where things are inside ZAP's container (zap-scan.ts mounts them). */
export const IN_CONTAINER = {
  plan: '/zap/plan/plan.yaml',
  api: '/zap/api',
  out: '/zap/wrk/out',
} as const;

const API: Record<Site, { readonly path: string; readonly file: string }> = {
  coach: { path: '/api/coach/', file: 'api-coach.openapi.yaml' },
  family: { path: '/api/client/', file: 'api-client.openapi.yaml' },
};

/** The websites' pages (web/scripts/sites.mjs): the coach host also serves rinkside. */
const PAGES: Record<Site, readonly string[]> = { coach: ['/', '/rinkside/'], family: ['/'] };

/** Which signed-in account each pass needs. */
export function signInsFor(pass: Pass): readonly Site[] {
  if (pass === 'family') return ['family'];
  if (pass === 'coach') return ['coach'];
  if (pass === 'firewall') return ['family', 'coach'];
  return [];
}

/** One false positive, recorded with its reason (ADR-032: "false positives go in the committed rules file"). */
export interface FalsePositive {
  /** ZAP's rule ID, as in https://www.zaproxy.org/docs/alerts/. */
  readonly ruleId: number;
  /** A regex over the alert's URL. Never `.*`: one false alarm must not hide the rule everywhere (D2). */
  readonly url: string;
  readonly reason: string;
  /** Only in these passes; every pass if left out. */
  readonly passes?: readonly Pass[];
}

/** Reads and checks infra/zap/false-positives.json. */
export function falsePositives(json: string): FalsePositive[] {
  const parsed = JSON.parse(json) as { falsePositives?: unknown };
  if (!Array.isArray(parsed.falsePositives)) throw new Error('false-positives.json: no "falsePositives" list');
  return parsed.falsePositives.map((raw, i) => {
    const fp = raw as Partial<FalsePositive>;
    const where = `false-positives.json entry ${i + 1}`;
    if (!Number.isInteger(fp.ruleId)) throw new Error(`${where}: ruleId must be ZAP's rule number`);
    if (typeof fp.url !== 'string' || !fp.url.trim()) throw new Error(`${where}: needs a url regex`);
    if (/^\^?\.\*\$?$/.test(fp.url.trim())) throw new Error(`${where}: url matches every URL; name the route`);
    new RegExp(fp.url); // throws on a bad regex
    if (typeof fp.reason !== 'string' || fp.reason.trim().length < 10) throw new Error(`${where}: needs a reason`);
    if (fp.passes !== undefined && (!Array.isArray(fp.passes) || !fp.passes.every((p) => isPass(String(p))))) {
      throw new Error(`${where}: passes must be some of ${PASSES.join(', ')}`);
    }
    return fp as FalsePositive;
  });
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const origin = (host: string): string => `https://${host}`;

type Job = Record<string, unknown>;

function siteContext(site: Site, hosts: Hosts): Job {
  const o = escape(origin(hosts[site]));
  return { name: `${site}-site`, urls: [`${origin(hosts[site])}/`], includePaths: [`${o}/.*`], excludePaths: [`${o}/api/.*`] };
}

function apiContext(site: Site, hosts: Hosts): Job {
  const base = `${origin(hosts[site])}${API[site].path}`;
  return { name: `${site}-api`, urls: [base], includePaths: [`${escape(base)}.*`] };
}

/** Both sign-in headers, sent to that account's own dev host only (ADR-023, amended 2026-11-25). */
function signInRules(site: Site, hosts: Hosts, tokens: Tokens): Job[] {
  const url = `${escape(origin(hosts[site]))}/.*`;
  const rule = (description: string, header: string, value: string): Job => ({
    description, url, matchType: 'req_header', matchString: header, matchRegex: false,
    replacementString: value, tokenProcessing: false,
  });
  return [
    rule(`${site} ID token`, 'Authorization', `Bearer ${tokens.idToken}`),
    rule(`${site} access token`, 'X-BladeBook-Access', tokens.accessToken),
  ];
}

function openapi(site: Site, hosts: Hosts): Job {
  return {
    type: 'openapi',
    parameters: { apiFile: `${IN_CONTAINER.api}/${API[site].file}`, context: `${site}-api`, targetUrl: origin(hosts[site]) },
  };
}

function activeScan(site: Site, minutes: number): Job {
  return {
    type: 'activeScan',
    parameters: {
      context: `${site}-api`,
      maxScanDurationInMins: minutes,
      maxRuleDurationInMins: 5,
      // Dev's functions are small; a few threads find the same flaws without throttling turning into noise.
      threadPerHost: 4,
    },
  };
}

function report(pass: Pass): Job[] {
  return ['traditional-html', 'traditional-json'].map((template) => ({
    type: 'report',
    parameters: { template, reportDir: IN_CONTAINER.out, reportFile: pass, reportTitle: `BladeBook dev: ${pass}` },
    // Recorded false positives are left out; their reasons are in the committed file.
    confidences: ['high', 'medium', 'low'],
  }));
}

/**
 * The Automation Framework plan for one pass (D2). Signed-in passes carry live tokens, so zap-scan.ts writes the plan
 * to an owner-only file and deletes it after the run: ZAP's replacer doesn't fill in `${…}` variables.
 */
export function planFor(pass: Pass, hosts: Hosts, fps: readonly FalsePositive[], tokens: Partial<Record<Site, Tokens>> = {}): Job {
  const need = (site: Site): Tokens => {
    const t = tokens[site];
    if (!t) throw new Error(`the ${pass} pass needs the ${site} account's sign-in`);
    return t;
  };
  const filters = fps.filter((fp) => !fp.passes || fp.passes.includes(pass)).map((fp) => ({
    ruleId: fp.ruleId, newRisk: 'False Positive', url: fp.url, urlRegex: true,
  }));
  const jobs: Job[] = [];
  if (filters.length) jobs.push({ type: 'alertFilter', alertFilters: filters });
  jobs.push({ type: 'passiveScan-config', parameters: { scanOnlyInScope: true, maxAlertsPerRule: 10 } });

  let contexts: Job[];
  let minutes: number;
  switch (pass) {
    case 'websites':
      contexts = [siteContext('coach', hosts), siteContext('family', hosts)];
      minutes = 30;
      for (const site of ['coach', 'family'] as const) {
        jobs.push({ type: 'spider', parameters: { context: `${site}-site`, maxDuration: 5 } });
      }
      jobs.push(pages(hosts));
      break;
    case 'signed-out':
      contexts = [apiContext('coach', hosts), apiContext('family', hosts)];
      minutes = 50;
      jobs.push(openapi('coach', hosts), openapi('family', hosts), activeScan('coach', 20), activeScan('family', 20));
      break;
    case 'family':
    case 'coach':
      contexts = [apiContext(pass, hosts)];
      minutes = SIGNED_IN_MINUTES;
      jobs.push({ type: 'replacer', parameters: { deleteAllRules: true }, rules: signInRules(pass, hosts, need(pass)) });
      jobs.push(openapi(pass, hosts), activeScan(pass, SIGNED_IN_MINUTES - 8));
      break;
    case 'firewall':
      // D5: every route once, signed in, and both websites; passive only, no attack requests.
      contexts = [apiContext('family', hosts), apiContext('coach', hosts), siteContext('coach', hosts), siteContext('family', hosts)];
      minutes = 20;
      jobs.push({
        type: 'replacer', parameters: { deleteAllRules: true },
        rules: [...signInRules('family', hosts, need('family')), ...signInRules('coach', hosts, need('coach'))],
      });
      jobs.push(openapi('family', hosts), openapi('coach', hosts), pages(hosts));
      break;
  }
  jobs.push({ type: 'passiveScan-wait', parameters: { maxDuration: 10 } }, ...report(pass));
  return {
    env: {
      contexts,
      parameters: { failOnError: true, failOnWarning: false, continueOnFailure: false, progressToStdout: true, maxDuration: minutes * 60 },
    },
    jobs,
  };
}

function pages(hosts: Hosts): Job {
  return {
    type: 'requestor',
    requests: (['coach', 'family'] as const).flatMap((site) =>
      PAGES[site].map((page) => ({ url: `${origin(hosts[site])}${page}`, method: 'GET', responseCode: 200 }))),
  };
}

/** The plan with the tokens taken out, kept in the run's folder as its record. */
export function redacted(plan: Job, tokens: Partial<Record<Site, Tokens>>): string {
  let text = JSON.stringify(plan, null, 2);
  for (const t of Object.values(tokens)) {
    if (!t) continue;
    text = text.split(t.idToken).join('<id token>').split(t.accessToken).join('<access token>');
  }
  return text;
}

/** What DynamoDB says about one import (describe-import's ImportTableDescription, the fields used). */
export interface ImportRecord {
  readonly TableId?: string;
  readonly ImportStatus?: string;
  readonly S3BucketSource?: { readonly S3Bucket?: string; readonly S3KeyPrefix?: string };
}

/**
 * D3: dev's table must come from the seed file, never a masked build (ADR-028). The import record says so for 90
 * days; after that, only the owner's `--seed-confirmed` lets the scan run, and the run's record says which it was.
 */
export function seedCheck(args: {
  readonly tableId: string;
  readonly imports: readonly ImportRecord[];
  readonly seedBucket: string | undefined;
  readonly seedPrefix: string;
  readonly confirmed: boolean;
}): 'import record' | 'confirmed by the owner' {
  if (!args.seedBucket) throw new Error('the identity stack has no seed bucket: dev was not built from seed data; refusing');
  const mine = args.imports.filter((i) => i.TableId === args.tableId);
  if (mine.length === 0) {
    if (args.confirmed) return 'confirmed by the owner';
    throw new Error(
      "DynamoDB has no import record for dev's table (it keeps them 90 days). If you know dev was built from seed data, "
      + 'run again with --seed-confirmed; never on a masked build (ADR-028, ADR-032)');
  }
  const done = mine.filter((i) => i.ImportStatus === 'COMPLETED');
  if (done.length !== 1) throw new Error(`dev's table has ${done.length} completed imports, not 1: refusing`);
  const src = done[0].S3BucketSource;
  if (src?.S3Bucket !== args.seedBucket || src.S3KeyPrefix !== args.seedPrefix) {
    throw new Error(`dev's table was imported from s3://${src?.S3Bucket}/${src?.S3KeyPrefix ?? ''}, not the seed file: refusing`);
  }
  return 'import record';
}

/** The web ACL's rules, as get-web-acl returns them (the fields used). */
export interface WebAclRule {
  readonly Name: string;
  readonly Action?: { readonly Block?: object; readonly Count?: object; readonly Allow?: object };
  readonly OverrideAction?: { readonly None?: object; readonly Count?: object };
}

/** Whether the firewall blocks or only counts (infra/lib/firewall.ts sets every rule the same way). */
export function firewallMode(rules: readonly WebAclRule[]): 'block' | 'count' {
  const counting = rules.filter((r) => r.Action?.Count || r.OverrideAction?.Count);
  if (counting.length === 0) return 'block';
  if (counting.length === rules.length) return 'count';
  throw new Error(`the firewall is half in count mode (${counting.map((r) => r.Name).join(', ')}): redeploy it`);
}

/** One request the firewall blocked, from its log (`aws-waf-logs-<name>`). */
export interface Blocked {
  readonly rule: string;
  readonly method: string;
  readonly uri: string;
}

export function blockedRequests(messages: readonly string[]): Blocked[] {
  return messages.flatMap((m) => {
    const e = JSON.parse(m) as { action?: string; terminatingRuleId?: string; httpRequest?: { httpMethod?: string; uri?: string } };
    return e.action === 'BLOCK'
      ? [{ rule: e.terminatingRuleId ?? '?', method: e.httpRequest?.httpMethod ?? '?', uri: e.httpRequest?.uri ?? '?' }]
      : [];
  });
}

/** One alert in ZAP's traditional JSON report (the fields used). */
interface ReportAlert {
  readonly pluginid: string;
  readonly alert: string;
  readonly riskcode: string;
  readonly count?: string;
  readonly instances?: readonly { readonly uri: string; readonly method: string }[];
}

export interface Finding {
  readonly risk: 'High' | 'Medium' | 'Low' | 'Informational';
  readonly ruleId: number;
  readonly name: string;
  readonly count: number;
  readonly example: string;
}

const RISK = ['Informational', 'Low', 'Medium', 'High'] as const;

/** Every alert in a traditional JSON report, highest risk first. */
export function findings(reportJson: string): Finding[] {
  const report = JSON.parse(reportJson) as { site?: { alerts?: ReportAlert[] }[] };
  return (report.site ?? []).flatMap((s) => s.alerts ?? []).map((a) => ({
    risk: RISK[Number(a.riskcode)] ?? 'Informational',
    ruleId: Number(a.pluginid),
    name: a.alert,
    count: Number(a.count ?? a.instances?.length ?? 0),
    example: a.instances?.[0] ? `${a.instances[0].method} ${a.instances[0].uri}` : '',
  })).sort((a, b) => RISK.indexOf(b.risk) - RISK.indexOf(a.risk));
}
