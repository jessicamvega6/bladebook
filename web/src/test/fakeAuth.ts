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

let tokenCount = 0;

/**
 * An ID token's shape, with the email and `auth_time` (when the password was entered, in seconds) in its claims (not
 * signed: the tests' APIs are fetch mocks).
 */
export function tokenFor(email: string, at = Date.now()): string {
  tokenCount += 1;
  return `h.${btoa(JSON.stringify({ email, auth_time: Math.floor(at / 1000), n: tokenCount }))}.s`;
}

const emailOf = (token: string): string => {
  try { return (JSON.parse(atob(token.split('.')[1]!)) as { email?: string }).email ?? ''; } catch { return ''; }
};

function fake(): FakeAuth {
  // A log-in waiting for its code, and a turn-on waiting for its first code.
  let pending: string | null = null;
  let settingUp: string | null = null;
  const auth: FakeAuth = {
    token: null,
    calls: [],
    taken: new Set(),
    unconfirmed: new Set(),
    mfa: new Set(),
    signedInAs(email, at) {
      auth.token = tokenFor(email, at);
      return auth.token;
    },
    reset() {
      auth.token = null;
      auth.calls = [];
      auth.taken = new Set();
      auth.unconfirmed = new Set();
      auth.mfa = new Set();
      pending = null;
      settingUp = null;
    },
    async ready() { /* nothing to load */ },
    async idToken() { return auth.token; },
    // The access token is the ID token's stand-in with a marker, so a test can tell the two headers apart.
    async tokens() { return auth.token ? { id: auth.token, access: `access.${auth.token}` } : null; },
    async refresh() { return auth.token; },
    async signIn(email, password) {
      auth.calls.push(`signIn ${email}`);
      if (password === 'wrong') throw failure('WRONG_PASSWORD');
      if (auth.unconfirmed.has(email.trim())) return 'confirm-email';
      if (auth.mfa.has(email.trim())) { pending = email.trim(); return 'code'; }
      auth.token = tokenFor(email.trim());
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
      auth.token = tokenFor(email.trim());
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
      auth.token = tokenFor(email);
    },
    async confirmSignInCode(code) {
      auth.calls.push(`confirmSignInCode ${code}`);
      if (!pending) throw failure('SIGN_IN_EXPIRED');
      if (code !== MFA_CODE) throw failure('WRONG_MFA_CODE');
      auth.token = tokenFor(pending);
      pending = null;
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

export const fakes = { coach: fake(), family: fake() };
