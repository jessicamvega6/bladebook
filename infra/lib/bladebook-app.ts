// Builds every stack for each environment that has an account. Shared by bin/ and the tests.

import { App, Tags, Validations } from 'aws-cdk-lib';
import nag from 'cdk-nag';
import { AppStack } from './app-stack.ts';
import { resourcePrefix } from './config.ts';
import type { EnvConfig } from './config.ts';
import { DeployAccessStack } from './deploy-access-stack.ts';
import { IdentityStack } from './identity-stack.ts';

export interface EnvStacks {
  readonly identity: IdentityStack;
  readonly app: AppStack;
  readonly deployAccess: DeployAccessStack;
}

export function addEnvironment(app: App, given: EnvConfig): EnvStacks {
  // Production with no email domain would send no email at all, every event and job still succeeding (2026-11-21).
  if (given.retainData && !given.emailDomain) {
    throw new Error(`${given.envName}: production sends email, so it needs emailDomain in lib/config.ts (Batch 29)`);
  }
  // The page shows working passwords: never where the data is real.
  if (given.retainData && given.testAccountsPage) {
    throw new Error(`${given.envName}: the test accounts page is for dev only (lib/config.ts, testAccountsPage)`);
  }
  const cfg = withAlarmsOverride(app, withWafOverride(app, given));
  const env = { account: cfg.account, region: cfg.region };
  const prefix = resourcePrefix(cfg);
  // I15: the owner's test mailbox is a deploy-time setting, never in the repo.
  const testMailbox = app.node.tryGetContext('testMailbox') as string | undefined;
  const identity = new IdentityStack(app, `${prefix}-identity`, { env, cfg, ...(testMailbox ? { testMailbox } : {}) });
  // I26: where pages go. Deploy-time settings, never in the repo.
  const pagePhone = app.node.tryGetContext('pagePhone') as string | undefined;
  const pageEmail = app.node.tryGetContext('pageEmail') as string | undefined;
  // Batch 28b: where BladeBook Support tickets are emailed. A deploy-time setting, never in the repo (public).
  const supportMailbox = app.node.tryGetContext('supportMailbox') as string | undefined;
  // Batch 28c: the owner's IAM Identity Center permission set, whose sessions may take on support-admin.
  const supportAdminPermissionSet = app.node.tryGetContext('supportAdminPermissionSet') as string | undefined;
  const appStack = new AppStack(app, `${prefix}-app`, {
    env,
    cfg,
    ...(pagePhone ? { pagePhone } : {}),
    ...(pageEmail ? { pageEmail } : {}),
    ...(supportMailbox ? { supportMailbox } : {}),
    ...(supportAdminPermissionSet ? { supportAdminPermissionSet } : {}),
    userPool: identity.userPool,
    coachAppClient: identity.coachClient,
    familyAppClient: identity.familyClient,
    ...(identity.seedBucket ? { seedBucket: identity.seedBucket } : {}),
    ...(identity.testAccountsPage ? { testAccountsPage: identity.testAccountsPage } : {}),
  });
  const deployAccess = new DeployAccessStack(app, `${prefix}-deploy-access`, { env, cfg });
  for (const stack of [identity, appStack, deployAccess]) {
    Tags.of(stack).add('project', 'bladebook');
    Tags.of(stack).add('environment', cfg.envName);
  }
  return { identity, app: appStack, deployAccess };
}

/**
 * ADR-MASTER §17: dev's firewall is off, and switched on to rehearse before launch and before releases that change the
 * API's routes or request shapes. `-c waf=block` (or `count`, or `off`) does that for one deploy. Production's firewall
 * is never off, so `off` is refused there.
 */
function withWafOverride(app: App, cfg: EnvConfig): EnvConfig {
  const waf = app.node.tryGetContext('waf') as string | undefined;
  if (waf === undefined) return cfg;
  if (waf === 'off') {
    if (cfg.retainData) throw new Error(`${cfg.envName}: the firewall is never off in production (ADR-MASTER §17)`);
    return { ...cfg, waf: { ...cfg.waf, enabled: false } };
  }
  if (waf !== 'block' && waf !== 'count') throw new Error(`waf must be block, count or off, not ${waf}`);
  return { ...cfg, waf: { enabled: true, mode: waf } };
}

/** ADR-MASTER §19: alarms in dev only to prove they fire, with `-c alarms=on` for one deploy; never off in production. */
function withAlarmsOverride(app: App, cfg: EnvConfig): EnvConfig {
  const setting = app.node.tryGetContext('alarms') as string | undefined;
  if (setting === undefined) return cfg;
  if (setting !== 'on' && setting !== 'off') throw new Error(`alarms must be on or off, not ${setting}`);
  if (setting === 'off' && cfg.retainData) {
    throw new Error(`${cfg.envName}: alarms live in production permanently (ADR-MASTER §19)`);
  }
  return { ...cfg, alarms: setting === 'on' };
}

/** cdk-nag's AWS Solutions rules run on every synth; a finding fails it. */
export function addSecurityChecks(app: App): void {
  Validations.of(app).addPlugins(new nag.AwsSolutionsChecks(app));
}
