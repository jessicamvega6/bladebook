/**
 * Batch 33: one account on both websites (FeatureDecriptions/Coach Who Is Also a Parent.md; ADR-023 d10, amended
 * 2026-11-30; designs: client/screens-other-side, coach/screens-other-side). Someone logs in on the website their account
 * isn't for yet; its API answers 403 and, instead of logging them out, the website asks whether they're also signing up
 * on this side.
 *
 * - **No** logs out with the API's reason, as before.
 * - **Yes** asks for the password once more and logs in again with the note (`addOtherSide`), and with the code too
 *   when two-step sign-in is on. `auth-post-confirmation` then adds this website's group; the website takes a fresh
 *   token and opens its sign-up.
 *
 * The question shows only after a correct password (and code), so it tells someone guessing emails nothing. There's no
 * link to the other website (owner, 2026-11-26). The email can't be changed: it's the account already signed in.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { AuthFailure, type Auth } from '../auth';
import { CodeInput } from './auth';
import { Banner, Button, Card, Field, Help, Icon } from './harbor';

/** A website's sign-in shell: both websites' have these props (family AuthShell, coach WizardShell). */
export type OtherSideShell = (props: { ctx?: string; right?: ReactNode; aside?: ReactNode; children: ReactNode }) => ReactNode;

/** The words of each website's question, from its Harbor design. `site` is the website asking. */
const WORDS = {
  family: {
    ctx: 'For families',
    question: 'Are you a coach also signing up for BladeBook as a skater?',
    has: 'which has a coach account. This website is for families booking lessons.',
    yes: 'type your password once more, then add your coach codes and your skaters, like any family.',
    same: 'Same email and password here and on your coach website. Your coach account doesn’t change.',
    yesButton: 'Yes, sign up as a skater',
    help: <Help title="Booking with yourself?">Add your own coach code at the next step. Your skater then waits for your approval on the Students page, like any other family’s.</Help>,
    again: 'To add a family side to your account, BladeBook logs you in once more.',
    emailLabel: 'Email',
    pwHint: 'The password you use on your coach website.',
  },
  coach: {
    ctx: 'For coaches',
    question: 'Are you a skater or parent also signing up for BladeBook as a coach?',
    has: 'which has a family account. This website is for coaches.',
    yes: 'type your password once more, then set up how families reach and pay you.',
    same: 'Same email and password here and on your family website. Your family account doesn’t change.',
    yesButton: 'Yes, sign up as a coach',
    help: <Help title="Your own skaters">Families booking with you never see that you also have a family account. If your own skater takes lessons with you, add your coach code on your family website and approve them like any student.</Help>,
    again: 'To add a coach side to your account, BladeBook logs you in once more.',
    emailLabel: 'Login email',
    pwHint: 'The password you use on your family website.',
  },
} as const;

const message = (failure: unknown) => (failure instanceof Error ? failure.message : 'Something went wrong. Try again.');

export function OtherSide({ site, email, auth, Shell, codeHelp, onNo, onAdded }: {
  /** The website asking: `family` asks a coach, `coach` asks a family. */
  site: 'family' | 'coach';
  /** The login email of the account signed in. */
  email: string;
  auth: Auth;
  Shell: OtherSideShell;
  /** Beside the code step: the website's own *Lost your phone?* help. */
  codeHelp?: ReactNode;
  /** No, or Log out instead: log out with the API's reason. */
  onNo: () => void;
  /** Signed in again with the note: take a fresh token, which now carries this website's group. */
  onAdded: () => void;
}) {
  const words = WORDS[site];
  const [step, setStep] = useState<'ask' | 'again' | 'code'>('ask');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const again = async (event: FormEvent) => {
    event.preventDefault();
    if (!pw) { setError('Enter your password.'); return; }
    setBusy(true);
    setError('');
    try {
      const next = await auth.signIn(email, pw, { addOtherSide: true });
      if (next === 'code') { setCode(''); setStep('code'); }
      else if (next === 'done') onAdded();
      else setError(message(null));
    } catch (failure) {
      setError(message(failure));
      setPw('');
    } finally {
      setBusy(false);
    }
  };

  const confirmCode = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) { setError('Type the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError('');
    try {
      await auth.confirmSignInCode(code);
      onAdded();
    } catch (failure) {
      if (failure instanceof AuthFailure && failure.code === 'SIGN_IN_EXPIRED') { setStep('again'); setPw(''); }
      setError(message(failure));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const logOutInstead = <p className="fine center"><button type="button" className="link" onClick={onNo}>Log out instead</button></p>;

  if (step === 'code') {
    return (
      <Shell ctx={words.ctx} right="" aside={codeHelp}>
        <Card>
          <form onSubmit={confirmCode} noValidate>
            <h1 className="h1">Enter your sign-in code</h1>
            <p className="lede">Open your authenticator app and type the 6-digit code it shows for <b>BladeBook</b>.</p>
            {error && <Banner tone="danger">{error}</Banner>}
            <CodeInput value={code} onChange={setCode} />
            <Button type="submit" block lg disabled={busy}>Continue</Button>
            {logOutInstead}
          </form>
        </Card>
      </Shell>
    );
  }

  if (step === 'again') {
    return (
      <Shell ctx={words.ctx} right="">
        <Card>
          <form onSubmit={again} noValidate>
            <h1 className="h1">Type your password again</h1>
            <p className="lede">{words.again}</p>
            {error && <Banner tone="danger">{error}</Banner>}
            <div className="field"><label className="label" htmlFor="os-email">{words.emailLabel}</label><input id="os-email" className="ctl" value={email} disabled readOnly /></div>
            <Field label="Password" type="password" reveal value={pw} onChange={setPw} autoComplete="current-password" placeholder="••••••••" hint={words.pwHint} />
            <Button type="submit" block lg disabled={busy}>Continue</Button>
            {logOutInstead}
          </form>
        </Card>
      </Shell>
    );
  }

  return (
    <Shell ctx={words.ctx} right="" aside={words.help}>
      <Card>
        <div className="os-icon"><Icon name="users" size={24} /></div>
        <h1 className="h1">{words.question}</h1>
        <p className="lede">You logged in as <b>{email}</b>, {words.has}</p>
        <ul className="os-list">
          <li><Icon name="check" /><span><b>Yes</b>: {words.yes}</span></li>
          <li><Icon name="lock" /><span>{words.same}</span></li>
        </ul>
        <div className="os-btns">
          <Button variant="secondary" lg onClick={onNo}>No, log out</Button>
          <Button lg iconRight="arrowR" onClick={() => { setError(''); setStep('again'); }}>{words.yesButton}</Button>
        </div>
      </Card>
    </Shell>
  );
}
