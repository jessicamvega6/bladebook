/**
 * The coach's Lessons page (design: coach/screens-money-profile.js SCREENS.lessons; FeatureDecriptions/Coach lesson
 * list; ADR-MASTER section 11, "Correction"). Batch 7. Every lesson that has happened in a date range, one row per
 * skater, with Attended / No-show to set or correct. Capture is rinkside; correction is here only (R1).
 * Batch 36 (design: coach/screens-cancelled.js; owner, 2026-12-06): two tabs share the date range. Attendance lists only
 * lessons that took place; Cancelled lists every cancellation in the range, whatever cancelled it, 50 to a page.
 */
import { useEffect, useState } from 'react';
import { Avatar, Badge, Banner, Button, Card, Help, Icon, Seg } from '../../shared/components/harbor';
import { Loading } from '../../shared/components/Loading';
import { plural } from '../../shared/logic/booking';
import { DAYS, MONTHS, dayOfWeek, formatTime, shortDate } from '../../shared/logic/schedule';
import { RangePresets, sameRange, thisMonthRange, thisWeekRange, todayRange } from '../components/RangePresets';
import type { CancelledDto, CancelledPageDto, LessonsApi, PastLessonDto } from '../api';

const dDow = (date: string) => `${DAYS[dayOfWeek(date)]}, ${shortDate(date)}`;
const dFull = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}, ${date.slice(0, 4)}`;
const keyOf = (lesson: PastLessonDto) => `${lesson.date}#${lesson.startTime}#${lesson.skater.studentId}`;

/** The notice a family gave, as the design words it: hours under two days, then whole days. */
export function noticeText(hours: number): string {
  if (hours < 48) return hours === 1 ? '1 hour’s' : `${hours} hours’`;
  return `${Math.floor(hours / 24)} days’`;
}

/** When it was cancelled, in the coach's time: "Thu, Oct 8, 7:10 PM". */
export const cancelledAtText = (at: string) => `${dDow(at.slice(0, 10))}, ${formatTime(at.slice(11, 16))}`;

const CAUSE: Record<CancelledDto['cause'], string> = { FAMILY: 'By the family', COACH: 'You cancelled it', TIME_OFF: 'Time off', SCHEDULE: 'Schedule change' };

function causeText(row: CancelledDto): string {
  if (row.cause === 'FAMILY') return `By the family · ${noticeText(row.noticeHours)} notice`;
  if (row.cause === 'TIME_OFF') return `Time off${row.timeOffName ? `: ${row.timeOffName}` : ''}`;
  return CAUSE[row.cause];
}

function CancelledRow({ row }: { row: CancelledDto }) {
  const late = row.charge !== null;
  return (
    <div className={`row ${late ? 'row--late' : 'row--cancelled'}`}>
      <div className="row__main"><Avatar name={row.fullName} size="sm" />
        <div>
          <div className="row__title">{row.fullName}{late && <> <Badge tone="danger" icon="x">Cancelled late</Badge></>}</div>
          <div className="row__sub">{dDow(row.date)} · {formatTime(row.startTime)} · {row.durationMinutes} min{row.familyName && row.familyName !== row.fullName ? ` · ${row.familyName}` : ''}</div>
          <small className="mp-sub">Cancelled {cancelledAtText(row.cancelledAt)}{late ? ` · ${noticeText(row.noticeHours)} notice` : ''}</small>
        </div>
      </div>
      <div className="row__side">
        {late ? (
          <span className="mp-late-pay">
            {row.charge === 'WAIVED' ? <Badge tone="neutral">Waived</Badge>
              : row.charge === 'PAID' ? <Badge tone="success" icon="check">Paid</Badge>
                : <><Badge tone="warning">Unpaid</Badge> <a className="link" href="#/payments">Charge or waive on Payments</a></>}
          </span>
        ) : <span className="mp-cancel-why">{causeText(row)}<small>Not charged</small></span>}
      </div>
    </div>
  );
}

function CancelledTab({ page, from, to, onPage }: { page: CancelledPageDto; from: string; to: string; onPage: (page: number) => void }) {
  const first = page.page * 50 + 1;
  return (
    <Card title={plural(page.total, 'cancelled lesson')} flush
      sub={`${dFull(from)} – ${dFull(to)}${page.late ? ` · ${page.late} cancelled late, which you may charge on Payments` : ''} · the rest are never charged`}>
      {page.rows.length ? page.rows.map((row) => <CancelledRow key={`${row.date}#${row.startTime}#${row.studentId}#${row.cancelledAt}`} row={row} />)
        : <Empty icon="calendar" title="Nothing cancelled in this range" body="Every cancelled lesson in the range is listed here, whatever cancelled it." />}
      {page.pages > 1 && (
        <div className="mp-pager"><span>{first}–{first + page.rows.length - 1} of {page.total}</span>
          <span className="mp-pager__btns">
            <Button variant="secondary" sm icon="arrowL" disabled={page.page === 0} onClick={() => onPage(page.page - 1)}>Previous</Button>
            <span className="muted">Page {page.page + 1} of {page.pages}</span>
            <Button variant="secondary" sm iconRight="arrowR" disabled={page.page >= page.pages - 1} onClick={() => onPage(page.page + 1)}>Next</Button>
          </span>
        </div>
      )}
    </Card>
  );
}

function Empty({ icon, title, body }: { icon: string; title: string; body: string }) {
  return <div className="mp-empty"><span className="mp-empty__icon"><Icon name={icon} size={22} /></span><b>{title}</b><span className="muted">{body}</span></div>;
}

export function Lessons({ api, today, onError }: {
  api: LessonsApi;
  /** Today's date in the coach's time zone. */
  today: string; onError: (error: unknown) => void;
}) {
  // The page opens on this week, so there is something to check before any date is picked.
  const [from, setFrom] = useState(() => thisWeekRange(today).from);
  const [to, setTo] = useState(() => thisWeekRange(today).to);
  const [list, setList] = useState<PastLessonDto[] | null>(null);
  const [tab, setTab] = useState(0);
  const [page, setPage] = useState(0);
  const [cancelled, setCancelled] = useState<CancelledPageDto | null>(null);
  const [flash, setFlash] = useState('');
  const rangeError = from && to && from > to ? 'The end date is before the start date.' : '';
  const ready = Boolean(from && to && !rangeError);

  useEffect(() => {
    if (!ready) { setList(null); return; }
    let live = true;
    api.list(from, to).then((lessons) => live && setList(lessons)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, from, to, ready, onError]);

  useEffect(() => { setPage(0); }, [from, to]);

  // Read on either tab: the Cancelled tab's label carries its count.
  useEffect(() => {
    if (!ready) { setCancelled(null); return; }
    let live = true;
    api.cancelled(from, to, page).then((found) => live && setCancelled(found)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, from, to, page, ready, onError]);

  const correct = async (lesson: PastLessonDto, choice: number) => {
    const outcome = choice === 0 ? 'CHECKED_IN' : 'NO_SHOW';
    try {
      const after = await api.correct(lesson, outcome);
      setList((lessons) => lessons
        && lessons.map((listed) => (keyOf(listed) === keyOf(lesson) ? { ...listed, skater: after } : listed)));
      setFlash(`${lesson.skater.fullName}, ${shortDate(lesson.date)} ${formatTime(lesson.startTime)}: `
        + `marked ${choice === 0 ? 'attended' : 'no-show'}.`);
    } catch (error) {
      onError(error);
    }
  };

  let body;
  if (ready && !list) {
    body = <Loading />;
  } else if (!ready || !list) {
    body = <Card><Empty icon="calendar" title="Pick a date range" body="Choose a start and end date to see the lessons in it." /></Card>;
  } else if (tab === 1) {
    body = cancelled ? <CancelledTab page={cancelled} from={from} to={to} onPage={setPage} /> : null;
  } else {
    const nr = list.filter((lesson) => lesson.skater.status === 'NOT_RECORDED').length;
    const att = list.filter((lesson) => lesson.skater.status === 'CHECKED_IN').length;
    const ns = list.filter((lesson) => lesson.skater.status === 'NO_SHOW').length;
    body = (
      <>
        {nr > 0 && <Banner tone="warning" title={`${plural(nr, 'lesson has', 'lessons have')} no attendance`}>The rinkside page may still be holding a check-in that hasn’t been sent, or nobody recorded it. Pick Attended or No-show to settle it.</Banner>}
        <Card title={plural(list.length, 'lesson')} sub={`${dFull(from)} – ${dFull(to)} · ${att} attended · ${ns} no-show${nr ? ` · ${nr} not recorded` : ''}`} flush>
          {list.length ? list.map((lesson) => {
            const skater = lesson.skater;
            const on = skater.status === 'CHECKED_IN' ? 0 : skater.status === 'NO_SHOW' ? 1 : -1;
            return (
              <div key={keyOf(lesson)} className={`row${skater.status === 'NOT_RECORDED' ? ' row--attn' : ''}`}>
                <div className="row__main"><Avatar name={skater.fullName} size="sm" />
                  <div>
                    <div className="row__title">{skater.fullName}{skater.status === 'NOT_RECORDED' && <> <Badge tone="warning" icon="alert">Not recorded</Badge></>}</div>
                    <div className="row__sub">{dDow(lesson.date)} · {formatTime(lesson.startTime)} · {lesson.durationMinutes} min{skater.familyName && skater.familyName !== skater.fullName ? ` · ${skater.familyName}` : ''}</div>
                    {lesson.sharedWith.length > 0 && <small className="mp-sub"><Icon name="users" size={12} /> Shared with {lesson.sharedWith.join(', ')}</small>}
                  </div>
                </div>
                <div className="row__side"><Seg label={`${skater.fullName}, ${dDow(lesson.date)} ${formatTime(lesson.startTime)}`} options={['Attended', 'No-show']} selected={on} onSelect={(choice) => void correct(lesson, choice)} /></div>
              </div>
            );
          }) : <Empty icon="calendar" title="No lessons in this range" body="Only lessons that have already happened are listed." />}
        </Card>
      </>
    );
  }

  return (
    <>
      {flash && <Banner tone="success">{flash}</Banner>}
      <div className="phead"><div className="phead__text"><h1 className="h1">Lessons</h1>
        <p className="lede">Check who came. Fix anything recorded wrong at the rink here; the rinkside page can’t change a recorded lesson.</p></div></div>
      <div className="filters mp-filters">
        <RangePresets presets={[
          { label: 'Today', range: todayRange(today), on: sameRange(todayRange(today), from, to) },
          { label: 'This week', range: thisWeekRange(today), on: sameRange(thisWeekRange(today), from, to) },
          { label: 'This month', range: thisMonthRange(today), on: sameRange(thisMonthRange(today), from, to) },
        ]} onPick={(preset) => { setFrom(preset.range.from); setTo(preset.range.to); }} />
        <div className="field"><label className="label" htmlFor="les-from">From</label>
          <input id="les-from" type="date" className="ctl" value={from} onChange={(event) => setFrom(event.target.value)} /></div>
        <div className={`field${rangeError ? ' field--error' : ''}`}><label className="label" htmlFor="les-to">To</label>
          <input id="les-to" type="date" className={`ctl${rangeError ? ' is-error' : ''}`} value={to} onChange={(event) => setTo(event.target.value)} aria-invalid={rangeError ? true : undefined} />
          {rangeError && <div className="hint hint--error"><Icon name="alert" size={14} />{rangeError}</div>}</div>
        <div className="field"><span className="label">Show</span>
          <Seg label="Lessons to show" options={['Attendance', cancelled ? `Cancelled · ${cancelled.total}` : 'Cancelled']} selected={tab}
            onSelect={(choice) => { setTab(choice); setPage(0); }} /></div>
      </div>
      {body}
      <Help title="Changing a no-show">Switching a lesson to No-show doesn’t change its price. It stays unpaid until you mark it paid or waived on Payments. In a shared lesson each skater has their own attendance.</Help>
    </>
  );
}
