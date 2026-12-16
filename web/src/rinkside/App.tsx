/**
 * The rinkside page, online (Batch 7; design: rinkside/app.js and screens-rink.js; ADR-MASTER section 11;
 * FeatureDecriptions/Coach App). The coach's phone at the rink: today's lessons, Present / No-show per skater, the
 * family's contact details on a tap, and cancelling one lesson.
 *
 * Rulings applied: R1 (no Undo here; a recorded lesson is corrected on the website's Lessons page), R6 (the cancel
 * sheet names the skater, date and time). Signed in through the coach website's sign-in (locally the token stub, SC-1).
 *
 * Batch 10, offline (R2–R5; C_Rinkside Offline.md): today's lessons are kept on the phone (names and times, no contact
 * details); with no signal Present / No-show is saved on the phone and sent when signal returns; an entry the server
 * turns down (a wrong clock) goes to Not sent; a lesson the family cancelled meanwhile shows as cancelled. Logging out
 * keeps the queue, which sends after the same coach logs in again (R2). The service worker (public/rinkside/sw.js)
 * keeps the page itself.
 *
 * Batch 23, the Week tab (G-28; WeekTab.tsx): the week's lessons; cancel one lesson, a whole day, or the rest of the week (S8); with
 * no signal only "The week needs a connection" (R5).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../shared/api/client';
import { COACH_HOME } from '../shared/sites';
import { SUPPORT, SupportLink } from '../shared/components/Support';
import { AuthFailure, coachAuth, emailFromToken } from '../shared/auth';
import { CodeInput } from '../shared/components/auth';
import { Avatar, Banner, Button, Icon } from '../shared/components/harbor';
import { plural } from '../shared/logic/booking';
import { DAYS, MONTHS, dayOfWeek, formatTime, shortDate, toMinutes, todayIn } from '../shared/logic/schedule';
import { rinkApi, type CancelResult, type Contact, type RinkApi, type RinkDay, type RinkLesson, type RinkSkater, type RinkWeek } from './api';
import { WeekOffline, WeekTab, weekRange, type WeekSheet } from './WeekTab';
import {
  addUnsent, dequeue, enqueue, goesTomorrow, queue, queuedFor, removeUnsent, saveDay, savedDay, unsent, type Queued, type Unsent,
} from './offline';
import { Loading } from '../shared/components/Loading';
import { dismissFreshCopy, freshCopy, onFreshCopy } from './offlineCopy';

const RINK = 'Pelham Civic Center';
type Tab = 'today' | 'week' | 'account' | 'unsent';
type Sheet =
  | { kind: 'signout' }
  | { kind: 'more'; l: RinkLesson }
  | { kind: 'contact'; l: RinkLesson; s: RinkSkater; contact: Contact | null; error: string }
  | { kind: 'cancel'; l: RinkLesson; hold: boolean; error: string; busy: boolean };

const recorded = (skater: RinkSkater) => skater.status === 'CHECKED_IN' || skater.status === 'NO_SHOW';
const names = (lesson: RinkLesson) =>
  (lesson.skaters.length ? lesson.skaters.map((skater) => skater.shortName).join(' and ') : 'Held');
const tapTime = (iso: string | null, tz: string) => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz }) : '');
const dDow = (date: string) => `${DAYS[dayOfWeek(date)]}, ${shortDate(date)}`;
const nowClockOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const nowClock = () => nowClockOf(new Date().toISOString());
const isNetwork = (failure: unknown) => failure instanceof ApiError && failure.status === 0;
const lessonKey = (date: string, startTime: string) => `${date}#${startTime}`;
const seatKey = (seat: { date: string; startTime: string; studentId: string }) =>
  `${seat.date}#${seat.startTime}#${seat.studentId}`;

/** Signal, as the browser knows it; a request that can't reach BladeBook also counts as none. */
function useOnline(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return [on, setOn];
}

function useHash(): string {
  const [hash, setHash] = useState(() => window.location.hash || '#/today');
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/today');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

const auth = coachAuth();

export function App() {
  // undefined while this tab's sign-in is looked up. Requests get a current token from the sign-in (auth.idToken),
  // refreshed as needed for the page's 4 hours (ADR-023 d6).
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    auth.idToken().then((signedInToken) => { if (live) setToken(signedInToken); }).catch(() => { if (live) setToken(null); });
    return () => { live = false; };
  }, []);
  const api = useMemo(() => (token ? rinkApi(auth.tokens) : null), [token]);
  const signOut = useCallback((message = '') => {
    // The log-in shows once the tab's sign-in is gone (see shared/auth's signOut).
    void auth.signOut().then(() => { setToken(null); setNotice(message); });
  }, []);
  if (token === undefined) return <div className="bb rk-app" aria-busy="true" />;
  return (
    <div className="bb rk-app">
      {!token || !api
        ? <SignIn notice={notice} onSignedIn={async () => { setNotice(''); setToken(await auth.idToken()); }} />
        : <Signed api={api} email={emailFromToken(token)} onSignOut={signOut} />}
    </div>
  );
}

/** Log in: the coach website's sign-in (ADR-023 d2), BladeBook's own form talking to Cognito (d11). */
function SignIn({ notice, onSignedIn }: { notice: string; onSignedIn: () => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pwShown, setPwShown] = useState(false);
  const waiting = queue().length;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Two-step sign-in is on: the app's code after the password (Batch 28a; design: rinkside signin-code). */
  const [codeStep, setCodeStep] = useState(false);
  const [code, setCode] = useState('');
  const submit = async () => {
    if (!email.includes('@') || !pw) { setError('Enter your login email and password.'); return; }
    setBusy(true);
    setError('');
    try {
      const next = await auth.signIn(email, pw);
      if (next === 'confirm-email') setError('Finish signing up on the BladeBook website first: verify your email there.');
      else if (next === 'code') { setCode(''); setCodeStep(true); }
      else await onSignedIn();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'That didn’t work. Try again.');
      setPw('');
    } finally {
      setBusy(false);
    }
  };
  const backToPassword = (why = '') => { setCodeStep(false); setCode(''); setPw(''); setError(why); };
  const submitCode = async () => {
    if (code.length !== 6) { setError('Type the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError('');
    try {
      await auth.confirmSignInCode(code);
      await onSignedIn();
    } catch (failure) {
      if (failure instanceof AuthFailure && failure.code === 'SIGN_IN_EXPIRED') backToPassword(failure.message);
      else { setError(failure instanceof Error ? failure.message : 'That didn’t work. Try again.'); setCode(''); }
    } finally {
      setBusy(false);
    }
  };
  if (codeStep) {
    return (
      <div className="phone">
        <div className="phone__body rk-body">
          <div className="rk-signin">
            <span className="brand__mark rk-mark"><Icon name="logo" size={26} /></span>
            <h1 className="h1">Enter your sign-in code</h1>
            <p className="lede">Open your authenticator app, copy the 6-digit code for <b>BladeBook</b>, then come back here.</p>
            {error && <div className="pbanner pbanner--danger"><Icon name="alert" size={18} /><div><b>{error}</b></div></div>}
            <form onSubmit={(event) => { event.preventDefault(); void submitCode(); }} noValidate>
              <CodeInput value={code} onChange={(entered) => { setCode(entered); setError(''); }} />
              <Button type="submit" block lg disabled={busy}>Log in</Button>
            </form>
            <p className="fine center"><button type="button" className="link" onClick={() => backToPassword()}>Back to log in</button></p>
            <p className="fine">Lost your phone? <a className="link" href={RINK_SUPPORT} target="_blank" rel="noopener">Ask BladeBook Support</a>. Once they’ve checked it’s you, they turn two-step sign-in off so you can log in.</p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="phone">
      <div className="phone__body rk-body">
        <div className="rk-signin">
          <span className="brand__mark rk-mark"><Icon name="logo" size={26} /></span>
          <h1 className="h1">BladeBook at the rink</h1>
          <p className="lede">Log in with the same email and password you use on the website.</p>
          {notice && <Banner tone="warning">{notice}</Banner>}
          {waiting > 0 && <div className="pbanner pbanner--warn"><Icon name="clock" size={18} /><div><b>{plural(waiting, 'check-in')} waiting on this phone</b>
            <span>Saved before you logged out. They send after you log in.</span></div></div>}
          <form onSubmit={(event) => { event.preventDefault(); void submit(); }} noValidate>
            <div className="field"><label className="label" htmlFor="rk-email">Login email</label>
              <input id="rk-email" type="email" className="ctl" value={email} autoComplete="username" onChange={(event) => { setEmail(event.target.value); setError(''); }} /></div>
            <div className="field"><label className="label" htmlFor="rk-pw">Password</label>
              <div className="ctl-reveal">
                <input id="rk-pw" type={pwShown ? 'text' : 'password'} className="ctl" placeholder="••••••••" autoComplete="current-password" value={pw}
                  onChange={(event) => { setPw(event.target.value); setError(''); }} />
                <button type="button" className="ctl-reveal__btn" aria-controls="rk-pw" aria-pressed={pwShown}
                  aria-label={pwShown ? 'Hide password' : 'Show password'} onClick={() => setPwShown((wasShown) => !wasShown)}>{pwShown ? 'Hide' : 'Show'}</button>
              </div>
              {error && <div className="hint hint--error"><Icon name="alert" size={14} />{error}</div>}</div>
            <Button type="submit" block lg disabled={busy}>Log in</Button>
          </form>
          <p className="fine">This app shows today’s lessons, records attendance and cancels lessons. Your schedule, students and payments stay on the website.</p>
          <p className="fine center"><SupportLink href={RINK_SUPPORT} newTab /></p>
        </div>
      </div>
    </div>
  );
}

/** BladeBook Support is the coach website's page (Batch 28b; design: rinkside screens-rink), opened in its own tab. */
const RINK_SUPPORT = `${COACH_HOME}${SUPPORT}`;

function Signed({ api, email, onSignOut }: { api: RinkApi; email: string; onSignOut: (message?: string) => void }) {
  const hash = useHash();
  const tab: Tab = hash === '#/account' ? 'account' : hash === '#/unsent' ? 'unsent' : hash === '#/week' ? 'week' : 'today';
  const [day, setDay] = useState<RinkDay | null>(null);
  const [notLoaded, setNotLoaded] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [online, setOnline] = useOnline();
  const [since, setSince] = useState('');
  const [syncedAt, setSyncedAt] = useState('');
  const [saved, setSaved] = useState<Set<string>>(() => new Set(queuedFor(email).map(seatKey)));
  const [notSent, setNotSent] = useState<Unsent[]>(() => unsent());
  /** Lessons the family cancelled while this phone had no signal: the message to show in their place. */
  const [familyCancelled, setFamilyCancelled] = useState<Record<string, string>>({});
  /** The page's offline copy was saved just now: a first visit, or Safari had cleared it (G-32). */
  const [fresh, setFresh] = useState(freshCopy);
  useEffect(() => onFreshCopy(() => setFresh(freshCopy())), []);

  useEffect(() => { if (!online) setSince((previous) => previous || nowClock()); else setSince(''); }, [online]);

  const fail = useCallback((failure: unknown) => {
    if (failure instanceof ApiError && failure.status === 401) { onSignOut('You’ve been logged in for a while. Please log in again.'); return; }
    setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.');
  }, [onSignOut]);
  /** Without signal: what's on screen stays; otherwise the phone's copy, if it's today's. */
  const fromPhone = useCallback(() => {
    const copy = savedDay(email);
    setDay((current) => current ?? (copy && copy.today === todayIn(copy.coachTimezone) ? copy : null));
    setNotLoaded(!(copy && copy.today === todayIn(copy.coachTimezone)));
  }, [email]);
  // The phone's copy follows every tap, so a reload with no signal shows what was recorded.
  useEffect(() => { if (day) saveDay(email, day); }, [day, email]);
  /** With signal: today from BladeBook, kept on the phone. */
  const load = useCallback(async () => {
    if (!online) { fromPhone(); return; }
    try {
      const loaded = await api.today();
      setDay(loaded); setError(''); setNotLoaded(false); setSyncedAt(nowClock());
    } catch (failure) {
      if (isNetwork(failure)) { setOnline(false); fromPhone(); } else fail(failure);
    }
  }, [api, email, online, fail, setOnline, fromPhone]);
  useEffect(() => { void load(); }, [load]);

  const mark = (lesson: RinkLesson, studentId: string, change: Partial<RinkSkater>) =>
    setDay((current) => current && {
      ...current,
      lessons: current.lessons.map((shown) => (shown.date === lesson.date && shown.startTime === lesson.startTime
        ? { ...shown, skaters: shown.skaters.map((seat) => (seat.studentId === studentId ? { ...seat, ...change } : seat)) }
        : shown)),
    });
  const keep = (entry: Queued) => { enqueue(entry); setSaved(new Set(queuedFor(email).map(seatKey))); };

  /**
   * Sends one check-in and says how it went. 'offline' (no signal) and 'failed' (BladeBook couldn't take it just now,
   * already reported) leave it queued; only 'offline' means there's no signal. A check-in the server turns down (a
   * wrong clock, a lesson it can't find) is 'refused' and goes to Not sent. A lapsed sign-in is thrown.
   */
  const send = useCallback(async (entry: Queued): Promise<RinkSkater | 'cancelled' | 'refused' | 'offline' | 'failed'> => {
    const lesson = { date: entry.date, startTime: entry.startTime } as RinkLesson;
    try {
      return await api.record(lesson, entry.studentId, entry.outcome, entry.outcomeAt);
    } catch (failure) {
      if (isNetwork(failure)) return 'offline';
      if (failure instanceof ApiError && failure.status === 409) {
        // A family's cancellation is its own reason, not a failure: reported, then cleared (R4).
        setFamilyCancelled((previous) => ({ ...previous, [lessonKey(entry.date, entry.startTime)]: failure.message }));
        return 'cancelled';
      }
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500
        && ![401, 408, 429].includes(failure.status)) {
        addUnsent({ ...entry, reason: failure.message, refusedAt: Date.now() });
        return 'refused';
      }
      if (failure instanceof ApiError && failure.status === 401) throw failure;
      fail(failure);
      return 'failed';
    }
  }, [api, fail]);

  /** Signal again: send this coach's queue, then say so. Another coach's entries wait for that coach (R2). */
  const syncing = useRef(false);
  const sync = useCallback(async () => {
    const mine = queuedFor(email);
    if (!mine.length || syncing.current) return;
    syncing.current = true;
    let sent = 0, cancelled = 0;
    for (const entry of mine) {
      const result = await send(entry).catch((failure: unknown) => { fail(failure); return 'stop' as const; });
      if (result === 'offline') { setOnline(false); break; }
      if (result === 'stop') break;
      if (result === 'failed') continue;    // stays queued for the next try; the rest still go
      dequeue(entry);
      if (result === 'cancelled') cancelled++;
      else if (typeof result === 'object') {
        sent++;
        mark({ date: entry.date, startTime: entry.startTime } as RinkLesson, entry.studentId, result);
      }
    }
    syncing.current = false;
    setSaved(new Set(queuedFor(email).map(seatKey)));
    setNotSent(unsent());
    if (queuedFor(email).length === 0) {
      setToast(`Back online. ${sent ? `${plural(sent, 'check-in')} sent.` : 'Everything is up to date.'}${cancelled ? ' A family had cancelled; see Today.' : ''}`);
      setSyncedAt(nowClock());
    }
  }, [email, send, fail, setOnline]);
  useEffect(() => { if (online) void sync(); }, [online, sync]);

  const record = async (lesson: RinkLesson, skater: RinkSkater, outcome: 'CHECKED_IN' | 'NO_SHOW') => {
    setToast('');
    const entry: Queued = { coach: email, date: lesson.date, startTime: lesson.startTime, studentId: skater.studentId, shortName: skater.shortName, outcome,
      outcomeAt: new Date().toISOString() };
    mark(lesson, skater.studentId, { status: outcome, outcomeAt: entry.outcomeAt });
    if (!online) { keep(entry); return; }
    const result = await send(entry).catch((failure: unknown) => { fail(failure); return 'failed' as const; });
    if (result === 'offline') { setOnline(false); keep(entry); return; }
    if (result === 'failed') { keep(entry); return; }
    void sync();    // it went through, so anything a server error left waiting goes too
    if (result === 'refused') { mark(lesson, skater.studentId, { status: skater.status, outcomeAt: skater.outcomeAt }); setNotSent(unsent()); setToast('That couldn’t be recorded. See Not sent.'); }
    if (result === 'cancelled') setToast('The family had cancelled that lesson.');
    if (typeof result === 'object') mark(lesson, skater.studentId, result);
  };
  const openContact = async (lesson: RinkLesson, skater: RinkSkater) => {
    setSheet({ kind: 'contact', l: lesson, s: skater, contact: null, error: '' });
    if (!online) return;
    try {
      const contact = await api.contact(skater.studentId);
      setSheet((current) => (current?.kind === 'contact' && current.s === skater ? { ...current, contact } : current));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) fail(failure);
      else setSheet((current) => (current?.kind === 'contact' && current.s === skater ? { ...current, error: failure instanceof Error ? failure.message : 'Couldn’t load the contact details.' } : current));
    }
  };
  const cancel = async () => {
    if (sheet?.kind !== 'cancel') return;
    const { l, hold } = sheet;
    setSheet({ ...sheet, busy: true, error: '' });
    try {
      await api.cancel(l, hold ? 'HOLD' : 'RELEASE');
      setSheet(null);
      setToast(`${l.skaters.length > 1 ? `The shared ${formatTime(l.startTime)} lesson is cancelled. Both families` : `${names(l)}’s ${formatTime(l.startTime)} lesson cancelled. The family`} will be emailed.${hold ? ' The time stays closed.' : ''}`);
      void load();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) setSheet({ ...sheet, busy: false, error: failure.message });
      else { setSheet(null); fail(failure); }
    }
  };

  /** The Week tab (Batch 23): read with signal each time it opens; never kept on the phone (R5). */
  const [week, setWeek] = useState<RinkWeek | null>(null);
  const [weekSheet, setWeekSheet] = useState<WeekSheet | null>(null);
  const loadWeek = useCallback(async () => {
    try {
      const loadedWeek = await api.week();
      setWeek(loadedWeek); setError('');
    } catch (failure) {
      if (isNetwork(failure)) setOnline(false); else fail(failure);
    }
  }, [api, fail, setOnline]);
  useEffect(() => { if (tab === 'week' && online) void loadWeek(); }, [tab, online, loadWeek]);
  useEffect(() => { if (tab !== 'week') setWeekSheet(null); }, [tab]);

  const left = (result: CancelResult) => (result.skipped ? ` ${plural(result.skipped, 'lesson')} had already started or gone, so ${result.skipped === 1 ? 'it was' : 'they were'} left alone.` : '');
  const cancelled = (result: CancelResult) =>
    `${plural(result.cancelled, 'lesson')} cancelled${result.held ? `, ${result.held} held closed` : ''}.`;
  const emailed = (count: number) => (count ? ` ${plural(count, 'family', 'families')} will be emailed.` : '');
  /** The Week tab's cancels: a refusal (nothing left) stays in the sheet; anything else closes it. */
  const weekCancel = async (send: () => Promise<CancelResult>, said: (result: CancelResult) => string) => {
    if (!weekSheet) return;
    setWeekSheet({ ...weekSheet, busy: true, error: '' });
    setToast('');
    try {
      const result = await send();
      setWeekSheet(null);
      setToast(`${said(result)}${emailed(result.families)}${left(result)}`);
      void loadWeek(); void load();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) { setWeekSheet({ ...weekSheet, busy: false, error: failure.message }); void loadWeek(); return; }
      setWeekSheet(null);
      if (isNetwork(failure)) setOnline(false); else fail(failure);
    }
  };

  const now = day ? toMinutes(day.now) : 0;
  const isStarted = (lesson: RinkLesson) => toMinutes(lesson.startTime) <= now;
  const all = day ? day.lessons.flatMap((lesson) => lesson.skaters) : [];
  const done = all.filter(recorded).length;
  const next = day?.lessons.find((lesson) => lesson.skaters.length && !lesson.skaters.every(recorded) && toMinutes(lesson.startTime) + lesson.durationMinutes > now);
  const sub = day ? `${DAYS[dayOfWeek(day.today)]}, ${MONTHS[Number(day.today.slice(5, 7)) - 1]} ${Number(day.today.slice(8))} · ${RINK}` : RINK;

  return (
    <div className="phone">
      <header className="phone__head">
        <div>
          <a className="rk-home" href={COACH_HOME}><Icon name="arrowL" size={16} /><span>Your dashboard</span></a>
          <div className="phone__title">{tab === 'account' ? 'Account' : tab === 'unsent' ? 'Not sent' : tab === 'week' ? 'This week' : 'Today'}</div>
          <div className="phone__sub">{tab === 'account' ? 'Rinkside page' : tab === 'unsent' ? 'Check-ins the server turned down'
            : tab === 'week' ? (!online ? 'No signal' : week ? weekRange(week) : 'Cancel lessons') : sub}</div>
        </div>
        {!online ? <span className="rk-pill rk-pill--warn"><Icon name="wifiOff" size={13} />{saved.size ? `${saved.size} saved on phone` : 'No signal'}</span>
          : notSent.length ? <span className="rk-pill rk-pill--danger"><Icon name="alert" size={13} />{notSent.length} not sent</span>
            : <span className="rk-pill rk-pill--ok"><Icon name="check" size={13} />All saved</span>}
      </header>
      {tab === 'today' && day && (
        <div className="phone__progress">
          <div className="phone__progress-row"><span>{done} of {all.length} recorded</span><span>{next ? `Next: ${names(next)} ${formatTime(next.startTime)}` : 'All done for today'}</span></div>
          <div className="meter"><span style={{ width: `${all.length ? (done / all.length) * 100 : 0}%` }} /></div>
        </div>
      )}
      <div className="phone__body rk-body">
        {toast && <div className="rk-toast" role="status"><Icon name="check" size={16} /><span>{toast}</span></div>}
        {error && <Banner tone="danger">{error}</Banner>}
        {tab === 'week' ? (
          !online ? <WeekOffline />
            : !week ? <Loading text="Loading this week’s lessons…" />
              : <WeekTab week={week} sheet={weekSheet} onSheet={setWeekSheet}
                  onCancelLesson={(lesson, hold) => void weekCancel(() => api.cancelLesson(lesson, hold), cancelled)}
                  onCancelDay={(ls) => void weekCancel(() => api.cancelDay(ls), cancelled)}
                  onCancelAll={() => void weekCancel(() => api.cancelWeek(week.weekStart), cancelled)} />
        ) : tab === 'account' ? (
          <>
            <section className="rk-card"><div className="rk-who"><Avatar name={day?.coachFirstName ?? email} /><div><b>{day?.coachFirstName ? `Coach ${day.coachFirstName}` : 'Signed in'}</b><span className="muted-sm">{email}</span></div></div>
              <dl className="rk-kv"><div><dt>Rink</dt><dd>{RINK}</dd></div>
                <div><dt>Last synced</dt><dd>{syncedAt ? (online ? syncedAt : `${syncedAt} · no signal now`) : online ? '—' : 'No signal now'}</dd></div>
                <div><dt>Waiting to send</dt><dd>{saved.size ? plural(saved.size, 'check-in') : 'Nothing'}</dd></div></dl></section>
            <section className="rk-card"><b>Everything else is on the website</b><p className="fine">Your schedule, students, approvals, payments and profile are on the website. This page is for today’s lessons, attendance and cancelling.</p></section>
            <Button variant="secondary" block lg icon="arrowL" onClick={() => (queuedFor(email).length ? setSheet({ kind: 'signout' }) : onSignOut())}>Log out</Button>
          </>
        ) : tab === 'unsent' ? (
          <NotSentList list={notSent} onDone={(entry) => { removeUnsent(entry); setNotSent(unsent()); }} />
        ) : notLoaded && !day ? (
          <div className="pempty"><span className="pempty__icon"><Icon name="wifiOff" size={28} /></span><h2 className="h2">Today’s lessons haven’t loaded</h2>
            <p>This phone hasn’t had signal since you opened the app. Open it once with signal before you leave for the rink, and today’s lessons are saved for when there’s none.</p>
            <Button block lg icon="refresh" onClick={() => { const on = navigator.onLine !== false; setOnline(on); if (on) void load(); else setToast('Still no signal. Try again near the entrance.'); }}>Try again</Button></div>
        ) : !day ? <Loading text="Loading today’s lessons…" /> : (
          <>
            {!online && <div className="pbanner pbanner--warn"><Icon name="wifiOff" size={18} /><div><b>No signal since {since}</b>
              <span>{saved.size ? `${plural(saved.size, 'check-in')} saved on this phone. They’ll send when signal comes back.` : 'Keep recording. Check-ins are saved on this phone and send when signal comes back.'}</span></div></div>}
            {fresh && <div className="pbanner pbanner--info rk-fresh"><Icon name="check" size={18} /><div><b>Saved for use without signal</b>
              <span>It’s saved on this phone now, so it works at the rink with no signal. Safari clears it after a week without a visit, which also logs you out, so open it with signal before you leave for the rink.</span>
              <Button variant="secondary" sm onClick={dismissFreshCopy}>Got it</Button></div></div>}
            {notSent.length > 0 && <a className="pbanner pbanner--danger rk-bannerlink" href="#/unsent"><Icon name="alert" size={18} /><div><b>{plural(notSent.length, 'check-in')} couldn’t be sent</b><span>See why <Icon name="arrowR" size={13} /></span></div></a>}
            {!day.lessons.length && <div className="pempty"><span className="pempty__icon"><Icon name="calendar" size={28} /></span><h2 className="h2">No lessons today</h2></div>}
            <div className="rk-cards">
              {day.lessons.map((lesson) => (
                familyCancelled[lessonKey(lesson.date, lesson.startTime)]
                  ? <article key={lesson.startTime} className="rl rl--cancelled"><div className="rl__head"><span className="rl__time num">{formatTime(lesson.startTime)}</span>
                      <span className="rl__name"><s>{names(lesson)}</s></span><span className="badge badge--neutral">Cancelled</span></div>
                      <div className="rl__meta">{familyCancelled[lessonKey(lesson.date, lesson.startTime)]} Nothing more to do.</div></article>
                  : <LessonCard key={lesson.startTime} l={lesson} now={now} tz={day.coachTimezone} saved={saved} onRecord={(skater, outcome) => void record(lesson, skater, outcome)}
                      onName={(skater) => void openContact(lesson, skater)}
                      onMore={() => setSheet({ kind: 'more', l: lesson })} />
              ))}
            </div>
            <p className="phone__hint">{online ? 'Tap a name for the family’s contact details.' : <><Icon name="lock" size={13} /> Contact details and cancelling need a connection.</>}</p>
          </>
        )}
      </div>
      <nav className="tabbar" aria-label="Rinkside">
        <a className={`tabbar__item${tab === 'today' ? ' is-active' : ''}`} href="#/today" aria-current={tab === 'today' ? 'page' : undefined}><span className="rk-tabicon"><Icon name="list" size={20} /></span><span>Today</span></a>
        <a className={`tabbar__item${tab === 'week' ? ' is-active' : ''}`} href="#/week" aria-current={tab === 'week' ? 'page' : undefined}><span className="rk-tabicon"><Icon name="calendar" size={20} /></span><span>Week</span></a>
        <a className={`tabbar__item${tab === 'account' ? ' is-active' : ''}`} href="#/account" aria-current={tab === 'account' ? 'page' : undefined}><span className="rk-tabicon"><Icon name="user" size={20} /></span><span>Account</span></a>
      </nav>
      {sheet && day && (
        <>
          <div className="scrim" onClick={() => setSheet(null)} />
          {sheet.kind === 'signout' && (
            <div className="sheet" role="dialog" aria-modal="true" aria-label="Log out"><span className="sheet__grab" />
              <div className="rk-sheeticon rk-sheeticon--warn"><Icon name="alert" size={24} /></div>
              <h2 className="h2">{plural(queuedFor(email).length, 'check-in')} {queuedFor(email).length === 1 ? 'hasn’t' : 'haven’t'} been sent</h2>
              <p className="fine">They’re saved on this phone. If you log out, they’ll send the next time you log in here. Only your login can send them.</p>
              <Button block lg onClick={() => setSheet(null)}>Stay logged in</Button>
              <Button variant="secondary" block lg onClick={() => onSignOut()}>Log out</Button>
            </div>
          )}
          {sheet.kind === 'more' && (
            <div className="sheet" role="dialog" aria-modal="true" aria-label="More"><span className="sheet__grab" />
              <h2 className="h2">{sheet.l.skaters.length > 1 ? names(sheet.l) : sheet.l.skaters[0]?.fullName} · {formatTime(sheet.l.startTime)}</h2>
              <div className="rk-menu">
                {sheet.l.skaters.map((skater) => (
                  <button key={skater.studentId} type="button" className="rk-menu__item" disabled={!online} onClick={() => void openContact(sheet.l, skater)}>
                    <Icon name="phone" size={18} /><span>{sheet.l.skaters.length > 1 ? `${skater.shortName}’s family` : 'Contact details'}<small>{online ? skater.familyName ?? skater.fullName : 'Needs a connection'}</small></span><Icon name="chevR" size={16} />
                  </button>
                ))}
                <button type="button" className="rk-menu__item rk-menu__item--danger" disabled={!online || isStarted(sheet.l)}
                  onClick={() => setSheet({ kind: 'cancel', l: sheet.l, hold: false, error: '', busy: false })}>
                  <Icon name="calOff" size={18} /><span>Cancel this lesson<small>{!online ? 'Needs a connection' : isStarted(sheet.l) ? 'It has already started' : sheet.l.skaters.length > 1 ? 'Cancels both skaters. You’ll confirm next.' : 'You’ll confirm on the next step'}</small></span><Icon name="chevR" size={16} />
                </button>
              </div>
              <Button variant="secondary" block lg onClick={() => setSheet(null)}>Close</Button>
            </div>
          )}
          {sheet.kind === 'contact' && <ContactSheet sheet={sheet} online={online} onClose={() => setSheet(null)} onCopied={(what) => setToast(`Copied ${what}.`)} />}
          {sheet.kind === 'cancel' && (
            <div className="sheet" role="dialog" aria-modal="true" aria-label="Cancel lesson"><span className="sheet__grab" />
              <h2 className="h2">Cancel {names(sheet.l)} · {sheet.l.date === day.today ? 'Today, ' : ''}{dDow(sheet.l.date)} · {formatTime(sheet.l.startTime)}?</h2>
              <p className="fine">{sheet.l.skaters.length > 1 ? 'It’s a shared lesson, so both skaters are cancelled. ' : ''}{[...new Set(sheet.l.skaters.map((skater) => skater.familyName ?? skater.fullName))].join(' and ')} will be emailed. This can’t be undone.</p>
              <div className="fieldset"><div className="label" id="rk-after">After cancelling</div>
                <div className="seg seg--block" role="group" aria-labelledby="rk-after">
                  {['Release for rebooking', 'Hold it closed'].map((option, index) => (
                    <button key={option} type="button" className={`seg__opt${sheet.hold === (index === 1) ? ' is-on' : ''}`} aria-pressed={sheet.hold === (index === 1)}
                      onClick={() => setSheet({ ...sheet, hold: index === 1 })}>{option}</button>
                  ))}
                </div>
                <div className="hint">{sheet.hold ? 'A held time stays closed for good. Nobody can book it.' : 'Another family can book this time.'}</div></div>
              {sheet.error && <Banner tone="danger">{sheet.error}</Banner>}
              <Button variant="danger" block lg onClick={() => void cancel()} disabled={sheet.busy}>{sheet.busy ? 'Cancelling…' : 'Cancel lesson'}</Button>
              <Button variant="secondary" block lg onClick={() => setSheet(null)}>Keep lesson</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** One lesson (design: lessonCard): held, or each skater with Present / No-show, or what was recorded. */
function LessonCard({ l, now, tz, saved, onRecord, onName, onMore }: {
  l: RinkLesson; now: number; tz: string; saved: Set<string>;
  onRecord: (skater: RinkSkater, outcome: 'CHECKED_IN' | 'NO_SHOW') => void;
  onName: (skater: RinkSkater) => void; onMore: () => void;
}) {
  const time = <span className="rl__time num">{formatTime(l.startTime)}</span>;
  const len = <span className="rl__len">{l.durationMinutes} min</span>;
  if (l.lessonStatus === 'HELD' || !l.skaters.length) {
    return <article className="rl rl--held"><div className="rl__head">{time}<span className="rl__name">Held slot</span>{len}</div>
      <div className="rl__meta"><Icon name="lock" size={13} /> You kept this time closed. Nobody can book it.</div></article>;
  }
  const start = toMinutes(l.startTime);
  const later = start > now + 10;
  const allDone = l.skaters.every(recorded);
  const inProgress = start <= now && now < start + l.durationMinutes && !allDone;
  const shared = l.skaters.length > 1;
  const more = (sm = false) => <button type="button" className={`rbtn rbtn--more${sm ? ' rbtn--sm' : ''}`} aria-label={`More for ${names(l)}`} onClick={onMore}><Icon name="more" size={18} /></button>;
  const laterRow = <div className="rk-later"><Icon name="clock" size={16} />Starts at {formatTime(l.startTime)}</div>;
  const foot = (skater: RinkSkater, withMore: boolean) => {
    if (recorded(skater)) {
      const ok = skater.status === 'CHECKED_IN';
      return <div className={`rl__done ${ok ? 'rl__done--ok' : 'rl__done--no'}`}><Icon name={ok ? 'check' : 'x'} size={16} />{ok ? 'Present' : 'No-show'}{skater.outcomeAt ? ` · ${tapTime(skater.outcomeAt, tz)}` : ''}
        {saved.has(seatKey({ date: l.date, startTime: l.startTime, studentId: skater.studentId })) && <span className="rl__saved"><Icon name="clock" size={13} />Saved on phone</span>}</div>;
    }
    const label = (what: string) => (shared ? `${skater.shortName}: ${what}` : undefined);
    return (
      <div className="rl__btns">
        <button type="button" className="rbtn rbtn--present" aria-label={label('Present')} onClick={() => onRecord(skater, 'CHECKED_IN')}><Icon name="check" size={18} />Present</button>
        <button type="button" className="rbtn rbtn--noshow" aria-label={label('No-show')} onClick={() => onRecord(skater, 'NO_SHOW')}>No-show</button>
        {withMore && more()}
      </div>
    );
  };
  const nameBtn = (skater: RinkSkater) => <button type="button" className="rl__name rk-namebtn" onClick={() => onName(skater)}>{skater.shortName}</button>;
  if (shared) {
    return (
      <article className={`rl rk-shared${inProgress ? ' rl--now' : ''}`}>
        <div className="rl__head">{time}<span className="rk-shared__tag"><Icon name="users" size={14} />Shared · {plural(l.skaters.length, 'skater')}</span>{len}{!allDone && more(true)}</div>
        {l.skaters.map((skater) => (
          <div key={skater.studentId} className="rk-seat">{nameBtn(skater)}{!later && foot(skater, false)}</div>
        ))}
        {later && <div className="rl__btns">{laterRow}</div>}
      </article>
    );
  }
  const soloSkater = l.skaters[0]!;
  return (
    <article className={`rl${inProgress ? ' rl--now' : ''}`}>
      <div className="rl__head">{time}{nameBtn(soloSkater)}{len}</div>
      {recorded(soloSkater) ? foot(soloSkater, false)
        : later ? <div className="rl__btns">{laterRow}{more()}</div> : foot(soloSkater, true)}
    </article>
  );
}

function ContactSheet({ sheet, online, onClose, onCopied }: { sheet: Extract<Sheet, { kind: 'contact' }>; online: boolean; onClose: () => void; onCopied: (what: string) => void }) {
  const contact = sheet.contact;
  if (!online) {
    return (
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Contact details"><span className="sheet__grab" />
        <div className="rk-sheeticon"><Icon name="wifiOff" size={24} /></div>
        <h2 className="h2">Contact details need a connection.</h2>
        <p className="fine">They aren’t stored on this phone. Try again when you have signal.</p>
        <Button variant="secondary" block lg onClick={onClose}>Close</Button>
      </div>
    );
  }
  const copy = (value: string, what: string) => { void navigator.clipboard?.writeText(value).catch(() => undefined); onCopied(what); };
  const line = (icon: string, label: string, value: string, what: string) => (
    <div className="rk-contact__row"><Icon name={icon} size={18} /><div><small>{label}</small><b className="rk-select">{value}</b></div>
      <Button variant="ghost" sm icon="copy" onClick={() => copy(value, what)}>Copy</Button></div>
  );
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="Contact details"><span className="sheet__grab" />
      {sheet.error ? <><h2 className="h2">{sheet.s.fullName}</h2><Banner tone="danger">{sheet.error}</Banner></>
        : !contact ? <Loading /> : (
          <>
            <h2 className="h2">{contact.studentName}</h2>
            <p className="fine">{contact.relationship === 'SELF' ? 'Books for themselves' : `${contact.clientName} · guardian`}{contact.isMinor ? ' · minor' : ''}</p>
            <div className="rk-contact">
              {line('user', contact.relationship === 'SELF' ? 'Name' : 'Guardian', contact.clientName, 'the name')}
              {line('phone', 'Phone', contact.phone, 'the phone number')}
              {line('mail', 'Email', contact.email, 'the email address')}
            </div>
            <p className="fine"><Icon name="lock" size={13} /> Shown for this tap only. Not saved on this phone.</p>
          </>
        )}
      <Button block lg onClick={onClose}>Done</Button>
    </div>
  );
}

/** Not sent (R3; design/harbor/rinkside screens-rink.js "unsent"): what BladeBook turned down, with Record on the website
 * and Done; each leaves the phone after 7 days. */
function NotSentList({ list, onDone }: { list: Unsent[]; onDone: (entry: Unsent) => void }) {
  if (!list.length) {
    return <div className="pempty"><span className="pempty__icon"><Icon name="check" size={28} /></span><h2 className="h2">Everything was sent</h2>
      <p>Check-ins that can’t be sent show up here, with the reason.</p>
      <a className="btn btn--primary btn--block btn--lg" href="#/today"><span>Back to today</span></a></div>;
  }
  return (
    <>
      <div className="pbanner pbanner--danger"><Icon name="alert" size={18} /><div><b>{plural(list.length, 'check-in')} couldn’t be sent</b>
        <span>Record each one on the website, then tap Done. Each is removed from this phone after 7 days.</span></div></div>
      {list.map((entry) => (
        <article key={seatKey(entry)} className="rl rl--issue">
          <div className="rl__head"><span className="rl__name">{entry.shortName}</span><span className="badge badge--warning">Not sent</span></div>
          <div className="rl__meta">{dDow(entry.date)} · {formatTime(entry.startTime)}<br />Recorded <b>{entry.outcome === 'NO_SHOW' ? 'No-show' : 'Present'}</b> at {nowClockOf(entry.outcomeAt)}, by the phone’s clock</div>
          <p className="rk-reason">{entry.reason}</p>
          {goesTomorrow(entry) && <p className="fine">Will be removed tomorrow.</p>}
          <div className="rl__btns">
            <a className="btn btn--secondary btn--sm" href={`${COACH_HOME}#/lessons`} target="_blank" rel="noreferrer"><span>Record on the website</span></a>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => onDone(entry)}><span>Done</span></button>
          </div>
        </article>
      ))}
      <p className="phone__hint"><a className="link" href="#/today"><Icon name="arrowL" size={13} /> Back to today</a></p>
    </>
  );
}
