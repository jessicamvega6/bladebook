/**
 * The coach website's signed-out pages, BladeBook's own forms talking to Cognito from the browser (designs
 * login, forgot-password, forgot-password-code, signup-1-account and signup-2-verify; FeatureDecriptions/C_Coach Log In.md,
 * C_Coach Forgot Password.md, Coach Sign Up). Passwords and codes go to Cognito only, never to api-coach.
 *
 * Sign-up steps 1–2 are Cognito's: creating the account and verifying the login email with a 6-digit code. The names
 * from step 1 wait in this tab until step 3 sends them with the profile.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { AuthFailure, coachAuth } from '../../shared/auth';
import { CodeInput, passwordOk, PasswordRules } from '../../shared/components/auth';
import { Banner, Button, Card, Field, Help, Icon } from '../../shared/components/harbor';
import { SUPPORT, SUPPORT_FORM, SUPPORT_FORM_HELP, SUPPORT_SENT, SupportFaq, SupportForm, SupportLink, SupportSent } from '../../shared/components/Support';
import { AgreeBox, LegalLinks, NOT_AGREED } from '../../shared/legal/Legal';
import { currentAcceptance, sameAcceptance, type Acceptance } from '../../shared/legal/versions';
import { WizardShell } from '../components/Shells';
import { forgetMfa } from '../components/PasswordAgain';

export interface SignupNames { firstName: string; lastName: string }

const NAMES_KEY = 'bb.coach.signupNames';
const EMAIL_KEY = 'bb.coach.signupEmail';
const ACCEPTED_KEY = 'bb.coach.signupAccepted';

function kept(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    /* typed again if lost */
  }
}

/** Step 1's names, for step 3 (SignupBusiness). */
export function savedNames(): SignupNames {
  try {
    const raw = kept(NAMES_KEY);
    if (raw) return JSON.parse(raw) as SignupNames;
  } catch {
    /* nothing kept */
  }
  return { firstName: '', lastName: '' };
}

/**
 * What the box on step 1 agreed to, for step 3 to send. Null, so step 3 asks, when this tab has none for that login
 * email (the account was made elsewhere, or is a family adding the coach side) or a newer version is in force.
 */
export function savedAcceptance(loginEmail: string): Acceptance | null {
  try {
    const { email, ...accepted } = JSON.parse(kept(ACCEPTED_KEY) ?? '{}') as Acceptance & { email?: string };
    return email?.toLowerCase() === loginEmail.toLowerCase() && sameAcceptance(accepted, currentAcceptance('coach')) ? accepted : null;
  } catch {
    return null;
  }
}

const message = (error: unknown) =>
  (error instanceof AuthFailure || error instanceof Error ? error.message : 'Something went wrong. Try again.');
const emailOk = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());

const RINK_HELP = (
  <Help title="Checking in at the rink?">
    Use the BladeBook rinkside page on your phone. It signs in with the same email and password, and shows today’s lessons, attendance and cancelling.
  </Help>
);
const SIGNUP_LINK = <>New to BladeBook? <a className="link" href="#/signup">Create a coach account</a></>;
const LOGIN_LINK = <>Remembered it? <a className="link" href="#/login">Log in</a></>;
const HAVE_ACCOUNT = <>Already have an account? <a className="link" href="#/login">Log in</a></>;

/** *Lost your phone?* beside the code step (design: login-code), linking to BladeBook Support (Batch 28b). */
export const LOST_PHONE = (
  <Help title="Lost your phone?">
    Without the app you can’t log in. <a className="link" href={SUPPORT}>Ask BladeBook Support</a>: once they’ve checked it’s you, they turn two-step sign-in off so you can log in with your password and set it up again.
  </Help>
);

/** BladeBook Support's three signed-out pages on the coach website (Batch 28b; design: screens-support). */
export function CoachSupport({ route, onSent }: { route: string; onSent: () => void }) {
  const back = <a className="link" href="#/login">Back to log in</a>;
  if (route === SUPPORT_FORM) {
    return <WizardShell ctx="BladeBook Support" right={back} aside={SUPPORT_FORM_HELP}><SupportForm side="coach" onSent={onSent} /></WizardShell>;
  }
  if (route === SUPPORT_SENT) {
    return <WizardShell ctx="BladeBook Support" right={back}><SupportSent side="coach" /></WizardShell>;
  }
  return <WizardShell ctx="BladeBook Support" right={back}><SupportFaq side="coach" /></WizardShell>;
}

/** Log in (design: login, login-code). After five wrong passwords Cognito makes the coach wait a few minutes. */
export function Login({ notice, noticeTone = 'info', onSignedIn, onVerify }: {
  /** Shown above the fields: green after a password change or a verified email, otherwise information (design: login). */
  notice?: string; noticeTone?: 'success' | 'info'; onSignedIn: () => void; onVerify: (email: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Two-step sign-in is on: the password was right, and Cognito wants the app's code (Batch 28a). */
  const [codeStep, setCodeStep] = useState(false);
  const [code, setCode] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !pw) { setError('Enter your login email and password.'); return; }
    setBusy(true);
    setError('');
    try {
      const next = await coachAuth().signIn(email, pw);
      if (next === 'confirm-email') {
        keep(EMAIL_KEY, email.trim());
        await coachAuth().resendSignUpCode(email).catch(() => undefined);
        onVerify(email.trim());
      } else if (next === 'code') {
        setCode('');
        setCodeStep(true);
      } else {
        forgetMfa();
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
      await coachAuth().confirmSignInCode(code);
      forgetMfa();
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
      <WizardShell ctx="For coaches" right={<>Not you? <a className="link" href="#/login" onClick={(event) => { event.preventDefault(); backToPassword(); }}>Log in as someone else</a></>} aside={LOST_PHONE}>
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
      </WizardShell>
    );
  }
  return (
    <WizardShell ctx="For coaches" right={SIGNUP_LINK} aside={RINK_HELP}>
      <Card>
        <form onSubmit={submit} noValidate>
          <h1 className="h1">Log in</h1><p className="lede">Welcome back. Log in with your login email.</p>
          {notice && <Banner tone={noticeTone}>{notice}</Banner>}
          {error && <Banner tone="danger">{error}</Banner>}
          <Field label="Login email" type="email" value={email} onChange={setEmail} autoComplete="username" />
          <Field label="Password" type="password" reveal value={pw} onChange={setPw} autoComplete="current-password" placeholder="••••••••" />
          <div className="fine"><a className="link" href="#/forgot">Forgot your password?</a></div>
          <Button type="submit" block lg disabled={busy}>Log in</Button>
          <p className="fine center">Sign-in is handled by Amazon Cognito. After five wrong passwords, wait a few minutes before trying again.</p>
          <SupportLink />
          <LegalLinks />
        </form>
      </Card>
    </WizardShell>
  );
}

/** Forgot password (designs: forgot-password, forgot-password-code). The code goes to the login email. */
export function Forgot({ onDone }: { onDone: (notice: string) => void }) {
  const [step, setStep] = useState<0 | 1>(0);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (again: boolean) => {
    if (!emailOk(email)) { setError('Enter your login email.'); return; }
    setBusy(true);
    setError('');
    try {
      await coachAuth().forgotPassword(email);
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
      await coachAuth().confirmForgotPassword(email, code, pw);
      onDone('Password changed. Log in with your new password.');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const aside = (
    <Help title="No email?">Check spam for a message from BladeBook. The code goes to your <b>login</b> email, not your business email.</Help>
  );
  return (
    <WizardShell ctx="For coaches" right={LOGIN_LINK} aside={aside}>
      <Card>
        {step === 0 ? (
          <form onSubmit={(event) => { event.preventDefault(); void send(false); }} noValidate>
            <h1 className="h1">Reset your password</h1><p className="lede">We’ll email a 6-digit code to your login email.</p>
            {error && <Banner tone="danger">{error}</Banner>}
            <Field label="Login email" type="email" value={email} onChange={setEmail} autoComplete="username" />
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
    </WizardShell>
  );
}

const SETUP_HELP = (
  <aside className="help">
    <div className="help__title"><Icon name="info" size={16} />Setup takes four steps</div>
    <ol className="numlist">
      <li>Create your account</li><li>Verify your login email with a code</li><li>How families reach and pay you</li>
      <li>Confirm your business email <small>— skipped if it’s your login email</small></li>
    </ol>
    <div className="help__body">Then build your teaching week and share your coach code.</div>
  </aside>
);

/** Sign-up step 1, the account (design: signup-1-account). Cognito creates it and emails the code. */
export function SignupAccount({ onCreated }: { onCreated: (email: string) => void }) {
  const start = savedNames();
  const [firstName, setFirst] = useState(start.firstName);
  const [lastName, setLast] = useState(start.lastName);
  const [email, setEmail] = useState(kept(EMAIL_KEY) ?? '');
  const [pw, setPw] = useState('');
  const [accepted, setAccepted] = useState<Acceptance | null>(null);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const problems = {
    first: firstName.trim() ? '' : 'Enter your first name.',
    last: lastName.trim() ? '' : 'Enter your last name.',
    email: emailOk(email) ? '' : 'Enter the email you’ll log in with.',
    pw: passwordOk(pw) ? '' : 'Use a password that meets every rule below.',
    agree: accepted ? '' : NOT_AGREED,
  };
  const show = (problem: string) => (tried ? problem : '');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true);
    setError('');
    try {
      keep(NAMES_KEY, JSON.stringify({ firstName: firstName.trim(), lastName: lastName.trim() }));
      await coachAuth().signUp(email, pw);
      keep(EMAIL_KEY, email.trim());
      keep(ACCEPTED_KEY, JSON.stringify({ email: email.trim(), ...accepted }));
      onCreated(email.trim());
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <WizardShell step={0} right={HAVE_ACCOUNT} aside={SETUP_HELP}>
      <Card>
        <form onSubmit={submit} noValidate>
          <h1 className="h1">Start coaching on BladeBook</h1><p className="lede">Scheduling, lessons and payment reminders in one place.</p>
          {error && <Banner tone="danger">{error}</Banner>}
          <div className="grid2">
            <Field label="First name" value={firstName} onChange={setFirst} autoComplete="given-name" error={show(problems.first)} />
            <Field label="Last name" value={lastName} onChange={setLast} autoComplete="family-name" error={show(problems.last)} />
          </div>
          <div className="hint">Shown on your booking page and in every email families get.</div>
          <Field label="Login email" type="email" value={email} onChange={setEmail} autoComplete="username"
            hint="You’ll log in with this. Your morning email comes here." error={show(problems.email)} />
          <Field label="Password" type="password" reveal value={pw} onChange={setPw} autoComplete="new-password" placeholder="At least 8 characters" error={show(problems.pw)} />
          <PasswordRules password={pw} />
          <AgreeBox side="coach" accepted={accepted} onChange={setAccepted} error={show(problems.agree)} />
          <Button type="submit" block lg disabled={busy}>Create account</Button>
        </form>
      </Card>
    </WizardShell>
  );
}

/** The email the verify step is for: the one just signed up, or a log-in that hadn't verified yet. */
export function signupEmail(): string {
  return kept(EMAIL_KEY) ?? '';
}

/**
 * Sign-up step 2, verify the login email (design: signup-2-verify). Cognito confirms it; auth-post-confirmation adds the
 * Coach group; then the website signs in. In the same page load as step 1 that happens by itself; after a
 * reload the password is gone, so the coach logs in.
 */
export function SignupVerify({ email, onVerified, onLogIn }: {
  email: string; onVerified: () => void; onLogIn: (notice: string) => void;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [busy, setBusy] = useState(false);
  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) { setError('Enter the 6-digit code from the email.'); return; }
    setBusy(true);
    setError('');
    try {
      await coachAuth().confirmSignUp(email, code);
      keep(EMAIL_KEY, null);
      if (await coachAuth().refresh()) onVerified();
      else onLogIn('Your email is verified. Log in to finish setting up.');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    setBusy(true);
    setError('');
    try {
      await coachAuth().resendSignUpCode(email);
      setFlash('We sent a new code.');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const aside: ReactNode = (
    <Help title="Two emails, maybe one">
      <p><b>Login email</b>: private. You sign in with it; your morning email goes there. Verified now, with a code.</p>
      <p><b>Business email</b>: the reply address families see. Same as login? Already verified. Different? It gets its own link.</p>
    </Help>
  );
  return (
    <WizardShell step={1} aside={aside}>
      <Card className="card--center">
        <form onSubmit={verify} noValidate>
          <div className="mailicon"><Icon name="mail" size={26} /></div>
          <h1 className="h1 center">Check your email</h1>
          <p className="lede center">Enter the 6-digit code we sent to<br /><b>{email}</b></p>
          {flash && <Banner tone="success">{flash}</Banner>}
          {error && <Banner tone="danger">{error}</Banner>}
          <CodeInput value={code} onChange={setCode} />
          <Button type="submit" block lg disabled={busy}>Verify email</Button>
          <p className="fine center">
            <button type="button" className="link" onClick={() => void resend()} disabled={busy}>Resend code</button>
            {' · '}<a className="link" href="#/signup">Change email</a>
          </p>
        </form>
      </Card>
    </WizardShell>
  );
}
