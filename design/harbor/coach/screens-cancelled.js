/* Cancelled lessons on the coach's Lessons and Payments pages (Batch 36; ADR-015 amended 2026-12-06;
   FeatureDecriptions/Coach lesson list, Coach Payment Section on Dashboard.md).
   Lessons: a Cancelled section lists every lesson cancelled in time, whatever cancelled it (the family, the coach, time
   off, a schedule change). A family's cancellation inside the notice period stays in the main list instead, marked
   Cancelled late, because the coach may charge it.
   Payments: only late cancellations appear, unpaid at the skater's seat price until the coach marks them paid or
   waives them. Charging is the coach's choice, so the wording stays "may".
   Static designs: the sample cancellations (state.cancels) exist only in this file's presets. */

const CANCEL_BY = { FAMILY: 'By the family', COACH: 'You cancelled it', TIME_OFF: 'Time off', SCHEDULE: 'Schedule change' };
const cancelsIn = (from, to) => (state.cancels || []).filter(c => c.iso >= from && c.iso <= to);
/** A family's late cancellation, shaped like a Payments row (the lesson it was has gone). */
const mpLateCancels = (from, to) => cancelsIn(from, to).filter(c => c.late)
  .map(c => ({ id: c.id, k: -1, sid: c.sid, status: 'LATE_CANCEL', pay: c.pay, paidBy: c.paidBy, price: c.price, iso: c.iso, t: c.t, len: c.len, lesson: null, lateCancel: c }));
const lateCancelSub = c => `<small class="mp-sub">Cancelled ${esc(c.at)} · ${esc(c.notice)} notice</small>`;

/** The main list's row for a late cancellation: no attendance switch, a pointer to Payments instead. */
function lessonsLateRow(c) {
  const s = student(c.sid);
  return row(`${avatar(initials(s.name), 'sm')}<div>${rowTitle(`${esc(s.name)} ${badge('Cancelled late', 'danger', 'x')}`,
    `${dDow(c.iso)} · ${fmtT(c.t)} · ${c.len} min${s.rel !== 'Self' ? ' · ' + esc(s.client) : ''}`)}${lateCancelSub(c)}</div>`,
    `<span class="mp-late-pay">${c.pay === 'WAIVED' ? badge('Waived', 'neutral') : c.pay === 'PAID' ? badge('Paid', 'success', 'check') : `${badge('Unpaid', 'warning')} <a class="link" href="${href('payments')}">Charge or waive on Payments</a>`}</span>`,
    { cls: 'row--late' });
}

/** The Cancelled section: everything cancelled in time. Never charged. */
function lessonsCancelledCard(from, to) {
  const list = cancelsIn(from, to).filter(c => !c.late).sort((a, b) => a.iso.localeCompare(b.iso) || a.t - b.t);
  const rows = list.map(c => {
    const s = student(c.sid);
    const why = c.by === 'FAMILY' ? `By the family · ${esc(c.notice)} notice` : c.by === 'TIME_OFF' ? `Time off${c.note ? ': ' + esc(c.note) : ''}` : CANCEL_BY[c.by];
    return row(`${avatar(initials(s.name), 'sm')}<div>${rowTitle(esc(s.name), `${dDow(c.iso)} · ${fmtT(c.t)} · ${c.len} min${s.rel !== 'Self' ? ' · ' + esc(s.client) : ''}`)}<small class="mp-sub">Cancelled ${esc(c.at)}</small></div>`,
      `<span class="mp-cancel-why">${why}</span>`, { cls: 'row--cancelled' });
  }).join('');
  return card(rows || mpEmpty('calendar', 'Nothing cancelled in this range', 'Lessons cancelled in time, by anyone, are listed here.'),
    { title: `Cancelled · ${list.length}`, sub: 'Cancelled in time, by the family or you, or by time off or a schedule change. Never charged.', pad: false });
}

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
PRESETS.push(
  { id: 'CoachLessonsCancelled', file: 'lessons-cancelled', group: 'Lessons', title: 'Lessons — with cancellations', note: 'New 2026-12-06 (Batch 36; ADR-015 amended). Noah’s Oct 9 lesson was cancelled by his family with 21 hours’ notice, inside the 24-hour period, so it stays in the main list as Cancelled late, unpaid, with a link to Payments. Everything cancelled in time goes to the Cancelled section below, whatever cancelled it: the family (Sam, 3 days’ notice), the coach (Priya), time off (Leo) or a schedule change (Ella). Static design.', setup: st => { st.screen = 'lessons'; st.ui.lessons = { from: '2026-10-05', to: '2026-10-14' }; withCancels(st); } },
  { id: 'CoachPaymentsLateCancel', file: 'payments-late-cancel', group: 'Payments', title: 'Payments — a late cancellation', note: 'New 2026-12-06 (Batch 36; ADR-015 amended). Only late cancellations appear on Payments: Noah’s Oct 9 lesson, Cancelled late, unpaid at his seat price, with Waive and Mark paid like any other. Charging it is Coach Dana’s choice. Lessons cancelled in time never appear here. Static design.', setup: st => { st.screen = 'payments'; st.ui.pay = { from: '2026-09-01', to: '2026-10-14', filter: 0 }; withCancels(st); } },
  { id: 'CoachPaymentsLateCancelAll', file: 'payments-late-cancel-all', group: 'Payments', title: 'Payments — all, with a waived late cancellation', note: 'New 2026-12-06 (Batch 36). The All view: Owen’s Sep 28 late cancellation (4 hours’ notice) was waived, so it shows Waived, final, as any waived lesson does; the family’s Payments page shows it Waived too. Static design.', setup: st => { st.screen = 'payments'; st.ui.pay = { from: '2026-09-01', to: '2026-10-14', filter: 1 }; withCancels(st); } },
);
