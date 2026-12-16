/* Payments: the family's Pay page (Batch 34; FeatureDecriptions/Family Pay Buttons.md, owner 2026-12-03).
   Replaces the Phase 2 Payments page and joins the top navigation. One section per coach, each with its own total and
   Pay button. Lessons owed or pending have a checkbox, unticked to start; ticking adds to that coach's total.
   Pay shows the payment types the coach has turned on: an app opens with the amount filled in, and Cash or Other just
   saves. Either way each ticked lesson is reported paid (reportedAsPaid, reportedVia, reportedPaidAt); only the
   coach's confirmation marks it paid. A report can be undone for a month after the lesson, until the coach confirms.
   Static designs with fixed sample rows (today is Wed, Oct 14). */

/* Sample rows. st: OWED, PENDING (not started yet, or attendance not recorded), REPORTED, PAID, WAIVED. */
const PAY_ROWS = {
  dana: [
    { id: 'd1', who: 'Mia', iso: '2026-10-14', t: 390, price: 50, st: 'OWED', sub: 'Present' },
    { id: 'd2', who: 'Mia', iso: '2026-10-14', t: 1050, price: 50, st: 'PENDING', sub: 'Later today' },
    { id: 'd3', who: 'Noah', iso: '2026-10-12', t: 960, price: 50, st: 'PENDING', sub: 'Attendance not recorded yet' },
    { id: 'd4', who: 'Noah', iso: '2026-10-09', t: 960, price: 50, st: 'OWED', sub: 'Cancelled late' },
    { id: 'd5', who: 'Mia', iso: '2026-10-07', t: 390, price: 50, st: 'OWED', sub: 'No-show' },
    { id: 'd6', who: 'Mia', iso: '2026-10-05', t: 390, price: 50, st: 'REPORTED', via: 'Cash App', at: 'Oct 6' },
    { id: 'd7', who: 'Noah', iso: '2026-10-02', t: 960, price: 50, st: 'PAID' },
    { id: 'd8', who: 'Mia', iso: '2026-09-30', t: 390, price: 50, st: 'WAIVED' },
  ],
  ben: [
    { id: 'b1', who: 'Noah', iso: '2026-10-10', t: 540, price: 60, st: 'OWED', sub: 'Present' },
    { id: 'b2', who: 'Mia', iso: '2026-10-03', t: 540, price: 60, st: 'PAID' },
  ],
};
const PAY_COACHES = [
  { key: 'dana', name: 'Dana', full: 'Dana Whitfield', cur: 'USD', notice: 24,
    apps: [['Venmo', '@dana-skates'], ['PayPal', 'paypal.me/danaskates'], ['Cash App', '$DanaWhitfield']], cash: true,
    instructions: 'Please pay within a week of the lesson. Cash is fine at the rink.' },
  { key: 'ben', name: 'Ben', full: 'Ben Ortiz', cur: 'USD', notice: 48, apps: [['Venmo', '@ben-power']], cash: true,
    instructions: 'Venmo or cash, by the end of the month.' },
];
/* The Canadian-dollar sample: a coach charging CAD. Venmo and Cash App are US-only, so they aren't offered. */
const PAY_CAD = { key: 'elise', name: 'Élise', full: 'Élise Tremblay', cur: 'CAD', notice: 24,
  apps: [['PayPal', 'paypal.me/elisetremblay'], ['Venmo', '@elise-t'], ['Cash App', '$EliseT']], cash: true,
  instructions: 'Interac e-transfer to elise.skates@example.com, PayPal, or cash.' };
const US_ONLY = ['Venmo', 'Cash App'];

const payUi = () => (state.ui.payPage ??= { ticked: [], reported: [], from: '' });
const payMoney = (n, cur) => cur === 'CAD' ? `CA$${n}` : n % 1 ? money2(n) : money(n);
const payable = r => r.st === 'OWED' || r.st === 'PENDING';
const payStatus = r => r.st === 'OWED' ? badge('Owed', 'warning') : r.st === 'PENDING' ? badge('Pending', 'neutral', 'clock')
  : r.st === 'REPORTED' ? badge('Reported paid', 'primary', 'check') : r.st === 'PAID' ? badge('Paid', 'success', 'check') : badge('Waived', 'neutral');
const payRowsFor = c => payLateRows(c, PAY_ROWS[c.key] || []).map(r => payUi().reported.includes(r.id) ? { ...r, st: 'REPORTED', via: payUi().via, at: 'Oct 14' } : r);
/** What a lesson is owed at: its price plus any late-payment fee (Batch 38; Late-Payment Fee.md d27). */
const payAmt = r => r.price + (r.fee || 0);

function payRow(r, c) {
  const ticked = payUi().ticked.includes(r.id);
  const sub = r.st === 'REPORTED' ? `${esc(r.via)} · ${r.at} · <a class="link" data-act="payUndo" data-arg='${esc(JSON.stringify([r.id]))}'>Undo</a>`
    : r.st === 'PAID' ? `Coach ${esc(c.name)} marked it paid` : r.st === 'WAIVED' ? `Coach ${esc(c.name)} waived it` : esc(r.sub || '');
  return `<div class="pay-row${payable(r) ? '' : ' pay-row--done'}${ticked ? ' is-on' : ''}">
    <span class="pay-row__tick">${payable(r) ? `<input type="checkbox" class="check__input" aria-label="Pay for ${esc(r.who)}’s lesson on ${dDow(r.iso)}"${ticked ? ' checked' : ''} data-act="payTick" data-arg='${esc(JSON.stringify([r.id]))}'>` : ''}</span>
    <span class="pay-row__main"><b>${esc(r.who)} · ${dDow(r.iso)} · ${fmtT(r.t)}</b><small>${sub}</small>${payFeeLine(r, c)}</span>
    <span class="pay-row__status">${payStatus(r)}</span>
    <span class="pay-row__amt money">${payAmtCell(r, c)}</span>
  </div>`;
}

function paySection(c) {
  const rows = payRowsFor(c), open = rows.filter(payable), done = rows.filter(r => !payable(r));
  const ticked = open.filter(r => payUi().ticked.includes(r.id)), total = ticked.reduce((s, r) => s + payAmt(r), 0);
  const owed = rows.filter(r => r.st === 'OWED').reduce((s, r) => s + payAmt(r), 0);
  return card(`
    <div class="pay-sec__head"><div>${avatar(initials(c.full), '')}<div><h2 class="h2">Coach ${esc(c.full)}</h2>
      <small class="muted">Owed ${payMoney(owed, c.cur)}${rows.some(r => r.st === 'PENDING') ? ' · plus pending' : ''} · ${c.notice}-hour notice period</small></div></div></div>
    ${open.length ? open.map(r => payRow(r, c)).join('') : `<p class="muted pay-none">Nothing to pay Coach ${esc(c.name)}.</p>`}
    <div class="pay-sec__foot"><span>${ticked.length ? `<b>${plural(ticked.length, 'lesson')} · ${payMoney(total, c.cur)}</b>` : '<span class="muted">Tick the lessons you’re paying for.</span>'}</span>
      ${B(`Pay Coach ${esc(c.name)}${ticked.length ? ` · ${payMoney(total, c.cur)}` : ''}`, 'primary', 'payOpen', { disabled: !ticked.length, args: [c.key] })}</div>
    ${done.length ? `<details class="pay-done" open><summary>Reported, paid and waived · last 90 days</summary>${done.map(r => payRow(r, c)).join('')}<button type="button" class="link pay-older">Show older</button></details>` : ''}`, { cls: 'pay-sec' });
}

SCREENS.payments = () => {
  const u = payUi();
  return shell(`
    ${pageHead('Payments', 'What you owe each coach. You pay them directly; BladeBook only keeps track.')}
    ${u.from ? banner('info', 'From your reminder email', `Mia’s lesson on Wed, Oct 14 at 6:30 AM is ticked. Tick any others you’re paying Coach Dana for too.`) : ''}
    ${PAY_COACHES.map(paySection).join('')}
    <p class="fine">Owed: the lesson happened, or was cancelled inside the notice period. Pending: it hasn’t started yet, or the coach hasn’t recorded attendance. You can pay for either. Lessons from before January 1 last year aren’t listed; ask your coach about those. Reported paid: you told the coach you paid; it shows as paid once they confirm.</p>`, { width: 'wide' });
};

/* ================= Pay: the payment options ================= */
MODALS.payOptions = m => {
  const c = m.cad ? PAY_CAD : PAY_COACHES.find(x => x.key === m.coach);
  const rows = m.cad ? [{ who: 'Mia', iso: '2026-10-13', price: 55 }, { who: 'Mia', iso: '2026-10-06', price: 55 }] : payRowsFor(c).filter(r => payUi().ticked.includes(r.id));
  const total = rows.reduce((s, r) => s + payAmt(r), 0), amt = payMoney(total, c.cur);
  const apps = c.apps.filter(([t]) => c.cur !== 'CAD' || !US_ONLY.includes(t));
  return `
  <h2 class="h2">Pay Coach ${esc(c.name)} ${amt}</h2>
  <p class="fine">${plural(rows.length, 'lesson')}: ${rows.map(r => `${esc(r.who)} ${dShort(r.iso)}`).join(', ')}.</p>
  <div class="pay-apps">${apps.map(([t, h]) => `<button type="button" class="pay-app" data-act="payApp" data-arg='${esc(JSON.stringify([t]))}'>
    <span class="pay-app__name">${esc(t)}</span><span class="pay-app__handle mono">${esc(h)}</span><span class="pay-app__go">Open with ${amt} ${ic('arrowR', 14)}</span></button>`).join('')}</div>
  <div class="pay-other"><div class="label">Paid another way?</div>
    ${c.cash ? CHK('Cash', !!m.cash, 'payOtherTick', ['cash']) : ''}${CHK('Other', !!m.other, 'payOtherTick', ['other'])}
    ${B('Save', 'secondary', 'payApp', { args: [m.cash ? 'Cash' : 'Other'], disabled: !m.cash && !m.other })}</div>
  ${c.instructions ? `<div class="pay-instr">${ic('info', 14)}<span><b>Coach ${esc(c.name)}’s note:</b> ${esc(c.instructions)}</span></div>` : ''}
  <p class="fine">Choosing one tells Coach ${esc(c.name)} you’ve paid for these lessons. They show as paid once Coach ${esc(c.name)} confirms. You can undo it for a month after each lesson.</p>
  <div class="dialog__actions">${B('Cancel', 'secondary', 'closeModal')}</div>`;
};

Object.assign(ACTIONS, {
  payTick(id) { const u = payUi(); u.ticked = u.ticked.includes(id) ? u.ticked.filter(x => x !== id) : [...u.ticked, id]; },
  payOpen(coach) { state.modal = { kind: 'payOptions', coach }; },
  payOtherTick(which) { state.modal[which] = !state.modal[which]; },
  payApp(via) {
    const u = payUi(), c = PAY_COACHES.find(x => x.key === state.modal.coach) || PAY_COACHES[0];
    const ids = payRowsFor(c).filter(r => payable(r) && u.ticked.includes(r.id)).map(r => r.id);
    u.reported = [...u.reported, ...ids]; u.ticked = u.ticked.filter(x => !ids.includes(x)); u.via = via;
    state.modal = null;
    state.flash = `Reported to Coach ${c.name}: ${plural(ids.length, 'lesson')} paid by ${via}.${['Cash', 'Other'].includes(via) ? '' : ` ${via} opened with the amount filled in.`}`;
  },
  payUndo(id) { const u = payUi(); u.reported = u.reported.filter(x => x !== id); state.flash = 'Report taken back. The lesson is owed again.'; },
});

/* ================= presets ================= */
PRESETS.push(
  { id: 'ClientPay', file: 'payments', group: 'Payments', title: 'Payments', note: 'New 2026-12-03 (Batch 34; FeatureDecriptions/Family Pay Buttons.md). In the top navigation. One section per coach with its own total and Pay button. Owed and pending lessons have a checkbox, unticked to start; a lesson that hasn’t started is Pending and can be paid in advance (owner, 2026-12-03); a late cancellation is owed. Reported, paid and waived lessons from the last 90 days are listed below, with Show older; lessons from before January 1 last year aren’t listed (owner, 2026-12-03). Static design with fixed sample rows.', setup: st => { st.screen = 'payments'; } },
  { id: 'ClientPayTicked', file: 'payments-ticked', group: 'Payments', title: 'Payments — lessons ticked', note: 'New 2026-12-03. Two of Coach Dana’s lessons ticked: the total and Pay Coach Dana · $100 appear. Coach Ben’s section is separate.', setup: st => { st.screen = 'payments'; st.ui.payPage = { ticked: ['d1', 'd5'], reported: [] }; } },
  { id: 'ClientPayOptions', file: 'payments-options', group: 'Payments', title: 'Pay — the payment options', note: 'New 2026-12-03. Every payment type Coach Dana turned on. An app opens with the total filled in (no note added, owner 2026-12-03); Cash and Other are checkboxes that just save. Either way the ticked lessons are reported paid the moment it’s chosen; Coach Dana confirms.', setup: st => { st.screen = 'payments'; st.ui.payPage = { ticked: ['d1', 'd5'], reported: [] }; st.modal = { kind: 'payOptions', coach: 'dana' }; } },
  { id: 'ClientPayReported', file: 'payments-reported', group: 'Payments', title: 'Payments — reported paid', note: 'New 2026-12-03. After choosing Venmo: both lessons show Reported paid · Venmo · Undo, until Coach Dana confirms or a month after the lesson.', setup: st => { st.screen = 'payments'; st.ui.payPage = { ticked: [], reported: ['d1', 'd5'], via: 'Venmo' }; st.flash = 'Reported to Coach Dana: 2 lessons paid by Venmo. Venmo opened with the amount filled in.'; } },
  { id: 'ClientPayCad', file: 'payments-options-cad', group: 'Payments', title: 'Pay — a coach charging Canadian dollars', note: 'New 2026-12-03 (owner): Venmo and Cash App work in the US only, so a coach charging CAD offers PayPal, Cash and Other, with their own note. Coach Élise Tremblay is a sample for this page only.', setup: st => { st.screen = 'payments'; st.modal = { kind: 'payOptions', coach: 'elise', cad: true }; } },
  { id: 'ClientPayFromEmail', file: 'payments-from-email', group: 'Payments', title: 'Payments — opened from the reminder email', note: 'New 2026-12-03 (owner, option b). The payment reminder’s Pay Coach Dana button opens this page after log-in, with that lesson ticked; the family can tick others.', setup: st => { st.screen = 'payments'; st.ui.payPage = { ticked: ['d1'], reported: [], from: 'email' }; } },
);
