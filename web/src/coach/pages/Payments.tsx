/**
 * The coach's Payments page (design: coach/screens-money-profile.js SCREENS.payments, MODALS.mpHow and mpWaive;
 * FeatureDecriptions/Coach Payment Section on Dashboard.md; ADR-MASTER section 12). Batch 8.
 *
 * Every skater's lesson that has happened in a date range, at their share of the price. Unpaid or All; Mark paid with
 * how they paid (optional, changeable afterwards), Waive (always confirms; final, R7), and Undo on paid lessons. Undo on
 * a payment that counted in a closed year asks first (owner, 2026-11-16): the server says which ones (closedYear).
 * A lesson from before January 1 of last year is view only (G-39, Batch 27; the server says which, viewOnly): a paid
 * one shows *View only*, and an unpaid one offers Waive alone (owner, 2026-11-16).
 * A lesson the family reported paid (Batch 34) shows Reported paid, with Confirm paid in place of Mark paid.
 * A late lesson (Batch 38) is owed as one amount, split out, with *Waive $10 fee* beside it.
 * A family whose booking is paused has a banner above the date range until the coach keeps or cancels its lessons.
 * Financial summary opens the financial page (Batch 12). Not yet: Send reminders (Phase 2), shown disabled.
 */
import { useEffect, useId, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { Avatar, Badge, Banner, Button, Card, Dialog, Field, Icon, Seg } from '../../shared/components/harbor';
import { Loading } from '../../shared/components/Loading';
import { plural } from '../../shared/logic/booking';
import { exactMoney, feeSplit } from '../../shared/logic/latePayments';
import { VIA, reportText } from '../../shared/logic/payments';
import { DAYS, MONTHS, dayOfWeek, formatMoney, formatTime, shortDate } from '../../shared/logic/schedule';
import { CancelLessonsDialog, PausedFamilies, cancelledMessage, keptMessage, pauseNote } from '../components/PausedFamilies';
import { RangePresets, allUnpaidRange, sameRange, thisMonthRange, thisWeekRange, todayRange } from '../components/RangePresets';
import { lateFeeIn, type PaidVia, type PausedFamilyDto, type PaymentRowDto, type PaymentsApi, type PaymentsDto } from '../api';
import { cancelledAtText, noticeText } from './Lessons';

/** The most a coach can type for what Other was (the API refuses more). */
const MAX_OTHER = 40;
/** How they paid, with what Other was when the coach said: "Other: Zelle". */
const viaText = (row: PaymentRowDto) =>
  (row.paidVia === 'OTHER' && row.paidViaOther ? `Other: ${row.paidViaOther}` : row.paidVia ? VIA[row.paidVia] : '');
const ATTEND: Record<NonNullable<PaymentRowDto['attendance']>, [string, string, string?]> = {
  CHECKED_IN: ['Attended', 'success', 'check'], NO_SHOW: ['No-show', 'danger', 'x'], BOOKED: ['Booked', 'neutral'],
  NOT_RECORDED: ['Not recorded', 'warning', 'alert'],
};
const PAY: Record<PaymentRowDto['status'], [string, string, string?]> = {
  PAID: ['Paid', 'success', 'check'], WAIVED: ['Waived', 'neutral'], UNPAID: ['Unpaid', 'warning'],
};
const dDow = (date: string) => `${DAYS[dayOfWeek(date)]}, ${shortDate(date)}`;
const dFull = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}, ${date.slice(0, 4)}`;
// A late cancellation's key is its line's: the lesson may have been booked again at the same time.
const keyOf = (row: PaymentRowDto) => row.lateCancel?.key ?? `${row.date}#${row.startTime}#${row.studentId}`;

/** What the lesson itself is owed at, without its late-payment fee. */
const shareOf = (row: PaymentRowDto) => row.amountMinor - lateFeeIn(row);
/** "$60.00 ($50.00 + $10.00 late-payment fee)", or the plain price. */
const amountText = (row: PaymentRowDto) =>
  (lateFeeIn(row) ? feeSplit(shareOf(row), lateFeeIn(row), row.currency) : formatMoney(row.amountMinor));

function AmountCell({ row, onWaiveFee }: { row: PaymentRowDto; onWaiveFee: () => void }) {
  const fee = lateFeeIn(row);
  if (!row.lateFee) return <>{formatMoney(row.amountMinor)}</>;
  if (!fee) return <>{exactMoney(row.amountMinor, row.currency)}<small className="mp-sub">{exactMoney(row.lateFee.minor, row.currency)} late-payment fee waived</small></>;
  return (
    <><b>{exactMoney(row.amountMinor, row.currency)}</b>
      <small className="mp-sub">({exactMoney(shareOf(row), row.currency)} + {exactMoney(fee, row.currency)} late-payment fee)</small>
      {row.status === 'UNPAID' && !row.viewOnly && <button type="button" className="link lp-waive" onClick={onWaiveFee}>Waive {formatMoney(fee)} fee</button>}</>
  );
}

function Empty({ icon, title, body }: { icon: string; title: string; body: string }) {
  return <div className="mp-empty"><span className="mp-empty__icon"><Icon name={icon} size={22} /></span><b>{title}</b><span className="muted">{body}</span></div>;
}

function Stat({ label, value, sub, icon }: { label: string; value: string; sub: React.ReactNode; icon: string }) {
  return <div className="stat"><span className="stat__icon"><Icon name={icon} size={18} /></span><div className="stat__label">{label}</div><div className="stat__value">{value}</div><div className="stat__sub">{sub}</div></div>;
}

type Modal = { kind: 'paid'; r: PaymentRowDto; edit: boolean; via: PaidVia | null; other: string } | { kind: 'waive'; r: PaymentRowDto }
  | { kind: 'undo'; r: PaymentRowDto } | { kind: 'waiveFee'; r: PaymentRowDto };

export function Payments({ api, today, feeDays, onError }: {
  api: PaymentsApi;
  /** Today's date in the coach's time zone. */
  today: string;
  /** The coach's days before a late-payment fee; null while it's off. */
  feeDays?: number | null; onError: (error: unknown) => void;
}) {
  // The page opens on every lesson still unpaid, so there is something to act on before any date is picked.
  const [from, setFrom] = useState(() => allUnpaidRange(today).from);
  const [to, setTo] = useState(() => allUnpaidRange(today).to);
  const [all, setAll] = useState(false);
  const [data, setData] = useState<PaymentsDto | null>(null);
  const [flash, setFlash] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [failed, setFailed] = useState('');
  const [reload, setReload] = useState(0);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; title: string; text: string } | null>(null);
  const [paused, setPaused] = useState<PausedFamilyDto[]>([]);
  const [cancelling, setCancelling] = useState<PausedFamilyDto | null>(null);
  const [answering, setAnswering] = useState(false);
  const rangeError = from && to && from > to ? 'The end date is before the start date.' : '';
  const ready = Boolean(from && to && !rangeError);

  useEffect(() => {
    if (!ready) { setData(null); return; }
    let live = true;
    api.list(from, to).then((payments) => live && setData(payments)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, from, to, ready, reload, onError]);

  // Whatever the range: the email's button opens the page to answer these.
  useEffect(() => {
    let live = true;
    api.pausedFamilies().then((families) => live && setPaused(families)).catch((error: unknown) => live && onError(error));
    return () => { live = false; };
  }, [api, reload, onError]);

  /** The coach's keep or cancel. One already answered, or whose balance was paid meanwhile, says so. */
  const answer = async (run: () => Promise<string>) => {
    setFailed('');
    setFlash('');
    setNote(null);
    setAnswering(true);
    try {
      setFlash(await run());
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setFailed(error.message);
      else onError(error);
    } finally {
      setAnswering(false);
      setCancelling(null);
      setReload((count) => count + 1);
    }
  };

  /** One write, then the list again so the figures follow. A write from a stale view is shown, not thrown. */
  const act = async (run: () => Promise<PaymentRowDto>, message: (after: PaymentRowDto) => string) => {
    setFailed('');
    try {
      const after = await run();
      setModal(null);
      const text = pauseNote(after.bookingPause);
      setFlash(text ? '' : message(after));
      setNote(text ? { tone: after.bookingPause!.paused ? 'warning' : 'success', title: message(after), text } : null);
      setReload((count) => count + 1);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setModal(null);
        setFailed(error.message);
        setReload((count) => count + 1);
      } else onError(error);
    }
  };

  const head = (
    <div className="phead">
      <div className="phead__text"><h1 className="h1">Payments</h1></div>
      <div className="phead__actions">
        <a className="btn btn--secondary" href="#/finances"><Icon name="trend" /><span>Financial summary</span></a>
        <span className="mp-phase"><button type="button" className="btn btn--secondary" disabled><Icon name="mail" /><span>Send reminders</span></button><Badge tone="neutral">Phase 2</Badge></span>
      </div>
    </div>
  );
  // All unpaid is its range with Show on Unpaid; the other three leave Show as it is.
  const presets = [
    { label: 'Today', range: todayRange(today), on: sameRange(todayRange(today), from, to) },
    { label: 'This week', range: thisWeekRange(today), on: sameRange(thisWeekRange(today), from, to) },
    { label: 'This month', range: thisMonthRange(today), on: sameRange(thisMonthRange(today), from, to) },
    { label: 'All unpaid', range: allUnpaidRange(today), on: sameRange(allUnpaidRange(today), from, to) && !all },
  ];
  const bar = (
    <div className="filters mp-filters">
      <RangePresets presets={presets} onPick={(preset) => {
        setFrom(preset.range.from);
        setTo(preset.range.to);
        if (preset.label === 'All unpaid') setAll(false);
      }} />
      <div className="field"><label className="label" htmlFor="pay-from">From</label>
        <input id="pay-from" type="date" className="ctl" value={from} onChange={(event) => setFrom(event.target.value)} /></div>
      <div className={`field${rangeError ? ' field--error' : ''}`}><label className="label" htmlFor="pay-to">To</label>
        <input id="pay-to" type="date" className={`ctl${rangeError ? ' is-error' : ''}`} value={to} onChange={(event) => setTo(event.target.value)} />
        {rangeError && <div className="hint hint--error"><Icon name="alert" size={14} />{rangeError}</div>}</div>
      {ready && <Seg label="Show" options={['Unpaid', 'All']} selected={all ? 1 : 0} onSelect={(index) => setAll(index === 1)} />}
    </div>
  );
  const top = (
    <>
      {flash && <Banner tone="success">{flash}</Banner>}
      {note && <Banner tone={note.tone} title={note.title}>{note.text}</Banner>}
      {failed && <Banner tone="danger">{failed}</Banner>}
      {head}
      <PausedFamilies families={paused} busy={answering} onCancel={setCancelling}
        onKeep={(family) => void answer(() => api.keepLessons(family).then(() => keptMessage(family)))} />
      {bar}
      {cancelling && <CancelLessonsDialog family={cancelling} busy={answering} onClose={() => setCancelling(null)}
        onCancel={() => void answer(() => api.cancelLessons(cancelling).then((done) =>
          (done.lessonsCancelled ? cancelledMessage(cancelling) : 'There were no upcoming lessons left to cancel.')))} />}
    </>
  );
  if (ready && !data) return <>{top}<Loading /></>;
  if (!ready || !data) {
    return <>{top}<Card><Empty icon="card" title="Pick a date range" body="Choose a start and end date to see payments for the lessons in it." /></Card></>;
  }

  const cur = data.currency;
  const money = (amounts: Record<string, number>) => formatMoney(amounts[cur] ?? 0);
  const totals = data.totals;
  const list = all ? data.rows : data.rows.filter((row) => row.status === 'UNPAID');
  const undo = (row: PaymentRowDto) =>
    void act(() => api.undo(row), () => `${row.fullName}, ${shortDate(row.date)}: back to unpaid.`);
  const oldest = `Lessons from before January 1, ${data.thisYear - 1} can be viewed but not changed.`;
  const rows = list.map((row) => {
    // A family's late cancellation (Batch 36): it never took place, so its status is Cancelled late.
    const [at, atone, aicon] = row.attendance ? ATTEND[row.attendance] : ['Cancelled late', 'danger', 'x'];
    const [pt, ptone, picon] = row.report ? ['Reported paid', 'primary', 'check'] : PAY[row.status];
    // Confirming starts on what the family said they used, if the coach still takes it.
    const reportedVia = row.report && data.choices.includes(row.report.via) ? row.report.via : null;
    const acts = row.status === 'UNPAID'
      ? <><Button variant="ghost" sm onClick={() => setModal({ kind: 'waive', r: row })}>Waive</Button>
          {!row.viewOnly && <Button variant={row.report ? 'primary' : 'secondary'} sm icon="check" onClick={() => setModal({ kind: 'paid', r: row, edit: false, via: reportedVia, other: '' })}>{row.report ? 'Confirm paid' : 'Mark paid'}</Button>}</>
      // Waived is final (R7): no Undo. Paid can still be undone, unless it's from before last year.
      : row.status === 'WAIVED' ? <span className="muted">Final</span>
        : row.viewOnly ? <span className="muted" title={oldest}>View only</span>
        : <Button variant="ghost" sm icon="undo" onClick={() => (row.closedYear != null ? setModal({ kind: 'undo', r: row }) : undo(row))}>Undo</Button>;
    return (
      <tr key={keyOf(row)} className={row.attendance === 'NOT_RECORDED' ? 'mp-attn' : undefined}>
        <td><span className="cellname"><Avatar name={row.fullName} size="sm" /><span>{row.fullName}
          {row.relationship === 'GUARDIAN' && row.familyName && <small className="mp-sub">{row.familyName}</small>}
          {row.sharedWith.length > 0 && <small className="mp-sub"><Icon name="users" size={12} /> Shared with {row.sharedWith.join(', ')}</small>}</span></span></td>
        <td className="num">{dDow(row.date)} · {formatTime(row.startTime)}
          {row.lateCancel && <small className="mp-sub">Cancelled {cancelledAtText(row.lateCancel.cancelledAt)} · {noticeText(row.lateCancel.noticeHours)} notice</small>}</td>
        <td><Badge tone={atone} icon={aicon}>{at}</Badge></td>
        <td className="r money"><AmountCell row={row} onWaiveFee={() => setModal({ kind: 'waiveFee', r: row })} /></td>
        <td><Badge tone={ptone} icon={picon}>{pt}</Badge>
          {row.report && <small className="mp-how">{reportText(row.report)} · by the family</small>}
          {row.status === 'PAID' && row.viewOnly && row.paidVia && <small className="mp-how">{viaText(row)}</small>}
          {row.status === 'PAID' && !row.viewOnly && <small className="mp-how">{row.paidVia ? `${viaText(row)} · ` : ''}
            <a className="link" href="#" onClick={(event) => { event.preventDefault(); setModal({ kind: 'paid', r: row, edit: true, via: row.paidVia, other: row.paidViaOther ?? '' }); }}>{row.paidVia ? 'Change' : 'Add how they paid'}</a></small>}</td>
        <td className="r"><span className="cellbtns">{acts}</span></td>
      </tr>
    );
  });

  return (
    <>
      {top}
      <div className="stats">
        <Stat label="Unpaid" value={money(totals.unpaid)} sub={plural(totals.unpaidCount, 'lesson')} icon="card" />
        <Stat label="No-shows" value={String(totals.noShows)} sub={`${money(totals.noShowsUnpaid)} unpaid`} icon="x" />
        <Stat label="Not recorded" value={String(totals.notRecorded)} sub={totals.notRecorded ? <a className="link" href="#/lessons">Check attendance</a> : 'All recorded'} icon="alert" />
        <Stat label="Paid" value={money(totals.paid)} sub={plural(totals.paidCount, 'lesson')} icon="check" />
      </div>
      <Card title={all ? 'All lessons' : 'Unpaid lessons'} sub={`${dFull(from)} – ${dFull(to)}`} flush>
        {list.length ? (
          <div className="mp-tablewrap"><table className="table">
            <thead><tr><th>Skater</th><th>Lesson</th><th>Attendance</th><th className="r">Amount</th><th>Payment</th><th className="r"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{rows}</tbody>
          </table></div>
        ) : all ? <Empty icon="calendar" title="No lessons in this range" body="Only lessons that have already happened are listed." />
          : <Empty icon="check" title="Nothing unpaid in this range" body="Every lesson here is paid or waived. Switch to All to see them." />}
        <div className="card__note"><Icon name="info" size={14} /> A no-show shows the full lesson price until you mark it paid or waived. Upcoming lessons aren’t listed until they’ve happened. Each skater in a shared lesson pays for themselves.{feeDays ? ` A late-payment fee is added once to a lesson still unpaid ${plural(feeDays, 'day')} after it ends, at 2 AM Central time; marking the lesson paid settles both.` : ''} How a family paid is for your records only; families don’t see it. All amounts are in {cur}.</div>
      </Card>
      {modal?.kind === 'paid' && <PaidDialog m={modal} choices={data.choices} onPick={(via) => setModal({ ...modal, via })}
        onOther={(other) => setModal({ ...modal, other })} onClose={() => setModal(null)}
        onSave={() => void act(() => api.markPaid(modal.r, modal.via, modal.other), (after) => `${after.fullName}, ${shortDate(after.date)}: ${modal.edit
          ? (after.paidVia ? `paid by ${viaText(after)}.` : 'how they paid cleared.') : `marked paid${after.paidVia ? ` by ${viaText(after)}` : ''}.`}`)} />}
      {modal?.kind === 'waive' && <WaiveDialog r={modal.r} onClose={() => setModal(null)}
        onWaive={() => void act(() => api.waive(modal.r), (after) => `${after.fullName}, ${shortDate(after.date)}: waived.`)} />}
      {modal?.kind === 'waiveFee' && <WaiveFeeDialog r={modal.r} onClose={() => setModal(null)}
        onWaive={() => void act(() => api.waiveFee(modal.r), (after) => `${after.fullName}, ${shortDate(after.date)}: late-payment fee waived. Still owed at ${exactMoney(after.amountMinor, after.currency)}.`)} />}
      {modal?.kind === 'undo' && <UndoClosedDialog r={modal.r} thisYear={data.thisYear} onClose={() => setModal(null)} onUndo={() => undo(modal.r)} />}
    </>
  );
}

function PaidDialog({ m, choices, onPick, onOther, onClose, onSave }: {
  m: Extract<Modal, { kind: 'paid' }>; choices: PaidVia[]; onPick: (via: PaidVia | null) => void; onOther: (other: string) => void;
  onClose: () => void; onSave: () => void;
}) {
  const id = useId();
  // A stored type switched off since stays a choice, so editing never loses it.
  const opts = m.r.paidVia && !choices.includes(m.r.paidVia) ? [...choices.slice(0, -1), m.r.paidVia, 'OTHER' as const] : choices;
  const on = m.via ? opts.indexOf(m.via) : -1;
  return (
    <Dialog onClose={onClose} labelledBy={id}>
      <h2 className="h2" id={id}>{m.edit ? 'How did they pay?' : 'Mark paid'}</h2>
      <div className="dialog__what"><b>{m.r.fullName}</b><span>{dDow(m.r.date)} · {formatTime(m.r.startTime)} · {amountText(m.r)}</span></div>
      <div className="fieldset mp-how-pick"><div className="label">How did they pay? <span className="label__opt">Optional</span></div>
        <Seg label="How did they pay?" options={opts.map((via) => VIA[via])} selected={on}
          onSelect={(index) => onPick(opts[index] === m.via ? null : opts[index]!)} />
        {/* One span, so the link flows with the sentence: .hint is a flex row and would make it its own column. */}
        <div className="hint"><span>For your records only; families don’t see it. These are the payment types on your <a className="link" href="#/profile/payments">profile</a>, plus Other.{on >= 0 ? ' Pick it again to clear it.' : ''}</span></div></div>
      {m.via === 'OTHER' && <Field label="What did they use?" optional value={m.other} onChange={onOther} maxLength={MAX_OTHER}
        placeholder="e.g. Zelle or a check" />}
      <div className="dialog__actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button icon={m.edit ? undefined : 'check'} onClick={onSave}>{m.edit ? 'Save' : 'Mark paid'}</Button></div>
    </Dialog>
  );
}

/** Waiving can't be undone, so it always asks first (R7). */
function WaiveDialog({ r, onClose, onWaive }: { r: PaymentRowDto; onClose: () => void; onWaive: () => void }) {
  const id = useId();
  return (
    <Dialog onClose={onClose} labelledBy={id}>
      <div className="dialog__icon dialog__icon--danger"><Icon name="alert" size={22} /></div>
      <h2 className="h2" id={id}>Waive this lesson?</h2>
      <div className="dialog__what"><b>{r.fullName}</b><span>{dDow(r.date)} · {formatTime(r.startTime)} · {amountText(r)}</span></div>
      <p className="fine">The family won’t owe anything for it. This can’t be undone.</p>
      <div className="dialog__actions"><Button variant="secondary" onClick={onClose}>Keep it unpaid</Button><Button variant="danger" onClick={onWaive}>Waive lesson</Button></div>
    </Dialog>
  );
}

/** Waives the late-payment fee alone (Late-Payment Fee.md, decisions 28, 34 and 42): always asks, and is final. */
function WaiveFeeDialog({ r, onClose, onWaive }: { r: PaymentRowDto; onClose: () => void; onWaive: () => void }) {
  const id = useId();
  return (
    <Dialog onClose={onClose} labelledBy={id}>
      <div className="dialog__icon dialog__icon--danger"><Icon name="alert" size={22} /></div>
      <h2 className="h2" id={id}>Waive the {exactMoney(lateFeeIn(r), r.currency)} late-payment fee?</h2>
      <div className="dialog__what"><b>{r.fullName}</b><span>{dDow(r.date)} · {formatTime(r.startTime)} · {amountText(r)}</span></div>
      <p className="fine">{r.fullName.split(' ')[0]}’s lesson will still be owed at {exactMoney(shareOf(r), r.currency)}.<br />This can’t be undone.</p>
      <div className="dialog__actions"><Button variant="secondary" onClick={onClose}>Go back</Button><Button variant="danger" onClick={onWaive}>Waive fee</Button></div>
    </Dialog>
  );
}

/**
 * A payment that counted in a closed year: its year stays as it closed, and the undo comes off this year, in this month.
 * Asks first (owner, 2026-11-16).
 */
function UndoClosedDialog({ r, thisYear, onClose, onUndo }: { r: PaymentRowDto; thisYear: number; onClose: () => void; onUndo: () => void }) {
  const id = useId();
  return (
    <Dialog onClose={onClose} labelledBy={id}>
      <div className="dialog__icon"><Icon name="undo" size={22} /></div>
      <h2 className="h2" id={id}>Undo a payment from {r.closedYear}?</h2>
      <div className="dialog__what"><b>{r.fullName}</b><span>{dDow(r.date)} · {formatTime(r.startTime)} · {amountText(r)}</span></div>
      <p className="fine">{r.closedYear} is closed, so its figures won’t change. Undoing this takes {formatMoney(r.amountMinor)} off {thisYear}’s figures, in this month.</p>
      <div className="dialog__actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button icon="undo" onClick={onUndo}>Undo payment</Button></div>
    </Dialog>
  );
}
