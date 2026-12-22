/**
 * Two-step sign-in on the family's Profile (Batch 35; ADR-MASTER §2, amended 2026-12-03; design: client/screens-mfa.js):
 * the shared row (shared/components/TwoStep.tsx) with the family website's sign-in and words. Optional, as for coaches.
 *
 * Rulings (owner, 2026-12-21): turning it off asks for the password and a code, as the coach's does; Profile doesn't
 * say when it was turned on; and the third wrong password in a row in these boxes signs the family out (I33), each box
 * warning that several do. The family website has no other password box, so the count is these boxes' alone.
 *
 * It belongs to the Cognito account, so for a family who also coaches it's one setting: the words say so.
 */
import type { ApiError } from '../../shared/api/client';
import { familyAuth } from '../../shared/auth';
import { checkPasswordAgain } from '../../shared/components/passwordAgain';
import { TwoStepRow, type TwoStepSite } from '../../shared/components/TwoStep';

/** What Log in says after the third wrong password. */
export const SIGNED_OUT_WRONG_PASSWORDS_MESSAGE = 'You were signed out after too many wrong passwords.';

const FAMILY_SITE: TwoStepSite = {
  auth: familyAuth,
  isOn: () => familyAuth().mfaOn().catch(() => false),
  changed: () => undefined,
  passwordAgain: (email, password, code) => checkPasswordAgain(familyAuth(), SIGNED_OUT_WRONG_PASSWORDS_MESSAGE, email, password, code),
  words: {
    off: 'Optional. Ask for a code from an app on your phone as well as your password, so nobody can log in with your password alone.',
    turnOnIntro: 'Each time you log in, you’ll type your password and then a 6-digit code from an app on your phone.',
    turnOnNote: 'Also a coach on BladeBook? It’s the same setting there: your coach website will ask for the code too.',
    turnOffNote: 'Also a coach on BladeBook? This turns it off on your coach website too. Turning it on again gives you a new code to add.',
    wrongPasswords: 'Warning: several wrong passwords will sign you out.',
  },
};

/** The family's Signing in row: Off with Turn on, or On with Turn off. */
export function FamilyTwoStepRow({ email, onFlash, onSignedOut }: { email: string; onFlash: (message: string) => void; onSignedOut: (error: ApiError) => void }) {
  return <TwoStepRow site={FAMILY_SITE} email={email} onFlash={onFlash} onSignedOut={onSignedOut} />;
}
