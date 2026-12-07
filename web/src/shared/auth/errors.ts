/**
 * Cognito's answers, in BladeBook's words (ADR-023 d11; the log-in, sign-up and forgot-password feature files). A wrong
 * password and an email with no account get the same message ("Prevent user existence errors" is on), and nothing here
 * says which one it was.
 */
export class AuthFailure extends Error {
  constructor(readonly code: AuthFailureCode, message: string) {
    super(message);
    this.name = 'AuthFailure';
  }
}

export type AuthFailureCode =
  | 'WRONG_PASSWORD'
  | 'TOO_MANY'
  | 'EMAIL_TAKEN'
  | 'WEAK_PASSWORD'
  | 'WRONG_CODE'
  | 'CODE_EXPIRED'
  | 'NOT_CONFIRMED'
  | 'MFA'
  | 'WRONG_MFA_CODE'
  | 'WRONG_SETUP_CODE'
  | 'SIGN_IN_EXPIRED'
  | 'RESET_REQUIRED'
  | 'NETWORK'
  | 'OTHER';

const MESSAGES: Record<AuthFailureCode, string> = {
  WRONG_PASSWORD: 'That email and password don’t match. Check them and try again.',
  TOO_MANY: 'Too many tries. Wait a few minutes, then try again.',
  EMAIL_TAKEN: 'There’s already an account with this email. Log in instead, or use Forgot your password.',
  WEAK_PASSWORD: 'Use a password that meets every rule below.',
  WRONG_CODE: 'That code isn’t right. Check the email and try again.',
  CODE_EXPIRED: 'That code has expired. Send a new one.',
  NOT_CONFIRMED: 'Your email isn’t verified yet.',
  // A second factor this page can't take: the family website's Log in until Batch 33 (owner, 2026-12-07), or any
  // factor other than an authenticator app (BladeBook offers only that one, ADR-MASTER §2).
  MFA: 'This account uses two-step sign-in, which this page can’t take yet. Contact BladeBook support.',
  // Two-step sign-in (Batch 28a; design: coach/screens-profile-mfa.js and schedule.html's reauthBox).
  WRONG_MFA_CODE: 'That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.',
  WRONG_SETUP_CODE: 'That code didn’t match. Check you added BladeBook from this page, then type the newest code.',
  SIGN_IN_EXPIRED: 'That took too long. Log in again.',
  RESET_REQUIRED: 'This account needs a new password. Use Forgot your password to set one.',
  NETWORK: 'Can’t reach BladeBook. Check your connection and try again.',
  OTHER: 'Something went wrong. Try again.',
};

export function failure(code: AuthFailureCode, message = MESSAGES[code]): AuthFailure {
  return new AuthFailure(code, message);
}

/** Cognito's exception names (they arrive as the error's `name`), mapped to BladeBook's. */
const BY_NAME: Record<string, AuthFailureCode> = {
  NotAuthorizedException: 'WRONG_PASSWORD',
  UserNotFoundException: 'WRONG_PASSWORD',
  LimitExceededException: 'TOO_MANY',
  TooManyRequestsException: 'TOO_MANY',
  TooManyFailedAttemptsException: 'TOO_MANY',
  UsernameExistsException: 'EMAIL_TAKEN',
  AliasExistsException: 'EMAIL_TAKEN',
  InvalidPasswordException: 'WEAK_PASSWORD',
  CodeMismatchException: 'WRONG_CODE',
  ExpiredCodeException: 'CODE_EXPIRED',
  UserNotConfirmedException: 'NOT_CONFIRMED',
  PasswordResetRequiredException: 'RESET_REQUIRED',
  NetworkError: 'NETWORK',
};

/**
 * A failure while an authenticator code was being checked: a mismatch is the app's code, not an emailed one, and an
 * expired session means the 3 minutes Cognito allows after the password ran out.
 */
export function toCodeFailure(e: unknown, setup = false): AuthFailure {
  const name = (e as { name?: string } | null)?.name ?? '';
  const message = (e as { message?: string } | null)?.message ?? '';
  if (name === 'CodeMismatchException' || name === 'EnableSoftwareTokenMFAException') return failure(setup ? 'WRONG_SETUP_CODE' : 'WRONG_MFA_CODE');
  if (name === 'NotAuthorizedException' && /session/i.test(message)) return failure('SIGN_IN_EXPIRED');
  return toFailure(e);
}

export function toFailure(e: unknown): AuthFailure {
  if (e instanceof AuthFailure) return e;
  const name = (e as { name?: string } | null)?.name ?? '';
  const message = (e as { message?: string } | null)?.message ?? '';
  // Cognito says "Password attempts exceeded" as a NotAuthorizedException.
  if (name === 'NotAuthorizedException' && /attempts exceeded/i.test(message)) return failure('TOO_MANY');
  if (e instanceof TypeError) return failure('NETWORK');
  return failure(BY_NAME[name] ?? 'OTHER');
}
