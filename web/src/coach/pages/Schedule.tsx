/**
 * The schedule section, Batch 2 (design: coach/schedule.html → schedule-hub, schedule-weekly,
 * schedule-weekly-clash, schedule-weekly-no-ice, schedule-review).
 *
 * Rulings applied (implementation plan §4): S2 a block's number is its stored seq; S3 times run 12:00 AM
 * to 11:45 PM in 15-minute steps; S4 (amended 2026-11-09) a new block starts 5:00 AM to 7:00 PM with length
 * and days cleared, and the time lists have no blank choice; S5 the Name field always shows; S6 clicking a slot with no length sets
 * 30, no slot runs past the end; S1 the price is in the coach's currency, with the odd-cents warning.
 *
 * Not yet: time off and special schedules (Batch 6) and the save's impact preview (Batch 6; with no
 * bookings yet, Review shows the week and saves).
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../../shared/api/client';
import { coachAuth } from '../../shared/auth';
import { CodeField, WRONG_PASSWORDS_WARNING, passwordAgain, useMfaOn } from '../components/PasswordAgain';
import { Badge, Banner, Button, Card, Dialog, Field, Icon } from '../../shared/components/harbor';
import {
  DAYS, LESSON_LENGTHS, MAX_NAME, MAX_SKATERS, MAX_SPECIAL_DAYS, QUARTER_HOURS, addDays, dateRange, datesBetween, dayOfWeek, forDate,
  formatMoney, formatTime, isOff, label, lessonsOn, longDate, nextSeq, oddCentsWarning, onlyIn, parseMoney, problems, runsText,
  shortDate, slots, specialProblems, tempProblems, timeOffStarted, todayIn, toMinutes, type Template, type TempSummary,
} from '../../shared/logic/schedule';
import { scheduleApi, type PreviewDto, type Profile, type ScheduleApi, type ScheduleDto, type TempDto, type TemplateDto } from '../api';
import { ChangeReview } from './ScheduleReview';
import { Loading } from '../../shared/components/Loading';

/** "11:30 AM" kept on one line, for the narrow break note in the week view. */
const unbroken = (time: string) => formatTime(time).replace(' ', '\u00a0');

/** Pelham Civic Center's ice types (ADR-MASTER section 6). Families never see them. */
const ICE_TYPES = [
  { id: 'BFSC_FREESTYLE', name: 'Birmingham Figure Skating Club (BFSC) freestyle ice', short: 'BFSC freestyle' },
  { id: 'STICK_AND_PUCK', name: 'Stick and Puck (S&P) ice', short: 'S&P ice' },
  { id: 'PUBLIC', name: 'Public ice', short: 'Public ice' },
] as const;
const RINK = 'Pelham Civic Center (PCC)';

const iceShort = (id: string | null) => ICE_TYPES.find((ice) => ice.id === id)?.short;
const skatersText = (count: number | null) => (count && count > 1 ? `up to ${count} skaters` : '1 skater');
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const dayList = (template: { days: number[] }) => [...template.days].sort().map((day) => DAYS[day]).join(' · ');

/** A special schedule's dates and name, as typed. */
interface Dates { sd: string; ed: string; name: string }
export const summary = (temp: TempDto): TempSummary => ({
  tempId: temp.tempId!, kind: temp.kind, displayName: temp.displayName ?? temp.name, startDate: temp.startDate, endDate: temp.endDate,
});

/** The editor's copy of a template: the price is kept as typed. */
interface Draft extends Omit<Template, 'priceMinor'> {
  priceText: string;
}

/** The times a new block starts with; whatever the lists show is what gets saved. */
const DEFAULT_START = '05:00';
const DEFAULT_END = '19:00';

const toDraft = (template: TemplateDto): Draft => ({
  ...template, startTime: template.startTime ?? DEFAULT_START, endTime: template.endTime ?? DEFAULT_END,
  priceText: template.priceMinor == null ? '' : formatMoney(template.priceMinor).slice(1).replace(/,/g, ''),
});
const toTemplate = (draft: Draft): Template => {
  const price = parseMoney(draft.priceText);
  const { priceText: _, ...rest } = draft;
  return { ...rest, priceMinor: price === undefined ? null : price };
};
/** S4 as amended by the owner (2026-11-09): a new block starts 5:00 AM to 7:00 PM, with length and days cleared. */
const blankDraft = (seq: number): Draft => ({
  seq, name: '', startTime: DEFAULT_START, endTime: DEFAULT_END, lessonMinutes: null, priceText: '', maxSkaters: 1, iceType: null, days: [], off: {},
});

const weekLessons = (ts: Template[]) =>
  ts.reduce((total, template) => total + [0, 1, 2, 3, 4, 5, 6].reduce((sum, day) => sum + lessonsOn(template, day), 0), 0);

function useSchedule(api: ScheduleApi, onError: (error: unknown) => void) {
  const [data, setData] = useState<ScheduleDto | null>(null);
  useEffect(() => {
    let live = true;
    api.schedule().then((schedule) => live && setData(schedule)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, onError]);
  return data;
}

// ------------------------------------------------------------------ hub

export function ScheduleHub({ api, profile, flash, onError }: {
  api: ScheduleApi; profile: Profile; flash: string; onError: (error: unknown) => void;
}) {
  const data = useSchedule(api, onError);
  const [temps, setTemps] = useState<TempDto[] | null>(null);
  useEffect(() => {
    let live = true;
    api.temps().then((list) => live && setTemps(list)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, onError]);
  const templates = data?.templates ?? [];
  const asTemplates = templates.map((template) => template as Template);
  const days = [...new Set(templates.flatMap((template) => template.days))].sort().map((day) => DAYS[day]).join(' · ');
  return (
    <>
      {flash && <Banner tone="success" title={flash} />}
      <div className="phead"><div className="phead__text"><h1 className="h1">Your schedule</h1>
        <p className="lede">{longDate(todayIn(profile.coachTimezone))}</p></div></div>
      {!data ? <Loading /> : (
        <div className="grid2">
          <a className="action-card action-card--primary" href="#/schedule/weekly">
            <span className="action-card__icon"><Icon name="repeat" size={22} /></span>
            <span className="action-card__title">{data.exists ? 'Edit weekly schedule' : 'Build your repeating weekly schedule'}</span>
            <span className="action-card__sub">Your normal week. It repeats until you change it.</span>
            <span className="action-card__meta">
              {data.exists ? `${days} · ${plural(templates.length, 'block')} · ${weekLessons(asTemplates)} lessons` : 'Start here'} <Icon name="arrowR" />
            </span>
          </a>
          <a className="action-card" href="#/schedule/dates">
            <span className="action-card__icon"><Icon name="calOff" size={22} /></span>
            <span className="action-card__title">Add time off or a special schedule</span>
            <span className="action-card__sub">Vacation, a tournament, a camp or holiday hours — for a set range of dates.</span>
            <span className="action-card__meta">Add dates <Icon name="arrowR" /></span>
          </a>
        </div>
      )}
      {temps && temps.length > 0 && (
        <Card title="Time off and special schedules" flush>
          {temps.map((temp) => (
            <div key={temp.tempId} className="row">
              <div className="row__main">
                <span className={`roundicon${temp.kind === 'SPECIAL' ? ' roundicon--alt' : ''}`}><Icon name={temp.kind === 'SPECIAL' ? 'spark' : 'calOff'} size={16} /></span>
                <div><div className="row__title">{temp.displayName ?? temp.name}</div><div className="row__sub">{temp.kind === 'SPECIAL' ? 'Special schedule' : 'No lessons'}</div></div>
              </div>
              <div className="row__side"><span className="muted num">{dateRange(temp.startDate, temp.endDate)}</span>
                <a className="btn btn--ghost btn--sm" href={`#/schedule/${temp.kind === 'SPECIAL' ? 'special' : 'time-off'}/${temp.tempId}`}><span>Edit</span></a>
                <a className="btn btn--ghost btn--sm" href={`#/schedule/delete/${temp.tempId}`} aria-label={`Delete ${temp.displayName ?? temp.name}`}><Icon name="trash" size={14} /><span>Delete</span></a></div>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

/**
 * Deleting time off or a special schedule (owner, 2026-11-12; not in the design; C_Coach Schedule Hub.md). Its dates go
 * back to the weekly schedule, which can cancel or re-price booked lessons, so it goes through the same review as any
 * schedule change, then the save status.
 */
export function DeleteDates({ api, profile, tempId, onSaved, onToken, onError }: {
  api: ScheduleApi; profile: Profile; tempId: string; onSaved: (saved: Saved) => void; onToken: (token: string) => void;
  onError: (error: unknown) => void;
}) {
  const [temp, setTemp] = useState<TempDto | null>(null);
  const [preview, setPreview] = useState<PreviewDto | null>(null);
  const save = useGuardedSave(profile, onToken, onError);
  useEffect(() => {
    let live = true;
    Promise.all([api.temp(tempId), api.previewDelete(tempId)])
      .then(([found, deletePreview]) => { if (live) { setTemp(found); setPreview(deletePreview); } })
      .catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, tempId, onError]);
  if (!temp) return <Loading />;
  const name = temp.displayName ?? temp.name;
  const what = temp.kind === 'TIME_OFF'
    ? `Delete ${name} · ${dateRange(temp.startDate, temp.endDate)} · families can book these dates again`
    : `Delete ${name} · ${dateRange(temp.startDate, temp.endDate)} · your weekly schedule applies to these dates again`;
  return (
    <>
      <ChangeReview what={what} preview={preview} noticeHours={profile.requiredNoticeHours} errors={save.errors} busy={save.busy}
        onBack={() => { window.location.hash = '#/schedule'; }}
        onAccept={() => {
          const since = Date.now();
          void save.run(api, async (client) => {
            await client.deleteTemp(tempId);
            onSaved({ lessons: preview ? touched(preview) : 0, families: preview?.families ?? 0, since });
          });
        }} />
      {save.dialog}
    </>
  );
}

/** "What's different about these dates?" (design: chooseAway()). */
export function ChooseDates() {
  return (
    <>
      <div className="phead"><div className="phead__text">
        <div className="crumb"><a className="link crumbbtn" href="#/schedule"><Icon name="arrowL" size={14} /> Your schedule</a></div>
        <h1 className="h1">Add dates</h1><p className="lede">What’s different about these dates?</p>
      </div></div>
      <div className="grid2">
        <a className="choice" href="#/schedule/time-off"><span className="choice__icon"><Icon name="calOff" size={24} /></span><span className="choice__title">No lessons</span>
          <span className="choice__sub">Vacation, a tournament, an absence you know about in advance. Just a name and dates.</span><span className="choice__go"><Icon name="arrowR" size={18} /></span></a>
        <a className="choice" href="#/schedule/special/new"><span className="choice__icon"><Icon name="spark" size={24} /></span><span className="choice__title">Special schedule</span>
          <span className="choice__sub">A camp or holiday hours — different times, lengths or prices for a set of dates.</span><span className="choice__go"><Icon name="arrowR" size={18} /></span></a>
      </div>
      <Banner tone="info" title="Sick today?">Use <b>Cancel this day</b> on your week view instead. It cancels lessons without changing your schedule, and you choose whether the slots can be rebooked.</Banner>
    </>
  );
}

/**
 * Time off (design: timeOff(); C_Coach Time Off.md): a name and dates, then the review, then the save status. With a
 * `tempId` it edits saved time off (G-30, Batch 21): the form opens with its saved name and dates, review stays off until
 * something changes, a first day that has passed stays, and only the dates added or given back change anything.
 */
export function TimeOffForm({ api, profile, tempId, onSaved, onToken, onError }: {
  api: ScheduleApi; profile: Profile; tempId?: string; onSaved: (saved: Saved) => void; onToken: (token: string) => void;
  onError: (error: unknown) => void;
}) {
  const today = todayIn(profile.coachTimezone);
  const [temps, setTemps] = useState<TempDto[] | null>(null);
  const [orig, setOrig] = useState<TempDto | null>(null);
  const [form, setForm] = useState({ name: '', sd: addDays(today, 1), ed: addDays(today, 2) });
  const [count, setCount] = useState<number | null>(null);
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [preview, setPreview] = useState<PreviewDto | null>(null);
  const save = useGuardedSave(profile, onToken, onError);
  useEffect(() => {
    let live = true;
    Promise.all([api.temps(), tempId ? api.temp(tempId) : Promise.resolve(null)])
      .then(([list, one]) => {
        if (!live) return;
        setTemps(list);
        if (one) { setOrig(one); setForm({ name: one.name, sd: one.startDate, ed: one.endDate }); }
      })
      .catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, tempId, onError]);
  const editing = tempId != null;
  const loaded = temps != null && (!editing || orig != null);
  const errs = loaded ? tempProblems('TIME_OFF', form.name, form.sd, form.ed, temps.map(summary), today, tempId ?? null, orig?.startDate ?? null) : [];
  const same = orig != null && form.sd === orig.startDate && form.ed === orig.endDate && form.name === orig.name;
  const body: TempDto = { tempId: tempId ?? null, kind: 'TIME_OFF', name: form.name, startDate: form.sd, endDate: form.ed, templates: [] };
  const valid = loaded && errs.length === 0;
  const was = orig && { sd: orig.startDate, ed: orig.endDate };
  const added = was && valid ? onlyIn({ sd: form.sd, ed: form.ed }, was, today) : [];
  const freed = was && valid ? onlyIn(was, { sd: form.sd, ed: form.ed }, today) : [];
  // How many booked lessons it cancels, before review (C_Coach Time Off.md). An edit's preview counts only the added dates.
  useEffect(() => {
    if (!valid || same) return;
    let live = true;
    setCount(null);
    const timer = window.setTimeout(() => {
      api.previewTemp({ tempId: tempId ?? null, kind: 'TIME_OFF', name: form.name, startDate: form.sd, endDate: form.ed, templates: [] })
        .then((counted) => live && setCount(counted.cancel.length)).catch(() => live && setCount(null));
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [api, valid, same, tempId, form.name, form.sd, form.ed]);

  if (!loaded) return <Loading />;
  const shownName = orig ? orig.displayName ?? orig.name : '';
  if (step === 'review') {
    return (
      <>
        <ChangeReview what={`${form.name.trim() || 'Time off'} · no lessons ${dateRange(form.sd, form.ed)}${orig ? ` · was ${dateRange(orig.startDate, orig.endDate)}` : ''}`}
          preview={preview} timeOff givenBack={freed}
          noticeHours={profile.requiredNoticeHours} errors={save.errors} busy={save.busy}
          onBack={() => { save.setErrors([]); setStep('edit'); }}
          onAccept={() => {
            const since = Date.now();
            void save.run(api, async (client) => {
              await client.saveTemp(body);
              onSaved({ lessons: preview?.cancel.length ?? 0, families: preview?.families ?? 0, since });
            });
          }} />
        {save.dialog}
      </>
    );
  }
  const review = () => {
    setStep('review');
    setPreview(null);
    window.scrollTo(0, 0);
    api.previewTemp(body).then(setPreview)
      .catch((error: unknown) => (error instanceof ApiError && error.status === 400
        ? save.setErrors(error.message.split('\n')) : onError(error)));
  };
  const backTo = editing ? '#/schedule' : '#/schedule/dates';
  const started = editing && timeOffStarted(orig?.startDate ?? null, today);
  const onAdded = added.length ? `On the dates you’ve added (${runsText(added)}). ` : '';
  return (
    <>
      <div className="phead"><div className="phead__text">
        <div className="crumb"><a className="link crumbbtn" href={backTo}><Icon name="arrowL" size={14} /> {editing ? 'Your schedule' : 'Add dates'}</a></div>
        <h1 className="h1">{editing ? `Edit ${shownName}` : 'Time off'}</h1>
        <p className="lede">{editing ? 'Change the name or the dates. Only dates you add or take away change anything for families.'
          : 'Every date in this range becomes a day with no lessons. Families can’t book them.'}</p>
      </div>
      {orig && <div className="phead__actions"><Badge tone="neutral" icon="calOff">Now {dateRange(orig.startDate, orig.endDate)}</Badge></div>}
      </div>
      <Card>
        <div className="field"><label className="label" htmlFor="away-name">Name <span className="label__opt">Optional</span></label>
          <input id="away-name" className="ctl" maxLength={MAX_NAME} value={form.name} placeholder="e.g. Fall break" onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
        <div className="grid2">
          {started ? (
            <div className="field"><label className="label" htmlFor="away-sd">First day off</label>
              <input id="away-sd" type="date" className="ctl ctl--locked" value={form.sd} readOnly aria-describedby="away-sd-hint" />
              <div className="hint" id="away-sd-hint"><Icon name="lock" size={12} />Already started, so the first day stays.</div></div>
          ) : (
            <div className="field"><label className="label" htmlFor="away-sd">First day off</label>
              <input id="away-sd" type="date" className={`ctl${errs.length ? ' is-error' : ''}`} value={form.sd} onChange={(event) => setForm({ ...form, sd: event.target.value })} /></div>
          )}
          <div className="field"><label className="label" htmlFor="away-ed">Last day off</label>
            <input id="away-ed" type="date" className={`ctl${errs.length ? ' is-error' : ''}`} value={form.ed} onChange={(event) => setForm({ ...form, ed: event.target.value })} /></div>
        </div>
        {errs.length ? <Banner tone="danger" title="These dates can’t be used">
          {errs.map((message) => <div key={message}>{message}</div>)}</Banner>
          : same ? <Banner tone="info" title="Nothing has changed yet">Change the name or a date to review it.</Banner>
            : count == null ? <p className="muted" aria-busy="true">Checking your booked lessons…</p>
              : count ? <Banner tone="warning" title={`${plural(count, 'booked lesson')} will be cancelled`}>{onAdded}You’ll see exactly which on the next step. Nothing changes until you accept.</Banner>
                : <Banner tone="success" title={added.length ? `No booked lessons on the dates you’ve added (${runsText(added)})` : 'No booked lessons on these dates'} />}
        {freed.length > 0 && (
          <Banner tone="info" title={`${runsText(freed)} ${freed.length === 1 && freed[0][0] === freed[0][1] ? 'goes' : 'go'} back to your weekly schedule`}>
            Families can book those dates again. Nobody is emailed.</Banner>
        )}
      </Card>
      <div className="actions">
        <a className="btn btn--secondary" href={backTo}><span>Back</span></a>
        <Button iconRight="arrowR" disabled={!valid || same} onClick={review}>Review changes</Button>
      </div>
    </>
  );
}

// --------------------------------------------------------------- editor

/** What the review and status pages are told after a save: the lessons touched and the families told. */
export interface Saved { lessons: number; families: number; since: number }

export { SIGNED_OUT_WRONG_PASSWORDS, WRONG_PASSWORDS_ALLOWED } from '../components/PasswordAgain';

/**
 * Saving with the 15-minute sign-in (ADR-023 d4): a refused save asks for the password again, keeps the edits, and
 * retries with the new sign-in. Wrong passwords follow components/PasswordAgain's rule: the third in a row signs the
 * coach out, edits lost (owner, I33).
 */
export function useGuardedSave(profile: Profile, onToken: (token: string) => void, onError: (error: unknown) => void) {
  const [reauth, setReauth] = useState<null | ((api: ScheduleApi) => Promise<void>)>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const run = async (withApi: ScheduleApi, save: (api: ScheduleApi) => Promise<void>) => {
    setBusy(true);
    setErrors([]);
    try {
      await save(withApi);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'SIGN_IN_TO_SAVE') setReauth(() => save);
      else if (error instanceof ApiError && (error.status === 400 || error.status === 409)) setErrors(error.message.split('\n'));
      else onError(error);
    } finally {
      setBusy(false);
    }
  };
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const mfa = useMfaOn();
  const [reauthError, setReauthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const closeReauth = () => { setReauth(null); setPassword(''); setCode(''); setReauthError(''); };
  /** The password again (Cognito, from the browser; ADR-023 d11), then the same save with the new sign-in. */
  const signInAndSave = async (event: FormEvent) => {
    event.preventDefault();
    const save = reauth;
    if (!save) return;
    if (!password) { setReauthError('Enter your password.'); return; }
    if (mfa && code.length !== 6) { setReauthError('Type the 6-digit code from your authenticator app.'); return; }
    setSigningIn(true);
    setReauthError('');
    const check = await passwordAgain(profile.loginEmail, password, mfa ? code : undefined);
    setSigningIn(false);
    if (!check.ok) {
      setPassword('');
      setCode('');
      if ('out' in check) { closeReauth(); onError(check.out); } else setReauthError(check.message);
      return;
    }
    closeReauth();
    const token = await coachAuth().idToken();
    if (token) onToken(token);
    await run(scheduleApi(() => coachAuth().tokens()), save);
  };
  const dialog = reauth && (
    <Dialog onClose={closeReauth} labelledBy="reauth-title">
      <form onSubmit={signInAndSave} noValidate>
        <h2 className="h2" id="reauth-title">Confirm it’s you</h2>
        <p className="muted">Saving your schedule needs a sign-in from the last 15 minutes. Your changes are kept.</p>
        {reauthError && <Banner tone="danger">{reauthError}</Banner>}
        <Field label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password"
          hint={`For ${profile.loginEmail}`} />
        {mfa && <CodeField value={code} onChange={setCode} />}
        <p className="fine">{WRONG_PASSWORDS_WARNING}</p>
        <div className="actions">
          <Button variant="secondary" onClick={closeReauth}>Not now</Button>
          <Button type="submit" disabled={signingIn}>Sign in again and save</Button>
        </div>
      </form>
    </Dialog>
  );
  return { run, busy, errors, setErrors, dialog };
}

const touched = (changes: PreviewDto) => changes.cancel.length + changes.reprice.length;

export function WeeklyEditor(props: {
  api: ScheduleApi; profile: Profile; onSaved: (saved: Saved) => void; onToken: (token: string) => void; onError: (error: unknown) => void;
}) {
  return <ScheduleEditor {...props} special={undefined} />;
}

/**
 * The weekly editor and the special schedule editor (design: builder()). {@code special} undefined: the weekly
 * schedule; {@code null}: a new special schedule; an id: that one, to edit. A special schedule's blocks apply to every
 * date, its columns are real dates, and a time switched off is off on that date only.
 */
export function ScheduleEditor({ api, profile, special, onSaved, onToken, onError }: {
  api: ScheduleApi; profile: Profile; special: string | null | undefined; onSaved: (saved: Saved) => void;
  onToken: (token: string) => void; onError: (error: unknown) => void;
}) {
  const temp = special !== undefined;
  const today = todayIn(profile.coachTimezone);
  const data = useSchedule(api, onError);
  const [temps, setTemps] = useState<TempDto[] | null>(temp ? null : []);
  const [opened, setOpened] = useState<TempDto | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [snapshot, setSnapshot] = useState<{ drafts: Draft[]; dates: Dates }>({ drafts: [], dates: { sd: '', ed: '', name: '' } });
  const [dates, setDates] = useState<Dates>({ sd: '', ed: '', name: '' });
  const [active, setActive] = useState(1);
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [preview, setPreview] = useState<PreviewDto | null>(null);
  const [onlyThis, setOnlyThis] = useState(false);
  const save = useGuardedSave(profile, onToken, onError);

  useEffect(() => {
    if (!temp) return;
    let live = true;
    Promise.all([api.temps(), special ? api.temp(special) : Promise.resolve(null)])
      .then(([list, one]) => { if (live) { setTemps(list); setOpened(one); } })
      .catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, temp, special, onError]);

  useEffect(() => {
    if (drafts || !data || !temps || (special && !opened)) return;
    let ds: Draft[];
    let initialDates: Dates = { sd: '', ed: '', name: '' };
    if (!temp) ds = data.templates.length ? data.templates.map(toDraft) : [blankDraft(1)];
    else if (opened) {
      ds = opened.templates.map(toDraft);
      initialDates = { sd: opened.startDate, ed: opened.endDate, name: opened.name };
    } else {
      ds = [{ ...blankDraft(1), startTime: '10:00', endTime: '14:00', lessonMinutes: 60, priceText: '80' }];
      initialDates = { sd: addDays(today, 1), ed: addDays(today, 5), name: '' };
    }
    setDrafts(ds);
    setDates(initialDates);
    setSnapshot({ drafts: ds, dates: initialDates });
    setActive(ds[0].seq);
  }, [data, temps, opened, drafts, temp, special, today]);

  const templates = useMemo(() => (drafts ?? []).map(toTemplate), [drafts]);
  const cols = useMemo(() => (temp ? datesBetween(dates.sd, dates.ed, MAX_SPECIAL_DAYS) : []), [temp, dates.sd, dates.ed]);
  const errs = useMemo(() => (temp
    ? [...tempProblems('SPECIAL', dates.name, dates.sd, dates.ed, (temps ?? []).map(summary), today, special ?? null, opened?.startDate ?? null), ...specialProblems(templates)]
    : problems(templates)), [temp, dates, temps, today, special, opened, templates]);

  const update = useCallback((seq: number, change: (draft: Draft) => Draft) => {
    setDrafts((ds) => ds && ds.map((draft) => (draft.seq === seq ? change(draft) : draft)));
  }, []);

  if (!data || !drafts) return <Loading />;

  const asTemp = (): TempDto => ({ tempId: special ?? null, kind: 'SPECIAL', name: dates.name, startDate: dates.sd, endDate: dates.ed,
    templates: templates.map((template) => ({ ...template, days: [] })) });
  const review = () => {
    setStep('review');
    setPreview(null);
    save.setErrors([]);
    window.scrollTo(0, 0);
    (temp ? api.previewTemp(asTemp()) : api.previewWeekly(templates.map((template) => ({ ...template }))))
      .then(setPreview)
      .catch((error: unknown) => (error instanceof ApiError && error.status === 400
        ? save.setErrors(error.message.split('\n')) : onError(error)));
  };
  const accept = () => {
    const since = Date.now();
    void save.run(api, async (withApi) => {
      if (temp) await withApi.saveTemp(asTemp());
      else await withApi.saveSchedule(data.scheduleVersion, templates.map((template) => ({ ...template })));
      onSaved({ lessons: preview ? touched(preview) : 0, families: preview?.families ?? 0, since });
    });
  };

  if (step === 'review') {
    const what = temp
      ? `${dates.name.trim() || 'Special schedule'} · ${dateRange(dates.sd, dates.ed)} · weekly schedule resumes after ${shortDate(dates.ed)}`
      : 'Weekly schedule · repeats every week until you change it';
    return (
      <>
        <ChangeReview what={what} preview={preview} noticeHours={profile.requiredNoticeHours} errors={save.errors} busy={save.busy}
          onBack={() => { save.setErrors([]); setStep('edit'); }} onAccept={accept} />
        {save.dialog}
      </>
    );
  }

  const current = drafts.find((draft) => draft.seq === active) ?? drafts[0];
  const cur = toTemplate(current);
  const addBlock = () => {
    const seq = nextSeq(templates);
    setDrafts([...drafts, blankDraft(seq)]);
    setActive(seq);
  };
  const deleteBlock = (seq: number) => {
    if (drafts.length < 2) return;
    const rest = drafts.filter((draft) => draft.seq !== seq);
    setDrafts(rest);
    if (active === seq) setActive(rest[0].seq);
  };
  const undo = () => {
    setDrafts(snapshot.drafts);
    setDates(snapshot.dates);
    setActive(snapshot.drafts[0].seq);
  };
  /** {@code key}: the weekday ("1") on the weekly schedule, the date on a special schedule. */
  const toggleSlot = (seq: number, key: string, time: string) => {
    update(seq, (draft) => {
      const list = draft.off[key] ?? [];
      const off = { ...draft.off, [key]: list.includes(time) ? list.filter((offTime) => offTime !== time) : [...list, time] };
      return { ...draft, off, lessonMinutes: draft.lessonMinutes ?? 30 }; // S6: no length yet means 30
    });
    setActive(seq);
  };
  const perCol = temp
    ? cols.map((iso) => templates.reduce((sums, template) => {
      const lessonCount = lessonsOn(forDate(template, iso), dayOfWeek(iso));
      return [sums[0] + lessonCount, sums[1] + lessonCount * (template.priceMinor ?? 0)];
    }, [0, 0]))
    : [0, 1, 2, 3, 4, 5, 6].map((day) => templates.reduce((sums, template) => {
      const lessonCount = lessonsOn(template, day);
      return [sums[0] + lessonCount, sums[1] + lessonCount * (template.priceMinor ?? 0)];
    }, [0, 0]));
  const total = perCol.reduce((sum, column) => sum + column[0], 0);
  const cash = perCol.reduce((sum, column) => sum + column[1], 0);
  const priceUnreadable = parseMoney(current.priceText) === undefined;
  const odd = oddCentsWarning(cur.priceMinor, cur.maxSkaters);
  const idx = drafts.indexOf(current) + 1;
  const savedPrice = (temp ? opened?.templates : data.templates)?.find((template) => template.seq === current.seq)?.priceMinor;
  const okTitle = temp ? `${plural(cols.length, 'date')} · ${plural(total, 'lesson')}` : `No clashes · ${plural(total, 'lesson')} a week`;
  const dayFor = (draft: Draft, iso: string): Draft => {
    const dow = dayOfWeek(iso);
    return { ...draft, days: [dow], off: { [String(dow)]: draft.off[iso] ?? [] } };
  };

  return (
    <>
      <div className="phead">
        <div className="phead__text">
          <div className="crumb"><a className="link crumbbtn" href="#/schedule"><Icon name="arrowL" size={14} /> Your schedule</a></div>
          <h1 className="h1">{temp ? dates.name.trim() || (special ? 'Special schedule' : 'New special schedule') : 'Your teaching week'}</h1>
          <p className="lede">{temp ? 'Replaces your weekly schedule on these dates only.' : 'Repeats every week — no dates, just the shape of your week.'}</p>
        </div>
        {temp ? <div className="phead__actions"><Badge tone="neutral" icon="spark">Special schedule</Badge></div>
          : data.exists && <div className="phead__actions"><Badge tone="success" icon="refresh">Live</Badge></div>}
      </div>

      <div className="bgrid">
        <div className="stack">
          {temp && (
            <Card title="Which dates" sub="Applies to every date in the range. Can’t overlap another one.">
              <div className="grid2">
                <div className="field"><label className="label" htmlFor="t-sd">Start date</label>
                  <input id="t-sd" type="date" className="ctl" value={dates.sd} onChange={(event) => setDates({ ...dates, sd: event.target.value })} /></div>
                <div className="field"><label className="label" htmlFor="t-ed">End date</label>
                  <input id="t-ed" type="date" className="ctl" value={dates.ed} onChange={(event) => setDates({ ...dates, ed: event.target.value })} /></div>
              </div>
              <div className="field"><label className="label" htmlFor="t-name">Name <span className="label__opt">Optional</span></label>
                <input id="t-name" className="ctl" maxLength={MAX_NAME} value={dates.name} placeholder="e.g. Fall clinic" onChange={(event) => setDates({ ...dates, name: event.target.value })} /></div>
            </Card>
          )}
          <Card title="Blocks" sub="Each block has one lesson length, price and ice type.">
            {drafts.map((draft) => {
              const template = toTemplate(draft), on = draft.seq === current.seq;
              const times = draft.startTime
                ? `${formatTime(draft.startTime)} – ${formatTime(draft.endTime ?? '19:00')}` : 'No times yet';
              return (
                <div key={draft.seq} className={`block${on ? ' is-editing' : ''}`}>
                  <span className={`block__bar${on ? '' : ' block__bar--other'}`} />
                  <button type="button" className="block__text" onClick={() => setActive(draft.seq)} aria-pressed={on}>
                    <span className="block__name">{label(template)} {on && <span className="badge badge--primary">Editing</span>}</span>
                    <span className="block__meta">
                      {temp ? 'Every date' : dayList(draft) || 'No days yet'} · {times} · {draft.lessonMinutes ? `${draft.lessonMinutes} min` : 'No length yet'} · {template.priceMinor != null ? formatMoney(template.priceMinor) : 'No price yet'} · {skatersText(draft.maxSkaters)} · {iceShort(draft.iceType) ?? 'No ice type yet'}
                    </span>
                  </button>
                  {drafts.length > 1 && (
                    <button type="button" className="iconbtn iconbtn--sm" onClick={() => deleteBlock(draft.seq)} aria-label={`Delete ${label(template)}`}>
                      <Icon name="trash" size={15} />
                    </button>
                  )}
                </div>
              );
            })}
            <button type="button" className="addrow" onClick={addBlock}><Icon name="plus" />Add a block with a different length or price</button>
          </Card>

          <section className="card">
            <header className="card__head">
              <div><h2 className="h2">Edit {label(cur)}</h2></div>
              <span className="muted-sm">{idx} of {drafts.length}</span>
            </header>
            <div className="card__body">
              <div className="field">
                <label className="label" htmlFor="b-name">Name <span className="label__opt">Optional</span></label>
                <input id="b-name" className="ctl" maxLength={MAX_NAME} value={current.name} placeholder={`Block ${current.seq}`}
                  onChange={(event) => update(current.seq, (draft) => ({ ...draft, name: event.target.value }))} />
              </div>
              <div className="grid2">
                <TimeSelect id="b-sod" text="Starts" value={current.startTime} onChange={(time) => update(current.seq, (draft) => ({ ...draft, startTime: time, off: {} }))} />
                <TimeSelect id="b-eod" text="Ends" value={current.endTime} onChange={(time) => update(current.seq, (draft) => ({ ...draft, endTime: time }))} />
              </div>
              <div className="grid2">
                <div className="field">
                  <label className="label" htmlFor="b-len">Lesson length</label>
                  <select id="b-len" className="ctl" value={current.lessonMinutes ?? ''}
                    onChange={(event) => update(current.seq, (draft) => ({ ...draft, lessonMinutes: event.target.value ? Number(event.target.value) : null, off: {} }))}>
                    {current.lessonMinutes == null && <option value="">Pick a length</option>}
                    {LESSON_LENGTHS.map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
                  </select>
                </div>
                <div className={`field${priceUnreadable ? ' field--error' : ''}`}>
                  <label className="label" htmlFor="b-cost">Price per lesson</label>
                  <div className="ctl ctl--money"><span>$</span>
                    <input id="b-cost" inputMode="decimal" value={current.priceText} placeholder="50"
                      aria-invalid={priceUnreadable || undefined} aria-describedby="b-cost-hint"
                      onChange={(event) => update(current.seq, (draft) => ({ ...draft, priceText: event.target.value }))} />
                    <span className="ctl__unit">{profile.currency}</span>
                  </div>
                  {priceUnreadable ? <div id="b-cost-hint" className="hint hint--error"><Icon name="alert" size={14} />Enter a price like 50 or 45.50.</div>
                    : savedPrice != null && cur.priceMinor != null && savedPrice !== cur.priceMinor
                      && <div id="b-cost-hint" className="hint">Was {formatMoney(savedPrice)}. You’ll see affected lessons before saving.</div>}
                </div>
              </div>
              {odd && <Banner tone="warning">{odd}</Banner>}
              <div className="field">
                <label className="label" htmlFor="b-max">Skaters per lesson</label>
                <select id="b-max" className="ctl" value={current.maxSkaters ?? 1}
                  onChange={(event) => update(current.seq, (draft) => ({ ...draft, maxSkaters: Number(event.target.value) }))}>
                  {Array.from({ length: MAX_SKATERS }, (_, index) => index + 1).map((count) => (
                    <option key={count} value={count}>{count === 1 ? '1 — private lesson' : `${count} — can be shared`}</option>
                  ))}
                </select>
                <div className="hint">Families don’t see this. On times in a block that allows 2, they see a “share this lesson” box.</div>
              </div>
              <div className="field">
                <label className="label" htmlFor="b-rink">Rink</label>
                <input id="b-rink" className="ctl ctl--locked" value={RINK} readOnly />
                <div className="hint"><Icon name="lock" size={12} />Choosing a rink comes in Phase 2.</div>
              </div>
              <div className={`field${current.iceType ? '' : ' field--error'}`}>
                <label className="label" htmlFor="b-ice">Ice type</label>
                <select id="b-ice" className={`ctl${current.iceType ? '' : ' is-error'}`} value={current.iceType ?? ''}
                  onChange={(event) => update(current.seq, (draft) => ({ ...draft, iceType: event.target.value || null }))}>
                  {!current.iceType && <option value="" disabled>Pick an ice type</option>}
                  {ICE_TYPES.map((ice) => <option key={ice.id} value={ice.id}>{ice.name}</option>)}
                </select>
                <div className="hint">Families don’t see this. The rink fee depends on it. BladeBook keeps the list for each rink.</div>
              </div>
              {!temp && (
                <div className="fieldset">
                  <div className="label" id="days-l">Days</div>
                  <div className="days" role="group" aria-labelledby="days-l">
                    {DAYS.map((name, day) => {
                      const on = current.days.includes(day);
                      const other = drafts.some((draft) => draft.seq !== current.seq && draft.days.includes(day));
                      return (
                        <button key={name} type="button" className={`day${on ? ' is-on' : ''}${other ? ' has-other' : ''}`} aria-pressed={on} aria-label={name}
                          onClick={() => update(current.seq, (draft) => ({
                            ...draft, days: on ? draft.days.filter((picked) => picked !== day) : [...draft.days, day].sort(),
                          }))}>
                          {name[0]}
                        </button>
                      );
                    })}
                  </div>
                  <div className="hint">A dot means another block already runs that day.</div>
                </div>
              )}
              {errs.length
                ? <Banner tone="danger" title="Fix this before you can review">
                  {errs.map((message) => <div key={message}>{message}</div>)}</Banner>
                : <Banner tone="success" title={okTitle}>You’ll see any booked lessons this affects before saving.</Banner>}
            </div>
          </section>
        </div>

        <Card title={temp ? 'These dates' : 'Every week, all blocks together'} sub={temp ? 'Columns are real dates.' : 'Columns are weekdays. This shape repeats every week.'}>
          <div className="wkbar">
            <div className="seg" role="group" aria-label="Preview">
              {(['All blocks', 'This block only'] as const).map((mode, index) => (
                <button key={mode} type="button" className={`seg__opt${onlyThis === (index === 1) ? ' is-on' : ''}`} aria-pressed={onlyThis === (index === 1)}
                  onClick={() => setOnlyThis(index === 1)}>{mode}</button>
              ))}
            </div>
            <div className="legend">
              <span className="legend__item"><i className="sw sw--sel" />Editing</span>
              <span className="legend__item"><i className="sw sw--open" />Other blocks</span>
              <span className="legend__item"><i className="sw sw--offd" />Switched off</span>
            </div>
          </div>
          <div className="wk-scroll"><div className="wk">
            {temp
              ? cols.map((iso, index) => (
                <WeekColumn key={iso} name={`${DAYS[dayOfWeek(iso)]} ${Number(iso.slice(8))}`} head={<>{DAYS[dayOfWeek(iso)]} <b>{Number(iso.slice(8))}</b></>}
                  day={dayOfWeek(iso)} drafts={(onlyThis ? [current] : drafts).map((draft) => dayFor(draft, iso))}
                  totals={perCol[index]!}
                  activeSeq={current.seq} onToggle={(seq, _day, time) => toggleSlot(seq, iso, time)} />
              ))
              : DAYS.map((name, day) => (
                <WeekColumn key={name} name={name} day={day} drafts={onlyThis ? [current] : drafts} totals={perCol[day]!}
                  activeSeq={current.seq} onToggle={(seq, weekday, time) => toggleSlot(seq, String(weekday), time)} />
              ))}
          </div></div>
          <div className="wktotal"><span>Tap a time to switch it off. An off time is your break.</span><b className="num">{plural(total, 'lesson')} {temp ? 'over these dates' : 'a week'} · {formatMoney(cash)}</b></div>
        </Card>
      </div>

      <div className="stickybar">
        <Button variant="secondary" icon="undo" onClick={undo}>Undo edits</Button>
        <span className="stickybar__note">Nothing is saved until you review and accept.</span>
        <Button lg iconRight="arrowR" disabled={errs.length > 0} onClick={review}>Review changes</Button>
      </div>
    </>
  );
}

/** Always holds a time: there's no blank choice, so what the coach sees is what's sent. */
function TimeSelect({ id, text, value, onChange }: {
  id: string; text: string; value: string | null; onChange: (time: string) => void;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{text}</label>
      <select id={id} className="ctl" value={value ?? ''} onChange={(event) => onChange(event.target.value)}>
        {QUARTER_HOURS.map((time) => <option key={time} value={time}>{formatTime(time)}</option>)}
      </select>
    </div>
  );
}

function WeekColumn({ name, head, day, drafts, totals, activeSeq, onToggle }: {
  name: string; head?: ReactNode; day: number; drafts: Draft[]; totals: number[]; activeSeq: number; onToggle: (seq: number, day: number, time: string) => void;
}) {
  const runs = drafts.filter((draft) => draft.days.includes(day) && draft.startTime)
    .sort((first, second) => toMinutes(first.startTime!) - toMinutes(second.startTime!));
  const [lessonCount, cash] = totals as [number, number];
  if (!runs.length) {
    return <div className="wk__col wk__col--off"><div className="wk__dow">{head ?? name}</div><div className="wk__none"><Icon name="ban" /><span>No lessons</span></div></div>;
  }
  return (
    <div className="wk__col">
      <div className="wk__dow">{head ?? name}</div>
      {runs.map((draft, index) => {
        const template = toTemplate(draft);
        const end = draft.endTime ?? '19:00';
        const prev = runs[index - 1];
        const prevEnd = prev ? prev.endTime ?? '19:00' : null;
        const act = draft.seq === activeSeq;
        return (
          <div key={draft.seq} style={{ display: 'contents' }}>
            {prevEnd && toMinutes(draft.startTime!) > toMinutes(prevEnd) && <span className="wk__break">Break {unbroken(prevEnd)} – {unbroken(draft.startTime!)}</span>}
            <div className={`wk__tag${act ? ' wk__tag--edit' : ''}`}>{draft.lessonMinutes ?? 30} min · {template.priceMinor != null ? formatMoney(template.priceMinor) : '—'}</div>
            {slots(draft.startTime, end, draft.lessonMinutes).map((slot) => {
              const off = isOff(template, day, slot);
              return (
                <button key={slot} type="button" className={`wslot${off ? ' wslot--off' : act ? ' wslot--edit' : ''}${(draft.lessonMinutes ?? 30) >= 60 ? ' wslot--60' : ''}`}
                  aria-pressed={!off} aria-label={`${name} ${formatTime(slot)} ${off ? 'switched off' : 'on'}`} onClick={() => onToggle(draft.seq, day, slot)}>
                  {formatTime(slot)}
                </button>
              );
            })}
          </div>
        );
      })}
      <div className="wk__foot num">{lessonCount} · {formatMoney(cash)}</div>
    </div>
  );
}

