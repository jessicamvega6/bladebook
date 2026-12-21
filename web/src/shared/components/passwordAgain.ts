/**
 * Entering the password again, on either website (ADR-023 d4, d6). One rule (owner, I33; families too, owner
 * 2026-12-21, Batch 35): a wrong password leaves the user signed in as before, but the third in a row signs them out,
 * since several wrong passwords suggest it isn't them. A wrong two-step sign-in code isn't a wrong password, so it
 * isn't counted.
 */
import { ApiError } from '../api/client';
import { AuthFailure, addWrongPassword, clearWrongPasswords, type Auth } from '../auth';

export const WRONG_PASSWORDS_ALLOWED = 3;
/** The 401 code each website shows on Log in after the third wrong password (each App's handleError). */
export const SIGNED_OUT_WRONG_PASSWORDS = 'WRONG_PASSWORDS';

export type PasswordCheck = { ok: true } | { ok: false; message: string } | { ok: false; out: ApiError };

/**
 * The password again, to Cognito from the browser (ADR-023 d11). Resolves when the user is signed in afresh; otherwise
 * says why: a message for the box, or the 401 to hand on after the third wrong password has signed them out
 * (`signedOutMessage` is what Log in then says). Wrong passwords in a row are counted in the tab's sign-in storage,
 * shared by every box on the website and kept across a reload; a right one starts again.
 */
export async function checkPasswordAgain(auth: Auth, signedOutMessage: string, email: string, password: string, code?: string): Promise<PasswordCheck> {
  try {
    await auth.confirmPassword(email, password, code);
  } catch (error) {
    if (error instanceof AuthFailure && error.code === 'WRONG_PASSWORD' && addWrongPassword() >= WRONG_PASSWORDS_ALLOWED) {
      clearWrongPasswords();
      await auth.signOut();
      return { ok: false, out: new ApiError(401, SIGNED_OUT_WRONG_PASSWORDS, signedOutMessage) };
    }
    return { ok: false, message: error instanceof Error ? error.message : 'Something went wrong. Try again.' };
  }
  clearWrongPasswords();
  return { ok: true };
}
