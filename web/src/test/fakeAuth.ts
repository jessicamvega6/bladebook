/**
 * Test code only: a stand-in for the sign-in interface (shared/auth), so the tests exercise the forms and the apps
 * without Amplify or Cognito (ADR-023, amended 2026-11-12: "tests mock the interface, not Amplify"). Registered for
 * every test in setup.ts. Each website's sign-in keeps its own state, like the real ones.
 *
 * Rules, so tests can reach each answer Cognito gives:
 * - the password `wrong` is refused; an email in `unconfirmed` gets `confirm-email`;
 * - sign-up refuses an email in `taken`; the code `123456` is right, any other is wrong;
 * - every sign-in makes a token carrying the email, readable by emailFromToken;
 * - two-step sign-in (Batch 28a): an email in `mfa` answers 'code' after its password, and the app's right code is
 *   `654321` (MFA_CODE); turning it on gives the key `TESTKEY` and needs the same code.
 * - groups (Batch 33): a token carries `cognito:groups`, the website's own group unless `groups` says otherwise; a
 *   sign-in with `addOtherSide` adds the website's group, as auth-post-confirmation does, once the last step is done.
 */
import type { Auth } from '../shared/auth';
import { failure } from '../shared/auth/errors';

/** The authenticator app's right code in tests. */
export const MFA_CODE = '654321';

export interface FakeAuth extends Auth {
  token: string | null;
  calls: string[];
  taken: Set<string>;
  unconfirmed: Set<string>;
  /** Emails with two-step sign-in on. */
  mfa: Set<string>;
  /** An account's Cognito groups, when not just this website's own (Batch 33). */
  groups: Map<string, string[]>;
  /** Starts the test signed in, as a tab that already was; `at` is when the password was entered (default now). */
  signedInAs(email: string, at?: number): string;
  reset(): void;
}

let tokenCount = 0;

/**
 * An ID token's shape, with the email and `auth_time` (when the password was entered, in seconds) in its claims (not
 * signed: the tests' APIs are fetch mocks).
 */
export function tokenFor(email: string, at = Date.now(), groups?: string[]): string {
  tokenCount += 1;
  return `h.${btoa(JSON.stringify({ email, auth_time: Math.floor(at / 1000), n: tokenCount, 'cognito:groups': groups }))}.s`;
}

const emailOf = (token: string): string => {
  try { return (JSON.parse(atob(token.split('.')[1]!)) as { email?: string }).email ?? ''; } catch { return ''; }
};

function fake(ownGroup: 'Coach' | 'Client'): FakeAuth {
  // A log-in waiting for its code (and whether it carries the note), and a turn-on waiting for its first code.
  let pending: string | null = null;
  let pendingNote = false;
  let settingUp: string | null = null;
  const groupsOf = (email: string) => auth.groups.get(email) ?? [ownGroup];
  const tokenOf = (email: string, at?: number) => tokenFor(email, at, groupsOf(email));
  // What auth-post-confirmation does with the note: the website's group, added to whatever the account has.
  const addOwnGroup = (email: string) => {
    if (!groupsOf(email).includes(ownGroup)) auth.groups.set(email, [...groupsOf(email), ownGroup]);
  };
  const auth: FakeAuth = {
    token: null,
    calls: [],
    taken: new Set(),
    unconfirmed: new Set(),
    mfa: new Set(),
    groups: new Map(),
    signedInAs(email, at) {
      auth.token = tokenOf(email, at);
      return auth.token;
    },
    reset() {
      auth.token = null;
      auth.calls = [];
      auth.taken = new Set();
      auth.unconfirmed = new Set();
      auth.mfa = new Set();
      auth.groups = new Map();
      pending = null;
      pendingNote = false;
      settingUp = null;
    },
    async ready() { /* nothing to load */ },
    async idToken() { return auth.token; },
    // The access token is the ID token's stand-in with a marker, so a test can tell the two headers apart.
    async tokens() { return auth.token ? { id: auth.token, access: `access.${auth.token}` } : null; },
    // A fresh token carries the account's groups as they are now.
    async refresh() {
      if (auth.token) auth.token = tokenOf(emailOf(auth.token));
      return auth.token;
    },
    async signIn(email, password, options) {
      const note = !!options?.addOtherSide;
      auth.calls.push(`signIn ${email}${note ? ' +addOtherSide' : ''}`);
      if (password === 'wrong') throw failure('WRONG_PASSWORD');
      if (auth.unconfirmed.has(email.trim())) return 'confirm-email';
      if (auth.mfa.has(email.trim())) { pending = email.trim(); pendingNote = note; return 'code'; }
      if (note) addOwnGroup(email.trim());
      auth.token = tokenOf(email.trim());
      return 'done';
    },
    async signUp(email) {
      auth.calls.push(`signUp ${email}`);
      if (auth.taken.has(email.trim())) throw failure('EMAIL_TAKEN');
      auth.unconfirmed.add(email.trim());
    },
    async confirmSignUp(email, code) {
      auth.calls.push(`confirmSignUp ${email} ${code}`);
      if (code !== '123456') throw failure('WRONG_CODE');
      auth.unconfirmed.delete(email.trim());
      auth.token = tokenOf(email.trim());
    },
    async resendSignUpCode(email) { auth.calls.push(`resendSignUpCode ${email}`); },
    async forgotPassword(email) { auth.calls.push(`forgotPassword ${email}`); },
    async confirmForgotPassword(email, code) {
      auth.calls.push(`confirmForgotPassword ${email} ${code}`);
      if (code !== '123456') throw failure('WRONG_CODE');
    },
    async changePassword(oldPassword) {
      auth.calls.push('changePassword');
      if (oldPassword === 'wrong') throw failure('WRONG_PASSWORD');
    },
    async confirmPassword(email, password, code) {
      auth.calls.push(`confirmPassword ${email}${code ? ` ${code}` : ''}`);
      if (password === 'wrong') throw failure('WRONG_PASSWORD');
      if (auth.mfa.has(email) && code !== MFA_CODE) throw failure('WRONG_MFA_CODE');
      auth.token = tokenOf(email);
    },
    async confirmSignInCode(code) {
      auth.calls.push(`confirmSignInCode ${code}${pendingNote ? ' +addOtherSide' : ''}`);
      if (!pending) throw failure('SIGN_IN_EXPIRED');
      if (code !== MFA_CODE) throw failure('WRONG_MFA_CODE');
      if (pendingNote) addOwnGroup(pending);
      auth.token = tokenOf(pending);
      pending = null;
      pendingNote = false;
    },
    async mfaOn() {
      return !!auth.token && auth.mfa.has(emailOf(auth.token));
    },
    async startMfa(email) {
      auth.calls.push(`startMfa ${email}`);
      settingUp = email;
      return { key: 'TESTKEY', uri: `otpauth://totp/BladeBook:${encodeURIComponent(email)}?secret=TESTKEY&issuer=BladeBook` };
    },
    async finishMfa(code) {
      auth.calls.push(`finishMfa ${code}`);
      if (code !== MFA_CODE) throw failure('WRONG_SETUP_CODE');
      if (settingUp) auth.mfa.add(settingUp);
      settingUp = null;
    },
    async turnOffMfa() {
      const email = auth.token ? emailOf(auth.token) : '';
      auth.calls.push(`turnOffMfa ${email}`);
      auth.mfa.delete(email);
    },
    async signOut() {
      auth.calls.push('signOut');
      auth.token = null;
    },
  };
  return auth;
}

export const fakes = { coach: fake('Coach'), family: fake('Client') };
