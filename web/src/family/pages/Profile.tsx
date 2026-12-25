/**
 * Profile (design: client/screens-account.js SCREENS.profile; FeatureDecriptions/ClientProfileView).
 *
 * Built: the family's name and mobile (saved to the family's own profile; each coach's copy follows through
 * consumer-family-sync, called in-process locally), the skaters with their numbers and coaches, and the
 * coaches; Add a skater, with "None of my coaches yet", and Add a coach (A9; and item k; Batch 15).
 * The login email is shown read-only: families don’t change it (owner, 2026-11-20, I32). Not built here: share codes (gap G-17).
 * Signing in, at the foot: two-step sign-in turned on and off (Batch 35; components/TwoStep.tsx).
 * Emails you get, under Your details, has no design page: two switches with their own Save.
 *
 * "Which coaches?" lists only coaches who've approved one of the family's skaters: a waiting family is never given a
 * coach's ID (ADR-MASTER section 16). A coach still waiting is reached through Add a coach, with their code.
 */
import { Fragment, useEffect, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { Avatar, Badge, Banner, Button, Card, Check, Field, Icon, PhoneField, Row, Toggle } from '../../shared/components/harbor';
import { looksLikeShareCode, normalizeCode, SHARE_IN_COACH_BOX, type FoundCoach } from '../../shared/logic/coachCodes';
import { firstName, joinNames } from '../../shared/logic/names';
import { numberOk, orgName, SKATING_ORGS } from '../../shared/logic/registrationNumber';
import { lookupCoach, type EmailSwitches, type Family, type FamilyApi } from '../api';
import { FamilyTwoStepRow } from '../components/TwoStep';
import { CoachFound, OrgFields } from './Signup';

/** The profile's wording (design: "Check it with the coach who gave it to you"), not the sign-up's. */
const WRONG_CODE = 'That code doesn’t match a coach. Check it with the coach who gave it to you. Codes are 8 letters and numbers.';

type Skater = Family['skaters'][number];

function statusBadge(ok: boolean, label?: string) {
  return ok ? <Badge tone="success" icon="check">{label ?? 'Approved'}</Badge> : <Badge tone="warning" icon="clock">{label ? `Waiting for ${label}` : 'Waiting for approval'}</Badge>;
}

/**
 * Emails you get (ClientProfileView): the family's two emails that can be switched off, one choice for every coach.
 * Its Save sits with its switches, as the details' Save does with its fields.
 */
function EmailsYouGet({ family, api, onSaved, onError }: {
  family: Family; api: FamilyApi; onSaved: (updated: Family) => void; onError: (error: unknown) => void;
}) {
  const [switches, setSwitches] = useState<EmailSwitches>(family.emailSwitches);
  const [busy, setBusy] = useState(false);
  const flip = (name: keyof EmailSwitches) => setSwitches({ ...switches, [name]: !switches[name] });
  const changed = switches.dayOf !== family.emailSwitches.dayOf || switches.bookingConfirmation !== family.emailSwitches.bookingConfirmation;
  const save = async () => {
    setBusy(true);
    try {
      onSaved(await api.saveEmailSwitches(switches));
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Emails you get" flush
      sub={family.coaches.length > 1 ? 'Choose which of these you get. Each switch covers all your coaches.' : 'Choose which of these you get.'}>
      <Toggle label="Morning lesson email" on={switches.dayOf} onToggle={() => flip('dayOf')}
        sub="The morning of each lesson day: that day’s lessons and times." />
      <Toggle label="Booking confirmation" on={switches.bookingConfirmation} onToggle={() => flip('bookingConfirmation')}
        sub={<>When you book. Your lessons are always on <a className="link" href="#/bookings">My bookings</a>.</>} />
      <div className="card__note"><Icon name="info" size={14} /> Payment reminders, cancellations, schedule changes and shared-lesson emails are always sent.</div>
      <div className="card__foot"><Button block disabled={busy || !changed} onClick={save}>Save email choices</Button></div>
    </Card>
  );
}

export function Profile({ family, api, onChange, onSignOut, onError }: {
  family: Family; api: FamilyApi; onChange: (updated: Family) => void; onSignOut: () => void; onError: (error: unknown) => void;
}) {
  const contact = family.contact;
  const [first, setFirst] = useState(contact.firstName);
  const [last, setLast] = useState(contact.lastName);
  const [phone, setPhone] = useState(contact.phone);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<{ field?: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const self = contact.relationship === 'SELF';
  const multi = family.coaches.length > 1;
  const coach = family.coaches[0];

  const save = async () => {
    setBusy(true);
    setSaved(false);
    setProblem(undefined);
    try {
      onChange(await api.updateContact({ firstName: first, lastName: last, phone }));
      setSaved(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) setProblem({ field: error.field, message: error.message });
      else onError(error);
    } finally {
      setBusy(false);
    }
  };
  const err = (field: string) => (problem?.field === field ? problem.message : undefined);

  const added = (updated: Family, message: string) => { onChange(updated); setSaved(false); setFlash(message); };

  const skaterRow = (skater: Skater) => (
    <Fragment key={skater.name}>
      <Row lead={<Avatar name={skater.name} size="sm" />} title={skater.name}
        sub={<>{skater.isMinor ? 'Under 18' : 'Adult'} · {orgName(skater.skatingOrg)} <span className="mono">#{skater.registrationNumber}</span></>}
        side={!skater.coaches.length ? <Badge tone="neutral" icon="info">Not with a coach yet</Badge>
          : multi ? undefined : statusBadge(skater.coaches.some((skaterCoach) => skaterCoach.status === 'ACTIVE'))} />
      {multi && skater.coaches.length > 0 && (
        <div className="ac-code ac-kc"><span className="ac-code__label">Coaches</span>
          <span className="ac-kc__list">{skater.coaches.map((skaterCoach) => <span key={skaterCoach.firstName + skaterCoach.lastName}>{statusBadge(skaterCoach.status === 'ACTIVE', `Coach ${skaterCoach.firstName}`)}</span>)}</span>
        </div>
      )}
      {skater.shareCode && (
        <div className="ac-code"><span className="ac-code__label">Share code</span><span className="mono ac-code__v">{skater.shareCode}</span>
          <span className="ac-code__btns"><Button variant="ghost" sm icon="copy" onClick={() => copyCode(skater.shareCode!)}>Copy</Button></span></div>
      )}
    </Fragment>
  );
  // A skater's share code never changes (owner, 2026-10-13); another family enters it to share a lesson (G-17).
  const copyCode = (code: string) => {
    void navigator.clipboard?.writeText(code).catch(() => undefined);
    setFlash(`Copied ${code}.`);
  };

  return (
    <>
      <div className="phead"><div className="phead__text">
        <h1 className="h1">Profile</h1>
        <p className="lede">{multi ? 'How your coaches and BladeBook reach you.' : `How Coach ${coach?.firstName ?? ''} and BladeBook reach you.`}</p>
      </div></div>
      {saved && <Banner tone="success">Saved. Your coaches see the change too.</Banner>}
      {flash && <Banner tone="success">{flash}</Banner>}
      {problem && !problem.field && <Banner tone="danger">{problem.message}</Banner>}
      <Card title="Your details">
        <div className="grid2">
          <Field label={self ? 'First name' : 'Your first name'} value={first} onChange={setFirst} autoComplete="given-name" error={err('firstName')} />
          <Field label={self ? 'Last name' : 'Your last name'} value={last} onChange={setLast} autoComplete="family-name" error={err('lastName')} />
        </div>
        <div className="grid2">
          <PhoneField label="Mobile phone" value={phone} onChange={setPhone} autoComplete="tel" error={err('phone')} />
          <div className="field">
            <label className="label" htmlFor="pr-email">Email</label>
            <input id="pr-email" className="ctl" value={contact.email} disabled readOnly />
            <div className="hint">You log in with this.</div>
          </div>
        </div>
        {/* Save sits with the fields it saves, not at the foot of the page (Polish List, 2026-12-17). */}
        <Button block disabled={busy} onClick={save}>Save</Button>
        <div className="fieldset"><div className="label">Text reminders <Badge>Phase 2</Badge></div><div className="hint">Texts come in Phase 2. Until then every reminder and cancellation comes by email.</div></div>
        <div className="fieldset"><div className="label">Profile picture <Badge>Phase 2</Badge></div>
          <div className="photo-pick"><Avatar name={`${contact.firstName} ${contact.lastName}`} size="lg" /><Button variant="secondary" sm disabled>Choose a picture</Button><span className="hint">Picking a picture comes in Phase 2.</span></div>
        </div>
      </Card>
      <EmailsYouGet family={family} api={api} onError={onError}
        onSaved={(updated) => { onChange(updated); setSaved(false); setFlash('Saved. Your email choices are updated.'); }} />
      <Card title="Skaters" flush sub={multi || family.skaters.some((skater) => !skater.coaches.length) ? 'Everyone in your family who skates, and the coaches they’re with.' : `Everyone who takes lessons with Coach ${coach?.firstName ?? ''}.`}>
        {family.skaters.map(skaterRow)}
        {family.skaters.some((skater) => skater.shareCode) && <div className="card__note"><Icon name="users" size={14} /> To share a lesson, give a skater’s share code to the other family. They enter it when they book.</div>}
        {self ? <div className="card__note"><Icon name="info" size={14} /> You skate yourself. To book for a child, they need their own family account.</div>
          : <AddSkater family={family} api={api} onAdded={added} onError={onError} />}
      </Card>
      <Card title="Your coaches" flush sub="Each coach approves your skaters and sets their own times and prices.">
        {family.coaches.map((familyCoach) => {
          const ok = familyCoach.status === 'ACTIVE';
          return (
            <Row key={familyCoach.firstName + familyCoach.lastName} lead={<Avatar name={`${familyCoach.firstName} ${familyCoach.lastName}`} size="sm" />} title={`Coach ${familyCoach.firstName} ${familyCoach.lastName}`}
              sub={familyCoach.skaterNames
                .map((skaterName) => `${firstName(skaterName)}${familyCoach.waitingNames.includes(skaterName) ? ' (waiting)' : ''}`)
                .join(', ')}
              side={statusBadge(ok)} />
          );
        })}
        {!family.coaches.length && <div className="row"><span className="muted">No coaches yet.</span></div>}
        <AddCoach family={family} api={api} onAdded={added} onError={onError} />
      </Card>
      {/* Two-step sign-in (Batch 35; design: client/screens-mfa.js profile-mfa-off, profile-mfa-on). */}
      <Card title="Signing in" sub={`You log in with ${contact.email}. To change your password, use Forgot/change password on Log in.`}>
        <FamilyTwoStepRow email={contact.email} onFlash={(message) => { setSaved(false); setFlash(message); }} onSignedOut={onError} />
      </Card>
      <div className="actions">
        <div />
        <div className="actions__r">
          <Button variant="ghost" onClick={onSignOut}>Log out</Button>
        </div>
      </div>
    </>
  );
}

type Added = (updated: Family, message: string) => void;
const coachLabel = (cs: Array<{ firstName: string }>, and = 'and') =>
  joinNames(cs.map((coach) => `Coach ${coach.firstName}`), and);

/** Profile → Add a skater (design: SCREENS.profile, profile-add-skater-*): always asks which coaches, or none yet. */
function AddSkater({ family, api, onAdded, onError }: { family: Family; api: FamilyApi; onAdded: Added; onError: (error: unknown) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [org, setOrg] = useState(0);
  const [num, setNum] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [none, setNone] = useState(false);
  const [problem, setProblem] = useState<{ field?: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const approved = family.coaches.filter((familyCoach): familyCoach is typeof familyCoach & { coachId: string } =>
    familyCoach.coachId !== null);
  const waiting = family.coaches.filter((familyCoach) => familyCoach.coachId === null);
  const chosen = approved.filter((familyCoach) => picked.includes(familyCoach.coachId));
  const reset = () => { setOpen(false); setName(''); setOrg(0); setNum(''); setPicked([]); setNone(false); setProblem(undefined); };

  if (!open) {
    return <button type="button" className="addrow" onClick={() => setOpen(true)}><Icon name="plus" size={16} />Add a skater</button>;
  }
  const orgId = SKATING_ORGS[org]!.id;
  const ready = name.trim() !== '' && numberOk(orgId, num) && (none || chosen.length > 0);
  const send = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const skaterName = name.trim();
      const updated = await api.addSkater({ name: skaterName, skatingOrg: orgId, registrationNumber: num, coachIds: none ? [] : chosen.map((familyCoach) => familyCoach.coachId), noCoach: none });
      onAdded(updated, chosen.length && !none
        ? `${skaterName} added. ${coachLabel(chosen)} will approve them before you can book with ${chosen.length > 1 ? 'them' : 'that coach'}.`
        : `${skaterName} added. They’re not with a coach yet. When you have the coach’s code, use Add a coach.`);
      reset();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 400 || error.status === 409)) setProblem({ field: error.field, message: error.message }); else onError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ac-add">
      <Field label="Skater’s full name" value={name} onChange={setName} placeholder="e.g. Lily Chen"
        hint="Children under 18. A skater 18 or older signs up for their own account." error={problem?.field === 'name' ? problem.message : undefined} />
      <OrgFields org={org} number={num} onOrg={setOrg} onNumber={setNum} />
      <div className="fieldset">
        <div className="label">Which coaches?</div>
        <div className="ac-coachskaters">
          {approved.map((familyCoach) => (
            <Check key={familyCoach.coachId} label={`Coach ${familyCoach.firstName} ${familyCoach.lastName}`}
              checked={picked.includes(familyCoach.coachId)}
              onChange={() => { setNone(false); setPicked(picked.includes(familyCoach.coachId) ? picked.filter((pickedId) => pickedId !== familyCoach.coachId) : [...picked, familyCoach.coachId]); }} />
          ))}
          <Check label="None of my coaches yet" sub="For a skater who’ll start with a new coach. Use Add a coach when you have their code." checked={none}
            onChange={() => { setNone(!none); if (!none) setPicked([]); }} />
        </div>
        <div className="hint">Pick each coach the new skater will take lessons with, or none yet. You can add more later.</div>
        {/* Not in the design: a coach still waiting to approve anyone can't be picked here (their ID isn't given out). */}
        {waiting.length > 0 && <div className="hint">{coachLabel(waiting)} {waiting.length > 1 ? 'aren’t' : 'isn’t'} listed until they approve one of your skaters. To add this skater for them now, choose “None of my coaches yet”, then Add a coach with their code.</div>}
      </div>
      {none ? <Banner tone="info" title="Not with a coach yet">You can’t book for them, or add them to a shared lesson, until a coach approves them. No coach is told about them until you add one.</Banner>
        : chosen.length > 1 ? <Banner tone="info" title="Each coach you pick approves the new skater">You can book with a coach once they approve.</Banner>
          : <Banner tone="info" title={`${chosen.length ? `Coach ${chosen[0]!.firstName}` : 'The coach you pick'} approves new skaters`}>You can book for them once they’re approved.</Banner>}
      {problem && problem.field !== 'name' && <Banner tone="danger">{problem.message}</Banner>}
      <div className="skater__actions">
        <Button variant="ghost" sm onClick={reset}>Cancel</Button>
        <Button variant="secondary" sm icon="plus" disabled={!ready || busy} onClick={() => void send()}>Add skater</Button>
      </div>
    </div>
  );
}

/** Profile → Add a coach (design: acCoachesCard, profile-add-coach-*): the coach's code, then which skaters join them. */
function AddCoach({ family, api, onAdded, onError }: { family: Family; api: FamilyApi; onAdded: Added; onError: (error: unknown) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [lookup, setLookup] = useState<{ code: string; coach: FoundCoach | null }>();
  const [skaterIds, setSkaterIds] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const code = normalizeCode(typed);

  useEffect(() => {
    if (code.length !== 8 || lookup?.code === code) return;
    let live = true;
    lookupCoach(code)
      .then((coach) => live && setLookup({ code, coach }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.status === 404) setLookup({ code, coach: null }); else onError(error);
      });
    return () => { live = false; };
  }, [code, lookup?.code, onError]);

  const reset = () => { setOpen(false); setTyped(''); setSkaterIds([]); setProblem(''); };
  if (!open) {
    return <button type="button" className="addrow" onClick={() => setOpen(true)}><Icon name="plus" size={16} />Add a coach</button>;
  }
  const found = code.length === 8 && lookup?.code === code ? lookup.coach : undefined;
  const wrong = code.length === 8 && lookup?.code === code && lookup.coach === null;
  /** This skater's link with the found coach, matched by name: the code lookup gives no ID. */
  const linkWith = (skater: Skater) => (found ? skater.coaches.find((skaterCoach) => skaterCoach.firstName === found.firstName && skaterCoach.lastName === found.lastName) : undefined);
  const chosen = family.skaters.filter((skater) => skaterIds.includes(skater.studentId) && !linkWith(skater));
  const err = wrong ? (looksLikeShareCode(typed) ? SHARE_IN_COACH_BOX : WRONG_CODE) : code.length < 8 && looksLikeShareCode(typed) ? SHARE_IN_COACH_BOX : problem || undefined;
  const send = async () => {
    if (!found) return;
    setBusy(true);
    setProblem('');
    try {
      const updated = await api.addCoach({ coachCode: code, studentIds: chosen.map((skater) => skater.studentId) });
      onAdded(updated, `Sent to Coach ${found.firstName} ${found.lastName}. ${joinNames(chosen.map((skater) => firstName(skater.name)), 'and')} can book with Coach ${found.firstName} once they approve.`);
      reset();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 400 || error.status === 409)) setProblem(error.message);
      else onError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ac-add">
      <Field label="Coach code" value={typed} onChange={(entered) => { setTyped(entered); setProblem(''); }} mono placeholder="e.g. K7QM-4X9T" error={err}
        hint={!found && !err ? 'Every coach has their own code. Ask the new coach for theirs.' : undefined} />
      {found && (
        <>
          <CoachFound coach={found} extra={<Badge tone="success" icon="check">Code found</Badge>} />
          <div className="fieldset">
            <div className="label">Who will skate with Coach {found.firstName}?</div>
            <div className="ac-coachskaters">
              {family.skaters.map((skater) => {
                const st = linkWith(skater);
                if (st) {
                  return (
                    <div key={skater.studentId} className="check ac-check--done">
                      <span className="check__text"><span className="check__label">{skater.name}</span>
                        <span className="check__sub">{st.status === 'ACTIVE' ? `Already Coach ${found.firstName}’s student` : `Already waiting for Coach ${found.firstName}`}</span></span>
                      <Badge tone={st.status === 'ACTIVE' ? 'success' : 'warning'}>{st.status === 'ACTIVE' ? 'Approved' : 'Waiting'}</Badge>
                    </div>
                  );
                }
                return <Check key={skater.studentId} label={skater.name} checked={skaterIds.includes(skater.studentId)}
                  sub={skater.coaches.length
                    ? `Also with ${skater.coaches.map((skaterCoach) => `Coach ${skaterCoach.firstName}`).join(', ')}` : undefined}
                  onChange={() => setSkaterIds(skaterIds.includes(skater.studentId) ? skaterIds.filter((skaterId) => skaterId !== skater.studentId) : [...skaterIds, skater.studentId])} />;
              })}
            </div>
            <div className="hint">Skater not listed? Add them under Skaters and choose “None of my coaches yet”. They’ll then appear here.</div>
          </div>
          <Banner tone="info" title={`Coach ${found.firstName} approves each skater`}>You can book with Coach {found.firstName} once they do. Your other coaches aren’t affected.</Banner>
        </>
      )}
      <div className="skater__actions">
        <Button variant="ghost" sm onClick={reset}>Cancel</Button>
        <Button variant="secondary" sm icon="arrowR" disabled={!found || !chosen.length || busy} onClick={() => void send()}>{found ? `Send to Coach ${found.firstName}` : 'Send'}</Button>
      </div>
    </div>
  );
}
