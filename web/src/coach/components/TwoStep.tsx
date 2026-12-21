/**
 * Two-step sign-in in the coach's Profile → Account (Batch 28a; I32; design: coach/screens-profile-mfa.js): the shared
 * row (shared/components/TwoStep.tsx) with the coach website's sign-in, its wrong-password count (I33, the same one as
 * *Confirm it's you* and *Stay signed in*) and its words. The words say "two-step sign-in", never "MFA": coaches are
 * the older users (fewest barriers wins).
 */
import type { ApiError } from '../../shared/api/client';
import { coachAuth } from '../../shared/auth';
import { TwoStepRow as SharedTwoStepRow, type TwoStepSite } from '../../shared/components/TwoStep';
import { mfaStatus, passwordAgain, setMfaOn, WRONG_PASSWORDS_WARNING } from './PasswordAgain';

const COACH_SITE: TwoStepSite = {
  auth: coachAuth,
  isOn: mfaStatus,
  changed: setMfaOn,
  passwordAgain,
  words: {
    off: 'Ask for a code from an app on your phone as well as your password, so nobody can log in with your password alone.',
    turnOnIntro: 'Each time you log in, you’ll type your password and then a 6-digit code from an app on your phone. The rinkside page asks for it too, and so does saving your schedule when you’ve been signed in a while.',
    turnOffNote: 'Afterwards you can remove BladeBook from the app. Turning it on again gives you a new code to add.',
    wrongPasswords: WRONG_PASSWORDS_WARNING,
  },
};

/** The row in the Signing in card: Off with Turn on, or On with Turn off. */
export function TwoStepRow({ email, onFlash, onSignedOut }: { email: string; onFlash: (message: string) => void; onSignedOut: (error: ApiError) => void }) {
  return <SharedTwoStepRow site={COACH_SITE} email={email} onFlash={onFlash} onSignedOut={onSignedOut} />;
}
