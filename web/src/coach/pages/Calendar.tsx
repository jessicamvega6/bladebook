/**
 * The coach's calendar, Batch 2 (design: coach/screens-calendar.js → calendar-month, calendar-week,
 * calendar-day). Dates, "today" and "now" are the coach's, from api-coach, never the browser's.
 *
 * Rulings applied: S7 clicking a month date opens that day; S12 the day view as drawn (ruled 2026-11-08).
 * Batch 4: a booked time names its skater, "Ava P." in the week and in full with the family in the day.
 * Batch 5 (closes G-11): a booked lesson that hasn't started can be cancelled from the week (tap it) and the day
 * (Cancel), a whole day with Cancel day, and the rest of the week with Cancel rest of week. Cancel day shows on every
 * day with a booked or open time still to come, open times only included (owner, 2026-11-20). Each goes through the
 * cancel preview (CancelPreview.tsx) and needs the coach to accept.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Avatar, Banner, Icon } from '../../shared/components/harbor';
import { plural, repeatsText } from '../../shared/logic/booking';
import {
  DAYS, DAYS_LONG, MONTHS_LONG, addDays, addMonths, dayOfWeek, formatMoney, formatTime, longDate,
  monthEnd, shortDate, toMinutes, weekStart,
} from '../../shared/logic/schedule';
import type { CalendarDto, LessonDto, ScheduleApi } from '../api';
import { CancelPreview, calRange, doneMessage, type CancelPlan } from './CancelPreview';
import { Loading } from '../../shared/components/Loading';

export type CalendarRoute = { view: 'month' | 'week' | 'day'; date: string };

const href = (view: CalendarRoute['view'], date: string) => `#/calendar/${view}/${date}`;
const isPast = (cal: CalendarDto, date: string, lesson: LessonDto) =>
  date < cal.today || (date === cal.today && toMinutes(lesson.startTime) + lesson.durationMinutes <= toMinutes(cal.now));
const isBooked = (lesson: LessonDto) => lesson.lessonStatus === 'BOOKED';
const isOpen = (cal: CalendarDto, date: string, lesson: LessonDto) =>
  lesson.lessonStatus === 'OPEN' && !isPast(cal, date, lesson);
/** Started: past its start time. Nothing that has started can be cancelled (ADR-MASTER section 10). */
const isStarted = (cal: CalendarDto, date: string, lesson: LessonDto) =>
  date < cal.today || (date === cal.today && toMinutes(lesson.startTime) <= toMinutes(cal.now));
const cancellable = (cal: CalendarDto, date: string, lesson: LessonDto) => isBooked(lesson) && !isStarted(cal, date, lesson);
/** A shared lesson names both skaters: "Sam R. & Leo M." (design: whoIn). */
const whoIn = (lesson: LessonDto, full = false) =>
  lesson.skaters.map((skater) => (full ? skater.fullName : skater.shortName)).join(' & ') || 'Booked';

/** The dates a view needs: a month grid (whole weeks), a week, or one day. */
function span({ view, date }: CalendarRoute): [string, string] {
  if (view === 'day') return [date, date];
  if (view === 'week') return [weekStart(date), addDays(weekStart(date), 6)];
  return [weekStart(date), addDays(weekStart(monthEnd(date)), 6)];
}

export function Calendar({ api, route, onError }: { api: ScheduleApi; route: CalendarRoute; onError: (error: unknown) => void }) {
  const [cal, setCal] = useState<{ key: string; data: CalendarDto } | null>(null);
  const [from, to] = span(route);
  const key = `${from}/${to}`;
  const routeKey = `${route.view}/${route.date}`;
  // The preview and the message after it belong to the view they came from.
  const [cancel, setCancel] = useState<{ on: string; plan: CancelPlan } | null>(null);
  const [flash, setFlash] = useState<{ on: string; text: string } | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    api.calendar(from, to).then((data) => live && setCal({ key, data })).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, from, to, key, onError, reload]);

  const views = (
    <div className="seg" role="group" aria-label="Calendar view">
      {(['month', 'week', 'day'] as const).map((view) => (
        <a key={view} className={`seg__opt${route.view === view ? ' is-on' : ''}`}
          aria-current={route.view === view ? 'page' : undefined}
          href={href(view, view === 'month' ? `${route.date.slice(0, 8)}01` : route.date)}>
          {view[0].toUpperCase() + view.slice(1)}</a>
      ))}
    </div>
  );

  if (!cal || cal.key !== key) {
    return <><div className="phead"><div className="phead__text"><h1 className="h1">Calendar</h1></div><div className="phead__actions">{views}</div></div>
      <Loading /></>;
  }
  const data = cal.data;
  const plan = cancel?.on === routeKey ? cancel.plan : null;
  if (plan) {
    return <CancelPreview plan={plan} api={api} onBack={() => setCancel(null)} onError={onError}
      onDone={(result) => {
        setCancel(null);
        setFlash({ on: routeKey, text: doneMessage(result) });
        setReload((count) => count + 1);
      }} />;
  }
  const start = (cancelPlan: CancelPlan) => { setFlash(null); setCancel({ on: routeKey, plan: cancelPlan }); };
  const done = flash?.on === routeKey && <Banner tone="success">{flash.text}</Banner>;
  const prompt = !data.hasSchedule && (
    <Banner tone="info" title="You haven’t built your repeating weekly schedule yet">
      Families can book once it’s saved. <a className="link" href="#/schedule/weekly">Build your repeating weekly schedule</a>
    </Banner>
  );
  if (route.view === 'month') return <Month data={data} first={route.date} views={views} prompt={prompt} />;
  if (route.view === 'week') return <>{done}<Week data={data} start={from} views={views} prompt={prompt} onCancel={start} /></>;
  return <>{done}<Day data={data} date={route.date} views={views} prompt={prompt} onCancel={start} /></>;
}

interface ViewProps { data: CalendarDto; views: ReactNode; prompt: ReactNode }

/** Booked lessons on a date that haven't started: what Cancel day takes. */
const futureOn = (data: CalendarDto, date: string, lessons: LessonDto[]) =>
  lessons.filter((lesson) => cancellable(data, date, lesson)).map((lesson) => ({ date, l: lesson }));
/** Open times on a date that haven't started: what Cancel day's time off closes. */
const openOn = (data: CalendarDto, date: string, lessons: LessonDto[]) =>
  lessons.filter((lesson) => lesson.lessonStatus === 'OPEN' && !isStarted(data, date, lesson))
    .map((lesson) => ({ date, l: lesson }));
const dayPlan = (scope: 'LESSON' | 'DAY', backLabel: string, lessons: CancelPlan['lessons'], open: CancelPlan['open'] = []): CancelPlan =>
  ({ scope, backLabel, lessons, open });

/** Cancel rest of week: from now to Saturday (all of a future week), every booked lesson and open time (S8). */
function restOfWeek(data: CalendarDto, start: string): CancelPlan {
  const lessons = data.days.flatMap(({ date, lessons: ls }) => futureOn(data, date, ls));
  const open = data.days.flatMap(({ date, lessons: ls }) => openOn(data, date, ls));
  return { scope: 'WEEK', backLabel: `Week of ${shortDate(start)}`, lessons, open, weekStart: start };
}

function Head({ title, lede, actions, crumb }: { title: string; lede: string; actions: ReactNode; crumb?: ReactNode }) {
  return (
    <div className="phead">
      <div className="phead__text">{crumb && <div className="crumb">{crumb}</div>}<h1 className="h1">{title}</h1>{lede && <p className="lede">{lede}</p>}</div>
      <div className="phead__actions">{actions}</div>
    </div>
  );
}

function Steps({ label, prev, next, today }: { label: string; prev: string; next: string; today: string }) {
  return (
    <div className="btngroup">
      <a className="iconbtn" aria-label={`Previous ${label}`} href={prev}><Icon name="chevL" size={18} /></a>
      <a className="btn btn--secondary btn--sm" href={today}><span>Today</span></a>
      <a className="iconbtn" aria-label={`Next ${label}`} href={next}><Icon name="chevR" size={18} /></a>
    </div>
  );
}

// ------------------------------------------------------------------ month

function Month({ data, first, views, prompt }: ViewProps & { first: string }) {
  const last = monthEnd(first);
  const month = Number(first.slice(5, 7)) - 1, year = first.slice(0, 4);
  let booked = 0, open = 0;
  const weeks = data.days.reduce<CalendarDto['days'][]>((grouped, day, index) => {
    if (index % 7 === 0) grouped.push([]);
    grouped[grouped.length - 1].push(day);
    return grouped;
  }, []);
  const rows = weeks.map((week, index) => {
    const ws = week[0].date, from = ws < first ? first : ws, to = addDays(ws, 6) > last ? last : addDays(ws, 6);
    const now = ws <= data.today && data.today <= addDays(ws, 6);
    return [
      <a key={`w${ws}`} className={`cal-wk${now ? ' is-now' : ''}`} href={href('week', from)}><b>Week {index + 1}</b><small>{shortDate(from)} – {shortDate(to)}</small></a>,
      ...week.map(({ date, lessons, special }) => {
        const inMonth = date >= first && date <= last;
        const bookedHere = lessons.filter(isBooked).length;
        const openHere = lessons.filter((lesson) => isOpen(data, date, lesson)).length;
        if (inMonth) { booked += bookedHere; open += openHere; }
        const cls = `cal-day${lessons.length ? '' : ' cal-day--off'}${inMonth ? '' : ' cal-day--out'}${date === data.today ? ' is-today' : ''}${date < data.today ? ' cal-day--past' : ''}`;
        return (
          <a key={date} className={cls} href={href('day', date)}
            aria-label={`${longDate(date)}: ${bookedHere} booked, ${openHere} open`}>
            <span className="cal-day__num">{Number(date.slice(8))}{date === data.today && <em>Today</em>}</span>
            <span className="cal-day__meta">
              {special && <span className={`cal-chip cal-chip--${special.kind === 'TIME_OFF' ? 'off' : 'special'}`}>{special.kind === 'TIME_OFF' ? 'Time off' : special.name}</span>}
              {lessons.length
                ? <>{bookedHere > 0 && <span className="cal-chip">{bookedHere} booked</span>}{openHere > 0 && <span className="cal-chip cal-chip--open">{openHere} open</span>}</>
                : !special && <span className="cal-day__none">No lessons</span>}
            </span>
          </a>
        );
      }),
    ];
  });
  return (
    <>
      <Head title="Calendar" lede={`${MONTHS_LONG[month]}: ${plural(booked, 'lesson')} booked, ${plural(open, 'open time')} left.`} actions={views} />
      {prompt}
      <section className="card"><div className="card__body">
        <div className="calbar">
          <a className="iconbtn" aria-label="Previous month" href={href('month', addMonths(first, -1))}><Icon name="chevL" size={18} /></a>
          <div className="calbar__title">{MONTHS_LONG[month]} {year}</div>
          <a className="iconbtn" aria-label="Next month" href={href('month', addMonths(first, 1))}><Icon name="chevR" size={18} /></a>
          <a className="btn btn--secondary btn--sm" href={href('month', `${data.today.slice(0, 8)}01`)}><span>Today</span></a>
        </div>
        <div className="cal-scroll"><div className="cal-month">
          <span className="cal-month__h" />{DAYS.map((dayName) => <span key={dayName} className="cal-month__h">{dayName}</span>)}
          {rows}
        </div></div>
        <div className="legend">
          <span className="legend__item"><i className="sw sw--booked" />Booked lessons</span>
          <span className="legend__item"><i className="sw sw--open" />Open times left</span>
          <span className="legend__item"><i className="sw sw--off" />No lessons scheduled</span>
          <span className="legend__note">Pick a day for its lessons, or a week on the left.</span>
        </div>
      </div></section>
    </>
  );
}

// ------------------------------------------------------------------- week

function Week({ data, start, views, prompt, onCancel }: ViewProps & {
  start: string; onCancel: (cancelPlan: CancelPlan) => void;
}) {
  const end = addDays(start, 6);
  const thisWeek = start === weekStart(data.today);
  const back = `Week of ${shortDate(start)}`;
  const cols = data.days.map(({ date, lessons, special }) => {
    const colCls = date < data.today ? ' week__col--past' : date === data.today ? ' week__col--today' : '';
    const fut = futureOn(data, date, lessons);
    const openLeft = openOn(data, date, lessons);
    return (
      <div key={date} className={`week__col${colCls}`}>
        <a className="week__head cal-head" href={href('day', date)}>
          <span>{DAYS[dayOfWeek(date)]}</span><b>{Number(date.slice(8))}</b>{date === data.today && <em>Today</em>}
        </a>
        {special?.kind === 'SPECIAL' && <div className="cal-colnote">{special.name}</div>}
        <div className="week__body">
          {lessons.length ? lessons.map((lesson) => {
            const kind = lesson.lessonStatus === 'OPEN' ? 'open' : lesson.lessonStatus === 'HELD' ? 'held' : '';
            const cls = `wl${kind ? ` wl--${kind}` : ''}${isPast(data, date, lesson) ? ' wl--past' : ''}`;
            const inner = <>
              <span className="wl__t">{formatTime(lesson.startTime)}
                {lesson.durationMinutes !== 30 ? ` · ${lesson.durationMinutes}m` : ''}</span>
              <span className="wl__n">
                {lesson.lessonStatus === 'OPEN' ? 'Open' : lesson.lessonStatus === 'HELD' ? 'Held' : whoIn(lesson)}</span>
            </>;
            return cancellable(data, date, lesson)
              ? <button key={lesson.startTime} type="button" className={`${cls} cal-wl`}
                  title={`Cancel ${whoIn(lesson, true)}’s lesson`}
                  onClick={() => onCancel(dayPlan('LESSON', back, [{ date, l: lesson }]))}>{inner}</button>
              : <div key={lesson.startTime} className={cls}>{inner}</div>;
          }) : <div className="week__empty">{special?.kind === 'TIME_OFF' ? <>Time off<br /><small>{special.name}</small></> : 'No lessons'}</div>}
        </div>
        {fut.length + openLeft.length > 0 && <button type="button" className="week__cancel" onClick={() => onCancel(dayPlan('DAY', back, fut, openLeft))}>Cancel day</button>}
      </div>
    );
  });
  const now = data.now;
  const rest = restOfWeek(data, start);
  const dates = [...rest.lessons, ...rest.open].map((pick) => pick.date).sort();
  const restBtn = dates.length > 0 && (
    <button type="button" className="btn btn--danger-outline" onClick={() => onCancel(rest)}>
      <Icon name="calOff" /><span>Cancel rest of week: {calRange(dates[0]!, dates[dates.length - 1]!)} ({plural(rest.lessons.length, 'lesson')}, {plural(rest.open.length, 'open time')})</span>
    </button>
  );
  return (
    <>
      <Head title={`Week of ${shortDate(start)}`}
        lede={thisWeek ? `It’s ${DAYS_LONG[dayOfWeek(data.today)]} ${formatTime(now)}. Past lessons are greyed and can’t be cancelled.`
          : `${shortDate(start)} – ${shortDate(end)}. Tap a booked lesson to cancel just that one.`}
        actions={<>{views}<Steps label="week" prev={href('week', addDays(start, -7))} next={href('week', addDays(start, 7))} today={href('week', data.today)} />{restBtn}</>} />
      {prompt}
      <section className="card"><div className="card__body" style={{ padding: 0 }}>
        <div className="cal-scroll"><div className="week">{cols}</div></div>
      </div></section>
      <div className="legend">
        <span className="legend__item"><i className="sw sw--booked" />Booked</span>
        <span className="legend__item"><i className="sw sw--open" />Open</span>
        <span className="legend__item"><i className="sw sw--held" />Held (you kept it closed)</span>
        <span className="legend__item"><i className="sw sw--off" />Past</span>
        <span className="legend__note">Sick today? Use Cancel day. Your schedule doesn’t change.</span>
      </div>
    </>
  );
}

// -------------------------------------------------------------------- day

function Day({ data, date, views, prompt, onCancel }: ViewProps & { date: string; onCancel: (cancelPlan: CancelPlan) => void }) {
  const lessons = data.days[0]?.lessons ?? [];
  const special = data.days[0]?.special ?? null;
  const fut = futureOn(data, date, lessons);
  const openLeft = openOn(data, date, lessons);
  const back = longDate(date);
  const booked = lessons.filter(isBooked).length, open = lessons.filter((lesson) => isOpen(data, date, lesson)).length;
  const lede = lessons.length
    ? `${plural(booked, 'lesson')} booked · ${plural(open, 'open time')}${date === data.today ? ` · it’s ${formatTime(data.now)}` : ''}`
    : date === data.today ? 'Today' : '';
  return (
    <>
      <Head title={longDate(date)} lede={lede}
        crumb={<a className="link" href={href('week', date)}><Icon name="arrowL" size={14} /> Week of {shortDate(weekStart(date))}</a>}
        actions={<>{views}<Steps label="day" prev={href('day', addDays(date, -1))} next={href('day', addDays(date, 1))} today={href('day', data.today)} /></>} />
      {prompt}
      {special?.kind === 'SPECIAL' && <Banner tone="info" title={`Special schedule: ${special.name}`}>{shortDate(special.startDate)} – {shortDate(special.endDate)}. These times replace your weekly schedule.</Banner>}
      <section className="card">
        {lessons.length > 0 && <header className="card__head"><div><h2 className="h2">Every time on this day</h2></div>
          {fut.length + openLeft.length > 0 && <button type="button" className="btn btn--danger-outline btn--sm" onClick={() => onCancel(dayPlan('DAY', back, fut, openLeft))}>
            <Icon name="calOff" size={14} /><span>Cancel this day</span></button>}</header>}
        <div className="card__body" style={{ padding: 0 }}>
          {lessons.length ? lessons.map((lesson) => (
            <div key={lesson.startTime} className={`row${isPast(data, date, lesson) ? ' row--muted' : ''}`}>
              <div className="row__main">
                <span className="cal-slot__t num">{formatTime(lesson.startTime)}</span>
                {lesson.lessonStatus === 'OPEN'
                  ? <><span className="roundicon"><Icon name="plus" size={14} /></span><div><div className="row__title">Open</div><div className="row__sub">Families can book this time</div></div></>
                  : lesson.lessonStatus === 'HELD'
                    ? <><span className="roundicon roundicon--warn"><Icon name="lock" size={14} /></span><div><div className="row__title">Held</div><div className="row__sub">You kept this time closed</div></div></>
                    : <><Avatar name={whoIn(lesson, true)} size="sm" />
                      <div><div className="row__title">{whoIn(lesson, true)}</div>
                        {(lesson.skaters.some((skater) => skater.familyName) || lesson.skaters.some((skater) => skater.repeatsEveryWeeks)) && <div className="row__sub">{[...new Set(lesson.skaters.map((skater) => skater.familyName).filter(Boolean))].join(' · ')}{lesson.skaters.find((skater) => skater.repeatsEveryWeeks) ? ` · ${repeatsText(lesson.skaters.find((skater) => skater.repeatsEveryWeeks)!.repeatsEveryWeeks!)}` : ''}</div>}</div></>}
              </div>
              <div className="row__side">
                <span className="muted num">{lesson.durationMinutes} min · {formatMoney(lesson.priceMinor)}</span>
                {cancellable(data, date, lesson) && <button type="button" className="btn btn--ghost btn--sm"
                  onClick={() => onCancel(dayPlan('LESSON', back, [{ date, l: lesson }]))}><span>Cancel</span></button>}</div>
            </div>
          )) : special?.kind === 'TIME_OFF' ? (
            <div className="pempty">
              <span className="pempty__icon"><Icon name="calOff" size={22} /></span>
              <b>Time off: {special.name}</b>
              <span className="muted">{shortDate(special.startDate)} – {shortDate(special.endDate)}. Families can’t book these days.</span>
            </div>
          ) : (
            <div className="pempty">
              <span className="pempty__icon"><Icon name="calendar" size={22} /></span>
              <b>No lessons on {DAYS_LONG[dayOfWeek(date)]}s</b>
              <span className="muted">Your weekly schedule has nothing on this day. <a className="link" href="#/schedule/weekly">Edit weekly schedule</a></span>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
