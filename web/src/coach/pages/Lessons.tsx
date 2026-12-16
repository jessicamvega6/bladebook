/**
 * The coach's Lessons page (design: coach/screens-money-profile.js SCREENS.lessons; FeatureDecriptions/Coach lesson
 * list; ADR-MASTER section 11, "Correction"). Batch 7. Every lesson that has happened in a date range, one row per
 * skater, with Attended / No-show to set or correct. Capture is rinkside; correction is here only (R1).
 */
import { useEffect, useState } from 'react';
import { Avatar, Badge, Banner, Card, Help, Icon, Seg } from '../../shared/components/harbor';
import { plural } from '../../shared/logic/booking';
import { DAYS, MONTHS, dayOfWeek, formatTime, shortDate } from '../../shared/logic/schedule';
import type { LessonsApi, PastLessonDto } from '../api';

const dDow = (date: string) => `${DAYS[dayOfWeek(date)]}, ${shortDate(date)}`;
const dFull = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}, ${date.slice(0, 4)}`;
const keyOf = (lesson: PastLessonDto) => `${lesson.date}#${lesson.startTime}#${lesson.skater.studentId}`;

function Empty({ icon, title, body }: { icon: string; title: string; body: string }) {
  return <div className="mp-empty"><span className="mp-empty__icon"><Icon name={icon} size={22} /></span><b>{title}</b><span className="muted">{body}</span></div>;
}

export function Lessons({ api, onError }: { api: LessonsApi; onError: (error: unknown) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [list, setList] = useState<PastLessonDto[] | null>(null);
  const [flash, setFlash] = useState('');
  const rangeError = from && to && from > to ? 'The end date is before the start date.' : '';
  const ready = Boolean(from && to && !rangeError);

  useEffect(() => {
    if (!ready) { setList(null); return; }
    let live = true;
    api.list(from, to).then((lessons) => live && setList(lessons)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, from, to, ready, onError]);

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
  if (!ready || !list) {
    body = <Card><Empty icon="calendar" title="Pick a date range" body="Choose a start and end date to see the lessons in it." /></Card>;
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
        <div className="field"><label className="label" htmlFor="les-from">From</label>
          <input id="les-from" type="date" className="ctl" value={from} onChange={(event) => setFrom(event.target.value)} /></div>
        <div className={`field${rangeError ? ' field--error' : ''}`}><label className="label" htmlFor="les-to">To</label>
          <input id="les-to" type="date" className={`ctl${rangeError ? ' is-error' : ''}`} value={to} onChange={(event) => setTo(event.target.value)} aria-invalid={rangeError ? true : undefined} />
          {rangeError && <div className="hint hint--error"><Icon name="alert" size={14} />{rangeError}</div>}</div>
      </div>
      {body}
      <Help title="Changing a no-show">Switching a lesson to No-show doesn’t change its price. It stays unpaid until you mark it paid or waived on Payments. In a shared lesson each skater has their own attendance.</Help>
    </>
  );
}
