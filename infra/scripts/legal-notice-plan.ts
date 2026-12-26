// What the notice of a change to the terms or a privacy policy decides, apart from any AWS call: who gets it, whether
// its date is far enough away, how fast it may go, and what a second run still has to send (legal-notice.ts).

export type LegalDocument = 'terms' | 'privacy-coach' | 'privacy-family';

/** One version in legal-versions.json. `notice` is there when accounts must be emailed about it. */
export interface PublishedVersion {
  readonly version: string;
  readonly effectiveDate: string;
  readonly notice?: { readonly changes: string[] };
}

export interface PoolUser {
  readonly Username: string;
  readonly Enabled?: boolean;
  readonly UserStatus?: string;
  readonly Attributes?: { Name: string; Value: string }[];
}

/** One login. A coach who is also a parent is one login with both. */
export interface Account {
  readonly sub: string;
  readonly email: string;
  readonly coach: boolean;
}

export const NOTICE_DAYS = 30;
/** The share of the day's SES sends a notice may use: lesson emails come out of the same allowance. */
const DAILY_SHARE = 0.8;

const DAY = 24 * 60 * 60 * 1000;
export const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / DAY;

/** The version to tell accounts about, or an error that says why there is nothing to send. */
export function versionToAnnounce(versions: PublishedVersion[], version: string, today: string): PublishedVersion & { notice: { changes: string[] } } {
  const found = versions.find((candidate) => candidate.version === version);
  if (!found) throw new Error(`no version ${version}. Published: ${versions.map((candidate) => candidate.version).join(', ')}`);
  if (!found.notice?.changes.length) {
    throw new Error(`version ${version} has no "notice" in legal-versions.json, so accounts aren't emailed about it`);
  }
  const days = daysBetween(today, found.effectiveDate);
  if (days < NOTICE_DAYS) {
    throw new Error(`version ${version} takes effect on ${found.effectiveDate}, ${days} days from today: accounts must be told at least ${NOTICE_DAYS} days before`);
  }
  return { ...found, notice: found.notice };
}

/** Who a notice is for: every login for the terms, a website's own logins for its privacy policy. One entry per login. */
export function accountsFor(document: LegalDocument, coaches: PoolUser[], families: PoolUser[]): Account[] {
  const coachNames = new Set(coaches.map((user) => user.Username));
  const users = document === 'terms' ? [...coaches, ...families] : document === 'privacy-coach' ? coaches : families;
  const accounts = new Map<string, Account>();
  for (const user of users) {
    const attribute = (name: string) => user.Attributes?.find((candidate) => candidate.Name === name)?.Value;
    const sub = attribute('sub');
    const email = attribute('email');
    if (user.Enabled === false || user.UserStatus === 'UNCONFIRMED' || !sub || !email) continue;
    accounts.set(sub, { sub, email, coach: document === 'terms' ? coachNames.has(user.Username) : document === 'privacy-coach' });
  }
  return [...accounts.values()];
}

export interface SendQuota { Max24HourSend: number; MaxSendRate: number; SentLast24Hours: number }

/** How many may go today, how long to wait between two, and how many more days the rest need. */
export function pace(quota: SendQuota, toSend: number): { today: number; waitMs: number; moreDays: number } {
  const waitMs = Math.ceil(2000 / Math.max(quota.MaxSendRate, 0.1)); // half the rate, which lesson emails share
  if (quota.Max24HourSend < 0) return { today: toSend, waitMs, moreDays: 0 }; // SES's "no daily limit"
  const daily = Math.max(1, Math.floor(quota.Max24HourSend * DAILY_SHARE));
  const today = Math.min(toSend, Math.max(0, Math.floor(daily - quota.SentLast24Hours)));
  return { today, waitMs, moreDays: Math.ceil((toSend - today) / daily) };
}

export interface RunResult {
  sent: number;
  failed: { email: string; reason: string }[];
  /** Why the run ended before everyone was tried; undefined when it didn't. */
  stopped?: string;
}

/**
 * Emails each account in turn and records it as soon as SES accepts the email, so a run that stops carries on where it
 * was. An account SES refuses is listed and not recorded, so the next run tries it again.
 */
export async function run(accounts: Account[], steps: {
  send: (account: Account) => Promise<string>;
  record: (account: Account, messageId: string) => Promise<void>;
  wait: () => Promise<void>;
  stopAsked: () => boolean;
}): Promise<RunResult> {
  const result: RunResult = { sent: 0, failed: [] };
  let failuresInARow = 0;
  for (const [index, account] of accounts.entries()) {
    if (steps.stopAsked()) return { ...result, stopped: 'you stopped it' };
    if (index > 0) await steps.wait();
    let messageId: string;
    try {
      messageId = await steps.send(account);
    } catch (error) {
      result.failed.push({ email: account.email, reason: (error as Error).message });
      failuresInARow += 1;
      if (failuresInARow === 3) return { ...result, stopped: 'three emails in a row were refused' };
      continue;
    }
    failuresInARow = 0;
    result.sent += 1;
    try {
      await steps.record(account, messageId);
    } catch (error) {
      return { ...result, stopped: `${account.email} was emailed but couldn't be recorded (${(error as Error).message}); the next run emails them again` };
    }
  }
  return result;
}
