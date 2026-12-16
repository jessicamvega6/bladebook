/**
 * BladeBook Support (Batch 28b; FeatureDecriptions/Support.md; designs: coach and client screens-support, `support`,
 * `support-form`, `support-sent`). Signed out: the person asking can't log in. A page of frequently asked questions (FAQ)
 * on passwords and two-step sign-in, then the two-step sign-in form, then the same "sent" page whatever happened.
 *
 * Each website has its own copy, in its own words, and sends its form to its own API: the coach website (and its rinkside
 * page, which links here) to api-coach, the family website to api-client. The answer never says whether the email has an
 * account.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, apiFetch } from '../api/client';
import { Banner, Button, Card, Field, Help, Icon } from './harbor';

export type SupportSide = 'coach' | 'family';

/** The routes, the same on both websites. */
export const SUPPORT = '#/support';
export const SUPPORT_FORM = '#/support/form';
export const SUPPORT_SENT = '#/support/sent';
export const isSupportRoute = (route: string) => route === SUPPORT || route === SUPPORT_FORM || route === SUPPORT_SENT;

/** What the form sends (backend: SupportDtos.SupportTicketBody). */
export interface SupportTicketBody {
  firstName: string; lastName: string; email: string; count: number; memberName: string; phoneLast4: string;
}

export const sendSupportTicket = (side: SupportSide, body: SupportTicketBody) =>
  apiFetch<{ status: string }>(`/api/${side === 'coach' ? 'coach' : 'client'}/support-tickets`, { method: 'POST', body });

/** Each website's own words (the two designs differ only here). */
const WORDS = {
  coach: {
    lede: 'Help with logging in to the coach website and the rinkside page.',
    forgot: 'Forgot your password?',
    forgotAnswer: <>On Log in, choose <b>Forgot your password?</b> We email a 6-digit code to your login email; type it with a new password. You don’t need to contact us.</>,
    wrongAnswer: <>Check Caps Lock and that it’s the email you log in with. After five wrong passwords, wait a few minutes before trying again. Still stuck? Reset it with <b>Forgot your password?</b></>,
    noEmailAnswer: 'Look in spam for an email from BladeBook. It goes to your login email, not your business email. Codes last an hour; you can ask for a new one.',
    optional: null as ReactNode,
    lostAnswer: 'Without the app you can’t get a code, and BladeBook has no backup codes. Ask us to turn two-step sign-in off (below). Then log in with your password and turn it on again with your new phone: it sets up from scratch, so the old phone’s codes stop working.',
    emailStep: <>We email your <b>login email</b> to ask if the request was yours.</>,
    formLede: 'Tell us who you are so we can find your account. We’ll only ever reply to your BladeBook login email.',
    emailLabel: 'Login email',
    sent: <>If the details match a BladeBook account, you’ll get an email from <b>BladeBook Support</b> at that account’s login email with what to do next.</>,
  },
  family: {
    lede: 'Help with logging in to book lessons.',
    forgot: 'Forgot/change password',
    forgotAnswer: <>On Log in, choose <b>Forgot/change password</b>. We email a 6-digit code to the address you log in with; type it with a new password. You don’t need to contact us.</>,
    wrongAnswer: <>Check Caps Lock and that it’s the email you log in with. After five wrong passwords, wait a few minutes before trying again. Still stuck? Reset it with <b>Forgot/change password</b>.</>,
    noEmailAnswer: 'Look in spam for an email from BladeBook. Codes last an hour; you can ask for a new one.',
    optional: <p className="fine sup-note"><Icon name="info" size={14} /> Two-step sign-in is optional: it only asks for a code if you turned it on under Profile. If you’re never asked for a code, this part isn’t for you.</p> as ReactNode,
    lostAnswer: 'Without the app you can’t get a code, and BladeBook has no backup codes. Ask us to turn two-step sign-in off (below). Then log in with your password and turn it on again under Profile with your new phone.',
    emailStep: <>We email the address you <b>log in with</b> to ask if the request was yours.</>,
    formLede: 'Tell us who you are so we can find your account. We’ll only ever reply to the email you log in with.',
    emailLabel: 'Email',
    sent: <>If the details match a BladeBook account, you’ll get an email from <b>BladeBook Support</b> at the address that account logs in with, saying what to do next.</>,
  },
};

function Q({ q, children }: { q: string; children: ReactNode }) {
  return (
    <div className="sup-q">
      <h3 className="sup-q__q">{q}</h3>
      <div className="sup-q__a">{children}</div>
    </div>
  );
}

/** The FAQ (design: support). */
export function SupportFaq({ side }: { side: SupportSide }) {
  const words = WORDS[side];
  return (
    <div className="sup-stack">
      <Card>
        <h1 className="h1">BladeBook Support</h1>
        <p className="lede">{words.lede}</p>
      </Card>
      <Card title="Password">
        <Q q="I forgot my password">{words.forgotAnswer}</Q>
        <Q q="My password doesn’t work">{words.wrongAnswer}</Q>
        <Q q="The code email hasn’t come">{words.noEmailAnswer}</Q>
      </Card>
      <Card title="Two-step sign-in">
        {words.optional}
        <Q q="My codes don’t work">Codes depend on your phone’s clock. In your phone’s settings, set the date and time to automatic, then type the newest code. Each one lasts 30 seconds.</Q>
        <Q q="I lost my phone, got a new one, or deleted the authenticator app">{words.lostAnswer}</Q>
        <Q q="How turning it off works">
          <ol className="numlist">
            <li>Send the form below.</li>
            <li>We check your details against your account.</li>
            <li>{words.emailStep}</li>
            <li>Reply within 48 hours and we turn two-step sign-in off and sign you out everywhere. No reply in 48 hours and nothing changes; you’d need to send a new request.</li>
          </ol>
          <p className="fine">We never ask for your password.</p>
        </Q>
      </Card>
      <Card className="card--attn">
        <div className="sup-cta">
          <div>
            <div className="row__title">Still can’t log in with two-step sign-in?</div>
            <div className="row__sub">Ask us to turn it off.</div>
          </div>
          <a className="btn btn--primary" href={SUPPORT_FORM}><span>Ask BladeBook Support</span></a>
        </div>
      </Card>
    </div>
  );
}

type FieldName = 'firstName' | 'lastName' | 'email' | 'count' | 'memberName' | 'phoneLast4';

/** The form (design: support-form). Checked here for shape; the API checks again. */
export function SupportForm({ side, onSent }: { side: SupportSide; onSent: () => void }) {
  const words = WORDS[side];
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [count, setCount] = useState('');
  const [member, setMember] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const coach = side === 'coach';

  const check = (): Partial<Record<FieldName, string>> => {
    const problems: Partial<Record<FieldName, string>> = {};
    if (!first.trim()) problems.firstName = 'Enter your first name.';
    if (!last.trim()) problems.lastName = 'Enter your last name.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) problems.email = 'Enter the email you log in with.';
    const howMany = Number(count.trim());
    if (!/^\d+$/.test(count.trim()) || howMany < 1 || howMany > 999) {
      problems.count = coach ? 'Enter how many students you have.' : 'Enter how many skaters you have.';
    }
    if (!member.trim()) problems.memberName = coach ? 'Enter one student’s name.' : 'Enter one skater’s name.';
    if (!/^\d{4}$/.test(phone.trim())) problems.phoneLast4 = 'Enter the last 4 digits of your phone number.';
    return problems;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const found = check();
    setErrors(found);
    setError('');
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await sendSupportTicket(side, {
        firstName: first.trim(), lastName: last.trim(), email: email.trim(), count: Number(count.trim()),
        memberName: member.trim(), phoneLast4: phone.trim(),
      });
      onSent();
    } catch (err) {
      if (err instanceof ApiError && err.field) setErrors({ [err.field as FieldName]: err.message });
      // The firewall refuses with 403 once an address has sent the form too often (Batch 28b).
      else if (err instanceof ApiError && err.status === 403) setError('This form has been sent too many times from here. Wait 10 minutes and try again.');
      else setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const countField = (
    <Field label={coach ? 'How many students do you have?' : 'How many skaters do you have?'} value={count} onChange={setCount}
      inputMode="numeric" error={errors.count} />
  );
  const memberField = coach
    ? <Field label="One student’s name" value={member} onChange={setMember} error={errors.memberName} />
    : <Field label="A skater’s name" value={member} onChange={setMember} hint="Any one of the skaters on your account." error={errors.memberName} />;
  const phoneField = (
    <Field label={coach ? 'Last 4 digits of your phone number' : 'Last 4 digits of your phone'} value={phone} onChange={setPhone} mono
      inputMode="numeric" maxLength={4} placeholder={coach ? '0142' : '0110'} hint="The phone number on your BladeBook profile." error={errors.phoneLast4} />
  );
  return (
    <Card>
      <form onSubmit={submit} noValidate>
        <h1 className="h1">Turn off two-step sign-in</h1>
        <p className="lede">{words.formLede}</p>
        {error && <Banner tone="danger">{error}</Banner>}
        <div className="grid2">
          <Field label="First name" value={first} onChange={setFirst} autoComplete="given-name" error={errors.firstName} />
          <Field label="Last name" value={last} onChange={setLast} autoComplete="family-name" error={errors.lastName} />
        </div>
        <Field label={words.emailLabel} type="email" value={email} onChange={setEmail} autoComplete="email"
          hint="The email you log in to BladeBook with." error={errors.email} />
        {coach
          ? <><div className="grid2">{countField}{memberField}</div>{phoneField}</>
          : <>{memberField}<div className="grid2">{countField}{phoneField}</div></>}
        <Button type="submit" block lg disabled={busy}>Send</Button>
        <p className="fine center">This form is for two-step sign-in only. For a password, use <a className="link" href="#/forgot">{words.forgot}</a>{coach ? '' : '.'}</p>
      </form>
    </Card>
  );
}

/** "Why these questions?" beside the form (design: support-form). */
export const SUPPORT_FORM_HELP = (
  <Help title="Why these questions?">
    They help us check the request is really yours before we email you. Nothing changes on your account until you reply to that email.
  </Help>
);

/** Sent (design: support-sent): the same whether or not the details match an account. */
export function SupportSent({ side }: { side: SupportSide }) {
  return (
    <Card className="card--center">
      <div className="mailicon"><Icon name="mail" size={26} /></div>
      <h1 className="h1 center">Thanks. We’ve got your request.</h1>
      <p className="lede center">{WORDS[side].sent}</p>
      <p className="fine center">Reply to it within 48 hours to have two-step sign-in turned off. With no reply, nothing changes and you’d need to send a new request.</p>
      <a className="btn btn--secondary btn--block" href="#/login"><span>Back to log in</span></a>
    </Card>
  );
}

/** The link on every Log in (design: `sup-link`). */
export const SupportLink = ({ href = SUPPORT, newTab }: { href?: string; newTab?: boolean }) => (
  <a className="link sup-link" href={href} {...(newTab ? { target: '_blank', rel: 'noopener' } : {})}>BladeBook Support</a>
);
