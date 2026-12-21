/**
 * Two-step sign-in on Profile, on either website: the coach's Profile → Account (Batch 28a; I32; design:
 * coach/screens-profile-mfa.js) and the family's Profile (Batch 35; design: client/screens-mfa.js). The words say
 * "two-step sign-in", never "MFA". Each website passes its own sign-in, its wrong-password check and the few words
 * that differ (`TwoStepSite`); the steps are the same.
 *
 * Turning it on: the password (through the website's wrong-password count, I33), then a new key from Cognito shown as a
 * QR code and as text, then the app's first code; only that code turns it on. Turning it off: the password and a code,
 * checked by signing in again (owner, 2026-12-07; families too, 2026-12-21), then off. Profile doesn't say when it was
 * turned on: Cognito doesn't record that (owner, 2026-12-07; families too, 2026-12-21). A lost phone isn't this page:
 * that person can't log in, and BladeBook Support turns it off (Batch 28b).
 *
 * It belongs to the Cognito account, so for someone who both coaches and has a family account it's one setting on
 * both websites.
 */
import { useEffect, useState, type FormEvent } from 'react';
import qrcode from 'qrcode-generator';
import { AuthFailure, type Auth, type MfaSetup } from '../auth';
import type { ApiError } from '../api/client';
import { CodeInput } from './auth';
import { Badge, Banner, Button, Dialog, Field, Icon } from './harbor';
import type { PasswordCheck } from './passwordAgain';

/** What one website gives the two-step row: its sign-in, its checks and the words that differ. */
export interface TwoStepSite {
  auth: () => Auth;
  /** Whether it's on now. */
  isOn: () => Promise<boolean>;
  /** Told when it changes, so the website's other password boxes know to ask for the code. */
  changed: (on: boolean) => void;
  /** The password again (with the code when turning off), through the website's wrong-password count. */
  passwordAgain: (email: string, password: string, code?: string) => Promise<PasswordCheck>;
  words: {
    /** The row's line while it's off. */
    off: string;
    /** Step 1's line under the heading. */
    turnOnIntro: string;
    /** Step 1's line under the password, if any. */
    turnOnNote?: string;
    /** The Turn off box's line under the code. */
    turnOffNote: string;
    /** The warning under every password box (I33). */
    wrongPasswords: string;
  };
}

/** The code field under a password, when two-step sign-in is on (design: schedule.html reauthBox's ra-code). */
export function CodeField({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  return <Field label="Code from your authenticator app" value={value} onChange={(typed) => onChange(typed.replace(/\D/g, '').slice(0, 6))}
    inputMode="numeric" autoComplete="one-time-code" placeholder="6 digits"
    hint="The app shows a new code every 30 seconds. Any code it shows now works." />;
}

const message = (error: unknown) =>
  (error instanceof AuthFailure || error instanceof Error ? error.message : 'Something went wrong. Try again.');
/** The key as the app's "Enter a setup key" shows it: groups of four. */
const grouped = (key: string) => key.replace(/(.{4})/g, '$1 ').trim();

/** The setup address as a QR code, drawn from the library's grid (no HTML is injected). */
export function QrCode({ text }: { text: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const cells: string[] = [];
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) if (qr.isDark(row, column)) cells.push(`M${column} ${row}h1v1h-1z`);
  }
  return (
    <svg className="mfa-qr" viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label="QR code to add BladeBook to your authenticator app" shapeRendering="crispEdges">
      <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#fff" />
      <path d={cells.join('')} fill="#1E292D" />
    </svg>
  );
}

/** The row in the Signing in card: Off with Turn on, or On with Turn off. */
export function TwoStepRow({ site, email, onFlash, onSignedOut }: { site: TwoStepSite; email: string; onFlash: (message: string) => void; onSignedOut: (error: ApiError) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [open, setOpen] = useState<'on' | 'off' | null>(null);
  useEffect(() => {
    let live = true;
    void site.isOn().then((isOn) => { if (live) setOn(isOn); });
    return () => { live = false; };
  }, [site]);
  const changed = (now: boolean) => {
    site.changed(now);
    setOn(now);
    setOpen(null);
    onFlash(now ? 'Two-step sign-in is on. Next time you log in, you’ll be asked for a code from the app.'
      : 'Two-step sign-in is off. You’ll log in with your password only.');
  };
  return (
    <>
      <div className="row row--boxed">
        <div className="row__main"><span className="roundicon"><Icon name="phone" size={16} /></span>
          <div><div className="row__title">Two-step sign-in {on == null ? null : on ? <Badge tone="success" icon="check">On</Badge> : <Badge tone="neutral">Off</Badge>}</div>
            <div className="row__sub">{on
              ? 'On. When you log in, you type your password and then a code from your authenticator app.'
              : site.words.off}</div></div></div>
        <div className="row__side">{on == null ? null : on
          ? <Button variant="secondary" sm onClick={() => { onFlash(''); setOpen('off'); }}>Turn off</Button>
          : <Button variant="secondary" sm onClick={() => { onFlash(''); setOpen('on'); }}>Turn on</Button>}</div>
      </div>
      {open === 'on' && <TurnOn site={site} email={email} onClose={() => setOpen(null)} onOn={() => changed(true)} onSignedOut={onSignedOut} />}
      {open === 'off' && <TurnOff site={site} email={email} onClose={() => setOpen(null)} onOff={() => changed(false)} onSignedOut={onSignedOut} />}
    </>
  );
}

const STEPS = ['Check it’s you', 'Add to the app', 'Type a code'];
function Steps({ at }: { at: number }) {
  return (
    <ol className="mfa-steps">{STEPS.map((title, index) => (
      <li key={title} className={index < at ? 'is-done' : index === at ? 'is-now' : ''}
        aria-current={index === at ? 'step' : undefined}>
        <span>{index < at ? <Icon name="check" size={12} /> : index + 1}</span>{title}</li>
    ))}</ol>
  );
}

/** Turning it on (design: mfa-setup-1-password, -2-scan, -3-code, -3-wrong). */
function TurnOn({ site, email, onClose, onOn, onSignedOut }: { site: TwoStepSite; email: string; onClose: () => void; onOn: () => void; onSignedOut: (error: ApiError) => void }) {
  const [step, setStep] = useState(0);
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const checkPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) { setError('Enter your password.'); return; }
    setBusy(true);
    setError('');
    const check = await site.passwordAgain(email, password);
    setPassword('');
    if (!check.ok) {
      setBusy(false);
      if ('out' in check) onSignedOut(check.out); else setError(check.message);
      return;
    }
    try {
      setSetup(await site.auth().startMfa(email));
      setStep(1);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const finish = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) { setError('Type the 6-digit code the app shows.'); return; }
    setBusy(true);
    setError('');
    try {
      await site.auth().finishMfa(code);
      onOn();
    } catch (err) {
      setError(message(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const copy = () => {
    if (!setup) return;
    void navigator.clipboard?.writeText(setup.key).then(() => setCopied(true)).catch(() => undefined);
  };

  return (
    <Dialog onClose={onClose} labelledBy="mfa-title">
      {step === 0 && (
        <form onSubmit={checkPassword} noValidate>
          <Steps at={0} />
          <h2 className="h2" id="mfa-title">Turn on two-step sign-in</h2>
          <p className="fine">{site.words.turnOnIntro}</p>
          <div className="mfa-need"><Icon name="phone" size={18} /><div><b>You need an authenticator app</b>
            <span>Google Authenticator or Microsoft Authenticator are free from your phone’s app store. Install one first.</span></div></div>
          {error && <Banner tone="danger">{error}</Banner>}
          <Field label="Your password" type="password" value={password} onChange={setPassword} autoComplete="current-password" hint={`For ${email}`} />
          {site.words.turnOnNote && <p className="fine">{site.words.turnOnNote}</p>}
          <p className="fine">{site.words.wrongPasswords}</p>
          <div className="dialog__actions">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" iconRight="arrowR" disabled={busy}>Continue</Button>
          </div>
        </form>
      )}
      {step === 1 && setup && (
        <>
          <Steps at={1} />
          <h2 className="h2" id="mfa-title">Add BladeBook to the app</h2>
          <div className="mfa-scan"><QrCode text={setup.uri} />
            <div className="mfa-scan__how">
              <ol className="mfa-how"><li>Open the authenticator app.</li><li>Tap <b>+</b> or <b>Add account</b>.</li><li>Choose <b>Scan a QR code</b> and point your phone at this code.</li></ol>
              <div className="mfa-phone"><span className="muted-sm">On your phone now?</span>
                <a className="btn btn--secondary btn--sm" href={setup.uri}><span>Open in my authenticator app</span></a></div>
            </div></div>
          <details className="mfa-key"><summary>Can’t scan it? Type a key instead</summary>
            <div className="mfa-key__row"><code className="mono">{grouped(setup.key)}</code>
              <Button variant="ghost" sm icon="copy" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button></div>
            <p className="fine">In the app, choose <b>Enter a setup key</b> and name it BladeBook. The key works like a password, so don’t share it.</p></details>
          <div className="dialog__actions">
            <Button variant="secondary" onClick={() => { setError(''); setStep(0); }}>Back</Button>
            <Button iconRight="arrowR" onClick={() => { setError(''); setCode(''); setStep(2); }}>I’ve added it</Button>
          </div>
        </>
      )}
      {step === 2 && (
        <form onSubmit={finish} noValidate>
          <Steps at={2} />
          <h2 className="h2" id="mfa-title">Type the code the app shows</h2>
          <p className="fine">The app now lists <b>BladeBook</b> with a 6-digit code. Type it here to finish. The code changes every 30 seconds; any code it shows now works.</p>
          {error && <Banner tone="danger">{error}</Banner>}
          <CodeInput value={code} onChange={setCode} />
          <div className="dialog__actions">
            <Button variant="secondary" onClick={() => { setError(''); setStep(1); }}>Back</Button>
            <Button type="submit" disabled={busy}>Turn on</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Turning it off (design: mfa-off; owner 2026-12-07: the password and a code). */
function TurnOff({ site, email, onClose, onOff, onSignedOut }: { site: TwoStepSite; email: string; onClose: () => void; onOff: () => void; onSignedOut: (error: ApiError) => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) { setError('Enter your password.'); return; }
    if (code.length !== 6) { setError('Type the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError('');
    const check = await site.passwordAgain(email, password, code);
    setPassword('');
    setCode('');
    if (!check.ok) {
      setBusy(false);
      if ('out' in check) onSignedOut(check.out); else setError(check.message);
      return;
    }
    try {
      await site.auth().turnOffMfa();
      onOff();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog onClose={onClose} labelledBy="mfa-off-title">
      <form onSubmit={submit} noValidate>
        <div className="dialog__icon dialog__icon--danger"><Icon name="lock" size={22} /></div>
        <h2 className="h2" id="mfa-off-title">Turn off two-step sign-in?</h2>
        <p className="fine">You’ll log in with your password only. To confirm, type your password and a code from your authenticator app.</p>
        {error && <Banner tone="danger">{error}</Banner>}
        <Field label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" hint={`For ${email}`} />
        <CodeField value={code} onChange={setCode} />
        <p className="fine">{site.words.turnOffNote}</p>
        <p className="fine">{site.words.wrongPasswords}</p>
        <div className="dialog__actions">
          <Button variant="secondary" onClick={onClose}>Keep it on</Button>
          <Button type="submit" variant="danger" disabled={busy}>Turn off</Button>
        </div>
      </form>
    </Dialog>
  );
}
