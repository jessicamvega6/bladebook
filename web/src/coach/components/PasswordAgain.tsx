/**
 * Entering the password again on the coach website (ADR-023 d4, d6). Two places ask: a schedule save past 15 minutes
 * (*Confirm it's you*, pages/Schedule.tsx) and the 60-minute sign-in running out (*Stay signed in*, below; Batch 20).
 * Both follow one rule: a wrong password leaves the coach signed in as before, edits and all, but the third in a row
 * signs them out, edits lost (owner, I33): several wrong passwords suggest it isn't the coach.
 *
 * With two-step sign-in on (Batch 28a), the same box asks for the authenticator code too: one box, both answers
 * (design: schedule.html's reauthBox). A wrong code isn't a wrong password, so it isn't counted.
 */
import { useEffect, useState, type FormEvent } from 'react';
import type { ApiError } from '../../shared/api/client';
import { coachAuth } from '../../shared/auth';
import { checkPasswordAgain, type PasswordCheck } from '../../shared/components/passwordAgain';
import { Banner, Button, Dialog, Field } from '../../shared/components/harbor';
import { CodeField } from '../../shared/components/TwoStep';

/** Whether two-step sign-in is on, asked of Cognito once per page load; Profile → Account sets it when it changes. */
let mfaKnown: Promise<boolean> | null = null;
export function setMfaOn(on: boolean): void { mfaKnown = Promise.resolve(on); }
export function forgetMfa(): void { mfaKnown = null; }
export function mfaStatus(): Promise<boolean> {
  mfaKnown ??= coachAuth().mfaOn().catch(() => { mfaKnown = null; return false; });
  return mfaKnown;
}
/** For the password boxes: true when they must ask for the code as well. Until Cognito answers, false. */
export function useMfaOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void mfaStatus().then((isOn) => { if (live) setOn(isOn); });
    return () => { live = false; };
  }, []);
  return on;
}

export { CodeField };
export { SIGNED_OUT_WRONG_PASSWORDS, WRONG_PASSWORDS_ALLOWED } from '../../shared/components/passwordAgain';

/** What every password box warns, never singling out the last try (I33). */
export const WRONG_PASSWORDS_WARNING = 'Warning: several wrong passwords will sign you out, and your changes won’t be saved.';

/** What Log in says after the third wrong password. */
const SIGNED_OUT = 'You were signed out after too many wrong passwords. Your changes weren’t saved.';

/** The password again on the coach website: the shared check (shared/components/passwordAgain.ts) with coachAuth. */
export function passwordAgain(email: string, password: string, code?: string): Promise<PasswordCheck> {
  return checkPasswordAgain(coachAuth(), SIGNED_OUT, email, password, code);
}

const plural = (count: number) => `${count} minute${count === 1 ? '' : 's'}`;

/**
 * *Stay signed in* (ADR-023 d6, amended 2026-12-01; no Harbor design, it borrows Confirm it's you's look). `warn`: the last 5 minutes, with
 * *Not now*. `over`: the 60 have run out, or a request was refused with "sign in again"; the page behind it stays, and
 * *Log out* signs out. Either way the password signs in afresh, restarting the 60 minutes.
 */
export function StaySignedIn({ email, stage, minutes, onSignedIn, onClose, onLogOut, onSignedOut }: {
  email: string; stage: 'warn' | 'over'; minutes: number;
  onSignedIn: () => void; onClose: () => void; onLogOut: () => void; onSignedOut: (error: ApiError) => void;
}) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const mfa = useMfaOn();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) { setError('Enter your password.'); return; }
    if (mfa && code.length !== 6) { setError('Type the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError('');
    const check = await passwordAgain(email, password, mfa ? code : undefined);
    setBusy(false);
    setPassword('');
    setCode('');
    if (check.ok) onSignedIn();
    else if ('out' in check) onSignedOut(check.out);
    else setError(check.message);
  };
  const warn = stage === 'warn';
  return (
    <Dialog onClose={onClose} labelledBy="stay-title">
      <form onSubmit={submit} noValidate>
        <h2 className="h2" id="stay-title">{warn ? 'Stay signed in?' : 'Sign in again'}</h2>
        <p className="muted">
          {warn
            ? `Your sign-in runs out in ${plural(Math.max(1, minutes))}. Enter your password to stay signed in. Your changes are kept.`
            : 'Your sign-in has run out. Enter your password to carry on. Your changes are kept.'}
        </p>
        {error && <Banner tone="danger">{error}</Banner>}
        <Field label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password"
          hint={`For ${email}`} />
        {mfa && <CodeField value={code} onChange={setCode} />}
        <p className="fine">{WRONG_PASSWORDS_WARNING}</p>
        <div className="actions">
          {warn
            ? <Button variant="secondary" onClick={onClose}>Not now</Button>
            : <Button variant="secondary" onClick={onLogOut}>Log out</Button>}
          <Button type="submit" disabled={busy}>{warn ? 'Stay signed in' : 'Sign in again'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
