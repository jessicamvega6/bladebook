/**
 * The late-payment settings at sign-up and on Profile → Payments (Batch 38; design: signup-3-business-late-on,
 * profile-payments-late-fee-only, -off and -refused; Late-Payment Fee.md; Prevent Booking.md decisions 22 to 28 and 47).
 * With both on, one days field serves both. A setting switched off has no amount or days.
 */
import { Check, Field, Icon, Seg, Toggle } from '../../shared/components/harbor';
import { bookingWarning, exactMoney, reminderWarning, type LateTerms } from '../../shared/logic/latePayments';
import { parseMoney } from '../../shared/logic/schedule';
import type { LatePayments } from '../api';

/** The settings as typed. {@code fee} is null until a new coach chooses. */
export interface LateForm {
  fee: boolean | null; amount: string; block: boolean;
  /** For whichever is on, or both. */
  days: string;
  /** The box under the booking pause: asked each time it's switched on. */
  ask: boolean; acknowledged: boolean;
}

/** Sign-up: the fee not chosen yet, the booking pause on at 1 day. */
export const NEW_COACH: LateForm = { fee: null, amount: '', block: true, days: '1', ask: true, acknowledged: false };

export const lateForm = (saved: LatePayments): LateForm => ({
  fee: saved.feeOn, amount: saved.feeMinor ? exactMoney(saved.feeMinor, 'USD').slice(1) : '', block: saved.blockOn,
  days: String((saved.feeOn ? saved.feeDays : saved.blockDays) ?? ''), ask: false, acknowledged: false,
});

const wholeDays = (typed: string) => (/^\d{1,5}$/.test(typed.trim()) ? Number(typed.trim()) : null);

export function lateBody(form: LateForm): LatePayments {
  const days = wholeDays(form.days);
  return {
    feeOn: form.fee, feeMinor: form.fee ? parseMoney(form.amount) ?? null : null, feeDays: form.fee ? days : null,
    blockOn: form.block, blockDays: form.block ? days : null, blockAcknowledged: form.block && form.acknowledged,
  };
}

/** Every problem at once, by the server's field names; the server checks them again. */
export function lateErrors(form: LateForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.fee === null) errors.latePaymentFeeOn = 'Choose whether to charge a late-payment fee.';
  if (form.fee && !((parseMoney(form.amount) ?? 0) > 0)) errors.latePaymentFeeMinor = 'Enter an amount above $0.00.';
  if ((form.fee || form.block) && !((wholeDays(form.days) ?? 0) >= 1)) errors.latePaymentFeeDays = 'Enter at least 1 day.';
  if (form.block && form.ask && !form.acknowledged) errors.bookingBlockAcknowledged = 'Tick the box to turn on booking pauses, or turn them off.';
  return errors;
}

export function LatePaymentFields({ value, onChange, errors, coach, currency, today, signup }: {
  value: LateForm; onChange: (value: LateForm) => void; errors: Record<string, string>; coach: string; currency: 'USD' | 'CAD';
  /** Where the coach is: the reminder's example is for a lesson today. */
  today: string; signup?: boolean;
}) {
  const setFee = (on: boolean) => {
    if (on === value.fee) return;
    onChange({ ...value, fee: on, amount: '', days: value.block ? value.days : '' });
  };
  const setBlock = () => onChange(value.block
    ? { ...value, block: false, days: value.fee ? value.days : '', ask: false, acknowledged: false }
    : { ...value, block: true, days: value.fee ? value.days : '1', ask: true, acknowledged: false });

  const feeSub = 'Added once to a lesson that’s still unpaid after the number of days you set below. The family pays it with the lesson.';
  const daysError = errors.latePaymentFeeDays ?? errors.bookingBlockDays;
  const body = lateBody(value);
  const terms: LateTerms = { feeMinor: body.feeDays ? body.feeMinor : null, currency, feeDays: body.feeDays, blockDays: body.blockDays };
  const ready = (!value.fee || (terms.feeMinor && terms.feeDays)) && (!value.block || terms.blockDays);
  const name = coach.trim() || 'you';

  return (
    <div className="lp-fields">
      {signup ? (
        <div className={`fieldset${errors.latePaymentFeeOn ? ' field--error' : ''}`}><div className="label">Late-payment fee</div>
          <Seg label="Late-payment fee" options={['Charge a late-payment fee', 'No late-payment fee']} selected={value.fee === null ? -1 : value.fee ? 0 : 1}
            onSelect={(index) => setFee(index === 0)} />
          {errors.latePaymentFeeOn ? <div className="hint hint--error"><Icon name="alert" size={14} />{errors.latePaymentFeeOn}</div>
            : <div className="hint">{feeSub} Choose one; you can change it any time from your profile.</div>}
        </div>
      ) : <Toggle label="Late-payment fee" on={!!value.fee} sub={feeSub} onToggle={() => setFee(!value.fee)} />}
      {value.fee && <Field label={`Fee amount (${currency})`} value={value.amount} onChange={(amount) => onChange({ ...value, amount })}
        placeholder="e.g. 10.00" error={errors.latePaymentFeeMinor} hint="Charged once per late lesson." />}
      <Toggle label="Pause booking until balance is paid" on={value.block} onToggle={setBlock}
        sub="If a lesson is still unpaid after the number of days you set below, that family can’t book new lessons with you until you mark it paid or waive it. You’ll be asked whether to keep or cancel the lessons they’ve already booked." />
      {value.block && value.ask && (
        <div className={errors.bookingBlockAcknowledged ? 'field--error' : undefined}>
          <Check checked={value.acknowledged} onChange={(acknowledged) => onChange({ ...value, acknowledged })}
            label="I understand that if I cancel a blocked family’s shared lesson inside the notice period, neither family pays that skater’s share of it." />
          {errors.bookingBlockAcknowledged && <div className="hint hint--error"><Icon name="alert" size={14} />{errors.bookingBlockAcknowledged}</div>}
        </div>
      )}
      {(value.fee || value.block) && <Field inputMode="numeric" value={value.days} onChange={(days) => onChange({ ...value, days })} error={daysError}
        label={value.fee && value.block ? 'Days after a lesson ends' : value.fee ? 'Days after a lesson ends, before the fee' : 'Days after a lesson ends, before booking pauses'}
        hint={value.fee && value.block ? 'One number for both: the fee is added and booking pauses on the same night.' : undefined} />}
      {!value.fee && !value.block ? (
        <div className="lp-preview lp-preview--none"><Icon name="info" size={14} /> Both are off, so families see nothing about late payments or blocked booking.</div>
      ) : !ready ? (
        <div className="lp-preview lp-preview--none"><Icon name="info" size={14} /> Fill in the amount and days to see what families are told.</div>
      ) : (
        <div className="lp-preview"><div className="lp-preview__label"><Icon name="info" size={14} /> What families are told</div>
          <p><small>On your booking page</small>“{bookingWarning(name, terms)}”</p>
          <p><small>In the payment reminder, for a lesson today</small>“{reminderWarning(name, terms, today)}”</p></div>
      )}
    </div>
  );
}

export const LATE_NIGHTLY = 'Checked every night at 2 AM Central time. Changing these never changes a fee already added.';
