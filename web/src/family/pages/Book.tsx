/**
 * Book a lesson, Batch 4 (design: client/screens-booking.js → book, book-times, bkConfirm, book-result;
 * FeatureDecriptions/Bookings:). One date per pick, one skater per lesson: Repeat is Batch 9 and sharing Batch 11.
 *
 *   #/book                pick a day: the three months of the booking window, one coach at a time
 *   #/book/day/<date>     pick your times on a day
 *   #/book/result         what happened to each pick, one section per coach; after a refresh, My bookings
 *
 * Every date and time is the coach's, from api-client, labelled with the coach's time zone. A family sees only
 * open or taken, never who holds a time; its own lessons show as its own. Switching coach keeps the picks made
 * with other coaches; switching skater clears them. Booking sends one request per coach, each with its own
 * idempotency key, so Try again never books anything twice. A series a failed attempt booked and the next booking leaves
 * out is asked about on the result page (Batch 24, `earlierAttempts.ts`).
 *
 * Rulings applied: B1 one message for every date that couldn't be booked; B5 the day view stays inside the booking
 * window; B6 every coach's notice is 24 hours (the page shows the coach's stamped value).
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { ApiError } from '../../shared/api/client';
import { Avatar, Badge, Banner, Button, Card, Check, Dialog, Icon, Row, Seg } from '../../shared/components/harbor';
import {
  UNAVAILABLE, blockLabel, blockRuns, byCoach, clamp, clashList, clashWith, duration, everyLabel, inWindow, maxUntil, newKey, occurrences,
  plural, samePick, untilError, type Held, type Repeat,
  slotState, sortPicks, windowMonths, type Pick,
} from '../../shared/logic/booking';
import { firstName, joinNames } from '../../shared/logic/names';
import {
  DAYS, DAYS_LONG, MONTHS, MONTHS_LONG, addDays, dayOfWeek, formatMoney, formatTime, longDate, monthEnd,
  shortDate, weekStart,
} from '../../shared/logic/schedule';
import { bookingWarning, pausedMessage } from '../../shared/logic/latePayments';
import { timezoneLabel } from '../../shared/logic/timezones';
import type { BookBody, BookResult, BookingPage, Family, FamilyApi, TimeDto } from '../api';
import { droppedSeries, earlierThan, forget, rememberFailed, type Dropped } from '../earlierAttempts';
import { insideNotice } from './Bookings';
import { ShareBox, ShareResult, type ShareAnswer } from './Sharing';
import { Loading } from '../../shared/components/Loading';

type Skater = Family['skaters'][number];
type CoachLink = Skater['coaches'][number];

/** What one coach's request came back with. A failed one keeps its body, key and all, for Try again. */
interface Section { coachId: string; coachFirstName: string; body: BookBody; result?: BookResult; error?: string; retryable?: boolean;
  /** A server or connection error, on this try or an earlier one: some of it may have been booked (owner, 2026-12-23). */
  unsure?: boolean;
  /** Refused because the family's booking with this coach is paused. */
  paused?: boolean }
interface Result { studentId: string; studentName: string; sections: Section[] }

/** Skaters who can be booked: approved with at least one coach. */
export const bookableSkaters = (family: Family) =>
  family.skaters.filter((skater) => skater.coaches.some((coach) => coach.status === 'ACTIVE' && coach.coachId));
const activeCoaches = (skater: Skater | undefined) => (skater?.coaches ?? []).filter((coach): coach is CoachLink & { coachId: string } => coach.status === 'ACTIVE' && !!coach.coachId);

export function parseBookRoute(route: string): { view: 'month' | 'day' | 'result'; date?: string } {
  const match = /^#\/book\/day\/(\d{4}-\d{2}-\d{2})$/.exec(route);
  if (match) return { view: 'day', date: match[1] };
  if (route === '#/book/result') return { view: 'result' };
  return { view: 'month' };
}

const go = (route: string) => { window.location.hash = route; };
const openOn = (page: BookingPage, date: string) => page.times.filter((time) => time.date === date && time.free && !time.started);
const timesOn = (page: BookingPage, date: string) => page.times.filter((time) => time.date === date);
const dayLabel = (date: string) => `${DAYS[dayOfWeek(date)]} ${Number(date.slice(8))}`;
const dDow = (date: string) => `${DAYS[dayOfWeek(date)]}, ${shortDate(date)}`;

export function Book({ family, api, route, onError }: {
  family: Family; api: FamilyApi; route: string; onError: (error: unknown) => void;
}) {
  const skaters = bookableSkaters(family);
  const [sid, setSid] = useState(skaters[0]?.studentId ?? '');
  const skater = skaters.find((skater) => skater.studentId === sid) ?? skaters[0];
  const [chosenCoach, setChosenCoach] = useState<string | null>(null);
  const coachId = activeCoaches(skater).some((coach) => coach.coachId === chosenCoach)
    ? chosenCoach! : activeCoaches(skater)[0]?.coachId ?? '';
  const [picks, setPicks] = useState<Pick[]>([]);
  const [pages, setPages] = useState<Record<string, BookingPage>>({});
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [month, setMonth] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>({ on: false, every: 1, until: '' });
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [dropped, setDropped] = useState<Dropped[]>([]);
  // The share box (Batch 11): what's typed, and whether the booking may go ahead with it.
  const [share, setShare] = useState('');
  const [shareAnswer, setShareAnswer] = useState<ShareAnswer>({ ready: true, code: null });
  const bookRoute = parseBookRoute(route);
  const pageKey = `${coachId}|${skater?.studentId ?? ''}`;
  const page = pages[pageKey];

  useEffect(() => {
    if (!skater || !coachId) return;
    let live = true;
    setLoadError('');
    api.bookingPage(coachId, skater.studentId)
      .then((loaded) => {
        if (!live) return;
        setPages((all) => ({ ...all, [`${coachId}|${skater.studentId}`]: loaded }));
        if (loaded.bookingPaused) setPicks((ps) => ps.filter((pick) => pick.coachId !== coachId));
      })
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.status === 401) onError(error);
        else setLoadError(error instanceof Error ? error.message : 'Something went wrong. Try again.');
      });
    return () => { live = false; };
  }, [api, coachId, skater, reload, onError]);

  // A refresh forgets the result, so the lessons themselves are shown instead. Replaced, so Back doesn't return here.
  const resultForgotten = bookRoute.view === 'result' && !result && !!skater && !family.waiting;
  useEffect(() => { if (resultForgotten) window.location.replace('#/bookings'); }, [resultForgotten]);

  const toggle = useCallback((time: TimeDto) => {
    if (!page) return;
    setPicks((ps) => ps.some((pick) => samePick(pick, coachId, time.date, time.startTime))
      ? ps.filter((pick) => !samePick(pick, coachId, time.date, time.startTime))
      : sortPicks([...ps, { coachId, coachFirstName: page.coachFirstName, date: time.date, startTime: time.startTime, endTime: time.endTime,
        durationMinutes: time.durationMinutes, priceMinor: time.priceMinor, shareable: !!time.shareable }]));
  }, [page, coachId]);

  const remove = (pick: Pick) =>
    setPicks((ps) => ps.filter((existing) => !samePick(existing, pick.coachId, pick.date, pick.startTime)));

  const send = async (body: BookBody, coachFirstName: string): Promise<Section> => {
    try {
      return { coachId: body.coachId, coachFirstName, body, result: await api.book(body) };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      // A refusal (the skater can't be booked now, a date outside the window) won't change on a retry.
      const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
      if (!refused) rememberFailed(body);
      return { coachId: body.coachId, coachFirstName, body, error: error instanceof Error ? error.message : 'Something went wrong. Try again.', retryable: !refused, unsure: !refused,
        paused: error instanceof ApiError && error.code === 'BOOKING_PAUSED' };
    }
  };

  /** Series that failed attempts booked and these requests leave out. If they can't be read now, the next booking asks. */
  const askDropped = async (sections: Section[]) => {
    const through = sections.filter((section) => section.result);
    forget(through.map((section) => section.body.idempotencyKey));
    const earlier = through.map((section) => ({ body: section.body, attempts: earlierThan(section.body) }))
      .filter((entry) => entry.attempts.length > 0);
    if (!earlier.length) return;
    try {
      const bookings = await api.myBookings();
      const found = earlier.flatMap((entry) => droppedSeries(entry.attempts, entry.body, bookings));
      forget(earlier.flatMap((entry) => entry.attempts.map((attempt) => attempt.idempotencyKey)));
      setDropped((current) => [...current.filter((old) => !found.some((entry) => entry.series.recurrenceId === old.series.recurrenceId)), ...found]);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onError(error);
    }
  };

  const book = async () => {
    if (!skater || !picks.length || !shareAnswer.ready) return;
    setSending(true);
    try {
      const sections: Section[] = [];
      // The code goes with the coach of the first pick that can be shared (design: bkShareCoach).
      const shareCoach = picks.find((pick) => pick.shareable)?.coachId;
      for (const group of byCoach(picks)) {
        sections.push(await send({ coachId: group.coachId, studentId: skater.studentId, idempotencyKey: newKey(),
          picks: group.picks.map((pick) => ({ date: pick.date, startTime: pick.startTime })),
          ...(repeat.on ? { repeat: true, everyWeeks: repeat.every, until: repeat.until } : {}),
          ...(shareAnswer.code && group.coachId === shareCoach ? { shareCode: shareAnswer.code } : {}) }, group.coachFirstName));
      }
      setResult({ studentId: skater.studentId, studentName: skater.name, sections });
      setDropped([]);
      void askDropped(sections);
      setPicks([]);
      setShare('');
      setRepeat({ on: false, every: 1, until: '' });
      setConfirming(false);
      setPages({});
      setReload((count) => count + 1);
      go('#/book/result');
    } catch (error) {
      onError(error);
    } finally {
      setSending(false);
    }
  };

  /** Resends one coach's request with the same key: what was booked is recognised, never booked twice. */
  const retry = async (section: Section) => {
    setSending(true);
    try {
      const sentAgain = await send(section.body, section.coachFirstName);
      const again = sentAgain.error && section.unsure ? { ...sentAgain, unsure: true } : sentAgain;
      void askDropped([again]);
      setResult((res) => res
        && { ...res, sections: res.sections.map((current) => (current.coachId === section.coachId ? again : current)) });
      setPages({});
      setReload((count) => count + 1);
    } catch (error) {
      onError(error);
    } finally {
      setSending(false);
    }
  };

  if (family.waiting || !skater) return <PendingGate family={family} />;

  if (bookRoute.view === 'result') {
    return result
      ? <ResultPage result={result} sending={sending} onRetry={retry}
          api={api} dropped={dropped} onError={onError}
          onSettled={(recurrenceId) => setDropped((current) => current.filter((entry) => entry.series.recurrenceId !== recurrenceId))}
          onPickAnother={(cid, date) => { setChosenCoach(cid); setSid(result.studentId); go(`#/book/day/${date}`); }} />
      : null;
  }

  const pickers = (
    <Pickers skaters={skaters} skater={skater} coachId={coachId} picks={picks}
      onSkater={(id) => { if (id !== skater.studentId) { setSid(id); setChosenCoach(null); setPicks([]); } }}
      onCoach={setChosenCoach} />
  );
  const otherPicks = byCoach(picks).filter((group) => group.coachId !== coachId);
  const kept = otherPicks.length > 0 && (
    <Banner tone="info" title={`Your picks with ${otherPicks.map((group) => `Coach ${group.coachFirstName} (${group.picks.length})`).join(' and ')} are kept`}>
      They’re in Your picks and are booked together with these when you continue.
    </Banner>
  );

  if (loadError && !page) {
    return (
      <>
        <Head title="Book a lesson" actions={pickers} />
        <Banner tone="danger" title="Couldn’t load the lesson times">{loadError}</Banner>
        <div><Button variant="secondary" icon="refresh" onClick={() => setReload((count) => count + 1)}>Try again</Button></div>
      </>
    );
  }
  if (!page) return <><Head title="Book a lesson" actions={pickers} /><Loading /></>;

  // The skater's lessons with every coach, for the clash warning (Batch 19). Older answers have none.
  const held: Held[] = page.skaterLessons ?? [];
  const panel = (
    <PicksPanel picks={picks} held={held} onRemove={remove} onContinue={() => setConfirming(true)} />
  );
  const body = page.bookingPaused
    ? <PausedPage page={page} skater={skater} pickers={pickers} panel={picks.length > 0 && panel} />
    : bookRoute.view === 'month'
    ? <MonthPage page={page} skater={skater} month={month && windowMonths(page.windowFirst, page.windowLast).includes(month) ? month : null}
        onMonth={setMonth} pickers={pickers} kept={kept} />
    : <DayPage page={page} skater={skater} coachId={coachId} picks={picks} held={held} date={bookRoute.date!}
        pickers={pickers} kept={kept} panel={panel} onToggle={toggle} />;
  return (
    <>
      {body}
      {confirming && <ConfirmDialog skater={skater} picks={picks} held={held} repeat={repeat} onRepeat={setRepeat} sending={sending} windowLast={page.windowLast} onBack={() => setConfirming(false)} onBook={book}
        shareBox={picks.some((pick) => pick.shareable) ? (() => {
          const can = picks.filter((pick) => pick.shareable), first = can[0]!;
          const only = can.length < picks.length ? ` Only ${can.map((pick) => `${DAYS[dayOfWeek(pick.date)]} ${formatTime(pick.startTime)}`).join(' and ')} can be shared.` : '';
          return <ShareBox api={api} coachId={first.coachId} coachFirstName={first.coachFirstName} priceMinor={first.priceMinor} currency={page.times[0]?.currency ?? null}
            skater={skater} family={family} repeat={repeat.on} onlyNote={only} value={share} onChange={setShare} onAnswer={setShareAnswer} />;
        })() : null}
        shareReady={!picks.some((pick) => pick.shareable) || shareAnswer.ready} />}
    </>
  );
}

// ------------------------------------------------------------------ parts

function Head({ title, lede, actions, crumb }: { title: string; lede?: string; actions?: ReactNode; crumb?: ReactNode }) {
  return (
    <div className="phead">
      <div className="phead__text">{crumb && <div className="crumb">{crumb}</div>}<h1 className="h1">{title}</h1>{lede && <p className="lede">{lede}</p>}</div>
      {actions && <div className="phead__actions">{actions}</div>}
    </div>
  );
}

/** A waiting family never sees the booking pages. */
function PendingGate({ family }: { family: Family }) {
  const names = family.coaches.filter((coach) => coach.status === 'PENDING').map((coach) => `Coach ${coach.firstName}`);
  return (
    <Card>
      <div className="pempty">
        <span className="pempty__icon"><Icon name="lock" size={22} /></span>
        <b>Booking opens once {joinNames(names.length ? names : ['your coach'], 'or')} approves</b>
        <span className="muted">Until then you can see your own account and skaters. You can book here as soon as you’re approved.</span>
        <a className="btn btn--secondary" href="#/home"><span>Back to home</span></a>
      </div>
    </Card>
  );
}

const ToPayments = () => <a className="btn btn--primary" href="#/payments"><span>Go to Payments</span></a>;

/** In place of the calendar and the day's times. Times already picked with other coaches can still be booked. */
function PausedPage({ page, skater, pickers, panel }: { page: BookingPage; skater: Skater; pickers: ReactNode; panel: ReactNode }) {
  const message = (
    <Card>
      <div className="bk-paused"><span className="pempty__icon"><Icon name="lock" size={24} /></span>
        <h2 className="h2">{pausedMessage(page.coachFirstName)}</h2><ToPayments /></div>
    </Card>
  );
  return (
    <>
      <Head title="Book a lesson" lede={`Coach ${page.coachFirstName} ${page.coachLastName}`} actions={pickers} />
      {panel ? <div className="split split--tl">{message}<div className="stack"><Card title="Your picks" sub={`For ${skater.name}`}>{panel}</Card></div></div> : message}
    </>
  );
}

/** Booking for, and the Coach dropdown when the skater has more than one coach. */
function Pickers({ skaters, skater, coachId, picks, onSkater, onCoach }: {
  skaters: Skater[]; skater: Skater; coachId: string; picks: Pick[]; onSkater: (id: string) => void; onCoach: (id: string) => void;
}) {
  const id = useId();
  return (
    <div className="bk-pickers">
      {skaters.length < 2
        ? <div className="picker"><span className="picker__label">Booking for</span><span className="picker__val"><Avatar name={skater.name} size="sm" />{skater.name}</span></div>
        : <div className="picker"><span className="picker__label">Booking for</span>
            <Seg label="Booking for" options={skaters.map((skater) => firstName(skater.name))} selected={skaters.indexOf(skater)} onSelect={(index) => onSkater(skaters[index]!.studentId)} /></div>}
      {skater.coaches.length > 1 && (
        <div className="picker">
          <label className="picker__label" htmlFor={id}>Coach</label>
          <select id={id} className="ctl bk-coachsel" value={coachId} onChange={(event) => onCoach(event.target.value)}>
            {skater.coaches.map((coach) => {
              const ok = coach.status === 'ACTIVE' && !!coach.coachId;
              const count = picks.filter((pick) => pick.coachId === coach.coachId).length;
              return (
                <option key={coach.coachId ?? `${coach.firstName}${coach.lastName}`} value={coach.coachId ?? ''} disabled={!ok}>
                  Coach {coach.firstName} {coach.lastName}
                  {ok ? (count ? ` · ${plural(count, 'pick')}` : '') : ' · waiting to approve'}
                </option>
              );
            })}
          </select>
        </div>
      )}
    </div>
  );
}

function Rule({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  return <div className="bk-rule"><span className="bk-rule__icon"><Icon name={icon} size={18} /></span><div><b>{title}</b><p>{children}</p></div></div>;
}

/** The coach's rules, on both booking pages. Paying: only for a coach who charges or pauses booking for a late payment. */
function CoachRules({ page }: { page: BookingPage }) {
  const paying = page.late ? bookingWarning(page.coachFirstName, page.late) : '';
  return (
    <Card title={`Coach ${page.coachFirstName}’s rules`}>
      <Rule icon="clock" title="Cancelling">Coach {page.coachFirstName} asks for {page.requiredNoticeHours} hours’ notice. Cancelling later than that may be charged.</Rule>
      {paying && <Rule icon="card" title="Paying">{paying}</Rule>}
    </Card>
  );
}

// ------------------------------------------------------------ 1 · Pick a day

function MonthPage({ page, skater, month, onMonth, pickers, kept }: {
  page: BookingPage; skater: Skater; month: string | null; onMonth: (ym: string) => void; pickers: ReactNode;
  kept: ReactNode;
}) {
  const months = windowMonths(page.windowFirst, page.windowLast);
  const ym = month ?? months[0]!;
  const mi = months.indexOf(ym);
  const first = `${ym}-01`, last = monthEnd(first), monthIndex = Number(ym.slice(5, 7)) - 1, year = ym.slice(0, 4);
  const openIn = (from: string, to: string) =>
    page.times.filter((time) => time.date >= from && time.date <= to && time.free && !time.started).length;
  const totalOpen = openIn(first, last);
  const calbar = (
    <div className="calbar">
      <button type="button" className="iconbtn" aria-label="Previous month" disabled={mi <= 0} onClick={() => onMonth(months[mi - 1]!)}><Icon name="chevL" size={18} /></button>
      <div className="calbar__title">{MONTHS_LONG[monthIndex]} {year}</div>
      <button type="button" className="iconbtn" aria-label="Next month" disabled={mi >= months.length - 1} onClick={() => onMonth(months[mi + 1]!)}><Icon name="chevR" size={18} /></button>
    </div>
  );
  const pad = Array.from({ length: dayOfWeek(first) },
    (_, index) => <div key={`p${index}`} className="cal__cell cal__cell--pad" />);
  const days = Array.from({ length: Number(last.slice(8)) }, (_, index) => `${ym}-${String(index + 1).padStart(2, '0')}`);
  const grid = (cell: (date: string) => ReactNode) => (
    <div className="cal">
      <div className="cal__dow">{DAYS.map((dayName) => <span key={dayName}>{dayName}</span>)}</div>
      <div className="cal__grid">{pad}{days.map(cell)}</div>
    </div>
  );

  if (!page.hasSchedule) {
    return (
      <>
        <Head title="Book a lesson" lede={`Coach ${page.coachFirstName} ${page.coachLastName}`} actions={pickers} />
        <Card>
          {calbar}
          <div className="cal-wrap">
            {grid((date) => <div key={date} className="cal__cell cal__cell--off"><span className="cal__num">{Number(date.slice(8))}</span></div>)}
            <div className="cal-empty"><span className="cal-empty__icon"><Icon name="calendar" size={24} /></span>
              <h2 className="h2">No lesson times yet</h2><p>{page.coachFirstName} hasn’t posted any times. Check back soon.</p></div>
          </div>
        </Card>
      </>
    );
  }

  const kf = firstName(skater.name);
  const cell = (date: string) => {
    const openCount = inWindow(date, page.windowFirst, page.windowLast) ? openOn(page, date).length : 0;
    const mine = page.familyLessons.some((lesson) => lesson.date === date && lesson.studentId === skater.studentId);
    const today = date === page.today ? ' bk-today' : '';
    // Only a tick in the square: the legend says what it means (owner, 2026-11-11).
    const head = (
      <span className="bk-cellhead"><span className="cal__num">{Number(date.slice(8))}</span>
        {mine && <span className="bk-calmine" title={`${kf} has a lesson`}><Icon name="check" size={12} /></span>}</span>
    );
    const has = mine ? `, ${kf} has a lesson` : '';
    if (!openCount) return <div key={date} className={`cal__cell cal__cell--off${today}`} aria-label={mine ? `${longDate(date)}${has}` : undefined}>{head}</div>;
    return (
      <button key={date} type="button" className={`cal__cell cal__cell--open${today}`} aria-label={`${longDate(date)}, ${plural(openCount, 'open time')}${has}`}
        onClick={() => go(`#/book/day/${date}`)}>
        {head}
        <span className="cal__meta">{openCount} open</span>
      </button>
    );
  };

  return (
    <>
      <Head title="Book a lesson" lede={`Pick a day to see Coach ${page.coachFirstName}’s open times for ${kf}.`} actions={pickers} />
      {kept}
      <div className="split split--cal bk-split">
        <Card>
          {calbar}
          {/* No week links beside the month (owner, 2026-11-11): the design's Jump to column is removed. */}
          <div className="bk-scroll">{grid(cell)}</div>
          <div className="legend">
            <span className="legend__item"><i className="sw sw--open" />Open times</span>
            <span className="legend__item"><i className="sw sw--off" />Nothing open</span>
            <span className="legend__item"><Icon name="check" size={12} />{kf} has a lesson</span>
            <span className="legend__note">{plural(totalOpen, 'open time')} in {MONTHS_LONG[monthIndex]}</span>
          </div>
        </Card>
        <div className="stack">
          <Card title="Months">
            <div className="bk-months">{months.map((monthKey) => (
              <button key={monthKey} type="button" className={`bk-month${monthKey === ym ? ' is-on' : ''}`} aria-pressed={monthKey === ym} onClick={() => onMonth(monthKey)}>
                <b>{MONTHS_LONG[Number(monthKey.slice(5, 7)) - 1]}</b><span>{plural(openIn(`${monthKey}-01`, monthEnd(`${monthKey}-01`)), 'open time')}</span>
              </button>
            ))}</div>
            <p className="fine bk-months__note">Times are in Coach {page.coachFirstName}’s time zone, {timezoneLabel(page.coachTimezone)}.</p>
          </Card>
          <CoachRules page={page} />
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------- 2 · Pick your times

function DayPage({ page, skater, coachId, picks, held, date, pickers, kept, panel, onToggle }: {
  page: BookingPage; skater: Skater; coachId: string; picks: Pick[]; held: Held[]; date: string; pickers: ReactNode;
  kept: ReactNode; panel: ReactNode; onToggle: (time: TimeDto) => void;
}) {
  const { windowFirst: first, windowLast: last } = page;
  const iso = clamp(date, first, last);
  const sun = weekStart(iso);
  const prevOk = sun > first, nextOk = addDays(sun, 7) <= last;
  const times = timesOn(page, iso);
  const open = openOn(page, iso).length;
  const picked = (time: TimeDto) => picks.some((pick) => samePick(pick, coachId, time.date, time.startTime));
  const own = (time: TimeDto) =>
    page.familyLessons.find((lesson) => lesson.date === time.date && lesson.startTime === time.startTime);

  const strip = (
    <div className="daystrip bk-strip">
      <button type="button" className="iconbtn" aria-label="Previous week" disabled={!prevOk} onClick={() => go(`#/book/day/${clamp(addDays(iso, -7), first, last)}`)}><Icon name="chevL" size={18} /></button>
      {Array.from({ length: 7 }, (_, offset) => {
        const day = addDays(sun, offset);
        if (!inWindow(day, first, last)) {
          return <button key={day} type="button" className="dchip dchip--off" disabled aria-label={`${longDate(day)}: outside the booking window`}>
            <span className="dchip__dow">{DAYS[dayOfWeek(day)]}</span><span className="dchip__n">{Number(day.slice(8))}</span><span className="dchip__s">—</span></button>;
        }
        const openCount = openOn(page, day).length;
        const pickedCount = picks.filter((pick) => pick.coachId === coachId && pick.date === day).length;
        const summary = !timesOn(page, day).length ? 'No ice' : openCount ? `${openCount} open` : 'Full';
        return (
          <button key={day} type="button" className={`dchip${day === iso ? ' dchip--sel' : !openCount ? ' dchip--off' : pickedCount ? ' dchip--has' : ''}`}
            aria-current={day === iso ? 'date' : undefined} aria-label={`${longDate(day)}: ${summary}`} onClick={() => go(`#/book/day/${day}`)}>
            <span className="dchip__dow">{DAYS[dayOfWeek(day)]}</span><span className="dchip__n">{Number(day.slice(8))}</span><span className="dchip__s">{summary}</span>
            {pickedCount > 0 && <span className="dchip__count">{pickedCount}</span>}
          </button>
        );
      })}
      <button type="button" className="iconbtn" aria-label="Next week" disabled={!nextOk} onClick={() => go(`#/book/day/${clamp(addDays(iso, 7), first, last)}`)}><Icon name="chevR" size={18} /></button>
    </div>
  );

  const runs = blockRuns(times);
  // The coach's time off or special schedule on this date (G-24, closed in Batch 6).
  const sp = (page.specials ?? []).find((special) => special.startDate <= iso && iso <= special.endDate);
  const body = !times.length
    ? <div className="pempty"><span className="pempty__icon"><Icon name="calOff" size={22} /></span>
        <b>{sp?.kind === 'TIME_OFF' ? `${page.coachFirstName} is away (${sp.name})` : `No lessons with ${page.coachFirstName} on ${DAYS_LONG[dayOfWeek(iso)]}s`}</b><span className="muted">Pick another day above.</span></div>
    : <>
        {sp?.kind === 'SPECIAL' && <Banner tone="info" title={sp.name}>Special hours from {shortDate(sp.startDate)} to {shortDate(sp.endDate)}.</Banner>}
        <div className="tl">{runs.map((run, ri) => {
          const prev = runs[ri - 1];
          return (
            <div key={`${run[0]!.blockSeq}-${run[0]!.startTime}`} className="tl__sec">
              <div className="tl__label">{blockLabel(run[0]!.blockName, run[0]!.blockSeq)} <span>{run[0]!.durationMinutes} min · {formatMoney(run[0]!.priceMinor)}</span></div>
              {prev && <div className="tl__gap"><Icon name="ban" size={14} />Not on the ice {formatTime(prev[prev.length - 1]!.endTime)} – {formatTime(run[0]!.startTime)}</div>}
              <div className="tl__col">{run.map((time) => {
                const mine = own(time), st = slotState(time, picked(time), !!mine);
                const label = st === 'yours' ? `${firstName(mine!.studentName)}’s lesson` : st === 'taken' ? 'Taken' : st === 'past' ? 'Past' : formatMoney(time.priceMinor);
                // Overlaps the skater's lesson or pick with another coach: warned about, never refused.
                const cl = (st === 'open' || st === 'picked') ? clashWith(coachId, time.date, time.startTime, time.durationMinutes, held, picks) : null;
                const cls = `slot slot--${time.durationMinutes} ${st === 'picked' ? 'slot--mine' : st === 'taken' || st === 'past' ? 'slot--taken' : st === 'yours' ? 'slot--taken bk-yours' : 'slot--open'}${cl ? ' bk-clash' : ''}`;
                const inner = <>
                  <span className="slot__time">{formatTime(time.startTime)}<small> – {formatTime(time.endTime)}</small></span>
                  {cl
                    ? <span className="slot__len bk-clash__note" title={`Overlaps ${cl.booked ? 'lesson' : 'your pick'} with Coach ${cl.coachFirstName} at ${formatTime(cl.startTime)}`}>
                        <Icon name="alert" size={12} />Overlaps {cl.coachFirstName} {formatTime(cl.startTime)}</span>
                    : <span className="slot__len">{time.durationMinutes} min</span>}
                  <span className="slot__price">{label}</span>
                  <span className="slot__mark">{st === 'picked' ? <Icon name="check" size={14} /> : st === 'yours' ? <Icon name="check" size={12} /> : null}</span>
                </>;
                return st === 'open' || st === 'picked'
                  ? <button key={time.startTime} type="button" className={cls} aria-pressed={st === 'picked'} onClick={() => onToggle(time)}>{inner}</button>
                  : <div key={time.startTime} className={cls}>{inner}</div>;
              })}</div>
            </div>
          );
        })}</div>
        <div className="legend">
          <span className="legend__item"><i className="sw sw--open" />Open</span>
          <span className="legend__item"><i className="sw sw--sel" />Your pick</span>
          <span className="legend__item"><i className="sw sw--taken" />Taken</span>
          <span className="legend__item"><i className="sw bk-sw-yours" />Your family’s lesson</span>
        </div>
      </>;

  return (
    <>
      <Head title={longDate(iso)}
        lede={times.length ? `${open} of ${times.length} times still open · picks are kept as you move between days` : 'No lesson times on this day'}
        actions={pickers}
        crumb={<a className="link" href="#/book"><Icon name="arrowL" size={14} /> {MONTHS_LONG[Number(iso.slice(5, 7)) - 1]}</a>} />
      {strip}
      {kept}
      <div className="split split--tl">
        <Card title={`Coach ${page.coachFirstName}’s open times`}
          sub={`Tap an open time to add it. Tap it again to remove it. Times are in Coach ${page.coachFirstName}’s time zone, ${timezoneLabel(page.coachTimezone)}.`}>{body}</Card>
        <div className="stack sticky">
          <Card title="Your picks" sub={`For ${skater.name}`}>{panel}</Card>
          <CoachRules page={page} />
        </div>
      </div>
    </>
  );
}

/** Your picks: grouped by coach when there's more than one, each with its own total; never one total across coaches. */
function PicksPanel({ picks, held, onRemove, onContinue }: { picks: Pick[]; held: Held[]; onRemove: (pick: Pick) => void; onContinue: () => void }) {
  if (!picks.length) {
    return <><p className="fine">No times picked yet.</p><Button block lg iconRight="arrowR" disabled>Continue</Button></>;
  }
  const groups = byCoach(picks), multi = groups.length > 1;
  const mins = picks.reduce((sum, pick) => sum + pick.durationMinutes, 0);
  return (
    <>
      {groups.map((group) => (
        <div key={group.coachId}>
          {multi && <div className="bk-pickcoach"><b>Coach {group.coachFirstName}</b><span>{formatMoney(group.picks.reduce((sum, pick) => sum + pick.priceMinor, 0))}</span></div>}
          <div className="picks">{group.picks.map((pick) => {
            const cl = clashWith(pick.coachId, pick.date, pick.startTime, pick.durationMinutes, held, picks);
            return (
            <div key={pick.coachId + pick.date + pick.startTime} className={`pick${cl ? ' bk-pick--clash' : ''}`}>
              <div className="pick__when"><b>{dayLabel(pick.date)} · {formatTime(pick.startTime)}</b>
                <small>{pick.durationMinutes} min{cl && <> · <Icon name="alert" size={11} />overlaps</>}</small></div>
              <span className="pick__price">{formatMoney(pick.priceMinor)}</span>
              <button type="button" className="iconbtn iconbtn--sm" aria-label={`Remove ${dayLabel(pick.date)} ${formatTime(pick.startTime)}`} onClick={() => onRemove(pick)}><Icon name="x" size={14} /></button>
            </div>
            );
          })}</div>
        </div>
      ))}
      <div className="total">
        <span>{plural(picks.length, 'lesson')} · {duration(mins)}</span>
        {multi ? <span className="bk-total-note">Paid to each coach separately</span> : <span className="total__v">{formatMoney(picks.reduce((sum, pick) => sum + pick.priceMinor, 0))}</span>}
      </div>
      <Button block lg iconRight="arrowR" onClick={onContinue}>Continue</Button>
    </>
  );
}

// ------------------------------------------------------------ 3 · Confirm

function ConfirmDialog({ skater, picks, held, repeat, onRepeat, sending, windowLast, onBack, onBook, shareBox = null, shareReady = true }: {
  skater: Skater; picks: Pick[]; held: Held[]; repeat: Repeat; onRepeat: (updated: Repeat) => void; sending: boolean; windowLast: string; onBack: () => void; onBook: () => void;
  /** The share box, on picks that can be shared (Batch 11); Book stays off until {@code shareReady}. */
  shareBox?: ReactNode; shareReady?: boolean;
}) {
  const titleId = useId();
  const groups = byCoach(picks), multi = groups.length > 1, kf = firstName(skater.name);
  const fullName = (cid: string) => { const coach = skater.coaches.find((link) => link.coachId === cid); return coach ? `${coach.firstName} ${coach.lastName}` : ''; };
  const total = (ps: Pick[]) => formatMoney(ps.reduce((sum, pick) => sum + pick.priceMinor, 0));
  const err = untilError(picks, repeat);
  const occ = err ? [] : occurrences(picks, repeat);
  // Every clashing date, none left out (B7); booking anyway is allowed.
  const clashes = clashList(occ, held);
  const count = plural(occ.length || picks.length, 'lesson');
  const first = picks.map((pick) => pick.date).sort()[0]!;
  const toggleRepeat = () => onRepeat({ ...repeat, on: !repeat.on, until: repeat.until || addDays(first, 91) });
  return (
    <Dialog onClose={onBack} labelledBy={titleId}>
      <div className="dialog__icon"><Icon name="calendar" size={22} /></div>
      <h2 className="h2" id={titleId}>Book for {kf}</h2>
      <p className="fine">{multi ? `With ${plural(groups.length, 'coach', 'coaches')}. Each coach gets their own booking and confirmation email.` : `With Coach ${fullName(groups[0]!.coachId)}.`}</p>
      {groups.map((group) => (
        <div key={group.coachId}>
          {multi && <div className="bk-dlist__h">Coach {fullName(group.coachId)}</div>}
          <div className="bk-dlist">{group.picks.map((pick) => (
            <Row key={pick.date + pick.startTime}
              lead={<span className="dateblock"><b>{Number(pick.date.slice(8))}</b><small>{MONTHS[Number(pick.date.slice(5, 7)) - 1]}</small></span>}
              title={`${DAYS_LONG[dayOfWeek(pick.date)]} · ${formatTime(pick.startTime)}`} sub={`${pick.durationMinutes} minutes`}
              side={<span className="money">{formatMoney(pick.priceMinor)}</span>} />
          ))}</div>
        </div>
      ))}
      <Check label="Repeat these lessons" sub="Every time you picked repeats on the same day of the week." checked={repeat.on} onChange={toggleRepeat} />
      <div className="grid2">
        <div className="field"><label className="label" htmlFor="bk-every">Repeats</label>
          <select id="bk-every" className="ctl" value={repeat.every} disabled={!repeat.on} onChange={(event) => onRepeat({ ...repeat, every: Number(event.target.value) })}>
            {[1, 2, 3, 4].map((weeks) => (
              <option key={weeks} value={weeks}>{weeks === 1 ? 'Every week' : `Every ${weeks} weeks`}</option>
            ))}
          </select></div>
        <div className={`field${err ? ' field--error' : ''}`}><label className="label" htmlFor="bk-until">Until</label>
          <input id="bk-until" className={`ctl${err ? ' is-error' : ''}`} type="date" value={repeat.until} max={maxUntil(picks)} disabled={!repeat.on}
            onChange={(event) => onRepeat({ ...repeat, until: event.target.value })} />
          {err && <div className="hint hint--error"><Icon name="alert" size={14} />{err}</div>}</div>
      </div>
      {repeat.on && !err && repeat.until > windowLast && (
        <Banner tone="warning" title="This goes past the next three months">
          Changes to {multi ? 'your coaches’ schedules' : `Coach ${groups[0]!.coachFirstName}’s schedule`} may affect some or all of these lessons.
        </Banner>
      )}
      {clashes.length > 0 && (
        <div className="bk-clashes">
          <Banner tone="warning" title={`${plural(clashes.length, 'clash', 'clashes')} with ${kf}’s other lessons`}>
            {kf} can’t be in two places at once. You can still book, for example back-to-back lessons at the same rink.
          </Banner>
          <div className="listbox">{clashes.map((clash) => (
            <Row key={clash.date + clash.a.coachFirstName + clash.a.startTime} lead={<span className="roundicon roundicon--warn"><Icon name="alert" size={16} /></span>}
              title={dDow(clash.date)}
              sub={`${formatTime(clash.a.startTime)} with Coach ${clash.a.coachFirstName} overlaps ${clash.b.booked ? 'the lesson' : 'your pick'} at ${formatTime(clash.b.startTime)} with Coach ${clash.b.coachFirstName}`} />
          ))}</div>
        </div>
      )}
      {shareBox}
      <div className="summary">
        <div>
          <div className="kv"><span className="kv__k">Lessons</span><span className="kv__v">{repeat.on && !err ? `${plural(occ.length, 'lesson')} until ${shortDate(repeat.until)}` : plural(occ.length || picks.length, 'lesson')}</span></div>
          {multi
            ? groups.map((group) => { const groupOccurrences = occ.filter((occurrence) => occurrence.coachId === group.coachId); return <div key={group.coachId} className="kv"><span className="kv__k">Coach {group.coachFirstName}</span><span className="kv__v">{plural(groupOccurrences.length, 'lesson')} · <b>{total(groupOccurrences)}</b></span></div>; })
            : <><div className="kv"><span className="kv__k">{repeat.on ? 'First week' : 'Total'}</span><span className="kv__v"><b>{total(picks)}</b></span></div>
                {repeat.on && <div className="kv"><span className="kv__k">All lessons</span><span className="kv__v">{total(occ)}</span></div>}</>}
        </div>
        <div className="summary__note"><Icon name="info" size={14} />{multi ? 'You pay each coach directly' : `You pay ${groups[0]!.coachFirstName} directly`}. BladeBook only sends reminders.</div>
      </div>
      <div className="dialog__actions">
        <Button variant="secondary" onClick={onBack} disabled={sending}>Back</Button>
        <Button onClick={onBook} disabled={sending || !!err || !occ.length || !shareReady}>{sending ? 'Booking…' : clashes.length ? `Book anyway · ${count}` : `Book ${count}`}</Button>
      </div>
    </Dialog>
  );
}

// -------------------------------------------------------------- 4 · Result

/** The series an earlier attempt booked that this booking left out: keep it, or cancel its lessons from tomorrow on. */
function DroppedCard({ dropped: { series, future, today }, api, onSettled, onError }: {
  dropped: Dropped; api: FamilyApi; onSettled: (message: string) => void; onError: (error: unknown) => void;
}) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState('');
  const weekday = `${DAYS_LONG[dayOfWeek(future[0]!.date)]}s at ${formatTime(series.startTime)}`;
  const late = future.filter((lesson) => insideNotice(lesson));
  const one = late.length === 1;
  const cancel = async () => {
    setSending(true);
    setFailed('');
    try {
      const done = await api.changeSeries({ coachId: series.coachId, recurrenceId: series.recurrenceId, change: 'STOP' });
      onSettled(`${plural(done.cancelled, 'lesson')} on ${weekday} cancelled.${done.late ? ` Coach ${done.coachFirstName} has been told, because it’s a late cancellation.` : ''}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onError(error);
      else setFailed(error instanceof Error ? error.message : 'Something went wrong. Try again.');
      setSending(false);
    }
  };
  return (
    <section className="card card--attn"><div className="card__body stack">
      <div className="decide">
        <div><div className="row__title">You also have {weekday} booked</div>
          <div className="row__sub">From your earlier attempt ({plural(future.length, 'lesson')}{today ? ' after today' : ''}). Do you still want them?{today ? ' Today’s lesson stays booked either way.' : ''}</div></div>
        <div className="decide__btns">
          <Button variant="secondary" disabled={sending} onClick={() => void cancel()}>Cancel them</Button>
          <Button disabled={sending} onClick={() => onSettled('Kept. Those lessons stay booked.')}>Keep them</Button>
        </div>
      </div>
      {late.length > 0 && <Banner tone="warning" title={`Inside the ${late[0]!.requiredNoticeHours}-hour notice period`}>{joinNames(late.map((lesson) => `${dDow(lesson.date)} · ${formatTime(lesson.startTime)}`))} {one ? 'is' : 'are'} less than {late[0]!.requiredNoticeHours} hours away. Cancelling {one ? 'it' : 'them'} may incur a late cancellation fee from Coach {series.coachFirstName}.</Banner>}
      {failed && <Banner tone="danger">{failed}</Banner>}
    </div></section>
  );
}

function ResultPage({ result, sending, onRetry, onPickAnother, api, dropped, onSettled, onError }: {
  result: Result; sending: boolean; onRetry: (coachSection: Section) => void;
  api: FamilyApi; dropped: Dropped[]; onSettled: (recurrenceId: string) => void; onError: (error: unknown) => void;
  onPickAnother: (coachId: string, date: string) => void;
}) {
  const [flash, setFlash] = useState('');
  const kf = firstName(result.studentName);
  const items = result.sections.flatMap((coachSection) => (coachSection.result?.picks ?? []).map((pick) => ({ ...pick, coachId: coachSection.coachId, coachFirstName: coachSection.coachFirstName })));
  const booked = items.filter((item) => item.outcome === 'BOOKED');
  const mine = items.filter((item) => item.outcome === 'ALREADY_BOOKED');
  const skipped = items.filter((item) => item.outcome === 'UNAVAILABLE');
  const failed = result.sections.filter((coachSection) => coachSection.error);
  const perCoach = result.sections.length > 1;
  const bookedCount = booked.length;
  const unsure = failed.some((coachSection) => coachSection.unsure);
  const title = failed.length
    ? (bookedCount ? `${plural(bookedCount, 'lesson')} booked for ${kf}, but not ${unsure ? 'confirmed ' : ''}with ${joinNames(failed.map((coachSection) => `Coach ${coachSection.coachFirstName}`), 'or')}` : unsure ? `We couldn’t confirm ${kf}’s booking` : `Nothing was booked for ${kf}`)
    : mine.length ? `${kf}’s lessons, as they stand now` : bookedCount ? `${plural(bookedCount, 'lesson')} booked for ${kf}` : `Nothing new was booked for ${kf}`;
  const sub = failed.length && failed.every((coachSection) => coachSection.paused && !coachSection.unsure)
    ? (bookedCount ? `A confirmation email is on its way for the ${bookedCount === 1 ? 'lesson that was' : 'lessons that were'} booked.` : '')
    : failed.length ? `Each coach’s booking goes through on its own. Try again below for the ${failed.length === 1 ? 'one' : 'ones'} that didn’t.`
    : mine.length ? `Some of these times were already booked for ${kf}, so nothing was booked twice.${bookedCount ? ' A confirmation email is on its way for the new ones.' : ''}`
    : `${bookedCount ? `A confirmation email is on its way${perCoach ? ' from each coach' : ''}. ` : ''}${skipped.length ? `${plural(skipped.length, 'date')} couldn’t be booked${bookedCount ? '. Everything else is confirmed.' : '.'}` : ''}`;
  const ok = (bookedCount > 0 || mine.length > 0) && !failed.length;

  const allSeries = result.sections.flatMap((coachSection) => coachSection.result?.series ?? []);
  /** A repeating pick's card: how many of its dates booked (design: seriesCard). */
  const seriesCards = (ps: typeof items) => {
    const rids = [...new Set(ps.map((pick) => pick.recurrenceId).filter((id): id is string => !!id))];
    return rids.map((rid) => {
      const sr = allSeries.find((entry) => entry.recurrenceId === rid)!, its = ps.filter((pick) => pick.recurrenceId === rid);
      const newlyBooked = its.filter((item) => item.outcome === 'BOOKED').length;
      const mn = its.filter((item) => item.outcome === 'ALREADY_BOOKED').length;
      const sk = its.filter((item) => item.outcome === 'UNAVAILABLE').length;
      const any = its.find((item) => item.durationMinutes != null);
      return (
        <section key={rid} className="card"><div className="card__body"><div className="series">
          <div className="series__title"><Icon name="repeat" size={16} />{DAYS_LONG[dayOfWeek(sr.first)]}s · {formatTime(sr.startTime)}</div>
          <div className="series__sub">{any ? `${any.durationMinutes} min · ${formatMoney(any.priceMinor ?? 0)} · ` : ''}{everyLabel(sr.intervalWeeks)}, {shortDate(sr.first)} – {shortDate(sr.until)}</div>
          <div className="meter meter--ok"><span style={{ width: `${its.length ? Math.round(((newlyBooked + mn) / its.length) * 100) : 0}%` }} /></div>
          <div className="series__foot"><b>{newlyBooked ? `${newlyBooked} booked` : 'None new'}{mn ? ` · ${mn} already yours` : ''}</b>{sk > 0 && <span>{sk} unavailable</span>}</div>
        </div></div></section>
      );
    });
  };
  const pickCards = (all: typeof items) => {
    const ps = all.filter((pick) => !pick.recurrenceId);
    return (
    <div className="grid2 bk-series">{seriesCards(all)}{ps.map((pick) => {
      const done = pick.outcome !== 'UNAVAILABLE';
      return (
        <section key={pick.coachId + pick.date + pick.startTime} className="card">
          <div className="card__body"><div className="series">
          <div className="series__title"><Icon name="calendar" size={16} />{dDow(pick.date)} · {formatTime(pick.startTime)}</div>
          <div className="series__sub">{pick.durationMinutes != null && pick.priceMinor != null ? `${pick.durationMinutes} min · ${formatMoney(pick.priceMinor)}` : 'No longer on the schedule'}</div>
          <div className="meter meter--ok"><span style={{ width: done ? '100%' : '0%' }} /></div>
          <div className="series__foot"><b>{pick.outcome === 'BOOKED' ? '1 booked' : pick.outcome === 'ALREADY_BOOKED' ? 'Already yours' : 'None new'}</b>{!done && <span>1 unavailable</span>}</div>
        </div></div></section>
      );
    })}</div>
    );
  };
  const skippedCard = (ps: typeof items) => ps.length > 0 && (
    <Card flush title={`${plural(ps.length, 'date')} need${ps.length === 1 ? 's' : ''} another time`} sub="Or leave them. The rest of your bookings are confirmed.">
      {ps.map((pick) => (
        <Row key={pick.coachId + pick.date + pick.startTime} lead={<span className="roundicon roundicon--warn"><Icon name="x" size={16} /></span>}
          title={`${dDow(pick.date)} · ${formatTime(pick.startTime)}`} sub={pick.message ?? UNAVAILABLE}
          side={<Button variant="secondary" sm onClick={() => onPickAnother(pick.coachId, pick.date)}>
            Pick another time</Button>} />
      ))}
    </Card>
  );
  const section = (coachSection: Section) => {
    const its = items.filter((item) => item.coachId === coachSection.coachId);
    const nb = its.filter((item) => item.outcome === 'BOOKED').length;
    const sk = its.filter((item) => item.outcome === 'UNAVAILABLE');
    const others = result.sections
      .filter((otherSection) => otherSection.coachId !== coachSection.coachId && !otherSection.error)
      .map((otherSection) => `Coach ${otherSection.coachFirstName}`);
    return (
      <div key={coachSection.coachId} className="stack">
        <div className="bk-rescoach"><Avatar name={coachSection.coachFirstName} size="sm" />
          <div><b>Coach {coachSection.coachFirstName}</b>
            <span>{coachSection.error ? (coachSection.unsure ? 'Some lessons may have been booked' : 'Not booked') : `${nb ? `${plural(nb, 'lesson')} booked · confirmation email sent` : 'Nothing new booked'}${sk.length ? ` · ${plural(sk.length, 'date')} unavailable` : ''}`}</span></div>
          {coachSection.paused && !coachSection.unsure ? <Badge tone="warning" icon="lock">Paused</Badge> : coachSection.error ? <Badge tone="danger" icon="alert">{coachSection.unsure ? 'Not confirmed' : 'Didn’t go through'}</Badge> : (nb || its.some((item) => item.outcome === 'ALREADY_BOOKED')) ? <Badge tone="success" icon="check">Booked</Badge> : null}
        </div>
        {coachSection.paused && !coachSection.unsure
          ? <section className="card card--attn"><div className="card__body"><div className="decide">
              <div><div className="row__title">{coachSection.error}</div></div>
              <div className="decide__btns"><ToPayments /></div>
            </div></div></section>
          : coachSection.error
          ? <section className="card card--attn"><div className="card__body"><div className="decide">
              <div><div className="row__title">{coachSection.unsure ? 'We couldn’t confirm your booking with' : 'Nothing was booked with'} Coach {coachSection.coachFirstName}</div>
                <div className="row__sub">{coachSection.unsure
                  ? `${coachSection.retryable ? '' : `${coachSection.error} `}Some lessons may have been booked. ${others.length ? `Lessons with ${joinNames(others)} are booked and aren’t affected. ` : ''}${coachSection.retryable ? 'Try again to finish; nothing is booked twice.' : 'Check My bookings.'}`
                  : `${coachSection.error}${others.length ? ` Lessons with ${joinNames(others)} are booked and aren’t affected.` : ''}`}</div></div>
              {coachSection.retryable && <div className="decide__btns"><Button icon="refresh" disabled={sending} onClick={() => onRetry(coachSection)}>Try again</Button></div>}
            </div></div></section>
          : <>{pickCards(its)}{skippedCard(sk)}</>}
      </div>
    );
  };

  return (
    <>
      <div className={`hero ${ok ? 'hero--success' : 'bk-hero--warn'}`}>
        <span className="hero__icon"><Icon name={ok ? 'check' : 'alert'} size={26} /></span>
        <div><h1 className="h1">{title}</h1>{sub && <p className="lede">{sub}</p>}</div>
      </div>
      {result.sections.filter((coachSection) => coachSection.result?.shared).map((coachSection) => (
        <ShareResult key={`share-${coachSection.coachId}`} shared={coachSection.result!.shared!} skaterName={result.studentName} coachFirstName={coachSection.coachFirstName} />
      ))}
      {perCoach || failed.length ? result.sections.map(section) : <>{pickCards(items)}{skippedCard(skipped)}</>}
      {mine.length > 0 && (
        <Card flush title={`Already booked for ${kf}`} sub="From an earlier booking. They weren’t booked again.">
          {mine.map((pick) => (
            <Row key={pick.coachId + pick.date + pick.startTime} lead={<span className="roundicon roundicon--ok"><Icon name="check" size={16} /></span>}
              title={`${dDow(pick.date)} · ${formatTime(pick.startTime)}${perCoach ? ` · Coach ${pick.coachFirstName}` : ''}`} sub={`Already booked for ${kf}`}
              side={pick.durationMinutes != null ? <span className="muted">{pick.durationMinutes} min</span> : undefined} />
          ))}
        </Card>
      )}
      {flash && <Banner tone="success">{flash}</Banner>}
      {dropped.map((entry) => (
        <DroppedCard key={entry.series.recurrenceId} dropped={entry} api={api} onError={onError}
          onSettled={(message) => { setFlash(message); onSettled(entry.series.recurrenceId); }} />
      ))}
      <div className="actions">
        <div><a className="btn btn--secondary" href="#/book"><span>Book more</span></a></div>
        <div className="actions__r"><a className="btn btn--primary" href="#/bookings"><span>View my bookings</span></a></div>
      </div>
    </>
  );
}
