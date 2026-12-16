/* The late-payment fee on the coach website (Batch 38; FeatureDecriptions/Late-Payment Fee.md, decided by the owner
   2026-12-14; spec docs/specs/mvp/late-payment-fee.md; ADR-035 d1–d3).
   - Settings, at sign-up and on Profile → Payments: the fee's own switch, amount and days, beside the booking block's
     switch and days (Prevent Booking.md d22–d26; the block itself is Batch 39, but its two settings are saved here so the
     shared days field works from the start). Sign-up makes the coach choose the fee, with nothing picked (d14); the block
     is on by default, at 1 day. With both on, one days field serves both (d25). Switched off, a setting has no amount or
     days; switched back on, the fee's amount starts blank and its days follow the block's if the block is on (d26).
   - Payments: a late lesson is owed as one amount, shown split out, "$60.00 ($50.00 + $10.00 late-payment fee)" (d27,
     d29), with "Waive $10 fee" beside it, which asks first and can't be undone (d28, d34, d42).
   - The financial page: a paid lesson's fee is in gross and in its own "Late Payment fee" column (d30, d31, d43); see
     screens-money-profile.js.
   Fees are added by a run at 2 AM Central time (d32, d41), so in the samples (today is Wed, Oct 14) a lesson on or
   before Oct 6 left unpaid has its fee, and one from Oct 9 doesn't yet.
   Field error wording is this design's proposal: the spec leaves it open (scenario 1.3). */

/* ================= amounts ================= */
const lpHasFee = p => !!(p && p.fee && !p.feeWaived);
/** What a lesson is owed at: its price, plus its late-payment fee unless the fee was waived alone. */
const lpOwed = p => p.price + (lpHasFee(p) ? p.fee : 0);
/** Totals keep the page's whole-dollar style unless a fee brings cents. */
const lpMoney = n => n % 1 ? money2(n) : money(n);
/** For a dialog: "$60.00 ($50.00 + $10.00 late-payment fee)", or the plain price. */
const lpAmountText = p => lpHasFee(p) ? feeSplit(p.price, p.fee) : p.fee ? money2(p.price) : money(p.price);
/** The Amount cell on Payments. */
function lpAmountCell(l) {
  if (!l.fee) return money(l.price);
  if (l.feeWaived) return `${money2(l.price)}<small class="mp-sub">${money2(l.fee)} late-payment fee waived</small>`;
  const waive = l.pay === 'UNPAID' && !mpViewOnly(l)
    ? `<a class="link lp-waive" data-act="lpWaiveAsk" data-arg='${esc(JSON.stringify([l.id, l.k]))}'>Waive ${moneyShort(l.fee)} fee</a>` : '';
  return `<b>${money2(l.price + l.fee)}</b><small class="mp-sub">(${money2(l.price)} + ${money2(l.fee)} late-payment fee)</small>${waive}`;
}
const lpPaymentsNote = () => state.ui.pay && state.ui.pay.lateFees
  ? ` A late-payment fee is added once to a lesson still unpaid ${plural(+state.profile.lpf.feeDays || 7, 'day')} after it ends, at 2 AM Central time; marking the lesson paid settles both.` : '';

/* Waiving the fee alone (d34, d42): always asks, and can't be undone. */
MODALS.lpWaiveFee = m => {
  const l = mpLesson(m.id), p = mpPart(m.id, m.k), first = student(p.sid).name.split(' ')[0];
  return `<div class="dialog__icon dialog__icon--danger">${ic('alert', 22)}</div>
    <h2 class="h2">Waive the ${money2(p.fee)} late-payment fee?</h2>
    <div class="dialog__what"><b>${esc(student(p.sid).name)}</b><span>${dDow(l.iso)} · ${fmtT(l.t)} · ${feeSplit(p.price, p.fee)}</span></div>
    <p class="fine">${esc(first)}’s lesson will still be owed at ${money2(p.price)}.<br>This can’t be undone.</p>
    <div class="dialog__actions">${B('Go back', 'secondary', 'closeModal')}${B('Waive fee', 'danger', 'lpWaiveFee')}</div>`;
};
Object.assign(ACTIONS, {
  lpWaiveAsk(id, k = -1) { state.modal = { kind: 'lpWaiveFee', id, k }; },
  lpWaiveFee() {
    const m = state.modal, l = mpLesson(m.id), p = mpPart(m.id, m.k); if (!p) return;
    p.feeWaived = true; state.modal = null;
    state.flash = `${student(p.sid).name}, ${dShort(l.iso)}: late-payment fee waived. Still owed at ${money2(p.price)}.`;
  },
});

/* ================= settings ================= */
const LP_BLANK = () => ({ fee: null, amt: '', feeDays: '', block: true, blockDays: '1' });
/** The reminder email's sentence for a lesson ending today (Late-Payment Fee.md d22, d24; Prevent Booking.md d24). */
function lpReminderWarning(first, o) {
  const fee = o.fee && +o.amt > 0 && +o.feeDays > 0, days = +(o.fee ? o.feeDays : o.blockDays), block = o.block && days > 0;
  if (!fee && !block) return '';
  const on = dDow(addDays(TODAY, days));
  if (fee) return `If this is still unpaid on ${on}, a ${moneyShort(o.amt)} late-payment fee will be added${block ? ` and booking with ${first} will pause until it’s paid` : ''}.`;
  return `If this is still unpaid on ${on}, booking with ${first} will pause until it’s paid.`;
}
/** The fee and block settings, bound to `base` (auth.lpf at sign-up, profile.lpf on the profile). */
function lpFields(base, signup) {
  const o = getPath(base), err = (state.ui.lpErr || {})[base] || {}, cur = state.profile.currency, pre = signup ? 'su-lp' : 'pf-lp';
  const feeSub = 'Added once to a lesson that’s still unpaid after the number of days you set below. The family pays it with the lesson; you can waive the fee alone.';
  const feeCtl = signup
    ? `<div class="fieldset lp-choose${err.fee ? ' field--error' : ''}"><div class="label">Late-payment fee</div>
        ${SEG(['Charge a late-payment fee', 'No late-payment fee'], o.fee === true ? 0 : o.fee === false ? 1 : -1, 'lpFeePick', [base], { block: true })}
        <div class="hint${err.fee ? ' hint--error' : ''}">${err.fee ? ic('alert', 14) + err.fee : `${feeSub} Choose one; you can change it any time from your profile.`}</div></div>`
    : TOG('Late-payment fee', !!o.fee, feeSub, 'lpFeeToggle', [base]);
  const amt = o.fee ? INP(`${pre}-amt`, `Fee amount (${cur})`, `${base}.amt`, { placeholder: 'e.g. 10.00', error: err.amt || '', hint: signup ? 'Charged once per late lesson, in full, to each late family in a shared lesson.' : 'Charged once per late lesson.' }) : '';
  const blockCtl = TOG('Pause booking until balance is paid', !!o.block,
    'If a lesson is still unpaid after the number of days you set below, that family can’t book new lessons with you until you mark it paid or waive it. You’ll be asked whether to keep or cancel the lessons they’ve already booked.', 'lpBlockToggle', [base]);
  const both = o.fee && o.block;
  const days = both ? INP(`${pre}-days`, 'Days after a lesson ends', `${base}.feeDays`, { type: 'number', error: err.days || '', hint: 'One number for both: the fee is added and booking pauses on the same night.' })
    : o.fee ? INP(`${pre}-days`, 'Days after a lesson ends, before the fee', `${base}.feeDays`, { type: 'number', error: err.days || '' })
    : o.block ? INP(`${pre}-days`, 'Days after a lesson ends, before booking pauses', `${base}.blockDays`, { type: 'number', error: err.days || '' })
    : '';
  const first = state.profile.first, book = latePayWarning(first, o), mail = lpReminderWarning(first, o);
  const preview = book ? `<div class="lp-preview"><div class="lp-preview__label">${ic('info', 14)} What families are told</div>
      <p><small>On your booking page</small>“${esc(book)}”</p>
      ${mail ? `<p><small>In the payment reminder, for a lesson today</small>“${esc(mail)}”</p>` : ''}</div>`
    : o.fee || o.block ? `<div class="lp-preview lp-preview--none">${ic('info', 14)} Fill in the amount and days to see what families are told.</div>`
    : `<div class="lp-preview lp-preview--none">${ic('info', 14)} Both are off, so families see nothing about late payments.</div>`;
  return `<div class="lp-fields">${feeCtl}${amt}${blockCtl}${days}${preview}</div>`;
}
const lpNightly = 'Checked every night at 2 AM Central time. Changing these never changes a fee already added; you can waive one on Payments.';
function lpSignupSection() {
  state.auth.lpf ??= LP_BLANK();
  return `<div class="fieldset lp-signup"><hr class="hr"><h2 class="lp-head">Late payments</h2>${lpFields('auth.lpf', true)}<div class="hint">${lpNightly}</div></div>`;
}
const lpProfileCard = () => card(`${lpFields('profile.lpf', false)}<div class="card__note">${ic('clock', 14)} ${lpNightly}</div>`,
  { title: 'Late payments', sub: 'A fee for lessons left unpaid, and pausing new bookings until they’re paid. Families are told before either applies.' });

/** On and off, keeping d26's rules: a switched-off setting has no amount or days. */
function lpSetFee(o, on) {
  if (on && !o.fee) { o.amt = ''; o.feeDays = o.block ? o.blockDays : ''; }
  if (!on && o.fee) { if (o.block) o.blockDays = o.feeDays; o.amt = ''; o.feeDays = ''; }
  o.fee = on;
}
/** '' when fine, else the errors by field (d33; scenario 1.3). */
function lpCheck(o) {
  const e = {};
  if (o.fee === null) e.fee = 'Choose whether to charge a late-payment fee.';
  if (o.fee && !(+o.amt > 0)) e.amt = `Enter an amount above ${money2(0)}.`;
  const d = o.fee ? o.feeDays : o.block ? o.blockDays : '1';
  if (!(+d >= 1)) e.days = 'Enter at least 1 day.';
  return Object.keys(e).length ? e : null;
}
const lpValidate = base => {
  const e = lpCheck(getPath(base)), all = (state.ui.lpErr ??= {});
  if (e) all[base] = e; else delete all[base];
  if (!e) { const o = getPath(base); if (o.fee && o.block) o.blockDays = o.feeDays; }
  return !e;
};
const lpBaseSignupNext = ACTIONS.signupNext, lpBaseSave = ACTIONS.mpSave;
Object.assign(ACTIONS, {
  lpFeePick(base, i) { lpSetFee(getPath(base), i === 0); },
  lpFeeToggle(base) { const o = getPath(base); lpSetFee(o, !o.fee); },
  lpBlockToggle(base) {
    const o = getPath(base);
    if (o.block) { o.blockDays = ''; o.block = false; return; }
    o.blockDays = o.fee ? o.feeDays : '1'; o.block = true;
  },
  signupNext() {
    if ((state.auth.signup || 0) === 2 && !lpValidate('auth.lpf')) { state.flash = 'Check the late-payment settings.'; return; }
    lpBaseSignupNext();
  },
  mpSave() {
    if (state.screen === 'profile-payments' && !lpValidate('profile.lpf')) { state.flash = 'Nothing saved. Check the late-payment settings.'; return; }
    lpBaseSave();
  },
});

/* ================= presets ================= */
/** Every lesson unpaid by Oct 6 has its $10 fee (added by the 2 AM run after its 7 days). */
const withLateFees = (st, extra) => {
  for (const l of st.lessons) for (const p of skatersIn(l)) {
    if (isPast(l) && l.iso <= '2026-10-06' && ['CHECKED_IN', 'NO_SHOW'].includes(p.status) && p.pay === 'UNPAID') p.ref.fee = 10;
  }
  if (extra) {
    const b33 = st.lessons.find(l => l.id === 'b33'); b33.fee = 10; b33.paidBy = 'VENMO'; b33.paidAt = '2026-10-12';   // paid after it went late
    const b39 = st.lessons.find(l => l.id === 'b39'); b39.feeWaived = true;                                         // fee waived alone
  }
  st.ui.pay = { ...(st.ui.pay || {}), lateFees: true };
};
const lpSignup = (st, lpf, err) => { st.screen = 'signup'; st.auth.signup = 2; st.auth.bizSame = false; st.auth.lpf = { ...LP_BLANK(), ...lpf }; if (err) st.ui.lpErr = { 'auth.lpf': err }; };
const lpProfile = (st, lpf, err) => { st.screen = 'profile-payments'; st.profile.lpf = { ...st.profile.lpf, ...lpf }; if (err) st.ui.lpErr = { 'profile.lpf': err }; };
PRESETS.push(
  { id: 'CoachSignupLateUnchosen', file: 'signup-3-business-late-unchosen', group: 'Sign up', title: '3 · Business details — late-payment fee not chosen', note: 'New 2026-12-16 (Batch 38; Late-Payment Fee.md d2, d14). Sign-up asks about late payments with nothing picked for the fee: here Dana pressed Save and continue without choosing, so it asks again. Pausing booking (Batch 39’s block) is on by default, at 1 day (Prevent Booking.md d22). The error wording is this design’s proposal; the spec leaves it open.', setup: st => lpSignup(st, {}, { fee: 'Choose whether to charge a late-payment fee.' }) },
  { id: 'CoachSignupLateOn', file: 'signup-3-business-late-on', group: 'Sign up', title: '3 · Business details — late-payment fee on', note: 'New 2026-12-16 (Batch 38; d2, d3, d25, d26). Dana chose to charge a fee: its amount starts blank and its days follow the block’s 1 day, so with both on there is one days field for both. Below, the exact sentences families will see on the booking page and in a payment reminder (d21, d22).', setup: st => lpSignup(st, { fee: true, amt: '10', feeDays: '1', blockDays: '1' }) },
  { id: 'CoachProfileLateFeeOnly', file: 'profile-payments-late-fee-only', group: 'Profile', title: 'Profile — late-payment fee on, booking not paused', note: 'New 2026-12-16 (Batch 38; d24, d26). With pausing switched off, the fee keeps its own days field, at 7. The booking-page and reminder sentences drop the pause clause.', setup: st => lpProfile(st, { block: false, blockDays: '' }) },
  { id: 'CoachProfileLateFeeOff', file: 'profile-payments-late-fee-off', group: 'Profile', title: 'Profile — late-payment fee off', note: 'New 2026-12-16 (Batch 38; d26; Prevent Booking.md d23, d28). Switched off, the fee has no amount or days, and the block keeps its own days field. Switching the fee back on starts its amount blank and its days at the block’s.', setup: st => lpProfile(st, { fee: false, amt: '', feeDays: '' }) },
  { id: 'CoachProfileLateRefused', file: 'profile-payments-late-refused', group: 'Profile', title: 'Profile — a $0 fee refused', note: 'New 2026-12-16 (Batch 38; d33, scenario 1.3). An amount of $0.00, 0 days, or either left blank is refused, and nothing is saved. BladeBook sets no maximum (d15). The wording is this design’s proposal.', setup: st => lpProfile(st, { amt: '0', feeDays: '' }, { amt: 'Enter an amount above $0.00.', days: 'Enter at least 1 day.' }) },
  { id: 'CoachPaymentsLateFee', file: 'payments-late-fee', group: 'Payments', title: 'Payments — lessons with a late-payment fee', note: 'New 2026-12-16 (Batch 38; d27, d29, d42). Every lesson still unpaid 7 days after it ended has had its $10 fee added by the 2 AM run: one amount, shown split out, with Waive $10 fee beside it. Lessons from Oct 9 on aren’t late yet. Mark paid settles the lesson and its fee together; Waive waives both.', setup: st => { st.screen = 'payments'; st.ui.pay = { from: '2026-09-01', to: '2026-10-14', filter: 0 }; withLateFees(st); } },
  { id: 'CoachPaymentsWaiveFee', file: 'payments-waive-fee', group: 'Payments', title: 'Payments — waive the late-payment fee alone', note: 'New 2026-12-16 (Batch 38; d28, d34, d42, scenario 3.4). Waive $10 fee asks first, in the owner’s words, and can’t be undone. The lesson stays owed at its own price.', setup: st => { st.screen = 'payments'; st.ui.pay = { from: '2026-09-01', to: '2026-10-14', filter: 0 }; withLateFees(st); st.modal = { kind: 'lpWaiveFee', id: 'b25', k: -1 }; } },
  { id: 'CoachPaymentsLateFeeAll', file: 'payments-late-fee-all', group: 'Payments', title: 'Payments — all, a fee paid and a fee waived', note: 'New 2026-12-16 (Batch 38; d27, d28, d39). The All view: Mia’s Sep 28 lesson was paid at $60.00 with its fee (Undo brings back the whole $60.00), and Owen’s Sep 30 lesson had its fee waived alone, so it’s owed at $50.00 for good.', setup: st => { st.screen = 'payments'; st.ui.pay = { from: '2026-09-21', to: '2026-10-14', filter: 1 }; withLateFees(st, true); } },
  { id: 'CoachFinancesLateFee', file: 'finances-late-fee', group: 'Payments', title: 'Financial summary — late-payment fees', note: 'New 2026-12-16 (Batch 38; d8, d30, d31, d43). A paid lesson’s fee is counted in gross, and shown on its own in the Late Payment fee column; a fee waived alone isn’t counted. The download gains the same column.', setup: st => { st.screen = 'finances'; withLateFees(st, true); } },
);
