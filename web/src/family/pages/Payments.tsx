/**
 * The family's Payments page (design: client/screens-pay.js; FeatureDecriptions/Family Pay Buttons.md; ADR-MASTER section
 * 12). Batch 34. One section per coach, each with its own total and Pay button. Choosing how to pay saves the report, then
 * opens the coach's app; only the coach's confirmation marks a lesson paid. A report can be undone until then.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { Avatar, Badge, Banner, Button, Card, Check, Dialog, Icon } from '../../shared/components/harbor';
import { Loading } from '../../shared/components/Loading';
import { plural } from '../../shared/logic/booking';
import { exactMoney, feeSplit } from '../../shared/logic/latePayments';
import { VIA, reportText, type PaidVia } from '../../shared/logic/payments';
import { DAYS, dayOfWeek, formatMoney, formatTime, shortDate } from '../../shared/logic/schedule';
import type { FamilyApi, PayCoach, PayLesson } from '../api';
import { payLink } from '../payLinks';

const money = (minor: number, currency: string) => `${currency === 'CAD' ? 'CA' : ''}${formatMoney(minor)}`;
const first = (name: string) => name.trim().split(/\s+/)[0]!;
const dayText = (date: string) => `${DAYS[dayOfWeek(date)]}, ${shortDate(date)}`;
const total = (lessons: PayLesson[]) => lessons.reduce((sum, lesson) => sum + (lesson.amountMinor ?? 0), 0);

const STATUS: Record<PayLesson['status'], [string, string, string?]> = {
  OWED: ['Owed', 'warning'], PENDING: ['Pending', 'neutral', 'clock'], PAID: ['Paid', 'success', 'check'], WAIVED: ['Waived', 'neutral'],
};
const WHY: Record<NonNullable<PayLesson['why']>, string> = {
  PRESENT: 'Present', NO_SHOW: 'No-show', CANCELLED_LATE: 'Cancelled late', NOT_STARTED: '', NOT_RECORDED: 'Attendance not recorded yet',
};

/** The lesson the reminder email's button named, "2026-11-16#06:00#<skater>", or null. */
export function lessonInRoute(route: string): string | null {
  return new URLSearchParams(route.split('?')[1] ?? '').get('lesson');
}

/** Opened during the tap, before the report is saved, because browsers block a window opened any later. */
function openWaiting(): Window | null {
  const opened = window.open('about:blank', '_blank');
  if (opened) opened.opener = null;
  return opened;
}

export function Payments({ api, route, onError }: { api: FamilyApi; route: string; onError: (error: unknown) => void }) {
  const [coaches, setCoaches] = useState<PayCoach[] | null>(null);
  const [older, setOlder] = useState(false);
  const [reload, setReload] = useState(0);
  const [ticked, setTicked] = useState<string[]>([]);
  const [paying, setPaying] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const [failed, setFailed] = useState('');
  const fromEmail = lessonInRoute(route);
  const [emailUsed, setEmailUsed] = useState('');

  useEffect(() => {
    let live = true;
    api.payments(older).then((loaded) => live && setCoaches(loaded)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, older, reload, onError]);

  // The email's lesson starts ticked, once: unticking it, or paying for it, isn't undone by a reload of the list.
  useEffect(() => {
    if (!coaches || !fromEmail || emailUsed === fromEmail) return;
    setEmailUsed(fromEmail);
    const lesson = coaches.flatMap((coach) => coach.toPay).find((candidate) => candidate.key === `SEAT#${fromEmail}`);
    if (lesson?.canPay) setTicked((keys) => [...new Set([...keys, lesson.key])]);
  }, [coaches, fromEmail, emailUsed]);

  /** Something changed on the server since the page loaded: say so and show the list as it is now. */
  const showFailure = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status !== 401 && error.status !== 403) {
      setFailed(error.message);
      setReload((count) => count + 1);
    } else onError(error);
  }, [onError]);

  if (!coaches) return <Loading />;

  const tickedOf = (coach: PayCoach) => coach.toPay.filter((lesson) => lesson.canPay && ticked.includes(lesson.key));
  /** The list as the server now has it, without reading again: its index can be a moment behind the write. */
  const replace = (coachId: string, change: (coach: PayCoach) => PayCoach) =>
    setCoaches((all) => all && all.map((coach) => (coach.coachId === coachId ? change(coach) : coach)));

  const pay = async (coach: PayCoach, via: PaidVia, handle: string | null) => {
    const lessons = tickedOf(coach);
    const opensApp = payLink(via, handle, total(lessons), coach.currency) !== null;
    const appWindow = opensApp ? openWaiting() : null;
    setBusy(true);
    setFailed('');
    setFlash('');
    try {
      const reported = await api.reportPaid(coach.coachId, lessons, via, total(lessons));
      const keys = lessons.map((lesson) => lesson.key);
      replace(coach.coachId, (before) => ({
        ...before,
        toPay: before.toPay.filter((lesson) => !keys.includes(lesson.key)),
        done: [...before.toPay.filter((lesson) => keys.includes(lesson.key)).map((lesson) => ({ ...lesson, report: reported.report })), ...before.done]
          .sort((a, b) => `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`)),
      }));
      setTicked((all) => all.filter((key) => !keys.includes(key)));
      setPaying(null);
      setFlash(`Reported to Coach ${coach.firstName}: ${plural(lessons.length, 'lesson')} paid by ${VIA[via]}.`);
      const link = payLink(via, handle, reported.totalMinor, reported.currency);
      if (link && appWindow) appWindow.location.href = link;
      else if (link) window.location.assign(link);
    } catch (error) {
      appWindow?.close();
      setPaying(null);
      showFailure(error);
    } finally {
      setBusy(false);
    }
  };

  const undo = async (coach: PayCoach, lesson: PayLesson) => {
    setFailed('');
    setFlash('');
    setBusy(true);
    try {
      await api.undoReport(coach.coachId, lesson);
      replace(coach.coachId, (before) => ({
        ...before,
        done: before.done.filter((candidate) => candidate.key !== lesson.key),
        toPay: [...before.toPay, { ...lesson, report: null }].sort((a, b) => `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`)),
      }));
      setFlash('Report taken back.');
    } catch (error) {
      showFailure(error);
    } finally {
      setBusy(false);
    }
  };

  const lessonRow = (coach: PayCoach, lesson: PayLesson) => {
    const lateFee = lesson.amountMinor === null ? 0 : lesson.lateFeeMinor ?? 0;
    const isTicked = lesson.canPay && !lesson.report && ticked.includes(lesson.key);
    const open = (lesson.status === 'OWED' || lesson.status === 'PENDING') && !lesson.report;
    const [label, tone, icon] = lesson.report ? ['Reported paid', 'primary', 'check'] : STATUS[lesson.status];
    const sub = lesson.report
      ? <>{reportText(lesson.report)} · <button type="button" className="link pay-undo" disabled={busy} onClick={() => void undo(coach, lesson)}
          aria-label={`Undo for ${first(lesson.studentName)}’s lesson on ${dayText(lesson.date)}`}>Undo</button></>
      : lesson.status === 'PAID' ? `Coach ${coach.firstName} marked it paid`
        : lesson.status === 'WAIVED' ? `Coach ${coach.firstName} waived it`
          : [lesson.why ? WHY[lesson.why] : '', lesson.canPay ? '' : 'You can pay once it starts'].filter(Boolean).join(' · ');
    return (
      <div key={lesson.key} className={`pay-row${open ? '' : ' pay-row--done'}${isTicked ? ' is-on' : ''}`}>
        <span className="pay-row__tick">{open && lesson.canPay && (
          <input type="checkbox" className="check__input" checked={isTicked} aria-label={`Pay for ${first(lesson.studentName)}’s lesson on ${dayText(lesson.date)}, ${formatTime(lesson.startTime)}`}
            onChange={() => setTicked((keys) => (keys.includes(lesson.key) ? keys.filter((key) => key !== lesson.key) : [...keys, lesson.key]))} />)}</span>
        <span className="pay-row__main"><b>{first(lesson.studentName)} · {dayText(lesson.date)} · {formatTime(lesson.startTime)}</b><small>{sub}</small>
          {lateFee > 0 && <small className="pay-fee"><Icon name="clock" size={12} /> {feeSplit(lesson.amountMinor! - lateFee, lateFee, lesson.currency)}</small>}</span>
        <span className="pay-row__status"><Badge tone={tone} icon={icon}>{label}</Badge></span>
        <span className="pay-row__amt money">{lesson.amountMinor === null ? '—' : (lateFee ? exactMoney : money)(lesson.amountMinor, lesson.currency)}</span>
      </div>
    );
  };

  const emailed = fromEmail ? coaches.flatMap((coach) => coach.toPay.map((lesson) => ({ coach, lesson })))
    .find(({ lesson }) => lesson.key === `SEAT#${fromEmail}`) : undefined;
  const payingCoach = coaches.find((coach) => coach.coachId === paying);

  return (
    <>
      <div className="phead"><div className="phead__text"><h1 className="h1">Payments</h1>
        <p className="lede">What you owe each coach. You pay them directly; BladeBook only keeps track.</p></div></div>
      {flash && <Banner tone="success">{flash}</Banner>}
      {failed && <Banner tone="danger">{failed}</Banner>}
      {emailed && (
        <Banner tone="info" title="From your reminder email">
          {first(emailed.lesson.studentName)}’s lesson on {dayText(emailed.lesson.date)} at {formatTime(emailed.lesson.startTime)}{' '}
          {emailed.lesson.canPay ? `is ticked. Tick any others you’re paying Coach ${emailed.coach.firstName} for too.` : 'can be paid for once it starts.'}
        </Banner>
      )}
      {coaches.map((coach) => {
        const chosen = tickedOf(coach);
        const amount = money(total(chosen), coach.currency);
        return (
          <Card key={coach.coachId} className="pay-sec">
            <div className="pay-sec__head"><div><Avatar name={`${coach.firstName} ${coach.lastName}`} /><div>
              <h2 className="h2">Coach {coach.firstName} {coach.lastName}</h2>
              <small className="muted">Owed {money(total(coach.toPay.filter((lesson) => lesson.status === 'OWED')), coach.currency)}
                {coach.toPay.some((lesson) => lesson.status === 'PENDING') ? ' · plus pending' : ''} · {coach.requiredNoticeHours}-hour notice period</small>
            </div></div></div>
            {coach.toPay.length ? coach.toPay.map((lesson) => lessonRow(coach, lesson))
              : <p className="muted pay-none">Nothing to pay Coach {coach.firstName}.</p>}
            {coach.toPay.length > 0 && (
              <div className="pay-sec__foot">
                <span>{chosen.length ? <b>{plural(chosen.length, 'lesson')} · {amount}</b> : <span className="muted">Tick the lessons you’re paying for.</span>}</span>
                <Button disabled={!chosen.length} onClick={() => setPaying(coach.coachId)}>{`Pay Coach ${coach.firstName}${chosen.length ? ` · ${amount}` : ''}`}</Button>
              </div>
            )}
            {(coach.done.length > 0 || coach.hasOlder) && (
              <details className="pay-done" open><summary>Reported, paid and waived{older ? '' : ' · last 90 days'}</summary>
                {coach.done.map((lesson) => lessonRow(coach, lesson))}
                {coach.hasOlder && <button type="button" className="link pay-older" onClick={() => setOlder(true)}>Show older</button>}
              </details>
            )}
          </Card>
        );
      })}
      <p className="fine">Owed: the coach recorded the lesson, or it was cancelled inside the notice period. Pending: it hasn’t started yet, or the coach hasn’t recorded attendance. You can pay for a lesson once it has started. Lessons from before January 1 last year aren’t listed; ask your coach about those. Reported paid: you told the coach you paid; it shows as paid once they confirm.</p>
      {payingCoach && <PayDialog coach={payingCoach} lessons={tickedOf(payingCoach)} busy={busy} onClose={() => setPaying(null)}
        onPay={(via, handle) => void pay(payingCoach, via, handle)} />}
    </>
  );
}

function PayDialog({ coach, lessons, busy, onClose, onPay }: {
  coach: PayCoach; lessons: PayLesson[]; busy: boolean; onClose: () => void; onPay: (via: PaidVia, handle: string | null) => void;
}) {
  const id = useId();
  const [other, setOther] = useState<PaidVia | null>(null);
  const amount = money(total(lessons), coach.currency);
  return (
    <Dialog onClose={onClose} labelledBy={id}>
      <h2 className="h2" id={id}>Pay Coach {coach.firstName} {amount}</h2>
      <p className="fine">{plural(lessons.length, 'lesson')}: {lessons.map((lesson) => `${first(lesson.studentName)} ${shortDate(lesson.date)}`).join(', ')}.</p>
      <div className="pay-apps">{coach.choices.filter((choice) => choice.handle).map((choice) => (
        <button key={choice.via} type="button" className="pay-app" disabled={busy} onClick={() => onPay(choice.via, choice.handle)}>
          <span className="pay-app__name">{VIA[choice.via]}</span><span className="pay-app__handle mono">{choice.handle}</span>
          <span className="pay-app__go">Open with {amount} <Icon name="arrowR" size={14} /></span>
        </button>))}</div>
      <div className="pay-other"><div className="label">Paid another way?</div>
        {coach.choices.filter((choice) => !choice.handle).map((choice) => (
          <Check key={choice.via} label={VIA[choice.via]} checked={other === choice.via} onChange={(on) => setOther(on ? choice.via : null)} />))}
        <Button variant="secondary" disabled={!other || busy} onClick={() => other && onPay(other, null)}>Save</Button></div>
      {coach.paymentInstructions && <div className="pay-instr"><Icon name="info" size={14} /><span className="pay-instr__text"><b>Coach {coach.firstName}’s note:</b> {coach.paymentInstructions}</span></div>}
      <p className="fine">Choosing one tells Coach {coach.firstName} you’ve paid for these lessons. They show as paid once Coach {coach.firstName} confirms. You can undo it until then.</p>
      <div className="dialog__actions"><Button variant="secondary" onClick={onClose}>Cancel</Button></div>
    </Dialog>
  );
}
