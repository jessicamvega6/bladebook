/**
 * The review page every schedule change goes through, and the save status after it (design: coach/schedule.html
 * review() and statusScreen(); FeatureDecriptions/Schedule Creater.md "What the review page shows" and "Big price
 * change warning"; C_Coach Time Off.md; C_Coach Schedule Save Status.md). Batch 6 closes SC-6 and G-12.
 *
 * The figures come from the server's preview, the same evaluator the save runs. The preview is advisory: a family
 * booking meanwhile is handled by the save.
 */
import { useEffect, useState } from 'react';
import { Avatar, Badge, Banner, Button, Card, Icon, Row } from '../../shared/components/harbor';
import { plural } from '../../shared/logic/booking';
import { DAYS, dateRange, dayOfWeek, formatMoney, formatTime, shortDate } from '../../shared/logic/schedule';
import type { ChangeStatusDto, ImpactDto, PreviewDto, ScheduleApi } from '../api';
import { Loading } from '../../shared/components/Loading';

const whenOf = (impact: ImpactDto) =>
  `${DAYS[dayOfWeek(impact.date)]}, ${shortDate(impact.date)} · ${formatTime(impact.startTime)}`;
const who = (impact: ImpactDto) => impact.skaters.map((skater) => skater.name).join(' & ') || 'Booked';

/** Lessons a change kept because someone is checked in or marked a no-show (owner, 2026-11-21). */
const KEPT_CHECKED_IN = 'Kept: someone is already checked in';

function LessonRow({ i, side }: { i: ImpactDto; side: React.ReactNode }) {
  return <Row lead={<Avatar name={who(i)} size="sm" />} title={who(i)} sub={whenOf(i)} side={side} />;
}

/** The sticky bar's accept button: blocked until a big change is acknowledged. */
export function acceptLabel(preview: PreviewDto, acked: boolean): string {
  if (preview.big.length && !acked) return 'Tick the box above to continue';
  return preview.families ? `Accept & email ${plural(preview.families, 'family', 'families')}` : 'Accept & save';
}

export function ChangeReview({ what, preview, timeOff, givenBack = [], noticeHours, errors, busy, onBack, onAccept }: {
  what: string; preview: PreviewDto | null; timeOff?: boolean; noticeHours: number; errors: string[]; busy: boolean;
  /** Edited time off's dates that go back to the weekly schedule, as [first, last] runs (G-30, Batch 21). */
  givenBack?: Array<[string, string]>;
  onBack: () => void; onAccept: () => void;
}) {
  const [acked, setAcked] = useState(false);
  const head = (
    <div className="phead"><div className="phead__text">
      <div className="crumb"><button type="button" className="link crumbbtn" onClick={onBack}><Icon name="arrowL" size={14} /> Back to editing</button></div>
      <h1 className="h1">Review your changes</h1>
      <p className="lede">{what}</p>
    </div></div>
  );
  if (!preview) {
    return <>{head}{errors.length > 0 ? <Banner tone="danger" title="This can’t be saved">{errors.map((message) => <div key={message}>{message}</div>)}</Banner>
      : <p className="muted" aria-busy="true">Checking your booked lessons…</p>}
      <div className="stickybar"><Button variant="secondary" onClick={onBack}>Back</Button></div></>;
  }
  const shown = preview;
  const blocked = shown.big.length > 0 && !acked;
  const ups = shown.reprice.filter((impact) => (impact.newPriceMinor ?? 0) > impact.priceMinor);
  const downs = shown.reprice.filter((impact) => (impact.newPriceMinor ?? 0) < impact.priceMinor);
  const delta = (impact: ImpactDto) => (
    <span className="delta"><s>{formatMoney(impact.priceMinor)}</s><Icon name="arrowR" size={14} />
      <b className={(impact.newPriceMinor ?? 0) > impact.priceMinor ? 'is-up' : ''}>{formatMoney(impact.newPriceMinor ?? 0)}</b></span>
  );
  return (
    <>
      {head}
      {shown.big.length > 0 && (
        <div className="alertcard alertcard--warn" role="alert">
          <div className="alertcard__head"><Icon name="alert" size={20} />
            <div>
              <div className="alertcard__title">Check this price — it’s a big change</div>
              {shown.big.map((change) => (
                <div key={change.seq} className="alertcard__body">{change.label} {change.cut ? 'drops' : 'rises'} from <b>{formatMoney(change.fromMinor)}</b> to <b>{formatMoney(change.toMinor)}</b>, a {change.percent}% {change.cut ? 'cut' : 'increase'}.</div>
              ))}
              <div className="alertcard__body">If it’s a typo, families get emailed twice: once for the mistake, once for the fix.</div>
            </div>
          </div>
          <label className="check" htmlFor="ack"><input id="ack" type="checkbox" className="check__input" checked={acked} onChange={(event) => setAcked(event.target.checked)} />
            <span className="check__text"><span className="check__label">I’ve checked the new price</span></span></label>
        </div>
      )}
      {errors.length > 0 && <Banner tone="danger" title="This couldn’t be saved">{errors.map((message) => <div key={message}>{message}</div>)}</Banner>}
      <div className="impact">
        <div className="stat"><div className="stat__label">Cancelled</div><div className="stat__value">{plural(shown.cancel.length, 'lesson')}</div></div>
        <div className="stat"><div className="stat__label">New price</div><div className="stat__value">{plural(shown.reprice.length, 'lesson')}</div></div>
        <div className="stat"><div className="stat__label">Families emailed</div><div className="stat__value">{shown.families}</div></div>
      </div>
      {shown.cancel.length > 0 && (
        <Card title={`${plural(shown.cancel.length, 'lesson')} will be cancelled`} flush
          sub={`Each family is emailed with a link to book another time.${timeOff ? ' These times stop existing, so nobody can rebook them.' : ''}`}>
          {shown.cancel.map((impact) =>
            <LessonRow key={impact.date + impact.startTime} i={impact} side={<Badge tone="danger">Cancelled</Badge>} />)}
        </Card>
      )}
      {shown.reprice.length > 0 && (
        <Card title={`${plural(shown.reprice.length, 'upcoming lesson')} will change price`} flush>
          {shown.reprice.map((impact) => <LessonRow key={impact.date + impact.startTime} i={impact} side={delta(impact)} />)}
          <div className="card__note">{[ups.length ? 'Families with a price increase are emailed the new price.' : '',
            downs.length ? 'Families with a decrease are told: “Good news — some lessons are now cheaper.”' : ''].filter(Boolean).join(' ')}</div>
        </Card>
      )}
      {shown.kept.length > 0 && (
        <Card title={`Not changed — inside your ${noticeHours}-hour notice`} flush>
          {shown.kept.map((impact) => <LessonRow key={impact.date + impact.startTime} i={impact} side={<span className="muted">stays {formatMoney(impact.priceMinor)}</span>} />)}
          <div className="card__note"><Icon name="info" size={14} />A price increase never reaches a lesson inside your {noticeHours}-hour notice period.</div>
        </Card>
      )}
      {shown.checkedIn.length > 0 && (
        <Card title={KEPT_CHECKED_IN} flush sub="A change never cancels a lesson that’s under way, so these stay booked.">
          {shown.checkedIn.map((impact) => <LessonRow key={impact.date + impact.startTime} i={impact} side={<span className="muted">Checked in</span>} />)}
        </Card>
      )}
      {givenBack.length > 0 && (
        <Card title="Dates given back" flush sub="Families can book these again. Nobody is emailed about them.">
          {givenBack.map(([first, last]) => (
            <Row key={first} lead={<span className="roundicon"><Icon name="calendar" size={16} /></span>}
              title={dateRange(first, last)}
              sub="Your weekly schedule applies again" side={<Badge tone="success">Open to book</Badge>} />
          ))}
        </Card>
      )}
      {!shown.cancel.length && !shown.reprice.length && !shown.kept.length && !shown.checkedIn.length && <Banner tone="success" title="No booked lessons are affected">Families won’t be emailed.</Banner>}
      <div className="stickybar">
        <Button variant="secondary" onClick={onBack}>Back</Button>
        <span className="stickybar__note">Nothing changes until you accept.</span>
        <Button lg onClick={onAccept} disabled={blocked || busy}>{busy ? 'Saving…' : acceptLabel(shown, acked)}</Button>
      </div>
    </>
  );
}

/**
 * After accepting (C_Coach Schedule Save Status.md): the newest batch's state, refreshed while it applies. With nothing
 * booked touched no batch is written, and the page says so from the review's figures.
 */
export function SaveStatus({ api, lessons, families, since, onError }: {
  api: ScheduleApi; lessons: number; families: number; since: number; onError: (error: unknown) => void;
}) {
  const [status, setStatus] = useState<ChangeStatusDto | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api.status().then((latest) => live && setStatus(latest)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, onError, tick]);
  // This save's batch, if it touched a booking: one written since the save started.
  const mine = status?.exists && status.createdAt && Date.parse(status.createdAt) >= since - 1000 ? status : null;
  const applying = mine != null && mine.executionStatus !== 'EXECUTED';
  useEffect(() => {
    if (!applying || mine?.stuck) return;
    const timer = window.setTimeout(() => setTick((ticks) => ticks + 1), 3000);
    return () => window.clearTimeout(timer);
  }, [applying, mine?.stuck]);
  if (!status) return <Loading />;
  const fams = mine ? mine.clientCount : families;
  const count = mine ? mine.lessonCount : lessons;
  if (mine?.stuck) {
    return (
      <>
        <div className="phead"><div className="phead__text"><h1 className="h1">Saving your changes</h1></div></div>
        <Banner tone="danger">We’re having trouble applying this change. We’ve been alerted, and your families haven’t been notified yet.</Banner>
      </>
    );
  }
  const done = !applying;
  const step = (position: number, title: string, sub: string) => {
    const isDone = done || position < 0;
    const isNow = !isDone && position === 0;
    return <li className={isDone ? 'is-done' : isNow ? 'is-now' : ''}><span className="progress__dot">{isDone && <Icon name="check" size={12} />}</span><div><b>{title}</b><small>{sub}</small></div></li>;
  };
  return (
    <>
      <div className="phead"><div className="phead__text">
        <h1 className="h1">{done ? 'Saved' : 'Saving your changes'}</h1>
        <p className="lede">{done ? (fams ? `${plural(fams, 'family', 'families')} emailed.` : 'No families needed telling.') : 'You can leave this page — saving carries on in the background.'}</p>
      </div></div>
      <Card>
        <ol className="progress" aria-live="polite">
          {step(0, 'Applying changes', `Updating ${plural(count, 'lesson')}`)}
          {step(1, 'Emailing families', fams ? plural(fams, 'family', 'families') : 'Nobody to email')}
          {step(2, 'Done', 'Your schedule is live')}
        </ol>
      </Card>
      {mine && mine.checkedIn.length > 0 && (
        <Card title={KEPT_CHECKED_IN} flush>
          {mine.checkedIn.map((impact) => <LessonRow key={impact.date + impact.startTime} i={impact} side={<span className="muted">Checked in</span>} />)}
        </Card>
      )}
      {mine && mine.passed.length > 0 && (
        <Card title="These lessons had already started" flush>
          {mine.passed.map((impact) => <LessonRow key={impact.date + impact.startTime} i={impact} side={<span className="muted">Waive it and contact the family</span>} />)}
        </Card>
      )}
      {done && <div className="actions"><span /><a className="btn btn--primary btn--lg" href="#/schedule"><span>Back to your schedule</span></a></div>}
    </>
  );
}
