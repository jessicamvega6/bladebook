// Every value that differs between dev and production lives here, so the stacks never test
// the environment name themselves (dev is built from the same code as production).
// The product name and the domain are configuration, not code (Open-Pending §1).

import { RemovalPolicy } from 'aws-cdk-lib';

export type EnvName = 'dev' | 'prod';

export interface SiteConfig {
  /** Full host name the site is served on. */
  readonly host: string;
  /** The Route 53 zone the host's records go in. */
  readonly zoneName: string;
  /**
   * The zone's ID. When unset, CDK looks the zone up by name at synth time (needs an AWS
   * sign-in) and caches the answer in cdk.context.json.
   */
  readonly zoneId?: string;
  /**
   * Folders that are separate single-page apps, longest first, each ending in '/'.
   * A request for a path with no file extension is served that folder's index.html.
   */
  readonly appRoots: readonly string[];
}

export interface EnvConfig {
  readonly envName: EnvName;
  /** Empty until the account exists; stacks for an environment without one aren't built. */
  readonly account: string;
  readonly region: string;
  readonly productName: string;
  readonly sites: { readonly coach: SiteConfig; readonly family: SiteConfig };
  /**
   * The domain SES sends from, verified in the zone of the same name. Undefined while
   * undecided (production's sending domain: owner, 2026-11-16, decide later).
   */
  readonly emailDomain?: { readonly name: string; readonly zoneId?: string };
  /** Production keeps its data when a stack is deleted; dev's teardown deletes everything. */
  readonly retainData: boolean;
  /** Ask search engines not to index the sites (dev is not indexed). */
  readonly noindex: boolean;
  /**
   * The Content Security Policy (I17): `report-only` while it's proved (the browser reports what it would block, and
   * blocks nothing), then `enforce`.
   */
  readonly csp: 'report-only' | 'enforce';
  /** ADR-MASTER §12: the weekly unpaid reminder lists lessons unpaid longer than this; passed to the job as an environment variable. */
  readonly unpaidThresholdDays: number;
  /** ADR-MASTER §19: alarms and the up-check, on in production; in dev only to prove they fire (`-c alarms=on`). */
  readonly alarms: boolean;
  /** ADR-MASTER §17: wafEnabled (off deletes the ACL) and wafMode. */
  readonly waf: { readonly enabled: boolean; readonly mode: 'count' | 'block' };
  /** The deploy role trusts exactly this repository and GitHub environment. */
  /**
   * `repo` is the repository's name. `subjectRepo` is how GitHub names it in its OpenID Connect token's `sub`: the
   * repository uses immutable subjects, `<owner>@<owner ID>/<repo>@<repo ID>`, so a renamed or recreated repository with
   * the same name can't match (.3).
   */
  readonly github: { readonly repo: string; readonly subjectRepo: string; readonly environment: string };
  /**
   * The fixed pools of test accounts the account stack creates, on the
   * owner's test mailbox (a deploy-time setting, never in the repo). Undefined: none.
   */
  readonly testAccounts?: { readonly coaches: number; readonly clients: number };
  /** Serves the test accounts' page, with their shared password, on the coach website (test-accounts-page.ts). Dev only. */
  readonly testAccountsPage: boolean;
  /** The table is created by one import from the seed bucket. Dev only. */
  readonly seedImport: boolean;
  /**
   * I11: the database gate tests run against this environment's real table and tenant roles,
   * through `<prefix>-gate-test`, a role the owner signs into, which the tenant roles trust. Dev only.
   */
  readonly gateTest: boolean;
  /**
   * Batch 28c: where support-admin's change log goes. `own`: a trail and log bucket in this environment's app stack,
   * deleted with it (dev; owner, 2026-12-08). Undefined: neither the trail nor support-admin yet (production, until the
   * central log bucket in the data-loading stack exists).
   */
  readonly supportTrail?: 'own';
  /**
   * The test email receiver for the end-to-end flows (docs/specs/mvp/end-to-end-flows.md): SES stores mail for
   * `domain` in a bucket that deletes it after 2 days, and the flows read that bucket through a role that trusts the
   * GitHub environment `githubEnvironment` alone. `domain` is `emailDomain`'s own name or under it. Undefined: none.
   */
  readonly testMail?: { readonly domain: string; readonly githubEnvironment: string };
}

const productName = 'BladeBook';
const githubRepo = 'jessicamvega6/bladebook';
// GitHub's IDs for the owner (167584982) and the repository (1315357281): `gh api repos/jessicamvega6/bladebook`.
const githubSubjectRepo = 'jessicamvega6@167584982/bladebook@1315357281';

export const dev: EnvConfig = {
  envName: 'dev',
  account: '793581837527', // bladebook-dev
  region: 'us-east-1',
  productName,
  // Owner, 2026-11-16: production is app.bladebook.org (coach) and family.bladebook.org
  // (family); dev mirrors them inside the dev.bladebook.org zone, delegated from Cloudflare.
  sites: {
    coach: { host: 'app.dev.bladebook.org', zoneName: 'dev.bladebook.org', appRoots: ['/rinkside/', '/'] },
    family: { host: 'family.dev.bladebook.org', zoneName: 'dev.bladebook.org', appRoots: ['/'] },
  },
  // Dev never leaves the SES sandbox (ADR-MASTER §19).
  emailDomain: { name: 'dev.bladebook.org' },
  retainData: false,
  noindex: true,
  // I17 (ADR-MASTER section 1): report-only until a click-through of every page reported nothing: the three sign-in
  // screens on 2026-11-20, every signed-in page of both websites and rinkside on 2026-12-03 (G-49). Enforced since.
  csp: 'enforce',
  // ADR-MASTER §17: off in dev by default; turned on in block mode to rehearse.
  unpaidThresholdDays: 7,
  alarms: false,
  waf: { enabled: false, mode: 'block' },
  github: { repo: githubRepo, subjectRepo: githubSubjectRepo, environment: 'dev' },
  // Three to five coaches, about ten families.
  testAccounts: { coaches: 3, clients: 10 },
  testAccountsPage: true,
  seedImport: true,
  gateTest: true,
  supportTrail: 'own',
  // Its own GitHub environment, which holds no secrets: a flows run never sees the deploy's settings.
  testMail: { domain: 'e2e.dev.bladebook.org', githubEnvironment: 'dev-e2e' },
};

export const prod: EnvConfig = {
  envName: 'prod',
  account: '', // not created yet
  region: 'us-east-1',
  productName,
  // Each is its own subdomain delegated from Cloudflare to a zone in the production account.
  sites: {
    coach: { host: 'app.bladebook.org', zoneName: 'app.bladebook.org', appRoots: ['/rinkside/', '/'] },
    family: { host: 'family.bladebook.org', zoneName: 'family.bladebook.org', appRoots: ['/'] },
  },
  emailDomain: undefined,
  retainData: true,
  noindex: false,
  csp: 'enforce',
  // ADR-MASTER §17: count mode for the first two weeks, then block.
  unpaidThresholdDays: 7,
  alarms: true,
  waf: { enabled: true, mode: 'count' },
  github: { repo: githubRepo, subjectRepo: githubSubjectRepo, environment: 'production' },
  // Production's post-deploy check accounts, and its test mail subdomain, are settled when production is built.
  testAccountsPage: false,
  seedImport: false,
  gateTest: false,
};

export const environments: readonly EnvConfig[] = [dev, prod];

/** The one place the environment decides whether data survives a stack deletion. */
export function dataRemovalPolicy(cfg: EnvConfig): RemovalPolicy {
  return cfg.retainData ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;
}

/** Prefix for physical resource names: names carry the environment. */
export function resourcePrefix(cfg: EnvConfig): string {
  return `bladebook-${cfg.envName}`;
}
