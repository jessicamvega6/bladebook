// Keeps a run under the firewall's limit on Cognito's sign-up and sign-in calls (infra/lib/firewall.ts,
// `rate-cognito-auth`: 10 per address every 5 minutes). Every browser in a run shares one address, and four sign-ups
// make more calls than that, so the run counts its own calls and waits before a step that would go over. It paces
// itself whether or not dev's firewall is switched on, so a run is the same either way and needs no way past the rule.

/** Cognito's calls the firewall counts, by their X-Amz-Target. The same list as the firewall's; an infra test compares them. */
export const COUNTED_OPERATIONS: readonly string[] = [
  'AWSCognitoIdentityProviderService.SignUp',
  'AWSCognitoIdentityProviderService.InitiateAuth',
  'AWSCognitoIdentityProviderService.RespondToAuthChallenge',
];

/** The most counted calls a run makes in any window: under the firewall's 10, since its count lags and is approximate. */
export const AUTH_BUDGET = 8;
/** The firewall's 5 minutes, and half a minute more for the lag. */
export const AUTH_WINDOW_MS = 330_000;

/** True for a request the firewall's rule counts: to Cognito's user pool endpoint, with one of the counted targets. */
export function isCounted(url: string, target: string | undefined): boolean {
  let host: string;
  try {
    host = new URL(url).host;
  } catch {
    return false;
  }
  return /^cognito-idp\.[a-z0-9-]+\.amazonaws\.com$/.test(host) && target !== undefined && COUNTED_OPERATIONS.includes(target);
}

export class AuthPacer {
  private calls: number[] = [];
  private readonly budget: number;
  private readonly windowMs: number;

  constructor(budget: number = AUTH_BUDGET, windowMs: number = AUTH_WINDOW_MS) {
    this.budget = budget;
    this.windowMs = windowMs;
  }

  /** One counted call was just sent. */
  record(now: number = Date.now()): void {
    this.calls.push(now);
  }

  /** Counted calls still inside the window. */
  recent(now: number = Date.now()): number {
    this.calls = this.calls.filter((sentAt) => now - sentAt < this.windowMs);
    return this.calls.length;
  }

  /** How long to wait before a step that makes up to `upcoming` counted calls; 0 when there's room now. */
  waitMs(upcoming: number, now: number = Date.now()): number {
    if (upcoming > this.budget) throw new Error(`a step of ${upcoming} sign-in calls can never fit a budget of ${this.budget}`);
    const inWindow = this.recent(now);
    const over = inWindow + upcoming - this.budget;
    if (over <= 0) return 0;
    // Room appears once the `over` oldest calls have left the window.
    return this.calls[over - 1]! + this.windowMs - now;
  }

  /** Waits until there's room for `upcoming` counted calls. */
  async room(upcoming: number): Promise<void> {
    for (let wait = this.waitMs(upcoming); wait > 0; wait = this.waitMs(upcoming)) {
      console.log(`pacing: ${this.recent()} sign-in calls in the last ${Math.round(this.windowMs / 60_000)} minutes; waiting ${Math.ceil(wait / 1000)} s`);
      await new Promise((resolve) => setTimeout(resolve, wait + 250));
    }
  }
}
