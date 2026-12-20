/**
 * The only file that imports Amplify (ADR-023, amended 2026-11-12): its Auth module, pinned to an exact version, signing
 * in with Secure Remote Password (SRP), so the password never leaves the browser, not even to Cognito. Everything
 * else uses the `Auth` interface in ./index.ts, and the tests mock that, not Amplify.
 *
 * Passwords and codes go from here to Cognito only, never to `api-coach` or `api-client` (ADR-023 d11); the APIs see
 * only the tokens Cognito returns: the ID token, and the access token they check with Cognito (amended 2026-11-25).
 */
import { Amplify } from 'aws-amplify';
import {
  autoSignIn,
  confirmResetPassword,
  confirmSignIn,
  confirmSignUp,
  fetchAuthSession,
  fetchMFAPreference,
  resendSignUpCode,
  resetPassword,
  setUpTOTP,
  signIn,
  signOut,
  signUp,
  updateMFAPreference,
  updatePassword,
  verifyTOTPSetup,
} from 'aws-amplify/auth';
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito';
import type { Tokens } from '../api/client';
import type { Auth, SignInOptions, SignInResult } from './index';
import { loadConfig, type Site } from './config';
import { failure, toCodeFailure, toFailure } from './errors';
import { TabStorage } from './storage';

const SRP = 'USER_SRP_AUTH' as const;

/** The authenticator app's code: BladeBook's one second factor (Batch 28a; ADR-MASTER §2). */
const TOTP_STEP = 'CONFIRM_SIGN_IN_WITH_TOTP_CODE';
/** Cognito's other second factors, which BladeBook doesn't turn on: a plain message if one ever appears. */
const OTHER_MFA_STEPS = new Set([
  'CONTINUE_SIGN_IN_WITH_TOTP_SETUP', 'CONFIRM_SIGN_IN_WITH_SMS_CODE',
  'CONFIRM_SIGN_IN_WITH_EMAIL_CODE', 'CONTINUE_SIGN_IN_WITH_MFA_SELECTION', 'CONTINUE_SIGN_IN_WITH_MFA_SETUP_SELECTION',
  'CONTINUE_SIGN_IN_WITH_EMAIL_SETUP',
]);
/**
 * The note `auth-post-confirmation` reads on a sign-in to add this website's group (Batch 33). Its key and value are
 * PostConfirmation.java's NOTE_KEY and NOTE_VALUE; keep the three the same.
 */
const ADD_OTHER_SIDE = { addOtherSide: 'yes' } as const;

/** The name the authenticator app lists the account under. */
const APP_NAME = 'BladeBook';

function step(next: { signInStep: string }): SignInResult {
  if (next.signInStep === 'DONE') return 'done';
  if (next.signInStep === 'CONFIRM_SIGN_UP') return 'confirm-email';
  if (next.signInStep === TOTP_STEP) return 'code';
  if (OTHER_MFA_STEPS.has(next.signInStep)) throw failure('MFA');
  if (next.signInStep === 'RESET_PASSWORD') throw failure('RESET_REQUIRED');
  throw failure('OTHER');
}

export function cognitoAuth(site: Site): Auth {
  const storage = new TabStorage();
  let configured: Promise<void> | null = null;
  // The last tokens handed out: kept while a sign-in again is staged, so requests already in flight still carry them.
  let last: Tokens | null = null;
  let staging = false;
  // The note of the sign-in under way, for its code step: Cognito may run the trigger after either answer, so both
  // carry it (Batch 33). Each new sign-in sets it afresh.
  let note: { clientMetadata: typeof ADD_OTHER_SIDE } | undefined;

  const ready = (): Promise<void> => {
    configured ??= loadConfig(site).then((config) => {
      Amplify.configure({
        Auth: { Cognito: { userPoolId: config.userPoolId, userPoolClientId: config.appClientId, loginWith: { email: true } } },
      });
      // Tab storage, set explicitly: never Amplify's default, localStorage (ADR-023, 2026-11-12).
      cognitoUserPoolsTokenProvider.setKeyValueStorage(storage);
    }).catch((error: unknown) => {
      configured = null;
      throw error;
    });
    return configured;
  };

  const call = async <T>(fn: () => Promise<T>): Promise<T> => {
    await ready();
    try {
      return await fn();
    } catch (error) {
      throw toFailure(error);
    }
  };

  const tokens = async (forceRefresh = false): Promise<Tokens | null> => {
    if (staging) return last;
    await ready();
    try {
      const sessionTokens = (await fetchAuthSession({ forceRefresh })).tokens;
      const id = sessionTokens?.idToken?.toString();
      const access = sessionTokens?.accessToken?.toString();
      last = id && access ? { id, access } : null;
    } catch {
      last = null;
    }
    return last;
  };
  const idToken = async (forceRefresh = false): Promise<string | null> => (await tokens(forceRefresh))?.id ?? null;

  const auth: Auth = {
    ready,
    idToken: () => idToken(),
    tokens: () => tokens(),
    refresh: () => idToken(true),

    async signIn(email, password, options?: SignInOptions) {
      note = options?.addOtherSide ? { clientMetadata: ADD_OTHER_SIDE } : undefined;
      return call(async () => {
        // A sign-in left in this tab (another account, an expired one) mustn't block a new one.
        await signOut().catch(() => undefined);
        const result = await signIn({ username: email.trim(), password, options: { authFlowType: SRP, ...note } });
        return step(result.nextStep);
      });
    },

    async signUp(email, password) {
      await call(() => signUp({
        username: email.trim(),
        password,
        options: { userAttributes: { email: email.trim() }, autoSignIn: { authFlowType: SRP } },
      }));
    },

    async confirmSignUp(email, code) {
      await call(async () => {
        const result = await confirmSignUp({ username: email.trim(), confirmationCode: code });
        // The account is confirmed and auth-post-confirmation has given it its group (ADR-023 d10); signing in now
        // gets tokens that carry it. On a reload the password is gone, so the person logs in instead.
        if (result.nextStep.signUpStep === 'COMPLETE_AUTO_SIGN_IN') step((await autoSignIn()).nextStep);
      });
    },

    async resendSignUpCode(email) {
      await call(() => resendSignUpCode({ username: email.trim() }));
    },

    async forgotPassword(email) {
      await call(() => resetPassword({ username: email.trim() }));
    },

    async confirmForgotPassword(email, code, newPassword) {
      await call(() => confirmResetPassword({ username: email.trim(), confirmationCode: code, newPassword }));
    },

    async changePassword(oldPassword, newPassword) {
      await call(() => updatePassword({ oldPassword, newPassword }));
    },

    async confirmPassword(email, password, code) {
      // Signing in again (ADR-023 d4): staged, so a wrong password or code leaves this tab signed in as it was. With
      // two-step sign-in on, the box took the code with the password (one box, both answers; Batch 28a).
      await ready();
      staging = true;
      storage.stage();
      try {
        const result = await signIn({ username: email.trim(), password, options: { authFlowType: SRP } });
        if (step(result.nextStep) === 'code') {
          if (!code) throw failure('WRONG_MFA_CODE');
          let done;
          try {
            done = await confirmSignIn({ challengeResponse: code.trim() });
          } catch (error) {
            throw toCodeFailure(error);
          }
          if (step(done.nextStep) !== 'done') throw failure('OTHER');
        }
        storage.commit();
      } catch (error) {
        storage.discard();
        throw toFailure(error);
      } finally {
        staging = false;
      }
      await idToken();
    },

    async confirmSignInCode(code) {
      await ready();
      try {
        const result = await confirmSignIn({ challengeResponse: code.trim(), ...(note && { options: note }) });
        if (step(result.nextStep) !== 'done') throw failure('OTHER');
      } catch (error) {
        throw toCodeFailure(error);
      }
    },

    async mfaOn() {
      return call(async () => ((await fetchMFAPreference()).enabled ?? []).includes('TOTP'));
    },

    async startMfa(email) {
      return call(async () => {
        const setup = await setUpTOTP();
        return { key: setup.sharedSecret, uri: setup.getSetupUri(APP_NAME, email.trim()).toString() };
      });
    },

    async finishMfa(code) {
      await ready();
      try {
        await verifyTOTPSetup({ code: code.trim() });
      } catch (error) {
        throw toCodeFailure(error, true);
      }
      await call(() => updateMFAPreference({ totp: 'PREFERRED' }));
    },

    async turnOffMfa() {
      await call(() => updateMFAPreference({ totp: 'DISABLED' }));
    },

    async signOut() {
      last = null;
      await ready().catch(() => undefined);
      // Amplify revokes the refresh token at Cognito first and only then clears the tab, without waiting for the clear;
      // a page left in between stayed signed in (found in the 2026-11-20 check). So: wait for the revoke, at most
      // 3 seconds (offline it never comes), then clear the tab's sign-in ourselves.
      await Promise.race([signOut().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 3000))]);
      await storage.clear();
    },
  };
  return auth;
}
