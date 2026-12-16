/* Cancelled lessons on the coach's Lessons and Payments pages (Batch 36; ADR-015 amended 2026-12-06;
   FeatureDecriptions/Coach lesson list, Coach Payment Section on Dashboard.md).
   Lessons has two tabs sharing its date range (owner, 2026-12-06): Attendance, which lists only lessons that took place,
   and Cancelled, which lists every cancellation in the range, whatever cancelled it (the family, the coach, time off, a
   schedule change), in date order like the attendance list, 50 to a page. A family's cancellation inside the notice
   period is marked Cancelled late: the coach may charge it, on Payments.
   Payments: only late cancellations appear, unpaid at the skater's seat price until the coach marks them paid or
   waives them. Charging is the coach's choice, so the wording stays "may".
   Static designs: the sample cancellations (state.cancels) exist only in this file's presets. */

const CANCEL_BY = { FAMILY: 'By the family', COACH: 'You cancelled it', TIME_OFF: 'Time off', SCHEDULE: 'Schedule change' };
const CANCEL_PAGE = 50;
const cancelsIn = (from, to) => (state.cancels || []).filter(c => c.iso >= from && c.iso <= to);
/** A family's late cancellation, shaped like a Payments row (the lesson it was has gone). */
const mpLateCancels = (from, to) => cancelsIn(from, to).filter(c => c.late)
  .map(c => ({ id: c.id, k: -1, sid: c.sid, status: 'LATE_CANCEL', pay: c.pay, paidBy: c.paidBy, price: c.price, fee: c.fee, feeWaived: c.feeWaived, iso: c.iso, t: c.t, len: c.len, lesson: null, lateCancel: c }));
const lateCancelSub = c => `<small class="mp-sub">Cancelled ${esc(c.at)} · ${esc(c.notice)} notice</small>`;

/** Attendance | Cancelled, beside the date range. */
const lessonsTabs = ui => SEG(['Attendance', `Cancelled · ${cancelsIn(ui.from, ui.to).length}`], ui.tab === 1 ? 1 : 0, 'lesTab');

function cancelRow(c) {
  const s = student(c.sid);
  const right = c.late
    ? `<span class="mp-late-pay">${c.pay === 'WAIVED' ? badge('Waived', 'neutral') : c.pay === 'PAID' ? badge('Paid', 'success', 'check') : `${badge('Unpaid', 'warning')} <a class="link" href="${href('payments')}">Charge or waive on Payments</a>`}</span>`
    : `<span class="mp-cancel-why">${c.by === 'FAMILY' ? `By the family · ${esc(c.notice)} notice` : c.by === 'TIME_OFF' ? `Time off${c.note ? ': ' + esc(c.note) : ''}` : CANCEL_BY[c.by]}<small>Not charged</small></span>`;
  return row(`${avatar(initials(s.name), 'sm')}<div>${rowTitle(`${esc(s.name)}${c.late ? ' ' + badge('Cancelled late', 'danger', 'x') : ''}`,
    `${dDow(c.iso)} · ${fmtT(c.t)} · ${c.len} min${s.rel !== 'Self' ? ' · ' + esc(s.client) : ''}`)}${c.late ? lateCancelSub(c) : `<small class="mp-sub">Cancelled ${esc(c.at)}</small>`}</div>`,
    right, { cls: c.late ? 'row--late' : 'row--cancelled' });
}

/** The Cancelled tab: every cancellation in the range, in date order, 50 to a page. */
function lessonsCancelledTab(from, to, page) {
  const all = cancelsIn(from, to).sort((a, b) => a.iso.localeCompare(b.iso) || a.t - b.t);
  const pages = Math.max(1, Math.ceil(all.length / CANCEL_PAGE)), p = Math.min(page, pages - 1);
  const shown = all.slice(p * CANCEL_PAGE, (p + 1) * CANCEL_PAGE), late = all.filter(c => c.late).length;
  const pager = all.length > CANCEL_PAGE ? `<div class="mp-pager"><span>${p * CANCEL_PAGE + 1}–${p * CANCEL_PAGE + shown.length} of ${all.length}</span>
    <span class="mp-pager__btns">${B('Previous', 'secondary', 'lesPage', { sm: true, icon: 'arrowL', disabled: p === 0, args: [p - 1] })}<span class="muted">Page ${p + 1} of ${pages}</span>${B('Next', 'secondary', 'lesPage', { sm: true, iconR: 'arrowR', disabled: p >= pages - 1, args: [p + 1] })}</span></div>` : '';
  return card((shown.map(cancelRow).join('') || mpEmpty('calendar', 'Nothing cancelled in this range', 'Every cancelled lesson in the range is listed here, whatever cancelled it.')) + pager,
    { title: plural(all.length, 'cancelled lesson'), sub: `${dFull(from)} – ${dFull(to)}${late ? ` · ${late} cancelled late, which you may charge on Payments` : ''} · the rest are never charged`, pad: false });
}

Object.assign(ACTIONS, {
  lesTab(i) { const u = state.ui.lessons; u.tab = i; u.page = 0; },
  lesPage(n) { state.ui.lessons.page = n; },
});

/* ================= presets ================= */
const CANCEL_SAMPLE = [
  { id: 'c1', sid: 's2', iso: '2026-10-09', t: 960, len: 30, price: 50, by: 'FAMILY', late: true, at: 'Thu, Oct 8, 7:10 PM', notice: '21 hours’', pay: 'UNPAID' },
  { id: 'c2', sid: 's4', iso: '2026-10-12', t: 360, len: 30, price: 50, by: 'FAMILY', late: false, at: 'Fri, Oct 9, 8:00 AM', notice: '3 days’' },
  { id: 'c3', sid: 's6', iso: '2026-10-07', t: 900, len: 60, price: 80, by: 'COACH', late: false, at: 'Mon, Oct 5, 9:30 AM' },
  { id: 'c4', sid: 's5', iso: '2026-10-13', t: 600, len: 30, price: 50, by: 'TIME_OFF', late: false, at: 'Wed, Oct 7, 6:15 PM', note: 'Oct 13' },
  { id: 'c5', sid: 's3', iso: '2026-10-10', t: 540, len: 30, price: 50, by: 'SCHEDULE', late: false, at: 'Tue, Oct 6, 8:40 PM' },
  { id: 'c6', sid: 's7', iso: '2026-09-28', t: 630, len: 30, price: 50, by: 'FAMILY', late: true, at: 'Mon, Sep 28, 6:00 AM', notice: '4 hours’', pay: 'WAIVED' },
];
const withCancels = st => { st.cancels = CANCEL_SAMPLE.map(c => ({ ...c })); };
/** A season with two weeks of time off: 64 cancellations, so the list runs to two pages. */
const withManyCancels = st => {
  withCancels(st);
  const kids = ['s1', 's2', 's3', 's4', 's5', 's6', 's7'], times = [360, 390, 420, 540, 600, 900, 960];
  let n = 0;
  for (const [from, label] of [['2026-09-14', 'Sep 14–18'], ['2026-10-19', 'Oct 19–23']]) {
    for (let d = 0; d < 5; d++) {
      const iso = new Date(Date.parse(from + 'T12:00:00Z') + d * 864e5).toISOString().slice(0, 10);
      for (let k = 0; k < (d === 4 ? 1 : 7); k++, n++) st.cancels.push({ id: `m${n}`, sid: kids[(k + d) % 7], iso, t: times[k], len: 30, price: 50, by: 'TIME_OFF', late: false, at: from === '2026-09-14' ? 'Tue, Sep 1, 9:00 AM' : 'Mon, Oct 5, 9:00 AM', note: label });
    }
  }
};
PRESETS.push(
  { id: 'CoachLessonsCancelled', file: 'lessons-cancelled', group: 'Lessons', title: 'Lessons — Cancelled tab', note: 'New 2026-12-06 (Batch 36; owner): Lessons has two tabs sharing the date range. Attendance lists only lessons that took place; Cancelled lists every cancellation in the range, whatever cancelled it, in date order. Noah’s Oct 9 lesson, cancelled by his family with 21 hours’ notice, is marked Cancelled late, unpaid, with a link to Payments; the others were cancelled in time by the family (Sam), the coach (Priya), time off (Leo) or a schedule change (Ella), and are never charged. Static design.', setup: st => { st.screen = 'lessons'; st.ui.lessons = { from: '2026-10-05', to: '2026-10-14', tab: 1 }; withCancels(st); } },
  { id: 'CoachLessonsCancelledMany', file: 'lessons-cancelled-pages', group: 'Lessons', title: 'Lessons — Cancelled tab, more than 50', note: 'New 2026-12-06 (owner): over 50 cancellations in the range are shown 50 to a page, with Previous and Next. Here Sep 1 to Oct 31 holds two weeks of time off and the sample cancellations: 64 in all. Static design.', setup: st => { st.screen = 'lessons'; st.ui.lessons = { from: '2026-09-01', to: '2026-10-31', tab: 1, page: 0 }; withManyCancels(st); } },
  { id: 'CoachPaymentsLateCancel', file: 'payments-late-cancel', group: 'Payments', title: 'Payments — a late cancellation', note: 'New 2026-12-06 (Batch 36; ADR-015 amended). Only late cancellations appear on Payments: Noah’s Oct 9 lesson, Cancelled late, unpaid at his seat price, with Waive and Mark paid like any other. Charging it is Coach Dana’s choice. Lessons cancelled in time never appear here. Static design.', setup: st => { st.screen = 'payments'; st.ui.pay = { from: '2026-09-01', to: '2026-10-14', filter: 0 }; withCancels(st); } },
  { id: 'CoachPaymentsLateCancelAll', file: 'payments-late-cancel-all', group: 'Payments', title: 'Payments — all, with a waived late cancellation', note: 'New 2026-12-06 (Batch 36). The All view: Owen’s Sep 28 late cancellation (4 hours’ notice) was waived, so it shows Waived, final, as any waived lesson does; the family’s Payments page shows it Waived too. Static design.', setup: st => { st.screen = 'payments'; st.ui.pay = { from: '2026-09-01', to: '2026-10-14', filter: 1 }; withCancels(st); } },
);
