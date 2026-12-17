/**
 * BladeBook's sign-in interface (ADR-023 d11 and its 2026-11-12 amendment). The websites use only this; ./cognito.ts is
 * the one file behind it that imports Amplify, so an upgrade, or another library, touches that file alone, and the tests
 * mock this module, not Amplify. Tokens stay in this browser tab (./storage.ts).
 *
 * Each website has its own app client (ADR-023 d9): the coach website and its rinkside page use `coachAuth`, the family
 * website `familyAuth`.
 */
import type { Tokens } from '../api/client';
import { cognitoAuth } from './cognito';

export { AuthFailure } from './errors';
export { addWrongPassword, clearWrongPasswords } from './storage';
export type { AuthFailureCode } from './errors';
export { failure as authFailure } from './errors';

/**
 * What a log-in needs next: nothing, the email's code (an account that never verified its email), or the code from the
 * authenticator app (two-step sign-in is on; Batch 28a), given to `confirmSignInCode`.
 */
export type SignInResult = 'done' | 'confirm-email' | 'code';

/**
 * Batch 33: a sign-in made after the person answers Yes to the other website's question (a coach adding the family side,
 * or a family adding the coach side). It carries a note that `auth-post-confirmation` reads to add this website's group;
 * the group comes from the app client, never from the note.
 */
export interface SignInOptions { addOtherSide?: boolean }

/** Turning two-step sign-in on: the key to type into the app, and the otpauth:// address its QR code holds. */
export interface MfaSetup { key: string; uri: string }

export interface Auth {
  /** Loads the website's sign-in settings (its `config.json`). The other calls wait for it themselves. */
  ready(): Promise<void>;
  /** The ID token, refreshed by Cognito when it has expired; null when no one is signed in. Says who is signed in. */
  idToken(): Promise<string | null>;
  /**
   * The ID and access tokens for the APIs, from the same session, refreshed together; null when no one is signed in.
   * The APIs ask Cognito with the access token whether the session is still signed in (ADR-023, amended 2026-11-25).
   */
  tokens(): Promise<Tokens | null>;
  /** A fresh ID token now: after the email is confirmed, so it carries the account's group (ADR-023 d10). */
  refresh(): Promise<string | null>;
  /** With `addOtherSide`, the note goes on the password's answer and on the code's, if one follows (Batch 33). */
  signIn(email: string, password: string, options?: SignInOptions): Promise<SignInResult>;
  /** Creates the account; Cognito emails a 6-digit code. */
  signUp(email: string, password: string): Promise<void>;
  /** Confirms the email with its code, then signs in (in the same page load as `signUp`). */
  confirmSignUp(email: string, code: string): Promise<void>;
  resendSignUpCode(email: string): Promise<void>;
  /** Emails a code to set a new password. Answers the same whether or not the email has an account. */
  forgotPassword(email: string): Promise<void>;
  confirmForgotPassword(email: string, code: string, newPassword: string): Promise<void>;
  /** Profile → Account's Change password (the coach's; a family uses forgot password, I32). */
  changePassword(oldPassword: string, newPassword: string): Promise<void>;
  /**
   * Signs in again with the password (ADR-023 d4), and the authenticator code when two-step sign-in is on. A wrong
   * password or code leaves the current sign-in as it was.
   */
  confirmPassword(email: string, password: string, code?: string): Promise<void>;
  signOut(): Promise<void>;

  // Two-step sign-in, by authenticator app (Batch 28a; ADR-MASTER §2; I32). Cognito's TOTP: no backup codes.
  /** The code after a log-in's password, when `signIn` answered 'code'. */
  confirmSignInCode(code: string): Promise<void>;
  /** Whether two-step sign-in is on for the signed-in account. */
  mfaOn(): Promise<boolean>;
  /** Starts turning it on: always a new key, so an old phone's codes never work again. */
  startMfa(email: string): Promise<MfaSetup>;
  /** Finishes turning it on with the app's first code; until then it stays off. */
  finishMfa(code: string): Promise<void>;
  /**
   * Turns it off. The box first signs in again with the password and a code (`confirmPassword`, owner 2026-12-07),
   * through the website's wrong-password count; Cognito itself needs only the session.
   */
  turnOffMfa(): Promise<void>;
}

let coach: Auth | null = null;
let family: Auth | null = null;

/** The coach website's sign-in, rinkside page included (ADR-023 d2). */
export function coachAuth(): Auth {
  return (coach ??= cognitoAuth('coach'));
}

/** The family website's sign-in. */
export function familyAuth(): Auth {
  return (family ??= cognitoAuth('family'));
}

/** A claim inside a token (display only; the APIs read claims from the verified token). */
function claims(token: string): Record<string, unknown> {
  try {
    const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * When the password was last entered, in milliseconds, from the token's `auth_time` (seconds); null when it has none.
 * For the coach website's warning before the 60 minutes run out (ADR-023 d6); the APIs check the verified claim.
 */
export function signedInAt(token: string): number | null {
  const at = claims(token).auth_time;
  return typeof at === 'number' ? at * 1000 : null;
}

/**
 * The account's Cognito groups inside a token (`Coach`, `Client`). Only for choosing what to show: the APIs check the
 * verified claim (ADR-023 d7). Batch 33 asks its question only of an account that has the other website's group.
 */
export function groupsFromToken(token: string): string[] {
  const groups = claims(token)['cognito:groups'];
  return Array.isArray(groups) ? groups.filter((group): group is string => typeof group === 'string') : [];
}

/** The login email inside a token. */
export function emailFromToken(token: string): string {
  const email = claims(token).email;
  return typeof email === 'string' ? email : '';
}
