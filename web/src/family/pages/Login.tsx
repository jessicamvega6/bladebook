/**
 * The family website's Log in and Forgot password (designs: client login, forgot-password, forgot-password-code;
 * FeatureDecriptions/C_Client Log In.md, C_Client Forgot Password.md). BladeBook's own forms, talking to Cognito from
 * the browser: the password and code go to Cognito only, never to api-client.
 *
 * A family changes its password through "Forgot/change password"; the family Profile has no Change password (I32).
 */
import { useState, type FormEvent } from 'react';
import { AuthFailure, familyAuth } from '../../shared/auth';
import { CodeInput, passwordOk, PasswordRules } from '../../shared/components/auth';
import { Banner, Button, Card, Field, Help } from '../../shared/components/harbor';
import { LegalLinks } from '../../shared/legal/Legal';
import { SUPPORT, SUPPORT_FORM, SUPPORT_FORM_HELP, SUPPORT_SENT, SupportFaq, SupportForm, SupportLink, SupportSent } from '../../shared/components/Support';
import { AuthShell } from '../components/Shells';

const message = (failure: unknown) => (failure instanceof Error ? failure.message : 'Something went wrong. Try again.');

/**
 * Beside the code step (design: client login-code). Any family can turn two-step sign-in on under Profile (Batch 35),
 * and an account that also coaches may have turned it on from the coach website: it's one setting.
 */
export const FAMILY_CODE_HELP = (
  <Help title="Lost your phone?">
    Two-step sign-in is on for your account, so BladeBook asks for a code after your password. Without the app you can’t log in. <a className="link" href={SUPPORT}>Ask BladeBook Support</a>: once they’ve checked it’s you, they turn two-step sign-in off so you can log in with your password.
  </Help>
);

export function Login({ onSignedIn, onVerify, notice, noticeTone = 'info' }: {
  onSignedIn: () => void;
  /** Green after a password change (design: login), otherwise information. */
  noticeTone?: 'success' | 'info';
  /** An account whose email was never verified: sign-up's verify step, with a new code sent. */
  onVerify: (email: string) => void;
  notice?: string;
}) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Two-step sign-in is on: the password was right, and Cognito wants the app's code (Batch 33; design: login-code). */
  const [codeStep, setCodeStep] = useState(false);
  const [code, setCode] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !pw) { setError('Enter your email and password.'); return; }
    setBusy(true);
    setError('');
    try {
      const next = await familyAuth().signIn(email, pw);
      if (next === 'confirm-email') {
        await familyAuth().resendSignUpCode(email).catch(() => undefined);
        onVerify(email.trim());
      } else if (next === 'code') {
        setCode('');
        setCodeStep(true);
      } else {
        onSignedIn();
      }
    } catch (err) {
      setError(message(err));
      setPw('');
    } finally {
      setBusy(false);
    }
  };

  const backToPassword = (why = '') => { setCodeStep(false); setCode(''); setPw(''); setError(why); };
  const submitCode = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) { setError('Type the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError('');
    try {
      await familyAuth().confirmSignInCode(code);
      onSignedIn();
    } catch (err) {
      if (err instanceof AuthFailure && err.code === 'SIGN_IN_EXPIRED') backToPassword(err.message);
      else { setError(message(err)); setCode(''); }
    } finally {
      setBusy(false);
    }
  };

  if (codeStep) {
    return (
      <AuthShell right={<>Not you? <a className="link" href="#/login" onClick={(event) => { event.preventDefault(); backToPassword(); }}>Log in as someone else</a></>} aside={FAMILY_CODE_HELP}>
        <Card>
          <form onSubmit={submitCode} noValidate>
            <h1 className="h1">Enter your sign-in code</h1>
            <p className="lede">Open your authenticator app and type the 6-digit code it shows for <b>BladeBook</b>.</p>
            {error && <Banner tone="danger">{error}</Banner>}
            <CodeInput value={code} onChange={setCode} />
            <Button type="submit" block lg disabled={busy}>Log in</Button>
            <p className="fine center"><button type="button" className="link" onClick={() => backToPassword()}>Back to log in</button></p>
          </form>
        </Card>
      </AuthShell>
    );
  }

  return (
    <AuthShell aside={
      <Help title="First time here?">
        You need a code from your coach to sign up. <a className="link" href="#/signup">Sign up with a coach code</a>.
      </Help>}>
      <Card>
        <form className="ac-login" onSubmit={submit} noValidate>
          <h1 className="h1">Log in</h1>
          <p className="lede">Book lessons and see your skaters’ schedule.</p>
          {notice && <Banner tone={noticeTone}>{notice}</Banner>}
          {error && <Banner tone="danger">{error}</Banner>}
          <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" />
          <Field label="Password" type="password" reveal value={pw} onChange={setPw} autoComplete="current-password" placeholder="••••••••" />
          <div className="fine"><a className="link" href="#/forgot">Forgot/change password</a></div>
          <Button type="submit" block lg disabled={busy}>Log in</Button>
          <SupportLink />
          <LegalLinks />
        </form>
      </Card>
    </AuthShell>
  );
}

/** BladeBook Support's three signed-out pages on the family website (Batch 28b; design: client screens-support). */
export function FamilySupport({ route, onSent }: { route: string; onSent: () => void }) {
  const back = <a className="link" href="#/login">Back to log in</a>;
  if (route === SUPPORT_FORM) {
    return <AuthShell ctx="BladeBook Support" right={back} aside={SUPPORT_FORM_HELP}><SupportForm side="family" onSent={onSent} /></AuthShell>;
  }
  if (route === SUPPORT_SENT) {
    return <AuthShell ctx="BladeBook Support" right={back}><SupportSent side="family" /></AuthShell>;
  }
  return <AuthShell ctx="BladeBook Support" right={back}><SupportFaq side="family" /></AuthShell>;
}

/** Two steps on one page: email a code, then the code and a new password. "Email me a code" answers the same either way. */
export function Forgot({ onDone }: { onDone: (notice: string) => void }) {
  const [step, setStep] = useState<0 | 1>(0);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (again: boolean) => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setError('Enter the email you log in with.'); return; }
    setBusy(true);
    setError('');
    try {
      await familyAuth().forgotPassword(email);
      setStep(1);
      setFlash(again ? 'We sent a new code. The one before no longer works.' : '');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const set = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) { setError('Enter the 6-digit code from the email.'); return; }
    if (!passwordOk(pw)) { setError('Use a password that meets every rule below.'); return; }
    setBusy(true);
    setError('');
    try {
      await familyAuth().confirmForgotPassword(email, code, pw);
      onDone('Password changed. Log in with your new password.');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell right={<>Remembered it? <a className="link" href="#/login">Log in</a></>}
      aside={<Help title="No email?">Check spam for a message from BladeBook. The code goes to the email you log in with.</Help>}>
      <Card>
        {step === 0 ? (
          <form onSubmit={(event) => { event.preventDefault(); void send(false); }} noValidate>
            <h1 className="h1">Reset your password</h1><p className="lede">We’ll email a 6-digit code to the address you log in with.</p>
            {error && <Banner tone="danger">{error}</Banner>}
            <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" />
            <Button type="submit" block lg disabled={busy}>Email me a code</Button>
            <p className="fine center"><a className="link" href="#/login">Back to log in</a></p>
          </form>
        ) : (
          <form onSubmit={set} noValidate>
            <h1 className="h1">Enter the code and a new password</h1>
            <p className="lede">We sent a code to <b>{email.trim()}</b>. It expires in an hour.</p>
            {flash && <Banner tone="success">{flash}</Banner>}
            {error && <Banner tone="danger">{error}</Banner>}
            <CodeInput value={code} onChange={setCode} />
            <Field label="New password" type="password" reveal value={pw} onChange={setPw} autoComplete="new-password" placeholder="At least 8 characters" />
            <PasswordRules password={pw} />
            <Button type="submit" block lg disabled={busy}>Set new password</Button>
            <p className="fine center">
              <button type="button" className="link" onClick={() => void send(true)} disabled={busy}>Send a new code</button>
              {' · '}<a className="link" href="#/login">Back to log in</a>
            </p>
          </form>
        )}
      </Card>
    </AuthShell>
  );
}
