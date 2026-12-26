/**
 * Family sign-up (design: client/screens-account.js SCREENS.signup; FeatureDecriptions/Client Sign Up;
 * ADR-MASTER section 5). Five steps on the stepper:
 *
 *   1 Coach code: checked as it's typed, several coaches allowed (item h).
 *   2 Your details: who the lessons are for, names, mobile, and the account. Cognito creates the account from the
 *     browser and refuses an email that already has one. Already signed in (an account with no family
 *     yet), the email is shown, not asked for. The box agreeing to the terms and the family policy is here for both.
 *   3 Verify email: the 6-digit code Cognito emails (design: signup-3-verify). Confirming it gives the account the
 *     Client group, and the website signs in.
 *   4 Skaters: the adult themselves, or a guardian's children (minors only, A7), each with an organization and
 *     number and the coaches they join. An adult ticks "I’m 18 or older" before sending (owner, 2026-11-09).
 *   5 Waiting for approval. No page promises an approval email (A10).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError } from '../../shared/api/client';
import { AuthFailure, emailFromToken, familyAuth } from '../../shared/auth';
import { CodeInput, passwordOk, PasswordRules } from '../../shared/components/auth';
import { Avatar, Badge, Banner, Button, Card, Check, Field, Help, Icon, PhoneField, Row, Seg } from '../../shared/components/harbor';
import {
  codeState, continueLabel, looksLikeShareCode, normalizeCode, NO_SUCH_COACH, SHARE_IN_COACH_BOX, type FoundCoach, type Lookup,
} from '../../shared/logic/coachCodes';
import { joinNames } from '../../shared/logic/names';
import {
  liveNumberError, numberOk, orgName, SKATING_ORGS, type SkatingOrg,
} from '../../shared/logic/registrationNumber';
import { AgreeBox, NOT_AGREED } from '../../shared/legal/Legal';
import type { Acceptance } from '../../shared/legal/versions';
import { familyApi, lookupCoach, type Family } from '../api';
import { AuthShell } from '../components/Shells';

interface Listed { code: string; coach: FoundCoach }
interface SkaterDraft { name: string; org: number; number: string; coaches: string[] | null }

const coachName = (coach: FoundCoach) => `${coach.firstName} ${coach.lastName}`;
const LOGIN_RIGHT = <>Already have an account? <a className="link" href="#/login">Log in</a></>;

function phoneOk(phone: string) {
  const digits = phone.replace(/\D/g, '').length;
  return /^[0-9 +().-]+$/.test(phone.trim()) && digits >= 10 && digits <= 15;
}

export function CoachFound({ coach, extra }: { coach: FoundCoach; extra?: ReactNode }) {
  return (
    <div className="found">
      <span className="avatar" aria-hidden="true">{coach.initials}</span>
      <div><div className="found__name">Coach {coachName(coach)}</div></div>
      {extra}
    </div>
  );
}

export function OrgFields({ org, number, onOrg, onNumber }: { org: number; number: string; onOrg: (index: number) => void; onNumber: (value: string) => void }) {
  const orgInfo = SKATING_ORGS[org]!;
  return (
    <>
      <div className="fieldset ac-org">
        <div className="label">Skating organization</div>
        <Seg label="Skating organization" options={SKATING_ORGS.map((option) => option.name)} selected={org} onSelect={onOrg} />
      </div>
      <Field label={orgInfo.numberLabel} value={number} onChange={onNumber} mono placeholder={orgInfo.example}
        error={liveNumberError(orgInfo.id, number) || undefined}
        hint={`From the skater’s ${orgInfo.name} membership for this season${orgInfo.shape}. It changes every season.`} />
    </>
  );
}

function CoachPick({ coaches, on, onToggle }: { coaches: Listed[]; on: string[]; onToggle: (code: string) => void }) {
  if (coaches.length < 2) return null;
  return (
    <div className="fieldset">
      <div className="label">Which coaches?</div>
      <div className="ac-coachskaters">
        {coaches.map((listed) => <Check key={listed.code} label={`Coach ${coachName(listed.coach)}`} checked={on.includes(listed.code)} onChange={() => onToggle(listed.code)} />)}
      </div>
      {on.length === 0 && <div className="hint hint--error"><Icon name="alert" size={14} />Pick at least one coach.</div>}
    </div>
  );
}

export function Signup({ token, verifyEmail, addedSide, onToken, onDone, onSignInAgain }: {
  /** Set when the family is signed in but hasn't finished signing up. */
  token: string | null;
  /** A coach who just added the family side (Batch 33; design: signup-from-coach): a note on the first step. */
  addedSide?: boolean;
  /** A log-in whose email was never verified: start at the code, then go through sign-up from step 1, signed in. */
  verifyEmail?: string;
  onToken: (token: string) => void;
  onDone: (family: Family) => void;
  onSignInAgain: () => void;
}) {
  const [step, setStep] = useState<0 | 1 | 2 | 3 | 4>(verifyEmail ? 2 : 0);
  const [code6, setCode6] = useState('');
  const [flash, setFlash] = useState('');
  const [typed, setTyped] = useState('');
  const [lookup, setLookup] = useState<Lookup>();
  const [coaches, setCoaches] = useState<Listed[]>([]);
  const [forWho, setForWho] = useState(1);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(verifyEmail ?? '');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [accepted, setAccepted] = useState<Acceptance | null>(null);
  const [tried, setTried] = useState(false);
  const [selfOrg, setSelfOrg] = useState(0);
  const [selfNum, setSelfNum] = useState('');
  const [selfCoaches, setSelfCoaches] = useState<string[] | null>(null);
  const [adult, setAdult] = useState(false);
  const [skaters, setSkaters] = useState<Array<SkaterDraft & { coaches: string[] }>>([]);
  const [draft, setDraft] = useState<SkaterDraft>({ name: '', org: 0, number: '', coaches: null });
  const [done, setDone] = useState<Family | null>(null);
  /** Signed up, but a coach's request couldn't be sent (a 409 from the registration): said on the last step. */
  const [doneNote, setDoneNote] = useState('');
  const [error, setError] = useState('');
  const [existing, setExisting] = useState(false);
  const [busy, setBusy] = useState(false);

  const self = forWho === 0;
  const signedInEmail = token ? emailFromToken(token) : '';
  const listedCodes = coaches.map((listed) => listed.code);
  const state = codeState(typed, lookup, listedCodes);
  const code = normalizeCode(typed);

  // Step 1: look the code up once it has 8 letters and numbers.
  useEffect(() => {
    if (code.length !== 8 || lookup?.code === code) return;
    let live = true;
    lookupCoach(code)
      .then((coach) => live && setLookup({ code, coach }))
      .catch((failure: unknown) => {
        if (!live) return;
        if (failure instanceof ApiError && failure.status === 404) setLookup({ code, coach: null });
        else setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
      });
    return () => { live = false; };
  }, [code, lookup?.code]);

  /** Every coach on the list, plus the one in the box when it's found. */
  const all: Listed[] = useMemo(
    () => (state === 'found' && lookup?.coach ? [...coaches, { code, coach: lookup.coach }] : coaches),
    [state, lookup, coaches, code],
  );
  const multi = all.length > 1;
  const who = multi ? 'your coaches' : all[0] ? `Coach ${all[0].coach.firstName}` : 'your coach';
  const allCodes = all.map((listed) => listed.code);
  const picked = (sel: string[] | null) => (sel ?? allCodes).filter((listedCode) => allCodes.includes(listedCode));
  const toggle = (sel: string[] | null, coachCode: string) => { const current = picked(sel); return current.includes(coachCode) ? current.filter((kept) => kept !== coachCode) : [...current, coachCode]; };

  // -------------------------------------------------------------- step 1
  if (step === 0) {
    const bad = coaches.length > 0 && (state === 'wrong' || state === 'share' || state === 'dup' || state === 'checking');
    const err = state === 'wrong' ? (looksLikeShareCode(typed) ? SHARE_IN_COACH_BOX : NO_SUCH_COACH)
      : state === 'share' ? SHARE_IN_COACH_BOX
        : state === 'dup' ? `Coach ${lookup?.coach?.firstName} is already on your list.` : undefined;
    const addCurrent = () => {
      if (state === 'found' && lookup?.coach) setCoaches([...coaches, { code, coach: lookup.coach }]);
      setTyped('');
    };
    return (
      <AuthShell step={0} ctx="Family sign up" right={token ? null : LOGIN_RIGHT} aside={
        <Help title="How signing up works">Each coach gives you a code. You create an account, add the skater (you or your child), and each coach approves them. Booking with a coach opens as soon as they do.</Help>}>
        {addedSide && token && (
          <Banner tone="success" title="You can now sign up as a family">
            Add the codes of the coaches your skaters take lessons with, then your details and your skaters. You won’t need a new password.
          </Banner>
        )}
        <Card>
          <h1 className="h1">Join your coach on BladeBook</h1>
          <p className="lede">Enter the code your coach gave you. More than one coach? Add each one’s code.</p>
          {error && <Banner tone="danger">{error}</Banner>}
          {coaches.map((listed, index) => (
            <CoachFound key={listed.code} coach={listed.coach} extra={<Button variant="ghost" sm onClick={() => setCoaches(coaches.filter((_, otherIndex) => otherIndex !== index))}>Remove</Button>} />
          ))}
          <Field label={coaches.length ? 'Another coach’s code' : 'Coach code'} value={typed} onChange={(entered) => { setTyped(entered); setError(''); }}
            mono placeholder="e.g. K7QM-4X9T" error={err} hint={state === 'typing' ? 'It links your account to your coach’s lessons.' : undefined} />
          {state === 'found' && lookup?.coach ? (
            <>
              <CoachFound coach={lookup.coach} extra={<Badge tone="success" icon="check">Code found</Badge>} />
              <button type="button" className="addrow" onClick={addCurrent}><Icon name="plus" size={16} />Add another coach</button>
            </>
          ) : !coaches.length && (
            <div className="empty-coach"><Icon name="user" size={20} /><span>Your coach will appear here so you can check it’s the right one.</span></div>
          )}
          <Button block lg iconRight={all.length ? 'arrowR' : undefined} disabled={!all.length || bad}
            onClick={() => { addCurrent(); setStep(1); }}>{continueLabel(all.map((listed) => listed.coach))}</Button>
          <p className="fine center">{bad
            ? `Fix the code or clear the box to continue with ${coaches.length > 1 ? `${coaches.length} coaches` : `Coach ${coaches[0]!.coach.firstName}`}.`
            : all.length ? 'Wrong coach? Check the code with them.' : 'No code? Ask your coach. Every coach has their own.'}</p>
        </Card>
      </AuthShell>
    );
  }

  const coachChip = (
    <Card>
      <div className="eyebrow">Signing up with</div>
      {coaches.map((listed) => (
        <div key={listed.code} className="found found--plain">
          <span className="avatar" aria-hidden="true">{listed.coach.initials}</span>
          <div><div className="found__name">Coach {coachName(listed.coach)}</div><div className="found__sub mono">{listed.code.slice(0, 4)}-{listed.code.slice(4)}</div></div>
        </div>
      ))}
    </Card>
  );

  // -------------------------------------------------------------- step 2
  if (step === 1) {
    const problems = {
      first: first.trim() ? '' : 'Enter your first name.',
      last: last.trim() ? '' : 'Enter your last name.',
      phone: phoneOk(phone) ? '' : 'Enter a mobile number with its area code, like (205) 555-0142.',
      email: token || /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(email.trim()) ? '' : 'Enter an email address like name@example.com.',
      pw: token || passwordOk(pw) ? '' : 'Use a password that meets every rule below.',
      pw2: token || pw2 === pw ? '' : 'The passwords don’t match.',
      agree: accepted ? '' : NOT_AGREED,
    };
    const ok = Object.values(problems).every((problem) => !problem);
    const next = async () => {
      setTried(true);
      if (!ok) return;
      if (token) { setStep(3); return; }
      setBusy(true);
      setError('');
      try {
        // Cognito creates the account and emails the code; it refuses an email that already has an account.
        await familyAuth().signUp(email, pw);
        setCode6('');
        setFlash('');
        setStep(2);
      } catch (failure) {
        if (failure instanceof AuthFailure && failure.code === 'EMAIL_TAKEN') setExisting(true);
        else setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
      } finally {
        setBusy(false);
      }
    };
    const show = (problem: string) => (tried && problem ? problem : undefined);
    return (
      <AuthShell step={1} ctx="Family sign up" right={token ? null : LOGIN_RIGHT} aside={
        <div className="stack">{coachChip}
          <Help title={self ? 'Skating yourself' : 'Signing up for your child?'}>{self ? 'Reminders, confirmations and payment reminders all come to you.' : 'Sign up as yourself. You add your child as a skater on step 4, and you can add more than one.'}</Help>
        </div>}>
        <Card>
          <h1 className="h1">About you</h1>
          <p className="lede">The person who books and pays for lessons.</p>
          {existing && (
            <Banner tone="danger" title="You already have an account with this email">
              <a className="link" href="#/login">Log in instead</a>, or use a different email to sign up.
            </Banner>
          )}
          {error && <Banner tone="danger">{error}</Banner>}
          <div className="fieldset">
            <div className="label">Who are the lessons for?</div>
            <Seg label="Who are the lessons for?" options={['Me (18 or older)', 'A child I’m guardian of']} selected={forWho} onSelect={setForWho} />
            <div className="hint">{self ? 'You’re the skater. Under 18? Your guardian signs up and adds you.' : 'Sign up as yourself. You add your child on step 4.'}</div>
          </div>
          <div className="grid2">
            <Field label={self ? 'First name' : 'Your first name'} value={first} onChange={setFirst} autoComplete="given-name" error={show(problems.first)} />
            <Field label={self ? 'Last name' : 'Your last name'} value={last} onChange={setLast} autoComplete="family-name" error={show(problems.last)} />
          </div>
          <div className="grid2">
            <PhoneField label="Mobile phone" value={phone} onChange={setPhone} autoComplete="tel" error={show(problems.phone)} />
            {token
              ? <div className="field"><label className="label" htmlFor="su-email">Email</label><input id="su-email" className="ctl" value={signedInEmail} disabled readOnly /><div className="hint">You’re signed in with this email.</div></div>
              : <Field label="Email" type="email" value={email} onChange={(entered) => { setEmail(entered); setExisting(false); }} autoComplete="email" error={show(problems.email)} hint="For logging in, confirmations and reminders." />}
          </div>
          {!token && (
            <>
              <Field label="Password" type="password" reveal value={pw} onChange={setPw} autoComplete="new-password" placeholder="At least 8 characters" error={show(problems.pw)} />
              <PasswordRules password={pw} />
              <Field label="Confirm password" type="password" reveal value={pw2} onChange={setPw2} autoComplete="new-password" placeholder="Type it again" noPaste
                error={show(problems.pw2)} hint="Type it again rather than pasting. Pasting is turned off here." />
            </>
          )}
          <div className="fieldset"><div className="label">Text reminders <Badge>Phase 2</Badge></div><div className="hint">Texts come in Phase 2. Until then every reminder and cancellation comes by email.</div></div>
          <AgreeBox side="family" accepted={accepted} onChange={setAccepted} error={show(problems.agree)} />
          <div className="actions">
            <div><Button variant="ghost" icon="arrowL" onClick={() => setStep(0)}>Back</Button></div>
            <div className="actions__r"><Button lg disabled={busy} onClick={next}>{token ? 'Continue' : 'Create account'}</Button></div>
          </div>
        </Card>
      </AuthShell>
    );
  }

  // -------------------------------------------------------------- step 3
  if (step === 2) {
    const verify = async () => {
      if (code6.length !== 6) { setError('Enter the 6-digit code from the email.'); return; }
      setBusy(true);
      setError('');
      try {
        await familyAuth().confirmSignUp(email, code6);
        // Signed in with the Client group now on the account. After a reload the password is gone, so
        // the family logs in and comes back here, with an account and no family yet.
        const newToken = await familyAuth().refresh();
        if (!newToken) { onSignInAgain(); return; }
        onToken(newToken);
        setStep(verifyEmail ? 0 : 3);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
      } finally {
        setBusy(false);
      }
    };
    const resend = async () => {
      setBusy(true);
      setError('');
      try {
        await familyAuth().resendSignUpCode(email);
        setFlash('We sent a new code.');
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
      } finally {
        setBusy(false);
      }
    };
    return (
      <AuthShell step={2} ctx="Family sign up" right={null} aside={
        <Help title="Why a code?">It proves the email is yours before lesson reminders go there. Can’t find it? Check spam for “Your verification code” from BladeBook.</Help>}>
        <Card className="card--center">
          <form onSubmit={(event) => { event.preventDefault(); void verify(); }} noValidate>
            <div className="mailicon"><Icon name="mail" size={26} /></div>
            <h1 className="h1 center">Check your email</h1>
            <p className="lede center">We sent a 6-digit code to <b>{email.trim()}</b>.<br />It expires in 24 hours.</p>
            {flash && <Banner tone="success">{flash}</Banner>}
            {error && <Banner tone="danger">{error}</Banner>}
            <CodeInput value={code6} onChange={setCode6} />
            <Button type="submit" block lg disabled={busy}>Verify email</Button>
            <p className="fine center">
              <button type="button" className="link" onClick={() => void resend()} disabled={busy}>Resend code</button>
              {' · '}<button type="button" className="link" onClick={() => { setError(''); setStep(1); }}>Use a different email</button>
            </p>
          </form>
        </Card>
      </AuthShell>
    );
  }

  // -------------------------------------------------------------- step 4
  if (step === 3) {
    const send = async (body: Omit<Parameters<ReturnType<typeof familyApi>['register']>[0], 'acceptance'>) => {
      if (!token) { onSignInAgain(); return; }
      // After a verified email this step can be reached without step 2 in this page load.
      if (!accepted) { setTried(true); setStep(1); return; }
      setBusy(true);
      setError('');
      const api = familyApi(() => familyAuth().tokens());
      try {
        setDone(await api.register({ ...body, acceptance: accepted }));
        setStep(4);
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 401) onSignInAgain();
        else if (failure instanceof ApiError && failure.status === 409) {
          // The account exists: signed up with some coaches but not all (said on the last step), or "already signed up"
          // after a send whose answer was lost. Either way that's done, so move on with the account as it is.
          try {
            setDone(await api.me());
            setDoneNote(/already signed up/i.test(failure.message) ? '' : failure.message);
            setStep(4);
          } catch {
            setError(failure.message);
          }
        } else {
          // A newer version came into force since the box was ticked: back to the box, with the server's reason.
          if (failure instanceof ApiError && failure.field === 'acceptance') { setAccepted(null); setStep(1); }
          setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
        }
      } finally {
        setBusy(false);
      }
    };
    const base = { firstName: first.trim(), lastName: last.trim(), phone: phone.trim(), coachCodes: allCodes };
    const aside = (title: string, body: string) => (
      <div className="stack">
        <Help title={title}>{body}</Help>
        <Help title={self ? 'Your skater number' : 'Skater numbers'}>Every skater needs a current U.S. Figure Skating, USA Hockey or Learn to Skate USA number to sign up. BladeBook can’t check it; your coach may.</Help>
      </div>
    );
    const sendLabel = multi ? 'Send to your coaches' : `Send to ${who}`;

    if (self) {
      const org = SKATING_ORGS[selfOrg]!.id;
      const mine = picked(selfCoaches);
      return (
        <AuthShell step={3} ctx="Family sign up" right={null}
          aside={aside('Skating yourself', `${multi ? 'Each coach' : who} still approves you before you can book with them. Booking opens here as soon as they do.`)}>
          <Card>
            <h1 className="h1">You’re the skater</h1>
            <p className="lede">Check your details. This is who {who} will see.</p>
            {error && <Banner tone="danger">{error}</Banner>}
            <div className="skater">
              <Avatar name={`${first} ${last}`} />
              <div className="skater__text"><b>{first} {last} <Badge tone="primary">You</Badge></b><small>Adult · from your account details</small></div>
            </div>
            <Check label="I’m 18 or older" sub="If you’re under 18, a guardian needs to sign up and add you as their skater." checked={adult} onChange={setAdult} />
            <OrgFields org={selfOrg} number={selfNum} onOrg={setSelfOrg} onNumber={setSelfNum} />
            <CoachPick coaches={all} on={mine} onToggle={(coachCode) => setSelfCoaches(toggle(selfCoaches, coachCode))} />
            <p className="fine">Booking for someone else? <button type="button" className="link" onClick={() => { setForWho(1); setStep(1); }}>Change who the lessons are for</button>.</p>
            <div className="actions">
              <div><Button variant="ghost" icon="arrowL" onClick={() => setStep(1)}>Back</Button></div>
              <div className="actions__r">
                <Button lg iconRight="arrowR" disabled={busy || !adult || !numberOk(org, selfNum) || !mine.length}
                  onClick={() => send({ ...base, relationship: 'SELF', skaters: [{ name: `${first.trim()} ${last.trim()}`, skatingOrg: org, registrationNumber: selfNum, coachCodes: mine }] })}>
                  {sendLabel}
                </Button>
              </div>
            </div>
          </Card>
        </AuthShell>
      );
    }

    const draftOrg = SKATING_ORGS[draft.org]!.id;
    const draftCoaches = picked(draft.coaches);
    const canAdd = !!draft.name.trim() && numberOk(draftOrg, draft.number) && draftCoaches.length > 0;
    return (
      <AuthShell step={3} ctx="Family sign up" right={null}
        aside={aside('What happens next', `${multi ? 'Each coach approves the skaters who chose them' : `${who} approves each skater`} before they can be booked. You can add more skaters and coaches later from your profile.`)}>
        <Card>
          <h1 className="h1">Who’s skating?</h1>
          <p className="lede">Add everyone who will take lessons with {who}.</p>
          {error && <Banner tone="danger">{error}</Banner>}
          {skaters.length ? skaters.map((skater, index) => (
            <div key={index} className="skater">
              <Avatar name={skater.name} />
              <div className="skater__text"><b>{skater.name}</b>
                <small>Under 18 · your child · {orgName(SKATING_ORGS[skater.org]!.id)} <span className="mono">#{skater.number.replace(/\s+/g, '').toUpperCase()}</span>
                  {multi && ` · ${joinNames(picked(skater.coaches).map((coachCode) => `Coach ${all.find((listed) => listed.code === coachCode)!.coach.firstName}`))}`}</small></div>
              <Button variant="ghost" sm onClick={() => setSkaters(skaters.filter((_, otherIndex) => otherIndex !== index))}>
                Remove</Button>
            </div>
          )) : <p className="fine">No skaters yet. Add at least one.</p>}
          <div className="skater skater--edit">
            <Field label="Skater’s full name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} placeholder="e.g. Ava Park"
              hint="Children under 18. A skater 18 or older signs up for their own account." />
            <OrgFields org={draft.org} number={draft.number} onOrg={(org) => setDraft({ ...draft, org })} onNumber={(number) => setDraft({ ...draft, number })} />
            <CoachPick coaches={all} on={draftCoaches} onToggle={(coachCode) => setDraft({ ...draft, coaches: toggle(draft.coaches, coachCode) })} />
            <div className="skater__actions">
              <Button variant="secondary" sm icon="plus" disabled={!canAdd} onClick={() => {
                setSkaters([...skaters, { ...draft, name: draft.name.trim(), coaches: draftCoaches }]);
                setDraft({ name: '', org: draft.org, number: '', coaches: null });
              }}>{skaters.length ? 'Add another skater' : 'Add skater'}</Button>
            </div>
          </div>
          <div className="actions">
            <div><Button variant="ghost" icon="arrowL" onClick={() => setStep(1)}>Back</Button></div>
            <div className="actions__r">
              <Button lg iconRight="arrowR" disabled={busy || !skaters.length}
                onClick={() => send({ ...base, relationship: 'GUARDIAN', skaters: skaters.map((skater) => ({ name: skater.name, skatingOrg: SKATING_ORGS[skater.org]!.id as SkatingOrg, registrationNumber: skater.number, coachCodes: picked(skater.coaches) })) })}>
                {sendLabel}
              </Button>
            </div>
          </div>
        </Card>
      </AuthShell>
    );
  }

  // -------------------------------------------------------------- step 5
  const fam = done!;
  const doneMulti = fam.coaches.length > 1;
  const doneWho = doneMulti ? 'each coach’s approval' : `Coach ${fam.coaches[0]?.firstName ?? ''}’s approval`;
  return (
    <AuthShell step={4} ctx="Family sign up" right={null} aside={
      <Help title="While you wait">Your account shows your profile and your skaters. You can’t see your coach’s times until a skater is approved.</Help>}>
      <Card>
        <div className="hero hero--success hero--stack">
          <span className="hero__icon"><Icon name="check" size={26} /></span>
          <div><h1 className="h1">You’re in</h1><p className="lede">Signed in as {fam.contact.email}. One thing left: {doneWho}.</p></div>
        </div>
        {doneNote && <Banner tone="warning">{doneNote}</Banner>}
        <div className="listbox">
          {fam.skaters.map((skater) => (
            <Row key={skater.name} lead={<Avatar name={skater.name} size="sm" />} title={skater.name}
              sub={`with ${joinNames(skater.coaches.map((coach) => `Coach ${coach.firstName}`))}`}
              side={<span className="ac-kc__list">{skater.coaches.map((coach) => (
                <Badge key={coach.firstName + coach.lastName} tone="warning" icon="clock">{doneMulti ? `Waiting for Coach ${coach.firstName}` : 'Waiting for approval'}</Badge>
              ))}</span>} />
          ))}
        </div>
        <p className="fine">Booking with {doneMulti ? 'each coach opens as soon as they approve' : `Coach ${fam.coaches[0]?.firstName ?? ''} opens as soon as they approve`}. Check back here.</p>
        <Button block lg onClick={() => onDone(fam)}>Go to my account</Button>
      </Card>
    </AuthShell>
  );
}
