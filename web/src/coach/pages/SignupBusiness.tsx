/** Sign-up step 3, "How families reach you" (design: signup-3-business, signup-3-business-same). */
import { useState, type FormEvent } from 'react';
import { ApiError } from '../../shared/api/client';
import { Badge, Banner, Button, Card, Field, Help, PhoneField, Seg, Select, TextArea } from '../../shared/components/harbor';
import { todayIn } from '../../shared/logic/schedule';
import { TIMEZONES } from '../../shared/logic/timezones';
import type { CoachApi, PaymentType, PaymentTypeName, Profile } from '../api';
import { LATE_NIGHTLY, LatePaymentFields, NEW_COACH, lateBody, lateErrors, type LateForm } from '../components/LatePaymentFields';
import { allTypes, PaymentTypeRows } from '../components/PaymentTypeRows';
import { WizardShell } from '../components/Shells';
import { AgreeBox, NOT_AGREED } from '../../shared/legal/Legal';
import { savedAcceptance, savedNames } from './SignIn';

export function fieldErrors(err: unknown): Record<string, string> {
  return err instanceof ApiError && err.field ? { [err.field]: err.message } : {};
}

export function payErrors(errors: Record<string, string>): Partial<Record<PaymentTypeName, string>> {
  return { VENMO: errors.venmoHandle, CASHAPP: errors.cashappHandle, PAYPAL: errors.paypalHandle };
}

/**
 * {@code onDone(profile, note)}: the profile is saved. {@code note}: saved, but something after it didn't happen (its
 * confirmation email wasn't sent), for Today to say; Today offers Resend.
 */
export function SignupBusiness({ api, loginEmail, addedSide, onDone }: {
  api: CoachApi;
  loginEmail: string;
  /** A family who just added the coach side (Batch 33; design: signup-from-family): their login email is already verified. */
  addedSide?: boolean;
  onDone: (profile: Profile, note?: string) => void;
}) {
  const names = savedNames();
  const [firstName, setFirst] = useState(names.firstName);
  const [lastName, setLast] = useState(names.lastName);
  const [useLogin, setUseLogin] = useState(false);
  const [businessEmail, setBusinessEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [timezone, setTimezone] = useState('America/Chicago') // Central by default (owner, 2026-11-08);
  const [currency, setCurrency] = useState<'USD' | 'CAD'>('USD');
  const [instructions, setInstructions] = useState('');
  const [types, setTypes] = useState<PaymentType[]>(allTypes());
  const [late, setLate] = useState<LateForm>(NEW_COACH);
  // Agreed on step 1 in this tab; otherwise the same box is asked here.
  const [accepted, setAccepted] = useState(() => savedAcceptance(loginEmail));
  const [askToAgree, setAskToAgree] = useState(!accepted);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const lateProblems = lateErrors(late);
    const problems = accepted ? lateProblems : { ...lateProblems, acceptance: NOT_AGREED };
    if (Object.keys(problems).length || !accepted) { setErrors(problems); return; }
    setBusy(true);
    setErrors({});
    setError('');
    try {
      onDone(await api.signup({
        firstName, lastName, useLoginEmail: useLogin, businessEmail: useLogin ? null : businessEmail,
        phone, coachTimezone: timezone, currency, paymentInstructions: instructions, paymentTypes: types, latePayments: lateBody(late), acceptance: accepted,
      }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // The profile is saved: its email couldn't be sent, or this is a second send after a lost answer ("already set
        // up"). Either way carry on with the profile as it is.
        try {
          const profile = await api.profile();
          onDone(profile, /already set up/i.test(err.message) ? undefined : err.message);
          return;
        } catch { /* say the 409's own words below */ }
      }
      const refused = fieldErrors(err);
      setErrors(refused);
      if (refused.acceptance) { setAccepted(null); setAskToAgree(true); }
      if (!Object.keys(refused).length) setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // Names are asked for at step 1, which Cognito owns; until it exists they're editable here.
  const needNames = !names.firstName || !names.lastName || errors.firstName || errors.lastName;

  // The button stays off until every box the server requires has something in it; the server still checks the format.
  const filledIn = (text: string | null) => !!text?.trim();
  const handlesFilled = types.every((paymentType) => paymentType.type === 'CASH' || !paymentType.on || filledIn(paymentType.handle));
  const requiredFilled = filledIn(firstName) && filledIn(lastName) && (useLogin || filledIn(businessEmail))
    && filledIn(phone) && handlesFilled;

  return (
    <WizardShell step={2} aside={
      <Help title="Why a business email?">
        It’s the only address families see. Emails go out as “{firstName || 'You'} {lastName} via BladeBook” and replies
        come to you. Your login email stays private unless you choose it here.
      </Help>}>
      {addedSide && (
        <Banner tone="success" title="Your login email is already verified">
          It’s the one you use on your family website. Now tell families how to reach and pay you.
        </Banner>
      )}
      <Card>
        <form onSubmit={submit} noValidate>
          <h1 className="h1">How families reach you</h1>
          <p className="lede">You can change any of this later from your profile.</p>
          {error && <Banner tone="danger">{error}</Banner>}
          {Object.keys(errors).length > 0 && <Banner tone="danger">Check the field marked below.</Banner>}
          {needNames && (
            <div className="grid2">
              <Field label="First name" value={firstName} onChange={setFirst} error={errors.firstName} />
              <Field label="Last name" value={lastName} onChange={setLast} error={errors.lastName} />
            </div>
          )}
          <div className="fieldset">
            <div className="label" id="biz-label">Business email</div>
            <Seg label="Business email" options={['Use my login email', 'Use a different email']} selected={useLogin ? 0 : 1}
              onSelect={(index) => setUseLogin(index === 0)} />
            {useLogin ? (
              <>
                <div className="input input--readonly"><span className="input__val">{loginEmail}</span><Badge tone="success" icon="check">Verified</Badge></div>
                <div className="hint">Same as your login email, so no extra check is needed.</div>
              </>
            ) : (
              <Field label="Business email address" type="email" value={businessEmail} onChange={setBusinessEmail}
                error={errors.businessEmail} hint="We’ll send a confirmation link to this address." autoComplete="email" />
            )}
          </div>
          <div className="grid2">
            <PhoneField label="Phone" value={phone} onChange={setPhone} error={errors.phone} autoComplete="tel"
              hint="Families see it only if you switch it on in your profile." />
            <Select label="Time zone" value={timezone} onChange={setTimezone} options={TIMEZONES} error={errors.coachTimezone} />
          </div>
          <div className="fieldset">
            <div className="label">Currency</div>
            <Seg label="Currency" options={['USD', 'CAD']} selected={currency === 'USD' ? 0 : 1} onSelect={(index) => setCurrency(index === 0 ? 'USD' : 'CAD')} />
            <div className="hint">Chosen once. Every lesson is priced in it.</div>
          </div>
          <TextArea label="How families pay you" value={instructions} onChange={setInstructions} error={errors.paymentInstructions}
            intro="The below text is included in payment reminder emails."
            hint="BladeBook doesn’t take payments itself." />
          <div className="fieldset">
            <div className="label">Payment types <span className="label__opt">Optional</span></div>
            <PaymentTypeRows value={types} onChange={setTypes} kept={new Set()} errors={payErrors(errors)} />
            <div className="hint">Switch on each way families can pay you. You can change these any time from your profile.</div>
          </div>
          <Banner tone="warning" title="Check your handles before you save">
            BladeBook doesn’t verify payment handles and isn’t responsible for payments sent to an incorrect one.
          </Banner>
          <div className="fieldset lp-signup"><hr className="hr" /><h2 className="lp-head">Late payments</h2>
            <LatePaymentFields signup value={late} onChange={setLate} errors={errors} coach={firstName} currency={currency} today={todayIn(timezone)} />
            <div className="hint">{LATE_NIGHTLY}</div></div>
          {Object.keys(lateErrors(late)).some((field) => errors[field]) && <Banner tone="danger">Check the late-payment settings.</Banner>}
          {askToAgree && <AgreeBox side="coach" accepted={accepted} onChange={setAccepted} error={accepted ? undefined : errors.acceptance} />}
          <Button type="submit" block lg disabled={busy || !requiredFilled}>{useLogin ? 'Finish setup' : 'Save and continue'}</Button>
        </form>
      </Card>
    </WizardShell>
  );
}
