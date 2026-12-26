/**
 * The coach website. Batch 18: real sign-in, BladeBook's own forms calling Cognito: Log in, Forgot
 * password, sign-up steps 1–2, Profile → Account, signing in again before a schedule save. Batch 1: sign-up step 3 (and step 4 when a different
 * business email waits for its link) → Today and Profile. Batch 2: Schedule (hub and weekly editor) and
 * Calendar (month, week and day). Batch 3: Students and Waiting for approval, with the waiting count on the
 * Students tab and Today's new-families card. Batch 14: Profile → Business email (#/profile/email) and the confirm page
 * the confirmation email's link opens (#/confirm-email/<token>).
 *
 * "First sign-in completes sign-up if the profile is missing" (ADR-MASTER section 4): a 404 on the
 * profile shows step 3.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../shared/api/client';
import { coachAuth, emailFromToken, groupsFromToken, signedInAt } from '../shared/auth';
import { Banner } from '../shared/components/harbor';
import { CHECK_EVERY_MS, minutesLeft, signInStage } from '../shared/logic/signInClock';
import { coachApi, financesApi, lessonsApi, paymentsApi, scheduleApi, studentApi, todayApi, type Profile, type StudentsDto } from './api';
import { SIGNED_OUT_WRONG_PASSWORDS, StaySignedIn, forgetMfa } from './components/PasswordAgain';
import { CoachShell, WizardShell } from './components/Shells';
import { OtherSide } from '../shared/components/OtherSide';
import { Calendar, type CalendarRoute } from './pages/Calendar';
import { CoachSupport, Forgot, Login, LOST_PHONE, SignupAccount, signupEmail, SignupVerify } from './pages/SignIn';
import { LegalPage, legalRoute } from '../shared/legal/Legal';
import { isSupportRoute, SUPPORT_SENT } from '../shared/components/Support';
import { ProfileAccount, ProfileBusinessEmail, ProfileDetails, ProfileEmailsYouGet, ProfilePayments, ProfileVisibility } from './pages/Profile';
import { ConfirmEmail } from './pages/ConfirmEmail';
import { ChooseDates, DeleteDates, ScheduleEditor, ScheduleHub, TimeOffForm, type Saved } from './pages/Schedule';
import { SaveStatus } from './pages/ScheduleReview';
import { Lessons } from './pages/Lessons';
import { Payments } from './pages/Payments';
import { Finances } from './pages/Finances';
import { SignupBusiness } from './pages/SignupBusiness';
import { SignupConfirm } from './pages/SignupConfirm';
import { SignupDone } from './pages/SignupDone';
import { Students } from './pages/Students';
import { Today } from './pages/Today';
import { todayIn, weekStart } from '../shared/logic/schedule';
import { Loading } from '../shared/components/Loading';

type Load =
  | { state: 'loading' }
  | { state: 'no-profile'; loginEmail: string }
  // A family's account, asked whether they're also signing up as a coach (Batch 33); `reason` is the API's 403.
  | { state: 'other-side'; reason: string }
  | { state: 'ready'; profile: Profile }
  | { state: 'error'; message: string };

function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash || '#/today');
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/today');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

/** #/calendar, #/calendar/month/2026-11-01, #/calendar/week/2026-11-08, #/calendar/day/2026-11-10. */
function calendarRoute(route: string, timeZone: string): CalendarRoute | null {
  if (route === '#/calendar') return { view: 'week', date: weekStart(todayIn(timeZone)) };
  const match = /^#\/calendar\/(month|week|day)\/(\d{4}-\d{2}-\d{2})$/.exec(route);
  if (!match) return null;
  const view = match[1] as CalendarRoute['view'];
  return { view, date: view === 'month' ? `${match[2].slice(0, 8)}01` : match[2] };
}

/** The business-email confirm page: #/confirm-email/<token>. The token stays in the hash, so it never reaches a server log. */
const CONFIRM = '#/confirm-email/';

function go(route: string) {
  window.location.hash = route;
}

const auth = coachAuth();

export function App() {
  // The sign-in's current ID token: undefined while this tab's sign-in is looked up, null when signed out. Requests
  // get theirs from the sign-in itself (auth.idToken), refreshed when it expires; this one marks who is signed in.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // Opening the plain address (no page named) always starts at the sign-in page, signed out, so the last coach
    // in this tab isn't resumed. A link to a page inside the site, or a refresh, keeps the sign-in (owner, 2026-11-09).
    const hash = window.location.hash;
    const plain = hash === '' || hash === '#' || hash === '#/';
    let live = true;
    (plain ? auth.signOut().then(() => null) : auth.idToken())
      .then((idToken) => { if (live) setToken(idToken); })
      .catch(() => { if (live) setToken(null); });
    return () => { live = false; };
  }, []);
  const signedIn = useCallback(async () => {
    setNotice('');
    setToken(await auth.idToken());
  }, []);
  const [notice, setNotice] = useState('');
  const [noticeOk, setNoticeOk] = useState(false);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const [note, setNote] = useState(''); // Today: what Resend link did
  // What the last accepted review said, for the save status page that follows it.
  const [saved, setSaved] = useState<Saved | null>(null);
  const afterSave = useCallback((review: Saved) => { setSaved(review); go('#/schedule/status'); window.scrollTo(0, 0); }, []);
  const route = useHashRoute();
  const api = useMemo(() => (token ? coachApi(auth.tokens) : null), [token]);
  const schedules = useMemo(() => (token ? scheduleApi(auth.tokens) : null), [token]);
  const lessons = useMemo(() => (token ? lessonsApi(auth.tokens) : null), [token]);
  const payments = useMemo(() => (token ? paymentsApi(auth.tokens) : null), [token]);
  const finances = useMemo(() => (token ? financesApi(auth.tokens) : null), [token]);
  const todays = useMemo(() => (token ? todayApi(auth.tokens) : null), [token]);
  const studentsApi = useMemo(() => (token ? studentApi(auth.tokens) : null), [token]);
  const [students, setStudents] = useState<StudentsDto | null>(null);
  const [studentsError, setStudentsError] = useState('');
  // A request refused with SIGN_IN_AGAIN while a page was open: Sign in again shows over it (below).
  const [refused, setRefused] = useState(false);
  // A family who said Yes (Batch 33): the business details say the login email is already verified.
  const [addedSide, setAddedSide] = useState(false);
  // Log in shows once the tab's sign-in is gone, so a page opened next can't find it. The last coach's profile and
  // students go with it: the next sign-in (another coach, or a family's account turned away) starts from Loading,
  // never from the page the last coach left.
  const signOut = useCallback(async () => {
    forgetMfa();
    await auth.signOut();
    setToken(null);
    setRefused(false);
    setAddedSide(false);
    setLoad({ state: 'loading' });
    setStudents(null);
    setStudentsError('');
  }, []);
  // A note set as the page changes to Today (sign-up step 3, below) is kept for it.
  const keepNote = useRef(false);
  useEffect(() => { if (route !== '#/schedule') setFlash(''); if (keepNote.current) keepNote.current = false; else setNote(''); }, [route]);

  // The 60-minute sign-in (Batch 20). The clock is read from the token's auth_time
  // every 30 seconds and when the tab comes back into view. In the last 5 minutes *Stay signed in?* asks for the
  // password; past 60, or when a request is refused with SIGN_IN_AGAIN while a page is open, *Sign in again* asks,
  // and the page stays, unsaved edits and all. A box closed with Not now stays closed for that stage of that sign-in.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!token) return;
    const tick = () => setNow(Date.now());
    const onShow = () => { if (document.visibilityState === 'visible') tick(); };
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onShow);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onShow); };
  }, [token]);
  const since = useMemo(() => (token ? signedInAt(token) : null), [token]);
  const [closed, setClosed] = useState('');
  const pageOpen = useRef(false);
  pageOpen.current = !!token && load.state === 'ready';
  const stage = since === null ? 'fine' : signInStage(since, now);
  const boxStage = !pageOpen.current ? null : refused ? 'over'
    : stage !== 'fine' && closed !== `${since}:${stage}` ? stage : null;

  const handleError = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401 && error.code === 'SIGN_IN_AGAIN' && pageOpen.current) {
      setRefused(true);
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      void signOut();
      setNoticeOk(false);
      setNotice(error.code === 'SIGN_IN_AGAIN' ? 'You’ve been signed in for a while. Please sign in again.'
        : error.code === SIGNED_OUT_WRONG_PASSWORDS ? error.message : 'Please sign in.');
      return;
    }
    setLoad({ state: 'error', message: error instanceof Error ? error.message : 'Something went wrong. Try again.' });
  }, [signOut]);

  useEffect(() => {
    if (!api || !token) return;
    let live = true;
    // A fresh token (the sign-in again before a schedule save) mustn't unmount the page and lose its edits.
    setLoad((current) => (current.state === 'ready' ? current : { state: 'loading' }));
    api.profile()
      .then((profile) => live && setLoad({ state: 'ready', profile }))
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.code === 'NO_PROFILE') {
          setLoad({ state: 'no-profile', loginEmail: emailFromToken(token) });
        } else if (error instanceof ApiError && error.status === 403 && groupsFromToken(token).includes('Client')) {
          // A family's account (one user pool): asked whether they're also signing up as a coach
          // (Batch 33). Only here: the rinkside page keeps the refusal below.
          setLoad({ state: 'other-side', reason: error.message });
        } else if (error instanceof ApiError && error.status === 403) {
          // Any other account the API refuses: signed out again, with the API's reason on Log in.
          void signOut().then(() => { setNotice(error.message); setNoticeOk(false); });
        } else handleError(error);
      });
    return () => { live = false; };
  }, [api, token, handleError, signOut]);

  // The waiting count on the Students tab and Today's sign-ups card; reloaded on each page change.
  const ready = load.state === 'ready';
  useEffect(() => {
    if (!studentsApi || !ready) return;
    let live = true;
    // A count that fails to load mustn't take over Today; only the Students page says so.
    studentsApi.list()
      .then((list) => { if (live) { setStudents(list); setStudentsError(''); } })
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.status === 401) handleError(error);
        else setStudentsError(error instanceof Error ? error.message : 'Something went wrong. Try again.');
      });
    return () => { live = false; };
  }, [studentsApi, ready, route, handleError]);

  const setProfile = (profile: Profile) => setLoad({ state: 'ready', profile });

  const legal = legalRoute(route, 'coach');
  let page;
  if (legal) {
    // The Terms and Privacy pages: open to anyone, whoever is signed in.
    page = <WizardShell ctx="For coaches"><LegalPage side="coach" {...legal} /></WizardShell>;
  } else if (token === undefined) {
    page = <div className="app"><main className="main"><Loading page /></main></div>;
  } else if (isSupportRoute(route)) {
    // BladeBook Support (Batch 28b): signed out, since the person asking can't log in; the same pages if they can.
    page = <CoachSupport route={route} onSent={() => go(SUPPORT_SENT)} />;
  } else if (!token || !api || !schedules || !studentsApi || !lessons || !payments || !finances || !todays) {
    // Signed out: BladeBook's own forms, talking to Cognito. A business-email link opened while signed
    // out comes back to its confirm page after sign-in (2026-11-12).
    const inside = () => { if (!route.startsWith(CONFIRM)) go('#/today'); };
    const toLogin = (message: string) => { setNotice(message); setNoticeOk(true); go('#/login'); };
    if (route === '#/signup') {
      page = <SignupAccount onCreated={() => go('#/signup/verify')} />;
    } else if (route === '#/signup/verify' && signupEmail()) {
      page = <SignupVerify email={signupEmail()} onVerified={() => { void signedIn(); go('#/today'); }} onLogIn={toLogin} />;
    } else if (route === '#/forgot') {
      page = <Forgot onDone={toLogin} />;
    } else {
      page = <Login notice={notice} noticeTone={noticeOk ? 'success' : 'info'} onSignedIn={() => { void signedIn().then(inside); }} onVerify={() => go('#/signup/verify')} />;
    }
  } else if (load.state === 'loading') {
    page = <div className="app"><main className="main"><Loading page /></main></div>;
  } else if (load.state === 'error') {
    page = <div className="app"><main className="main"><Banner tone="danger" title="Couldn’t load your account">{load.message}</Banner></main></div>;
  } else if (load.state === 'other-side') {
    const reason = load.reason;
    page = (
      <OtherSide site="coach" email={emailFromToken(token)} auth={auth} Shell={WizardShell} codeHelp={LOST_PHONE}
        onNo={() => { void signOut().then(() => { setNotice(reason); setNoticeOk(false); }); }}
        onAdded={() => {
          // The trigger added Coach; a fresh token carries it, and the API then answers NO_PROFILE: step 3.
          setAddedSide(true);
          setLoad({ state: 'loading' });
          void auth.refresh().then((fresh) => setToken(fresh));
        }} />
    );
  } else if (load.state === 'no-profile') {
    page = (
      <SignupBusiness api={api} loginEmail={load.loginEmail} addedSide={addedSide} onDone={(newProfile, emailNote) => {
        setProfile(newProfile);
        if (!emailNote) { go(newProfile.codeWorks ? '#/signup/done' : '#/signup/confirm'); return; }
        // Saved, but its email wasn't sent: Today says so and offers Resend.
        setNote(emailNote);
        keepNote.current = route !== '#/today';
        go('#/today');
      }} />
    );
  } else {
    const profile = load.profile;
    const useLogin = async () => {
      setBusy(true);
      try {
        setProfile(await api.useLoginEmail());
      } catch (error) {
        handleError(error);
      } finally {
        setBusy(false);
      }
    };
    const resend = async () => {
      setBusy(true);
      try {
        setProfile(await api.resendLink(profile.pendingBusinessEmail ?? ''));
        setNote(`Sent a new link to ${profile.pendingBusinessEmail}. The one sent before no longer works.`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) setNote(error.message);
        else handleError(error);
      } finally {
        setBusy(false);
      }
    };
    if (route.startsWith(CONFIRM)) {
      const linkToken = route.slice(CONFIRM.length);
      page = (
        <CoachShell profile={profile} waiting={students?.pending.length} section="Profile">
          <ConfirmEmail key={linkToken} api={api} token={linkToken} profile={profile} onChange={setProfile} onError={handleError} />
        </CoachShell>
      );
    } else if (route === '#/signup/confirm' && !profile.codeWorks) {
      page = <SignupConfirm api={api} profile={profile} onChange={(updated) => { setProfile(updated); if (updated.codeWorks) go('#/signup/done'); }} onFinish={() => go('#/today')} />;
    } else if (route === '#/signup/done' || route === '#/signup/confirm') {
      page = <SignupDone profile={profile} />;
    } else if (route === '#/schedule') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Schedule" wide><ScheduleHub api={schedules} profile={profile} flash={flash} onError={handleError} /></CoachShell>;
    } else if (route === '#/schedule/weekly' || route.startsWith('#/schedule/special/')) {
      const id = route.startsWith('#/schedule/special/') ? route.slice('#/schedule/special/'.length) : undefined;
      page = (
        <CoachShell profile={profile} waiting={students?.pending.length} section="Schedule" full>
          <ScheduleEditor key={route} api={schedules} profile={profile} special={id === undefined ? undefined : id === 'new' ? null : id}
            onError={handleError} onToken={setToken} onSaved={afterSave} />
        </CoachShell>
      );
    } else if (route.startsWith('#/schedule/delete/')) {
      page = (
        <CoachShell profile={profile} waiting={students?.pending.length} section="Schedule">
          <DeleteDates key={route} api={schedules} profile={profile} tempId={route.slice('#/schedule/delete/'.length)}
            onError={handleError} onToken={setToken} onSaved={afterSave} />
        </CoachShell>
      );
    } else if (route === '#/schedule/dates') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Schedule"><ChooseDates /></CoachShell>;
    } else if (route === '#/schedule/time-off' || route.startsWith('#/schedule/time-off/')) {
      const id = route.startsWith('#/schedule/time-off/') ? route.slice('#/schedule/time-off/'.length) : undefined;
      page = (
        <CoachShell profile={profile} waiting={students?.pending.length} section="Schedule">
          <TimeOffForm key={route} api={schedules} profile={profile} tempId={id} onError={handleError} onToken={setToken} onSaved={afterSave} />
        </CoachShell>
      );
    } else if (route === '#/schedule/status') {
      page = (
        <CoachShell profile={profile} waiting={students?.pending.length} section="Schedule">
          <SaveStatus api={schedules} lessons={saved?.lessons ?? 0} families={saved?.families ?? 0} since={saved?.since ?? 0} onError={handleError} />
        </CoachShell>
      );
    } else if (calendarRoute(route, profile.coachTimezone)) {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Calendar" wide><Calendar api={schedules} route={calendarRoute(route, profile.coachTimezone)!} onError={handleError} /></CoachShell>;
    } else if (route === '#/students' || route === '#/students/pending') {
      page = (
        <CoachShell profile={profile} section="Students" wide waiting={students?.pending.length}>
          {students
            ? <Students api={studentsApi} profile={profile} data={students} tab={route === '#/students' ? 'students' : 'pending'} onChange={setStudents} onError={handleError} />
            : studentsError ? <Banner tone="danger" title="Couldn’t load your students">{studentsError}</Banner>
              : <Loading />}
        </CoachShell>
      );
    } else if (route === '#/payments') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Payments" wide><Payments api={payments} today={todayIn(profile.coachTimezone)} feeDays={profile.latePayments.feeDays} onError={handleError} /></CoachShell>;
    } else if (route === '#/finances') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Payments" wide><Finances api={finances} year={Number(todayIn(profile.coachTimezone).slice(0, 4))} onError={handleError} /></CoachShell>;
    } else if (route === '#/lessons') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Lessons" wide><Lessons api={lessons} today={todayIn(profile.coachTimezone)} onError={handleError} /></CoachShell>;
    } else if (route === '#/profile') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Profile"><ProfileDetails key={profile.coachCode} api={api} profile={profile} onChange={setProfile} onLogOut={() => { void signOut().then(() => go('#/login')); }} /></CoachShell>;
    } else if (route === '#/profile/email') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Profile"><ProfileBusinessEmail api={api} profile={profile} onChange={setProfile} onLogOut={() => { void signOut().then(() => go('#/login')); }} /></CoachShell>;
    } else if (route === '#/profile/emails-you-get') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Profile"><ProfileEmailsYouGet api={api} profile={profile} onChange={setProfile} onLogOut={() => { void signOut().then(() => go('#/login')); }} /></CoachShell>;
    } else if (route === '#/profile/visibility') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Profile"><ProfileVisibility api={api} profile={profile} onChange={setProfile} onLogOut={() => { void signOut().then(() => go('#/login')); }} /></CoachShell>;
    } else if (route === '#/profile/account') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Profile"><ProfileAccount profile={profile} onError={handleError} onLogOut={() => { void signOut().then(() => go('#/login')); }} /></CoachShell>;
    } else if (route === '#/profile/payments') {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Profile"><ProfilePayments api={api} profile={profile} onChange={setProfile} onLogOut={() => { void signOut().then(() => go('#/login')); }} /></CoachShell>;
    } else {
      page = <CoachShell profile={profile} waiting={students?.pending.length} section="Today" wide><Today profile={profile} api={todays} onUseLogin={useLogin} onResend={resend} onError={handleError} note={note} busy={busy} pending={students?.pending} /></CoachShell>;
    }
  }

  const stay = boxStage && load.state === 'ready' && since !== null && (
    <StaySignedIn key={`${since}:${boxStage}`} email={load.profile.loginEmail} stage={boxStage} minutes={minutesLeft(since, now)}
      onSignedIn={() => { setRefused(false); setNow(Date.now()); void auth.idToken().then(setToken); }}
      onClose={() => { setRefused(false); setClosed(`${since}:${boxStage}`); }}
      onLogOut={() => { void signOut().then(() => go('#/login')); }}
      onSignedOut={handleError} />
  );

  return (
    <div className="bb" data-layout="top">
      {page}
      {stay}
    </div>
  );
}
