/**
 * The sign-in interface's own file behind Amplify (./cognito.ts), with Amplify replaced: tokens stay in the tab, never
 * localStorage (ADR-023, amended 2026-11-12); every sign-in is SRP (d11); a wrong password when signing in again changes
 * nothing (d4); Cognito's answers come back in BladeBook's words.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { KEY_PREFIX, TabStorage, addWrongPassword, clearWrongPasswords, wrongPasswords } from './storage';

vi.unmock('./cognito');

const amplify = vi.hoisted(() => ({
  storage: null as null | { setItem(key: string, value: string): Promise<void>; getItem(key: string): Promise<string | null> },
  configure: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(async () => undefined),
  fetchAuthSession: vi.fn(),
  confirmSignIn: vi.fn(),
  fetchMFAPreference: vi.fn(),
  setUpTOTP: vi.fn(),
  verifyTOTPSetup: vi.fn(),
  updateMFAPreference: vi.fn(async () => undefined),
}));

vi.mock('aws-amplify', () => ({ Amplify: { configure: amplify.configure } }));
vi.mock('aws-amplify/auth/cognito', () => ({
  cognitoUserPoolsTokenProvider: { setKeyValueStorage: (storage: typeof amplify.storage) => { amplify.storage = storage; } },
}));
vi.mock('aws-amplify/auth', () => ({
  signIn: amplify.signIn,
  signOut: amplify.signOut,
  fetchAuthSession: amplify.fetchAuthSession,
  confirmSignIn: amplify.confirmSignIn,
  fetchMFAPreference: amplify.fetchMFAPreference,
  setUpTOTP: amplify.setUpTOTP,
  verifyTOTPSetup: amplify.verifyTOTPSetup,
  updateMFAPreference: amplify.updateMFAPreference,
  autoSignIn: vi.fn(), confirmResetPassword: vi.fn(), confirmSignUp: vi.fn(), resendSignUpCode: vi.fn(),
  resetPassword: vi.fn(), signUp: vi.fn(), updatePassword: vi.fn(),
}));

const KEY = `${KEY_PREFIX}client123.dana.idToken`;

/** Amplify's sign-in as it behaves: a right password writes the new tokens to the storage it was given. */
function signInWrites(token: string) {
  amplify.signIn.mockImplementation(async ({ password }: { password: string }) => {
    if (password === 'wrong') throw Object.assign(new Error('Incorrect username or password.'), { name: 'NotAuthorizedException' });
    await amplify.storage!.setItem(KEY, token);
    return { isSignedIn: true, nextStep: { signInStep: 'DONE' } };
  });
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ region: 'us-east-1', userPoolId: 'us-east-1_X', appClientId: 'client123' }))));
  amplify.fetchAuthSession.mockImplementation(async () => {
    const token = await amplify.storage!.getItem(KEY);
    return {
      tokens: token ? { idToken: { toString: () => token }, accessToken: { toString: () => `access-${token}` } } : undefined,
    };
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

async function auth() {
  vi.resetModules();
  const { cognitoAuth } = await import('./cognito');
  return cognitoAuth('coach');
}

test('it configures the website\'s own app client and keeps the tokens in this tab, never localStorage', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  expect(await authApi.signIn('dana@example.com', 'Right-pw1')).toBe('done');
  expect(amplify.configure).toHaveBeenCalledWith({
    Auth: { Cognito: { userPoolId: 'us-east-1_X', userPoolClientId: 'client123', loginWith: { email: true } } },
  });
  expect(amplify.storage?.constructor.name).toBe('TabStorage');
  expect(sessionStorage.getItem(KEY)).toBe('tok-1');
  expect(localStorage.length).toBe(0);
  expect(await authApi.idToken()).toBe('tok-1');
});

test('the APIs get both tokens of one session: the ID token and its access token (ADR-023, amended 2026-11-25)', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  expect(await authApi.tokens()).toBeNull();
  await authApi.signIn('dana@example.com', 'Right-pw1');
  expect(await authApi.tokens()).toEqual({ id: 'tok-1', access: 'access-tok-1' });
  await authApi.signOut();
  expect(await authApi.tokens()).toBeNull();
});

test('a session without an access token counts as signed out', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  await authApi.signIn('dana@example.com', 'Right-pw1');
  amplify.fetchAuthSession.mockImplementation(async () => ({ tokens: { idToken: { toString: () => 'tok-1' } } }));
  expect(await authApi.tokens()).toBeNull();
  expect(await authApi.idToken()).toBeNull();
});

test('every sign-in is Secure Remote Password, so the password never leaves the browser', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  await authApi.signIn('dana@example.com', 'Right-pw1');
  await authApi.confirmPassword('dana@example.com', 'Right-pw1');
  for (const [input] of amplify.signIn.mock.calls) expect(input.options).toEqual({ authFlowType: 'USER_SRP_AUTH' });
});

test('signing in again with a wrong password leaves the tab signed in as it was; a right one replaces the tokens', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  await authApi.signIn('dana@example.com', 'Right-pw1');

  signInWrites('tok-2');
  await expect(authApi.confirmPassword('dana@example.com', 'wrong')).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
  expect(sessionStorage.getItem(KEY)).toBe('tok-1');
  expect(await authApi.idToken()).toBe('tok-1');

  await authApi.confirmPassword('dana@example.com', 'Right-pw1');
  expect(sessionStorage.getItem(KEY)).toBe('tok-2');
  expect(await authApi.idToken()).toBe('tok-2');
  expect(amplify.signOut).toHaveBeenCalledTimes(1); // only the first log-in's clean start: signing in again never signs out
});

/** Two-step sign-in on: the password answers with the code step; the code (`654321`) writes the tokens. */
function signInWithCode(token: string) {
  amplify.signIn.mockImplementation(async ({ password }: { password: string }) => {
    if (password === 'wrong') throw Object.assign(new Error('Incorrect username or password.'), { name: 'NotAuthorizedException' });
    return { isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_TOTP_CODE' } };
  });
  amplify.confirmSignIn.mockImplementation(async ({ challengeResponse }: { challengeResponse: string }) => {
    if (challengeResponse === 'expire') throw Object.assign(new Error('Invalid session for the user, session is expired.'), { name: 'NotAuthorizedException' });
    if (challengeResponse !== '654321') throw Object.assign(new Error('Invalid code received for user'), { name: 'CodeMismatchException' });
    await amplify.storage!.setItem(KEY, token);
    return { isSignedIn: true, nextStep: { signInStep: 'DONE' } };
  });
}

test('two-step sign-in: the password asks for the app\'s code; a wrong code says so, a slow one starts again (Batch 28a)', async () => {
  signInWithCode('tok-1');
  const authApi = await auth();
  expect(await authApi.signIn('dana@example.com', 'Right-pw1')).toBe('code');
  await expect(authApi.confirmSignInCode('111111')).rejects.toMatchObject({ code: 'WRONG_MFA_CODE', message: 'That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.' });
  await expect(authApi.confirmSignInCode('expire')).rejects.toMatchObject({ code: 'SIGN_IN_EXPIRED', message: 'That took too long. Log in again.' });
  await authApi.confirmSignInCode(' 654321 ');
  expect(amplify.confirmSignIn).toHaveBeenLastCalledWith({ challengeResponse: '654321' });
  expect(await authApi.idToken()).toBe('tok-1');
});

test('a sign-in that adds the other side carries the note on every answer step, and only that sign-in (Batch 33)', async () => {
  const NOTE = { clientMetadata: { addOtherSide: 'yes' } };
  // Without two-step sign-in: the password's answer carries it.
  signInWrites('tok-1');
  let authApi = await auth();
  await authApi.signIn('dana@example.com', 'Right-pw1', { addOtherSide: true });
  expect(amplify.signIn).toHaveBeenLastCalledWith(
    { username: 'dana@example.com', password: 'Right-pw1', options: { authFlowType: 'USER_SRP_AUTH', ...NOTE } });
  // With it: the code's answer carries it too, since Cognito runs the trigger after the last step.
  signInWithCode('tok-2');
  authApi = await auth();
  expect(await authApi.signIn('dana@example.com', 'Right-pw1', { addOtherSide: true })).toBe('code');
  expect(amplify.signIn).toHaveBeenLastCalledWith(
    { username: 'dana@example.com', password: 'Right-pw1', options: { authFlowType: 'USER_SRP_AUTH', ...NOTE } });
  await authApi.confirmSignInCode('654321');
  expect(amplify.confirmSignIn).toHaveBeenLastCalledWith({ challengeResponse: '654321', options: NOTE });
  // The next, ordinary sign-in carries nothing, on either step.
  expect(await authApi.signIn('dana@example.com', 'Right-pw1')).toBe('code');
  expect(amplify.signIn).toHaveBeenLastCalledWith(
    { username: 'dana@example.com', password: 'Right-pw1', options: { authFlowType: 'USER_SRP_AUTH' } });
  await authApi.confirmSignInCode('654321');
  expect(amplify.confirmSignIn).toHaveBeenLastCalledWith({ challengeResponse: '654321' });
  // Signing in again before a save never adds a side.
  await authApi.confirmPassword('dana@example.com', 'Right-pw1', '654321');
  expect(JSON.stringify(amplify.signIn.mock.lastCall)).not.toContain('addOtherSide');
  expect(JSON.stringify(amplify.confirmSignIn.mock.lastCall)).not.toContain('addOtherSide');
});

test('the note is the one auth-post-confirmation reads (PostConfirmation.java)', async () => {
  const { readFileSync } = await import('node:fs');
  // Tests run from web/.
  const java = readFileSync(`${process.cwd()}/../backend/consumers/src/main/java/com/bladebook/consumers/handler/PostConfirmation.java`, 'utf8');
  expect(java).toContain('NOTE_KEY = "addOtherSide"');
  expect(java).toContain('NOTE_VALUE = "yes"');
});

test('signing in again with two-step sign-in on takes the code too; a wrong or missing code changes nothing', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  await authApi.signIn('dana@example.com', 'Right-pw1');
  signInWithCode('tok-2');
  await expect(authApi.confirmPassword('dana@example.com', 'Right-pw1', '111111'))
    .rejects.toMatchObject({ code: 'WRONG_MFA_CODE' });
  await expect(authApi.confirmPassword('dana@example.com', 'Right-pw1')).rejects.toMatchObject({ code: 'WRONG_MFA_CODE' });
  expect(await authApi.idToken()).toBe('tok-1');
  await authApi.confirmPassword('dana@example.com', 'Right-pw1', '654321');
  expect(await authApi.idToken()).toBe('tok-2');
});

test('turning it on: a new key and its otpauth address, then the first code; turning it off', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  await authApi.signIn('dana@example.com', 'Right-pw1');
  amplify.fetchMFAPreference.mockResolvedValue({ enabled: undefined });
  expect(await authApi.mfaOn()).toBe(false);
  amplify.setUpTOTP.mockResolvedValue({ sharedSecret: 'ABCDEFGH', getSetupUri: (app: string, who: string) => new URL(`otpauth://totp/${app}:${who}?secret=ABCDEFGH&issuer=${app}`) });
  expect(await authApi.startMfa(' dana@example.com ')).toEqual({ key: 'ABCDEFGH', uri: 'otpauth://totp/BladeBook:dana@example.com?secret=ABCDEFGH&issuer=BladeBook' });
  amplify.verifyTOTPSetup.mockRejectedValueOnce(Object.assign(new Error('Code mismatch'), { name: 'EnableSoftwareTokenMFAException' }));
  await expect(authApi.finishMfa('111111')).rejects.toMatchObject({ code: 'WRONG_SETUP_CODE' });
  expect(amplify.updateMFAPreference).not.toHaveBeenCalled();
  amplify.verifyTOTPSetup.mockResolvedValueOnce(undefined);
  await authApi.finishMfa('654321');
  expect(amplify.updateMFAPreference).toHaveBeenLastCalledWith({ totp: 'PREFERRED' });
  amplify.fetchMFAPreference.mockResolvedValue({ enabled: ['TOTP'], preferred: 'TOTP' });
  expect(await authApi.mfaOn()).toBe(true);
  await authApi.turnOffMfa();
  expect(amplify.updateMFAPreference).toHaveBeenLastCalledWith({ totp: 'DISABLED' });
});

test('a second factor BladeBook doesn\'t offer gets a plain message', async () => {
  amplify.signIn.mockResolvedValue({ isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_SMS_CODE' } });
  const authApi = await auth();
  await expect(authApi.signIn('dana@example.com', 'Right-pw1')).rejects.toMatchObject({ code: 'MFA' });
});

test('an account that never verified its email is sent to the code', async () => {
  amplify.signIn.mockResolvedValue({ isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_UP' } });
  const authApi = await auth();
  expect(await authApi.signIn('dana@example.com', 'Right-pw1')).toBe('confirm-email');
});

test('Cognito\'s answers in BladeBook\'s words; an unknown email reads like a wrong password', async () => {
  const { toFailure, AuthFailure: Failure } = await import('./errors');
  const named = (name: string, message = '') => Object.assign(new Error(message), { name });
  expect(toFailure(named('UserNotFoundException')).message).toBe(toFailure(named('NotAuthorizedException')).message);
  expect(toFailure(named('NotAuthorizedException', 'Password attempts exceeded')).code).toBe('TOO_MANY');
  expect(toFailure(named('UsernameExistsException')).code).toBe('EMAIL_TAKEN');
  expect(toFailure(named('CodeMismatchException')).code).toBe('WRONG_CODE');
  expect(toFailure(named('ExpiredCodeException')).code).toBe('CODE_EXPIRED');
  expect(toFailure(new TypeError('Failed to fetch')).code).toBe('NETWORK');
  expect(toFailure(named('SomethingNew'))).toBeInstanceOf(Failure);
  expect(toFailure(named('SomethingNew')).code).toBe('OTHER');
});

test('the tab storage: staged writes stay in memory until committed; clear removes only the sign-in\'s keys', async () => {
  const storage = new TabStorage();
  sessionStorage.setItem('bb.other', 'kept');
  await storage.setItem(KEY, 'a');
  storage.stage();
  expect(await storage.getItem(KEY)).toBeNull(); // staged, the sign-in sees no one signed in
  await storage.setItem(KEY, 'b');
  expect(sessionStorage.getItem(KEY)).toBe('a');
  storage.discard();
  expect(await storage.getItem(KEY)).toBe('a');
  storage.stage();
  await storage.setItem(KEY, 'c');
  storage.commit();
  expect(sessionStorage.getItem(KEY)).toBe('c');
  await storage.clear();
  expect(sessionStorage.getItem(KEY)).toBeNull();
  expect(sessionStorage.getItem('bb.other')).toBe('kept');
  expect(localStorage.length).toBe(0);
});

test('wrong passwords in a row are counted in this tab, next to the sign-in, and go with it (I33)', async () => {
  const storage = new TabStorage();
  expect(wrongPasswords()).toBe(0);
  expect(addWrongPassword()).toBe(1);
  expect(addWrongPassword()).toBe(2);
  expect(new TabStorage() && wrongPasswords()).toBe(2);           // a reload reads the same count
  expect(localStorage.length).toBe(0);
  clearWrongPasswords();                                           // a right password
  expect(wrongPasswords()).toBe(0);
  addWrongPassword();
  storage.stage();
  await storage.clear();                                                 // staged: the tab is left alone
  storage.discard();
  expect(wrongPasswords()).toBe(1);
  await storage.clear();                                                 // signing out
  expect(wrongPasswords()).toBe(0);
});

test('where the tab\'s storage refuses the count, the third wrong password still counts as the third (I33)', async () => {
  clearWrongPasswords();
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  try {
    expect(addWrongPassword()).toBe(1);
    expect(addWrongPassword()).toBe(2);
    expect(addWrongPassword()).toBe(3);
    clearWrongPasswords();
    expect(wrongPasswords()).toBe(0);
    addWrongPassword();
    await new TabStorage().clear();                                // signing out
    expect(wrongPasswords()).toBe(0);
  } finally {
    set.mockRestore();
    get.mockRestore();
  }
});

test('logging out clears this tab\'s sign-in even when Cognito never answers the revoke', async () => {
  signInWrites('tok-1');
  const authApi = await auth();
  await authApi.signIn('dana@example.com', 'Right-pw1');
  amplify.signOut.mockImplementation(() => new Promise(() => { /* offline: the revoke never answers */ }));
  vi.useFakeTimers();
  try {
    const out = authApi.signOut();
    await vi.advanceTimersByTimeAsync(3000);
    await out;
  } finally {
    vi.useRealTimers();
  }
  expect(sessionStorage.getItem(KEY)).toBeNull();
  expect(await authApi.idToken()).toBeNull();
});

test('signedInAt reads auth_time (seconds) from a token as milliseconds; a token without it, or not a token, gives null', async () => {
  const { signedInAt } = await import('./index');
  const token = (claims: object) => `h.${btoa(JSON.stringify(claims))}.s`;
  expect(signedInAt(token({ email: 'dana@gmail.com', auth_time: 1_796_140_800 }))).toBe(1_796_140_800_000);
  expect(signedInAt(token({ email: 'dana@gmail.com' }))).toBeNull();
  expect(signedInAt('not-a-token')).toBeNull();
});
