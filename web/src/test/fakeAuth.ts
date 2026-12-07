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
  /** Starts the test signed in, as a tab that already was; `at` is when the password was entered (default now). */
  signedInAs(email: string, at?: number): string;
  reset(): void;
}

let n = 0;

/**
 * An ID token's shape, with the email and `auth_time` (when the password was entered, in seconds) in its claims (not
 * signed: the tests' APIs are fetch mocks).
 */
export function tokenFor(email: string, at = Date.now()): string {
  n += 1;
  return `h.${btoa(JSON.stringify({ email, auth_time: Math.floor(at / 1000), n }))}.s`;
}

const emailOf = (token: string): string => {
  try { return (JSON.parse(atob(token.split('.')[1]!)) as { email?: string }).email ?? ''; } catch { return ''; }
};

function fake(): FakeAuth {
  // A log-in waiting for its code, and a turn-on waiting for its first code.
  let pending: string | null = null;
  let settingUp: string | null = null;
  const a: FakeAuth = {
    token: null,
    calls: [],
    taken: new Set(),
    unconfirmed: new Set(),
    mfa: new Set(),
    signedInAs(email, at) {
      a.token = tokenFor(email, at);
      return a.token;
    },
    reset() {
      a.token = null;
      a.calls = [];
      a.taken = new Set();
      a.unconfirmed = new Set();
      a.mfa = new Set();
      pending = null;
      settingUp = null;
    },
    async ready() { /* nothing to load */ },
    async idToken() { return a.token; },
    // The access token is the ID token's stand-in with a marker, so a test can tell the two headers apart.
    async tokens() { return a.token ? { id: a.token, access: `access.${a.token}` } : null; },
    async refresh() { return a.token; },
    async signIn(email, password) {
      a.calls.push(`signIn ${email}`);
      if (password === 'wrong') throw failure('WRONG_PASSWORD');
      if (a.unconfirmed.has(email.trim())) return 'confirm-email';
      if (a.mfa.has(email.trim())) { pending = email.trim(); return 'code'; }
      a.token = tokenFor(email.trim());
      return 'done';
    },
    async signUp(email) {
      a.calls.push(`signUp ${email}`);
      if (a.taken.has(email.trim())) throw failure('EMAIL_TAKEN');
      a.unconfirmed.add(email.trim());
    },
    async confirmSignUp(email, code) {
      a.calls.push(`confirmSignUp ${email} ${code}`);
      if (code !== '123456') throw failure('WRONG_CODE');
      a.unconfirmed.delete(email.trim());
      a.token = tokenFor(email.trim());
    },
    async resendSignUpCode(email) { a.calls.push(`resendSignUpCode ${email}`); },
    async forgotPassword(email) { a.calls.push(`forgotPassword ${email}`); },
    async confirmForgotPassword(email, code) {
      a.calls.push(`confirmForgotPassword ${email} ${code}`);
      if (code !== '123456') throw failure('WRONG_CODE');
    },
    async changePassword(oldPassword) {
      a.calls.push('changePassword');
      if (oldPassword === 'wrong') throw failure('WRONG_PASSWORD');
    },
    async confirmPassword(email, password, code) {
      a.calls.push(`confirmPassword ${email}${code ? ` ${code}` : ''}`);
      if (password === 'wrong') throw failure('WRONG_PASSWORD');
      if (a.mfa.has(email) && code !== MFA_CODE) throw failure('WRONG_MFA_CODE');
      a.token = tokenFor(email);
    },
    async confirmSignInCode(code) {
      a.calls.push(`confirmSignInCode ${code}`);
      if (!pending) throw failure('SIGN_IN_EXPIRED');
      if (code !== MFA_CODE) throw failure('WRONG_MFA_CODE');
      a.token = tokenFor(pending);
      pending = null;
    },
    async mfaOn() {
      return !!a.token && a.mfa.has(emailOf(a.token));
    },
    async startMfa(email) {
      a.calls.push(`startMfa ${email}`);
      settingUp = email;
      return { key: 'TESTKEY', uri: `otpauth://totp/BladeBook:${encodeURIComponent(email)}?secret=TESTKEY&issuer=BladeBook` };
    },
    async finishMfa(code) {
      a.calls.push(`finishMfa ${code}`);
      if (code !== MFA_CODE) throw failure('WRONG_SETUP_CODE');
      if (settingUp) a.mfa.add(settingUp);
      settingUp = null;
    },
    async turnOffMfa() {
      const email = a.token ? emailOf(a.token) : '';
      a.calls.push(`turnOffMfa ${email}`);
      a.mfa.delete(email);
    },
    async signOut() {
      a.calls.push('signOut');
      a.token = null;
    },
  };
  return a;
}

export const fakes = { coach: fake(), family: fake() };
