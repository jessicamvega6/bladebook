/**
 * Shared lessons on the family website, Batch 11 (design: client/screens-booking.js → bkShareBox, bkShareResult,
 * bkAskFull*, bkFullCancelAll; client/screens-account.js → acInviteCard, invite; ADR-MASTER section 8;
 * FeatureDecriptions/Schedule lesson split, cancelation.md).
 *
 * The share box asks the share-check as soon as a whole code is in, and the booking can't be sent while the box holds
 * anything that hasn't checked out (2a). Invitations, and the staying family's question, are worked out from the
 * clock (B8): an invitation whose lessons have all started is no longer available. A date past its answer-by time
 * has no card: no answer keeps the lesson at the full price, which the leave already set (owner, 2026-11-23).
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { ApiError } from '../../shared/api/client';
import { Avatar, Badge, Banner, Button, Card, Dialog, Field, Help, Icon, Row } from '../../shared/components/harbor';
import { plural } from '../../shared/logic/booking';
import { firstName } from '../../shared/logic/names';
import { DAYS, DAYS_LONG, MONTHS, dayOfWeek, formatMoney, formatTime, shortDate } from '../../shared/logic/schedule';
import { answerPassed, codeState, normaliseShareCode, splitLine } from '../../shared/logic/sharing';
import type { Family, FamilyApi, Invitation, MyLesson } from '../api';
import { Loading } from '../../shared/components/Loading';

const dDow = (date: string) => `${DAYS[dayOfWeek(date)]}, ${shortDate(date)}`;
const dateBlock = (date: string) => (
  <span className="dateblock"><b>{Number(date.slice(8))}</b><small>{MONTHS[Number(date.slice(5, 7)) - 1]}</small></span>
);
const errorText = (failure: unknown) => (failure instanceof Error ? failure.message : 'Something went wrong. Try again.');

/** "Sun, Nov 15 at 6:00 AM", in the coach's time zone. */
export function atTime(iso: string, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${dDow(`${part('year')}-${part('month')}-${part('day')}`)} at ${formatTime(`${part('hour')}:${part('minute')}`)}`;
}

// ------------------------------------------------------------------ the share box

/** What the share box says now. {@code ready}: the booking may go ahead with {@code code} ({@code null}: book private). */
export interface ShareAnswer { ready: boolean; code: string | null; name?: string; sibling?: boolean }

type Checked =
  | { key: string; at: 'checking' }
  | { key: string; at: 'failed' }
  | { key: string; at: 'nomatch' }
  | { key: string; at: 'done'; name: string; onRoster: boolean; bookable: boolean };

export function ShareBox({ api, coachId, coachFirstName, priceMinor, currency, skater, family, repeat, onlyNote, value, onChange, onAnswer }: {
  api: FamilyApi; coachId: string; coachFirstName: string; priceMinor: number; currency: string | null;
  skater: Family['skaters'][number]; family: Family; repeat: boolean; onlyNote: string; value: string;
  onChange: (value: string) => void; onAnswer: (answer: ShareAnswer) => void;
}) {
  const [checked, setChecked] = useState<Checked | null>(null);
  const [retry, setRetry] = useState(0);
  const st = codeState(value, skater.shareCode);
  const code = st === 'ready' ? normaliseShareCode(value) : null;
  const sibs = family.skaters.filter((other) => other.studentId !== skater.studentId);
  const sibling = code ? sibs.find((skater) => skater.shareCode === code) : undefined;
  const siblingOk = !!sibling && sibling.coaches.some((coach) => coach.coachId === coachId && coach.status === 'ACTIVE');
  const key = `${code}|${coachId}`;
  const answer = checked && checked.key === key ? checked : null;

  useEffect(() => {
    // A sibling is known to the page: no call. Anyone else's code is checked as soon as it's whole.
    if (!code || sibling) return;
    let live = true;
    setChecked({ key, at: 'checking' });
    api.shareCheck(code, coachId)
      .then((result) => live && setChecked({ key, at: 'done', name: result.displayName, onRoster: result.onCoachRoster, bookable: result.bookable !== false }))
      .catch((error: unknown) => live
        && setChecked({ key, at: error instanceof ApiError && error.status === 404 ? 'nomatch' : 'failed' }));
    return () => { live = false; };
  }, [api, code, coachId, key, sibling, retry]);

  const kf = firstName(skater.name);
  let err = '', hint = '';
  let found: { name: string; sibling: boolean } | null = null;
  if (st === 'typing') hint = 'Keep typing. Book stays off until the whole code is in, or the box is empty.';
  else if (st === 'self') err = `That’s ${kf}’s own code. Enter the other skater’s code.`;
  else if (st === 'wrong') err = 'That code doesn’t match a skater. Check it with the other family.';
  else if (sibling) {
    if (siblingOk) found = { name: shortName(sibling.name), sibling: true };
    else err = `${firstName(sibling.name)} is not available to add until Coach ${coachFirstName} accepts them.`;
  } else if (code) {
    if (!answer || answer.at === 'checking') hint = 'Checking the code… Book stays off until it’s checked.';
    else if (answer.at === 'failed') err = 'Couldn’t check that code. Try again.';
    else if (answer.at === 'nomatch') err = 'That code doesn’t match a skater. Check it with the other family.';
    else if (!answer.onRoster) {
      const theirFirstName = firstName(answer.name);
      err = `${answer.name} isn’t one of Coach ${coachFirstName}’s students yet. ${theirFirstName}’s family can sign up with Coach ${coachFirstName}’s code, and once Coach ${coachFirstName} accepts ${theirFirstName} you can share a lesson.`;
    } else if (!answer.bookable) {
      // Says nothing of why. A display name's own full stop ends the sentence.
      err = `Problem with booking for ${answer.name.replace(/\.$/, '')}. Please have them reach out to Coach ${coachFirstName}.`;
    } else found = { name: answer.name, sibling: false };
  }
  const ready = st === 'empty' || !!found;

  useEffect(() => {
    onAnswer({ ready, code: found ? code : null, name: found?.name, sibling: found?.sibling });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, code, found?.name, found?.sibling]);

  return (
    <div className="bk-share">
      <div className="bk-share__head"><Icon name="users" size={16} /><b>Share this lesson</b><span className="label__opt">Optional</span></div>
      <p className="fine">Enter another skater’s share code{sibs.length ? ', or add one of your own skaters' : ''}. Only Coach {coachFirstName}’s students can share a lesson. Another family must accept before their skater joins. {splitLine(priceMinor, currency)}{repeat ? ' Every lesson in the series is shared.' : ''}{onlyNote}</p>
      <Field label="Skater’s share code" value={value} onChange={onChange} mono placeholder="e.g. LIL-6T2NB" error={err || undefined} hint={hint || undefined} />
      {answer?.at === 'failed' && code && !sibling && (
        <div className="bk-share__retry"><Button variant="secondary" sm icon="refresh" onClick={() => setRetry((count) => count + 1)}>Try again</Button>
          <span className="fine">Book stays off until the code is checked, or the box is empty.</span></div>
      )}
      {found && (
        <div className="found"><Avatar name={found.name} size="sm" />
          <div><div className="found__name">{found.name}</div>
            <div className="found__sub">{found.sibling ? `In your family, so ${firstName(found.name)} is added directly. No invitation.` : 'Their family gets an email to accept.'}</div></div>
          <Badge tone="success" icon="check">Code found</Badge></div>
      )}
      {sibs.length > 0 && (
        <div className="bk-share__sibs"><div className="label">Your skaters</div><div className="listbox">
          {sibs.map((ownSkater) => {
            const ok = ownSkater.coaches.some((coach) => coach.coachId === coachId && coach.status === 'ACTIVE');
            const on = ok && !!ownSkater.shareCode && code === ownSkater.shareCode;
            return (
              <Row key={ownSkater.studentId} muted={!ok} lead={<Avatar name={ownSkater.name} size="sm" />} title={ownSkater.name}
                sub={ok ? `Coach ${coachFirstName}’s student · added directly, no invitation` : !ownSkater.coaches.length ? 'Not with a coach yet' : `Not available to add until Coach ${coachFirstName} accepts them`}
                side={!ok ? <Badge tone="neutral" icon="lock">Not available</Badge> : on ? <Badge tone="success" icon="check">Added</Badge>
                  : <Button variant="secondary" sm disabled={!ownSkater.shareCode} onClick={() => ownSkater.shareCode && onChange(ownSkater.shareCode)}>{`Add ${firstName(ownSkater.name)}`}</Button>} />
            );
          })}
        </div></div>
      )}
    </div>
  );
}

/** "Mia R.": first name and the last name's initial (ADR-MASTER section 7). */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  return words.length < 2 ? words[0]! : `${words[0]} ${words[words.length - 1]![0]!.toUpperCase()}.`;
}

/** The result page's line about the share code (design: bkShareResult). */
export function ShareResult({ shared, skaterName, coachFirstName }: {
  shared: { displayName: string; sibling: boolean; lessons: number }; skaterName: string; coachFirstName: string;
}) {
  const fn = firstName(shared.displayName), kf = firstName(skaterName), lessonsText = plural(shared.lessons, 'lesson');
  return shared.sibling
    ? <Banner tone="success" icon="users" title={`${fn} added to ${kf}’s ${shared.lessons === 1 ? 'lesson' : lessonsText}`}>{fn} is in your family, so there’s no invitation.</Banner>
    : <Banner tone="info" icon="users" title={`Invitation sent to ${shared.displayName}’s family`}>
        They get an email to accept sharing {shared.lessons === 1 ? 'the lesson' : `all ${lessonsText}`} with Coach {coachFirstName}, and {fn} joins once they do. Until then it’s {kf}’s lesson alone. You can withdraw the invitation from My bookings until they answer.
      </Banner>;
}

// ---------------------------------------------------------------- invitations

const invWhen = (invitation: Invitation) => invitation.series
  ? `${DAYS_LONG[dayOfWeek(invitation.dates[0]!.date)]}s at ${formatTime(invitation.dates[0]!.startTime)}`
  : `${dDow(invitation.dates[0]!.date)} at ${formatTime(invitation.dates[0]!.startTime)}`;
const invDates = (invitation: Invitation) => invitation.series ? `${shortDate(invitation.dates[0]!.date)} – ${shortDate(invitation.dates[invitation.dates.length - 1]!.date)} · ${plural(invitation.dates.length, 'lesson')}` : '';
/** Still open: some date hasn't started (B8: worked out from the clock). */
export const invOpen = (invitation: Invitation, nowMs = Date.now()) =>
  invitation.dates.some((lessonDate) => Date.parse(lessonDate.startsAtUtc) > nowMs);

/** Home: invitations for the family's skaters still to answer (design: acInviteCard). */
export function InvitationsCard({ invitations }: { invitations: Invitation[] }) {
  const open = invitations.filter((invitation) => invOpen(invitation));
  if (!open.length) return null;
  return (
    <Card flush className="card--attn" title="Shared lesson invitations" sub="Another family invited your skater to share their lesson.">
      {open.map((invitation) => (
        <Row key={invitation.inviteId} lead={<span className="roundicon"><Icon name="users" size={18} /></span>}
          title={`${invitation.inviterName ?? 'Another family'} invited ${firstName(invitation.studentName)} to share a lesson with Coach ${invitation.coachFirstName} ${invitation.coachLastName}`.trim()}
          sub={`${invWhen(invitation)}${invitation.series ? ` · ${invDates(invitation)}` : ''}`
            + `${invitation.inviterSkater ? ` · with ${invitation.inviterSkater}` : ''}`}
          side={<a className="btn btn--primary btn--sm" href={`#/invite/${invitation.inviteId}`}>
            <span>See the invitation</span></a>} />
      ))}
    </Card>
  );
}

/**
 * The invitation page (design: invite): opened from the invitation email, signed in. Who invited, the lesson or series,
 * the skater's share once they join (B10), every clash with the skater's other lessons (B7), and Go ahead / Decline (B11).
 */
export function InvitePage({ api, inviteId, onError }: { api: FamilyApi; inviteId: string; onError: (error: unknown) => void }) {
  const [inv, setInv] = useState<Invitation | null | undefined>(undefined);
  const [done, setDone] = useState<'joined' | 'declined' | null>(null);
  /** Refused because the family's booking with this coach is paused: it can still decline. */
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    api.invitations()
      .then((all) => live && setInv(all.find((invitation) => invitation.inviteId === inviteId) ?? null))
      .catch((error: unknown) => {
        if (live) { if (error instanceof ApiError && error.status === 401) onError(error); else setInv(null); }
      });
    return () => { live = false; };
  }, [api, inviteId, onError]);

  const answer = async (go: boolean) => {
    if (!inv) return;
    setBusy(true);
    setErr('');
    setPaused(false);
    try {
      await (go ? api.acceptInvite(inv.inviteId) : api.declineInvite(inv.inviteId));
      setDone(go ? 'joined' : 'declined');
      window.scrollTo?.(0, 0);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onError(error);
      else { setErr(errorText(error)); setPaused(error instanceof ApiError && error.code === 'BOOKING_PAUSED'); }
    } finally {
      setBusy(false);
    }
  };

  const crumb = <div className="crumb"><a className="link" href="#/home"><Icon name="arrowL" size={14} /> Home</a></div>;
  if (inv === undefined) return <Loading />;
  if (inv === null) {
    return (
      <>{crumb}<div className="hero bk-hero--warn"><span className="hero__icon"><Icon name="clock" size={26} /></span>
        <div><h1 className="h1">This lesson is no longer available</h1><p className="lede">The invitation has ended, or it was answered already.</p></div></div>
        <div><a className="btn btn--secondary" href="#/home"><span>Back to home</span></a></div></>
    );
  }
  const kf = firstName(inv.studentName), host = inv.inviterSkater ?? 'the other skater', coach = inv.coachFirstName;
  const details = (
    <Card title={inv.series ? 'The lessons' : 'The lesson'}>
      <div className="kv"><span className="kv__k">Invited by</span><span className="kv__v">{inv.inviterName ?? 'Another family'}, for {host}</span></div>
      <div className="kv"><span className="kv__k">Lesson</span><span className="kv__v">{inv.series ? `${invWhen(inv)} · ${inv.dates[0]!.durationMinutes} min` : `${invWhen(inv)} · ${inv.dates[0]!.durationMinutes} min`}</span></div>
      {inv.series && <div className="kv"><span className="kv__k">Dates</span><span className="kv__v">{invDates(inv)}</span></div>}
      <div className="kv"><span className="kv__k">Coach</span><span className="kv__v">Coach {coach} {inv.coachLastName}</span></div>
      <div className="kv"><span className="kv__k">Skater</span><span className="kv__v">{inv.studentName}</span></div>
      <div className="kv"><span className="kv__k">Price</span><span className="kv__v">{inv.priceMinor != null && inv.shareMinor != null
        ? `${formatMoney(inv.shareMinor)} for ${kf}${inv.series ? ' per lesson' : ''}: the lesson’s ${formatMoney(inv.priceMinor)}, split between ${inv.skaters} skaters. You pay Coach ${coach} directly.`
        : `You pay Coach ${coach} directly.`}</span></div>
    </Card>
  );
  const page = (top: ReactNode, body: ReactNode = null) => (
    <>{top}<div className="split split--today"><div className="stack">{details}{body}</div>
      <div className="stack"><Help title="Shared lessons">Two skaters share one lesson with Coach {coach}. Each skater’s attendance and payment are kept separately.</Help>
        {inv.series && <Help title="A repeating lesson">Going ahead joins {kf} to every lesson in the series.</Help>}</div></div></>
  );
  const hero = (cls: string, icon: string, title: string, sub: ReactNode) => (
    <>{crumb}<div className={`hero ${cls}`}><span className="hero__icon"><Icon name={icon} size={26} /></span><div><h1 className="h1">{title}</h1><p className="lede">{sub}</p></div></div></>
  );
  if (done === 'joined') return page(hero('hero--success', 'check', `${kf} has joined ${host}’s ${inv.series ? 'lessons' : 'lesson'}`, <>{inv.series ? 'Every lesson in the series is' : 'It’s'} in <a href="#/bookings">My bookings</a>. Coach {coach} sees both skaters.</>));
  if (done === 'declined') return page(hero('bk-hero--warn', 'x', 'Invitation declined', `We’ve told ${inv.inviterName ?? 'the other family'}. Nothing was booked for ${kf}.`));
  if (!invOpen(inv)) return page(hero('bk-hero--warn', 'clock', 'This lesson is no longer available', `It wasn’t answered before it started, so ${kf} wasn’t added.`));
  const open = inv.dates.filter((lessonDate) => Date.parse(lessonDate.startsAtUtc) > Date.now());
  return page(
    <>{crumb}<div className="phead"><div className="phead__text"><h1 className="h1">{inv.inviterName ?? 'Another family'} invited {kf} to share a lesson</h1>
      <p className="lede">{host} and {kf}, together with Coach {coach} {inv.coachLastName}{inv.series ? `, ${invWhen(inv)}` : ` on ${invWhen(inv)}`}.</p></div></div></>,
    <>
      <Card title="Clashes" sub={`Checked against ${kf}’s other lessons, with any coach.`}>
        {inv.clashes.length
          ? <><Banner tone="warning" title={`${plural(inv.clashes.length, 'clash', 'clashes')} with ${kf}’s other lessons`}>{kf} can’t be in two places at once. You can still go ahead and sort out the other lesson.</Banner>
              <div className="listbox">{inv.clashes.map((clash) => (
                <Row key={clash.date + clash.startTime + clash.otherStartTime} lead={<span className="roundicon roundicon--warn"><Icon name="alert" size={16} /></span>}
                  title={dDow(clash.date)} sub={`${formatTime(clash.otherStartTime)} with Coach ${clash.otherCoachFirstName} overlaps this lesson at ${formatTime(clash.startTime)}`} />
              ))}</div></>
          : <Row lead={<span className="roundicon roundicon--ok"><Icon name="check" size={16} /></span>} title="No clashes" sub={`Nothing else is booked for ${kf} at ${inv.series ? 'these times' : 'that time'}.`} />}
      </Card>
      {err && <Banner tone="danger" title="That didn’t go through">{err}{paused && <div className="bk-topay"><a className="btn btn--primary" href="#/payments"><span>Go to Payments</span></a></div>}</Banner>}
      <div className="actions"><div><Button variant="secondary" disabled={busy} onClick={() => answer(false)}>Decline</Button></div>
        <div className="actions__r"><Button lg iconRight="arrowR" disabled={busy} onClick={() => answer(true)}>{busy ? 'Sending…' : 'Go ahead'}</Button></div></div>
      <p className="fine">Going ahead adds {kf} to {inv.series ? `all ${plural(open.length, 'lesson')}` : 'the lesson'} now.</p>
    </>,
  );
}

// ---------------------------------------------------------------- the staying family

/** Lessons waiting for this family's answer: the other skater left in time, not started, answer-by not passed. */
export const waiting = (lessons: MyLesson[], nowMs = Date.now()) => lessons.filter((lesson) =>
  lesson.share?.partnerStatus === 'LEFT'
  && !!lesson.share.answerBy && !answerPassed(lesson.share.answerBy, nowMs) && Date.parse(lesson.startsAtUtc) > nowMs);

/**
 * The staying family's cards on Home and My bookings (design: bkAskFullCards): one card per series (a one-off date is its
 * own). The lesson is already private at the full price; the family keeps it or cancels with no charge, and no answer
 * keeps it (owner, 2026-11-23). For a series, Keep all / Cancel all remaining dates
 * (which confirms) and a choice per date (B3).
 */
export function WaitingCards({ lessons, api, onChanged, onError }: {
  lessons: MyLesson[]; api: FamilyApi; onChanged: () => void; onError: (error: unknown) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [confirmAll, setConfirmAll] = useState<MyLesson[] | null>(null);
  const titleId = useId();
  const groups = new Map<string, MyLesson[]>();
  for (const lesson of waiting(lessons).sort((left, right) => left.startsAtUtc.localeCompare(right.startsAtUtc))) {
    const groupKey = lesson.recurrenceId ?? `${lesson.coachId}|${lesson.studentId}|${lesson.date}|${lesson.startTime}`;
    groups.set(groupKey, [...(groups.get(groupKey) ?? []), lesson]);
  }
  if (!groups.size && !msg) return null;

  const run = async (ls: MyLesson[], keep: boolean) => {
    setBusy(true);
    setMsg('');
    try {
      const l0 = ls[0]!;
      const result = await (keep ? api.keep : api.cancelWaiting)({ coachId: l0.coachId, studentId: l0.studentId, startTime: l0.startTime, dates: ls.map((lesson) => lesson.date) });
      const kf = firstName(l0.studentName);
      setMsg(`${keep ? `Kept ${plural(result.done.length, 'lesson')} for ${kf} at the full price.` : `Cancelled ${plural(result.done.length, 'lesson')} for ${kf}, with no charge.`}${result.skipped.length ? ` ${plural(result.skipped.length, 'date')} had already started or been answered, so ${result.skipped.length === 1 ? 'it was' : 'they were'} left alone.` : ''}`);
      setConfirmAll(null);
      onChanged();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onError(error);
      else setMsg(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const full = (lesson: MyLesson) => formatMoney(lesson.share?.fullPriceMinor ?? lesson.priceMinor ?? 0);
  const by = (lesson: MyLesson) => atTime(lesson.share!.answerBy!, lesson.coachTz);
  return (
    <>
      {msg && <Banner tone="info" title={msg} />}
      {[...groups.entries()].map(([groupKey, ls]) => {
        const l0 = ls[0]!, kf = firstName(l0.studentName), who = l0.share?.partnerName ?? 'The other skater';
        if (ls.length === 1) {
          return (
            <section key={groupKey} className="card card--attn"><div className="card__body"><div className="decide">
              <div><div className="row__title">{who} can’t make {kf}’s shared lesson on {dDow(l0.date)} at {formatTime(l0.startTime)}</div>
                <div className="row__sub">{kf}’s lesson is now private at the full {full(l0)}. Keep it, or cancel it with no charge by {by(l0)}. If you don’t answer, {kf} keeps the lesson at {full(l0)}.</div></div>
              <div className="decide__btns"><Button variant="secondary" disabled={busy} onClick={() => run(ls, false)}>Cancel, no charge</Button>
                <Button disabled={busy} onClick={() => run(ls, true)}>{`Keep at ${full(l0)}`}</Button></div>
            </div></div></section>
          );
        }
        const total = formatMoney(ls.reduce((sum, lesson) => sum + (lesson.share?.fullPriceMinor ?? lesson.priceMinor ?? 0), 0));
        return (
          <section key={groupKey} className="card card--attn"><div className="card__body"><div className="stack">
            <div><div className="row__title">{who} can’t make {kf}’s shared {DAYS_LONG[dayOfWeek(l0.date)]} lessons at {formatTime(l0.startTime)}</div>
              <div className="row__sub">{plural(ls.length, 'date')} {ls.length === 1 ? 'is' : 'are'} now private for {kf} at the full {full(l0)} each. Keep them, or cancel them with no charge, each by its time. A date you don’t answer stays booked at {full(l0)}.</div></div>
            <div className="listbox">{ls.map((lesson) => (
              <Row key={lesson.date} lead={dateBlock(lesson.date)} title={`${dDow(lesson.date)} · ${formatTime(lesson.startTime)}`} sub={`Answer by ${by(lesson)}`}
                side={<div className="decide__btns"><Button variant="secondary" sm disabled={busy} onClick={() => run([lesson], false)}>Cancel</Button>
                  <Button variant="secondary" sm disabled={busy} onClick={() => run([lesson], true)}>{`Keep at ${full(lesson)}`}</Button></div>} />
            ))}</div>
            <div className="kv"><span className="kv__k">Keep all</span><span className="kv__v">{plural(ls.length, 'lesson')} · <b>{total}</b></span></div>
            <div className="decide__btns"><Button variant="secondary" disabled={busy} onClick={() => setConfirmAll(ls)}>Cancel all remaining dates</Button>
              <Button disabled={busy} onClick={() => run(ls, true)}>Keep all remaining dates</Button></div>
          </div></div></section>
        );
      })}
      {confirmAll && (
        <Dialog onClose={() => setConfirmAll(null)} labelledBy={titleId}>
          <div className="dialog__icon dialog__icon--danger"><Icon name="calOff" size={22} /></div>
          <h2 className="h2" id={titleId}>Cancel all remaining dates?</h2>
          <p className="fine">{firstName(confirmAll[0]!.studentName)}’s {plural(confirmAll.length, 'lesson')}:</p>
          <div className="bk-dlist">{confirmAll.map((lesson) => <Row key={lesson.date} lead={dateBlock(lesson.date)} title={`${dDow(lesson.date)} · ${formatTime(lesson.startTime)}`} sub={`${lesson.durationMinutes} minutes`} />)}</div>
          <p className="fine">No charge. This can’t be undone.</p>
          <div className="dialog__actions"><Button variant="secondary" disabled={busy} onClick={() => setConfirmAll(null)}>Keep them</Button>
            <Button variant="danger" disabled={busy} onClick={() => run(confirmAll, false)}>{`Cancel ${plural(confirmAll.length, 'lesson')}`}</Button></div>
        </Dialog>
      )}
    </>
  );
}
