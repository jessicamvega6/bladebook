/**
 * Profile → Details, Business email, Visibility & texts, and Payments (design: profile-details,
 * profile-details-code-pending, profile-email, profile-visibility, profile-payments, profile-payments-verify), and
 * Account (design: profile-account; Batch 18, G-4): the login email, Change password through Cognito, and Log out. The
 * texts switch waits on G-3. Emails you get has no design page: it follows Visibility & texts.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { AuthFailure, coachAuth } from '../../shared/auth';
import { passwordOk, PasswordRules } from '../../shared/components/auth';
import { Badge, Banner, Button, Card, Dialog, Field, Help, Icon, PhoneField, Select, TextArea, Toggle } from '../../shared/components/harbor';
import { todayIn } from '../../shared/logic/schedule';
import { TIMEZONES } from '../../shared/logic/timezones';
import type { CoachApi, EmailRow, EmailSwitches, PaymentType, PaymentTypeName, Profile } from '../api';
import { CodeCard, CodePendingBanner } from '../components/CodeCard';
import { LATE_NIGHTLY, LatePaymentFields, lateBody, lateErrors, lateForm, type LateForm } from '../components/LatePaymentFields';
import { TwoStepRow } from '../components/TwoStep';
import { linkExpired, linkTime } from '../components/linkTime';
import { allTypes, PaymentTypeRows, PAY_TYPES } from '../components/PaymentTypeRows';
import { fieldErrors, payErrors } from './SignupBusiness';

const TABS: Array<[label: string, route: string | null]> = [
  ['Details', '#/profile'], ['Business email', '#/profile/email'], ['Emails you get', '#/profile/emails-you-get'], ['Visibility & texts', '#/profile/visibility'], ['Payments', '#/profile/payments'], ['Account', '#/profile/account'],
];

function ProfileHead({ tab, onLogOut }: { tab: string; onLogOut?: () => void }) {
  return (
    <>
      <div className="phead"><div className="phead__text"><h1 className="h1">Profile</h1>
        <p className="lede">How families see and reach you, and how you sign in.</p></div>
        {onLogOut && <div className="phead__actions"><Button variant="secondary" icon="arrowL" onClick={onLogOut}>Log out</Button></div>}
      </div>
      <nav className="tabs mp-tabs" aria-label="Profile sections">
        {TABS.map(([label, route]) => route
          ? <a key={label} className={`tabs__t${label === tab ? ' is-on' : ''}`} href={route} aria-current={label === tab ? 'page' : undefined}>{label}</a>
          : <span key={label} className="tabs__t is-disabled" aria-disabled="true" title="Comes in a later batch">{label}</span>)}
      </nav>
    </>
  );
}

/** How long "Saved." stays beside Save before it goes (owner, 2026-12-17). */
export const SAVED_SHOWN_MS = 30_000;

/** "Saved." beside Save; it goes after {@link SAVED_SHOWN_MS}. Each save mounts it afresh, restarting the clock. */
function SavedNote() {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setShown(false), SAVED_SHOWN_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown ? <span className="muted-sm mp-saved" role="status"><Icon name="check" size={14} />Saved.</span> : null;
}

function SaveBar({ busy, saved }: { busy: boolean; saved: boolean }) {
  return (
    <div className="actions mp-savebar">
      <div className="actions__r">{saved && <SavedNote />}<Button type="submit" disabled={busy}>Save</Button></div>
    </div>
  );
}

interface PageProps { api: CoachApi; profile: Profile; onChange: (profile: Profile) => void; onLogOut?: () => void }

export function ProfileDetails({ api, profile, onChange, onLogOut }: PageProps) {
  const [firstName, setFirst] = useState(profile.firstName);
  const [lastName, setLast] = useState(profile.lastName);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [timezone, setTimezone] = useState(profile.coachTimezone);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotated, setRotated] = useState('');
  const [resent, setResent] = useState('');

  const act = async (call: () => Promise<Profile>, after?: (updated: Profile) => void) => {
    setBusy(true);
    setError('');
    setErrors({});
    setSaved(false);
    try {
      const updated = await call();
      onChange(updated);
      after?.(updated);
    } catch (failure) {
      const problems = fieldErrors(failure);
      setErrors(problems);
      if (!Object.keys(problems).length) {
        setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    act(() => api.saveDetails({ firstName, lastName, phone, coachTimezone: timezone }), () => setSaved(true));
  };

  const initials = ((firstName.trim()[0] ?? '') + (lastName.trim()[0] ?? '')).toUpperCase();

  return (
    <>
      <ProfileHead tab="Details" onLogOut={onLogOut} />
      {error && <Banner tone="danger">{error}</Banner>}
      {rotated && <Banner tone="success">Your new code is {rotated}. The old one stopped working.</Banner>}
      {resent && <Banner tone="success">We sent a new link to {resent}. The one sent before no longer works.</Banner>}
      <form onSubmit={save} noValidate>
        <Card title="About you">
          <div className="grid2">
            <Field label="First name" value={firstName} onChange={setFirst} error={errors.firstName} />
            <Field label="Last name" value={lastName} onChange={setLast} error={errors.lastName} />
          </div>
          <div className="hint">Shown on your booking page and in every email families get.</div>
          <div className="grid2">
            <PhoneField label="Phone" value={phone} onChange={setPhone} error={errors.phone}
              hint="Families see it only if you switch it on under Visibility." />
            <Select label="Time zone" value={timezone} onChange={setTimezone} options={TIMEZONES} error={errors.coachTimezone}
              hint="Lesson times and your emails use it." />
          </div>
          <div className="fieldset">
            <div className="label">Profile photo <Badge>Phase 2</Badge></div>
            <div className="mp-photo">
              <span className="avatar avatar--lg" aria-hidden="true">{initials}</span>
              <div className="mp-photo__text"><b>Your initials</b><span className="hint">Families see your initials. Adding a photo comes in Phase 2.</span></div>
            </div>
          </div>
          <div className="fieldset">
            <div className="label">Currency</div>
            <div className="input input--readonly"><span className="input__val">{profile.currency === 'USD' ? 'USD — US dollar' : 'CAD — Canadian dollar'}</span><Icon name="lock" size={14} /></div>
            <div className="hint">Every lesson is priced in this. Changing currency comes in Phase 2.</div>
          </div>
        </Card>
        <Card title="Coach code">
          <CodePendingBanner profile={profile} busy={busy} onUseLogin={() => act(api.useLoginEmail)}
            onResend={() => {
              const address = profile.pendingBusinessEmail ?? '';
              act(() => api.resendLink(address), () => setResent(address));
            }} />
          <CodeCard profile={profile} extra={<Button variant="ghost" icon="refresh" onClick={() => setRotating(true)}>Rotate code</Button>} />
          <p className="fine">Shared your code somewhere you didn’t mean to? Rotate it. The old code stops working for new sign-ups. Families already signed up aren’t affected.</p>
        </Card>
        <SaveBar busy={busy} saved={saved} />
      </form>
      {rotating && (
        <Dialog onClose={() => setRotating(false)} labelledBy="rotate-title">
          <div className="dialog__icon dialog__icon--danger"><Icon name="refresh" size={22} /></div>
          <h2 className="h2" id="rotate-title">Rotate your coach code?</h2>
          <div className="dialog__what"><b>{profile.coachCode}</b><span>stops working for new sign-ups</span></div>
          <p className="fine">You’ll get a new code to share. Families already signed up keep booking as before.</p>
          <div className="dialog__actions">
            <Button variant="secondary" onClick={() => setRotating(false)}>Keep this code</Button>
            <Button variant="danger" disabled={busy} onClick={() => act(api.rotateCode, (updated) => { setRotating(false); setRotated(updated.coachCode); })}>Rotate code</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/**
 * Profile → Business email (design: profile-email). The list: the login email, the other
 * confirmed addresses (pick one and Save), and the addresses waiting for their link, each with Resend link and Remove.
 * "Use a new address" emails a confirmation link at once. In the design a waiting row has "I’ve clicked the link", the
 * demo's stand-in for the email; here it's Resend link, and the link itself confirms (the confirm page, #/confirm-email/…).
 */
export function ProfileBusinessEmail({ api, profile, onChange, onLogOut }: PageProps) {
  const [chosen, setChosen] = useState(profile.businessEmail);
  const [adding, setAdding] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailErr, setEmailErr] = useState('');
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const act = async (call: () => Promise<Profile>, done: (updated: Profile) => void, onField?: (message: string) => void) => {
    setBusy(true);
    setError('');
    setFlash('');
    setSaved(false);
    try {
      const updated = await call();
      onChange(updated);
      done(updated);
    } catch (failure) {
      const problems = fieldErrors(failure);
      if (onField && problems.address) onField(problems.address);
      else setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const add = () => {
    const address = newEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) { setEmailErr('Enter an email address like you@example.com.'); return; }
    setEmailErr('');
    act(() => api.addBusinessEmail(address), () => {
      setAdding(false);
      setNewEmail('');
      setFlash(`Confirmation link sent to ${address}.`);
    }, setEmailErr);
  };
  const resend = (address: string) =>
    act(() => api.resendLink(address), () => setFlash(`Sent a new link to ${address}. The one sent before no longer works.`));
  const remove = (address: string) => act(() => api.removeBusinessEmail(address), () => setFlash(`${address} is off your list.`));
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!chosen || chosen === profile.businessEmail) { setSaved(true); return; }
    act(() => api.chooseBusinessEmail(chosen), (updated) => { setChosen(updated.businessEmail); setSaved(true); });
  };

  const row = (email: EmailRow) => {
    if (email.waiting) {
      const expired = linkExpired(email.linkExpiresAt);
      return (
        <div key={email.address} className="rcard mp-rcard--pending">
          <span className="rcard__icon"><Icon name="mail" size={20} /></span>
          <div className="rcard__text"><div className="rcard__title">{email.address}</div>
            <div className="rcard__sub">{expired
              ? 'The link has expired. Resend it to get a new one.'
              : <>Confirmation link sent. You can choose it once it’s confirmed. The link works until {linkTime(email.linkExpiresAt!, profile.coachTimezone)}.</>}</div></div>
          <span className="cellbtns">
            <Button variant="ghost" sm disabled={busy} onClick={() => resend(email.address)}>Resend link</Button>
            <button type="button" className="link link--danger" disabled={busy}
              onClick={() => remove(email.address)}>Remove</button>
          </span>
        </div>
      );
    }
    const on = email.address === chosen;
    return (
      <div key={email.address} className="mp-rrow">
        <button type="button" className={`rcard${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => { setChosen(email.address); setSaved(false); }}>
          <span className="rcard__icon"><Icon name="mail" size={20} /></span>
          <span className="rcard__text"><span className="rcard__title">{email.address}</span>
            <span className="rcard__sub">{on ? 'Current · confirmed' : email.login ? 'Your login email · verified' : 'Confirmed'}</span></span>
          <span className={`radio${on ? ' is-on' : ''}`} />
        </button>
        {!on && !email.login && !email.current
          && <button type="button" className="link link--danger mp-remove" disabled={busy} onClick={() => remove(email.address)}>Remove</button>}
      </div>
    );
  };

  return (
    <>
      <ProfileHead tab="Business email" onLogOut={onLogOut} />
      {error && <Banner tone="danger">{error}</Banner>}
      {flash && <Banner tone="success">{flash}</Banner>}
      <form onSubmit={save} noValidate>
        <Card title="Business email" sub="The reply address on lesson reminders and every other automatic email. Replies from families come here.">
          <div className="mp-radios">{profile.emails.map(row)}</div>
          {adding ? (
            <div className="mp-add">
              <Field label="New business email" type="email" value={newEmail} onChange={setNewEmail} placeholder="you@example.com" error={emailErr || undefined} />
              <div className="cellbtns">
                <Button variant="secondary" sm onClick={() => { setAdding(false); setEmailErr(''); }}>Cancel</Button>
                <Button sm disabled={busy} onClick={add}>Send confirmation link</Button>
              </div>
            </div>
          ) : (
            <button type="button" className="addrow" onClick={() => { setAdding(true); setNewEmail(''); setEmailErr(''); }}>
              <Icon name="plus" size={16} />Use a new address
            </button>
          )}
        </Card>
        <Help title="Why a new address needs a link first">
          A typo would send every family’s replies to a stranger. Families keep seeing your current address until the new one is confirmed.
        </Help>
        <SaveBar busy={busy} saved={saved} />
      </form>
    </>
  );
}

export function ProfilePayments({ api, profile, onChange, onLogOut }: PageProps) {
  const [instructions, setInstructions] = useState(profile.paymentInstructions ?? '');
  const [types, setTypes] = useState<PaymentType[]>(allTypes(profile.paymentTypes));
  const [late, setLate] = useState<LateForm>(lateForm(profile.latePayments));
  // A handle saved while its type is off is "kept": switching it back on asks the coach to check it.
  const kept = new Set<PaymentTypeName>(allTypes(profile.paymentTypes)
    .filter((stored) => !stored.on && stored.handle).map((stored) => stored.type));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setErrors({});
    setError('');
    setSaved(false);
    const lateProblems = lateErrors(late);
    if (Object.keys(lateProblems).length) {
      setErrors(lateProblems);
      setError('Nothing saved. Check the late-payment settings.');
      return;
    }
    setBusy(true);
    try {
      const updated = await api.savePayments({ paymentInstructions: instructions, paymentTypes: types, latePayments: lateBody(late) });
      onChange(updated);
      setTypes(allTypes(updated.paymentTypes));
      setLate(lateForm(updated.latePayments));
      setSaved(true);
    } catch (err) {
      const problems = fieldErrors(err);
      setErrors(problems);
      if (!Object.keys(problems).length) setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const chips = [
    ...PAY_TYPES.filter((option) => types.find((paymentType) => paymentType.type === option.type)?.on).map((option) => option.label),
    'Other',
  ];

  return (
    <>
      <ProfileHead tab="Payments" onLogOut={onLogOut} />
      {error && <Banner tone="danger">{error}</Banner>}
      <form onSubmit={save} noValidate>
        <Card title="Getting paid">
          <TextArea label="How families pay you" value={instructions} onChange={setInstructions} error={errors.paymentInstructions}
            intro="The below text is included in payment reminder emails."
            hint="BladeBook doesn’t take payments itself." />
          <div className="fieldset">
            <div className="label">Payment types</div>
            <PaymentTypeRows value={types} onChange={setTypes} kept={kept} errors={payErrors(errors)} />
            <div className="hint">Each type you switch on is shown to approved families and in payment reminders. Switch one off any time; lessons you’ve already marked keep how they were paid.</div>
          </div>
        </Card>
        <Card title="Late payments" sub="A fee for lessons left unpaid, and pausing new bookings until they’re paid. Families are told before either applies.">
          <LatePaymentFields value={late} onChange={setLate} errors={errors} coach={profile.firstName} currency={profile.currency} today={todayIn(profile.coachTimezone)} />
          <div className="card__note"><Icon name="clock" size={14} /> {LATE_NIGHTLY}</div>
        </Card>
        <Card title="How families paid" sub="Only you see this.">
          <div className="mp-chips">{chips.map((chip) => <span key={chip} className="badge badge--neutral">{chip}</span>)}</div>
          <div className="hint">When you mark a lesson paid you can note how the family paid. The choices are the payment types you’ve switched on, plus Other. Lessons you’ve already marked keep what you chose.</div>
        </Card>
        <Banner tone="warning" title="Check your handles before you save">
          BladeBook doesn’t verify payment handles and isn’t responsible for payments sent to an incorrect one.
        </Banner>
        <SaveBar busy={busy} saved={saved} />
      </form>
    </>
  );
}

/**
 * Profile → Emails you get (C_Coach Profile.md): the coach's own emails that can be switched off. Every other email
 * to the coach is always sent. A switch stops only its email.
 */
export function ProfileEmailsYouGet({ api, profile, onChange, onLogOut }: PageProps) {
  const [switches, setSwitches] = useState<EmailSwitches>(profile.emailSwitches);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const flip = (name: keyof EmailSwitches) => { setSwitches({ ...switches, [name]: !switches[name] }); setSaved(false); };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      onChange(await api.saveEmailSwitches(switches));
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ProfileHead tab="Emails you get" onLogOut={onLogOut} />
      {error && <Banner tone="danger">{error}</Banner>}
      <form onSubmit={save} noValidate>
        <Card title="Emails you get" sub="Choose which of these BladeBook sends you. Switching one off stops only the email." flush>
          <Toggle label="Morning email" on={switches.morning} onToggle={() => flip('morning')}
            sub={<>Around 7 AM on days you have lessons, to {profile.loginEmail}: the rinkside link, then the day’s lessons. The rinkside link is also on your <a className="link" href="#/today">Today page</a>.</>} />
          <Toggle label="Unpaid lessons" on={switches.unpaid} onToggle={() => flip('unpaid')}
            sub={<>Every Monday morning, to {profile.loginEmail}: lessons still unpaid after 7 days. They stay on <a className="link" href="#/payments">Payments</a> either way, and late-payment fees and paused booking carry on.</>} />
          <Toggle label="A family cancelled late" on={switches.lateCancellation} onToggle={() => flip('lateCancellation')}
            sub={<>When a family cancels inside your {profile.requiredNoticeHours}-hour notice period. The cancellation stays on <a className="link" href="#/payments">Payments</a> either way.</>} />
          <div className="card__note"><Icon name="info" size={14} /> Your other emails are always sent: booking paused for an unpaid balance, lessons that passed before they could be cancelled, and anything about signing in.</div>
        </Card>
        <SaveBar busy={busy} saved={saved} />
      </form>
    </>
  );
}

/**
 * Profile → Visibility & texts (design: profile-visibility; ADR-MASTER section 4, "What families see"; A3). Families see
 * the phone or email only once the coach has approved one of their skaters; the server enforces that, not this page.
 */
export function ProfileVisibility({ api, profile, onChange, onLogOut }: PageProps) {
  const [showPhone, setShowPhone] = useState(profile.showPhone);
  const [showEmail, setShowEmail] = useState(profile.showEmail);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const shown = PAY_TYPES.flatMap((option) => {
    const stored = profile.paymentTypes.find((paymentType) => paymentType.type === option.type);
    return stored?.on ? [stored.handle ? `${option.label} ${stored.handle}` : option.label] : [];
  });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setErrors({});
    setSaved(false);
    try {
      onChange(await api.saveVisibility({ showPhone, showEmail }));
      setSaved(true);
    } catch (err) {
      const problems = fieldErrors(err);
      setErrors(problems);
      if (!Object.keys(problems).length) setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ProfileHead tab="Visibility & texts" onLogOut={onLogOut} />
      {error && <Banner tone="danger">{error}</Banner>}
      <form onSubmit={save} noValidate>
        <Card title="What families can see" sub="Only families you’ve approved. Never someone who has only entered your coach code." flush>
          <Toggle label="Phone number" on={showPhone} sub={profile.phone ?? 'No phone number yet. Add one under Details.'} onToggle={() => { setShowPhone(!showPhone); setSaved(false); }} />
          {errors.showPhone && <div className="hint hint--error mp-toggle-err"><Icon name="alert" size={14} />{errors.showPhone}</div>}
          <Toggle label="Email address" on={showEmail} sub={profile.businessEmail ?? `${profile.pendingBusinessEmail ?? 'Your business email'} isn’t confirmed yet.`}
            onToggle={() => { setShowEmail(!showEmail); setSaved(false); }} />
          {errors.showEmail && <div className="hint hint--error mp-toggle-err"><Icon name="alert" size={14} />{errors.showEmail}</div>}
          <div className="toggle-row"><div className="toggle-row__text"><div className="toggle-row__label">Payment types</div>
            <div className="toggle-row__sub">{shown.length ? `${shown.join(' · ')}.` : 'None switched on.'} Each has its own switch under <a className="link" href="#/profile/payments">Payments</a>.</div></div></div>
          <div className="card__note"><Icon name="info" size={14} /> Your payment instructions always appear in payment-reminder emails. Replies always reach your business email, whichever of these are on.</div>
        </Card>
        <Card title="Texts to you" flush
          sub={profile.emailSwitches.lateCancellation
            ? `You get an email when a family cancels inside your ${profile.requiredNoticeHours}-hour notice period. Other cancellations just free the time. Texts are extra.`
            : `A text when a family cancels inside your ${profile.requiredNoticeHours}-hour notice period. You’ve switched that email off under Emails you get.`}>
          {/* Not in the design: the switch is off until texts are set up (gap G-3). */}
          <div className="toggle-row">
            <div className="toggle-row__text"><div className="toggle-row__label">Text me when a family cancels late <Badge>Not yet</Badge></div>
              <div className="toggle-row__sub">{profile.emailSwitches.lateCancellation ? 'Texts aren’t set up yet. Until they are, you get the email.' : 'Texts aren’t set up yet.'}</div></div>
            <button type="button" className="switch" role="switch" aria-checked={false} aria-label="Text me when a family cancels late" disabled><span className="switch__knob" /></button>
          </div>
          <div className="smsprev"><div className="smsprev__label">Example</div><div className="smsprev__bubble">BladeBook: Mia C. cancelled Fri 16 Oct 8:30am, inside your notice period. {profile.emailSwitches.lateCancellation ? 'See email.' : 'See Payments.'}</div></div>
        </Card>
        <SaveBar busy={busy} saved={saved} />
      </form>
    </>
  );
}

/**
 * Profile → Account (design: profile-account, and its Change password dialog). The login email can't be changed here.
 * The password changes at Cognito, from the browser; the rinkside page stays signed in until its own
 * session runs out. Two-step sign-in is turned on and off here (Batch 28a; components/TwoStep.tsx).
 */
export function ProfileAccount({ profile, onLogOut, onError }: { profile: Profile; onLogOut: () => void; onError: (error: unknown) => void }) {
  const [changing, setChanging] = useState(false);
  const [flash, setFlash] = useState('');
  return (
    <>
      <ProfileHead tab="Account" onLogOut={onLogOut} />
      {flash && <Banner tone="success">{flash}</Banner>}
      <Card title="Signing in">
        <div className="fieldset"><div className="label">Login email</div>
          <div className="input input--readonly"><span className="input__val">{profile.loginEmail}</span><Badge tone="success" icon="check">Verified</Badge></div>
          <div className="hint">You sign in with this, and your morning email and weekly unpaid email come here (switch them off under <a className="link" href="#/profile/emails-you-get">Emails you get</a>). It can’t be changed from this page; families never see it unless it’s also your business email.</div>
        </div>
        <div className="row row--boxed">
          <div className="row__main"><span className="roundicon"><Icon name="lock" size={16} /></span>
            <div><div className="row__title">Password</div><div className="row__sub">Sign-in is handled by Amazon Cognito.</div></div></div>
          <div className="row__side"><Button variant="secondary" sm onClick={() => { setFlash(''); setChanging(true); }}>Change password</Button></div>
        </div>
        <TwoStepRow email={profile.loginEmail} onFlash={setFlash} onSignedOut={onError} />
      </Card>
      {changing && <ChangePassword onClose={() => setChanging(false)} onChanged={() => { setChanging(false); setFlash('Password changed.'); }} />}
    </>
  );
}

function ChangePassword({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!current) { setError('Enter your current password.'); return; }
    if (!passwordOk(next)) { setError('Use a new password that meets every rule below.'); return; }
    setBusy(true);
    setError('');
    try {
      await coachAuth().changePassword(current, next);
      onChanged();
    } catch (err) {
      // A wrong current password comes back as Cognito's "not authorized".
      setError(err instanceof AuthFailure && err.code === 'WRONG_PASSWORD' ? 'Your current password isn’t right.'
        : err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog onClose={onClose} labelledBy="pw-title">
      <form onSubmit={save} noValidate>
        <h2 className="h2" id="pw-title">Change password</h2>
        {error && <Banner tone="danger">{error}</Banner>}
        <Field label="Current password" type="password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <Field label="New password" type="password" value={next} onChange={setNext} autoComplete="new-password" placeholder="At least 8 characters" />
        <PasswordRules password={next} />
        <p className="fine">Your rinkside app stays signed in until its session runs out.</p>
        <div className="dialog__actions">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>Change password</Button>
        </div>
      </form>
    </Dialog>
  );
}
