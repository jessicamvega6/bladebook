/* Booking paused for an unpaid balance: the coach's side (Batch 39; FeatureDecriptions/Prevent Booking.md, owner
   2026-12-14; spec docs/specs/mvp/prevent-booking.md §4 and §5; ADR-MASTER §12).
   - A banner on Payments for each paused family still waiting for an answer: keep or cancel their upcoming lessons
     (d9, d42). It sits above the date range, because the email's button opens Payments with no range picked. It stays
     until the coach answers (d11), or the block lifts (d32).
   - Cancel asks first and can't be undone (d40). Keep changes nothing (d17).
   - After a Cancel answer, the coach is told the lessons don't come back: when their marking lifts the block, and again
     when Undo on that same line brings it back (d41–d43). The note joins the usual "marked paid" message.
   The switch and the days are Batch 38's (screens-payments-late-fee.js).
   This design's own wording: the short confirmations after Keep and Cancel. Everything else is d42's.
   state.paused exists only in this file's presets: [{ client, on, answer: '' | 'KEEP' | 'CANCEL', liftedBy }]. */

const bpFamily = client => `${client.split(' ').pop()} family`;
const bpKids = client => state.students.filter(s => s.client === client).map(s => s.id);
/** The family's seats in lessons not yet started, one later today included (d40). */
const bpUpcoming = client => state.lessons.filter(l => l.sid && !isStarted(l)).flatMap(skatersIn).filter(p => bpKids(client).includes(p.sid));
/** Lines still unpaid past the coach's days: only these keep a family paused (d37). */
const bpOverdue = client => {
  const o = state.profile.lpf, last = addDays(TODAY, -(+(o.fee ? o.feeDays : o.blockDays) || 1) - 1);
  return state.lessons.filter(l => l.sid && l.iso <= last).flatMap(skatersIn)
    .filter(p => bpKids(client).includes(p.sid) && p.pay === 'UNPAID' && ['CHECKED_IN', 'NO_SHOW'].includes(p.status));
};

/** Above the date range on Payments: the note after a lift or an Undo, then one banner per family waiting for an answer.
    A family with no upcoming lessons gets none: there is nothing to keep or cancel (d48). */
function bpBanners() {
  const ask = (state.paused || []).filter(b => b.on && !b.answer).map(b => ({ ...b, n: bpUpcoming(b.client).length })).filter(b => b.n);
  const note = state.ui.bpNote;
  if (!ask.length && !note) return '';
  return `<div class="bp-banners">${note ? banner(note.v, note.title, note.body) : ''}${ask.map(b => banner('warning',
    `${esc(bpFamily(b.client))}: booking paused for an unpaid balance.`,
    `Keep or cancel their ${plural(b.n, 'upcoming lesson')}?<div class="bp-btns">${B('Keep lessons', 'secondary', 'bpKeep', { args: [b.client] })}${B('Cancel lessons', 'secondary', 'bpCancelAsk', { args: [b.client] })}</div>`)).join('')}</div>`;
}

/** Said before "can't be undone" when any of the lessons is shared (d42, d45). */
const bpSharedLine = client => {
  const n = bpUpcoming(client).filter(p => p.lesson.with && skatersIn(p.lesson).some(x => !bpKids(client).includes(x.sid))).length;
  return n ? `<p>${n} of these lessons ${n === 1 ? 'is' : 'are'} shared with another skater. Cancelling changes ${n === 1 ? 'that lesson' : 'those lessons'} for the other family, and we’ll tell them about any change in its price.</p>` : '';
};
MODALS.bpCancel = m => `<div class="dialog__icon dialog__icon--danger">${ic('alert', 22)}</div>
  <h2 class="h2">Cancel the ${esc(bpFamily(m.client))}’s lessons?</h2>
  <p>This cancels all their upcoming lessons with you, including any later today. Any recurring lessons will end and need to be booked again. They won’t be charged, and they’ll get an email saying why.</p>
  ${bpSharedLine(m.client)}
  <p><b>This can’t be undone.</b></p>
  <div class="dialog__actions">${B('Go back', 'secondary', 'closeModal')}${B('Cancel lessons', 'danger', 'bpCancel')}</div>`;

const bpOf = client => (state.paused || []).find(b => b.client === client);
Object.assign(ACTIONS, {
  bpKeep(client) {
    const b = bpOf(client), n = bpUpcoming(client).length; b.answer = 'KEEP'; state.ui.bpNote = null;
    state.flash = `${bpFamily(client)}: ${plural(n, 'upcoming lesson')} kept.`;
  },
  bpCancelAsk(client) { state.modal = { kind: 'bpCancel', client }; },
  bpCancel() {
    const client = state.modal.client, b = bpOf(client), kids = bpKids(client), n = bpUpcoming(client).length;
    // The family's own seat goes; the other family in a shared lesson keeps their place (d45).
    state.lessons = state.lessons.flatMap(l => {
      if (!l.sid || isStarted(l)) return [l];
      const seats = [l, ...(l.with || [])], stay = seats.filter(s => !kids.includes(s.sid));
      if (stay.length === seats.length) return [l];
      if (!stay.length) return [];
      const [first, ...rest] = stay;
      return [{ ...l, sid: first.sid, status: first.status, pay: first.pay, paidBy: first.paidBy, price: first.price, with: rest.length ? rest : undefined }];
    });
    b.answer = 'CANCEL'; state.modal = null; state.ui.bpNote = null;
    state.flash = `${bpFamily(client)}: ${plural(n, 'upcoming lesson')} cancelled. We’ve emailed them.`;
  },
});

/* Marking paid or waiving can lift a block; Undo on the line that lifted it brings it back at once (d30, d39, d43). */
const bpNote = (v, body) => { state.ui.bpNote = { v, title: esc(state.flash), body }; state.flash = ''; };
function bpAfterSettled(id, k) {
  const client = student(mpPart(id, k).sid).client, b = bpOf(client);
  if (!b || !b.on || bpOverdue(client).length) return;
  b.on = false; b.liftedBy = `${id}|${k}`;
  if (b.answer === 'CANCEL') bpNote('success', `The ${esc(bpFamily(client))} can book again. The lessons you cancelled can’t be brought back. Any recurring lessons will need to be booked again.`);
}
const bpBaseSave = ACTIONS.mpHowSave, bpBaseWaive = ACTIONS.mpWaive, bpBaseUndo = ACTIONS.mpUndo;
Object.assign(ACTIONS, {
  mpHowSave() { const { id, k } = state.modal; state.ui.bpNote = null; bpBaseSave(); bpAfterSettled(id, k); },
  mpWaive() { const { id, k } = state.modal; state.ui.bpNote = null; bpBaseWaive(); bpAfterSettled(id, k); },
  mpUndo(id, k = -1) {
    state.ui.bpNote = null; bpBaseUndo(id, k);
    const client = student(mpPart(id, k).sid).client, b = bpOf(client);
    if (!b || b.on || b.liftedBy !== `${id}|${k}`) return;
    b.on = true; b.liftedBy = null;
    if (b.answer === 'CANCEL') bpNote('warning', `The ${esc(bpFamily(client))}’s booking is paused again. Undo doesn’t bring back the lessons you cancelled. Any recurring lessons will need to be booked again.`);
  },
});

/* ================= presets ================= */
/** Pause the given families: { client: dates of the upcoming lessons to keep in the sample }. Everyone else's late lessons are paid,
    so only these families are overdue. Late lessons carry their $10 fee, as Batch 38 adds it on the same night. */
const withPaused = (st, fams, range = true) => {
  st.screen = 'payments'; st.ui.pay = range ? { from: '2026-09-21', to: '2026-10-14', filter: 0 } : { from: '', to: '', filter: 0 };
  for (const s of new Set(st.students.map(x => x.client))) if (!(s in fams)) for (const p of bpOverdue(s)) { p.ref.pay = 'PAID'; p.ref.paidBy = 'VENMO'; }
  withLateFees(st);
  for (const [client, dates] of Object.entries(fams)) {
    const keep = bpUpcoming(client).filter(p => p.recurring && dates.includes(p.iso)).map(p => p.id), kids = bpKids(client);
    st.lessons = st.lessons.filter(l => !kids.includes(l.sid) || isStarted(l) || keep.includes(l.id));
  }
  st.paused = Object.keys(fams).map(client => ({ client, on: true, answer: '', liftedBy: null }));
};
const BP_CHEN = { 'Grace Chen': ['2026-10-16', '2026-10-19', '2026-10-23', '2026-10-26'] };
/** Dana chose Cancel, then marked every late Chen lesson paid; the last one lifts the block. Returns its line. */
const bpCancelThenPaid = st => {
  withPaused(st, BP_CHEN); st.modal = { kind: 'bpCancel', client: 'Grace Chen' }; ACTIONS.bpCancel();
  let last; for (const p of bpOverdue('Grace Chen')) { ACTIONS.mpPaidOpen(p.id, p.k); st.ui.pay.how = 1; ACTIONS.mpHowSave(); last = p; }
  return last;
};
PRESETS.push(
  { id: 'CoachPaymentsPaused', file: 'payments-paused', group: 'Payments', title: 'Payments — a family’s booking is paused', note: 'New 2026-12-24 (Batch 39; Prevent Booking.md d9, d11, d42, scenario 4.2). What Choose on Payments in the email opens: the question sits above the date range, so it shows before any dates are picked. It stays until Dana answers or the family’s overdue balance is paid; with no answer, the lessons stay booked. No amount is shown.', setup: st => withPaused(st, BP_CHEN, false) },
  { id: 'CoachPaymentsPausedTwo', file: 'payments-paused-two', group: 'Payments', title: 'Payments — two families paused', note: 'New 2026-12-24 (Batch 39; d4, d9). One banner per family, each with its own answer, above their overdue lessons.', setup: st => withPaused(st, { ...BP_CHEN, 'Marco Alvarez': ['2026-10-16'] }) },
  { id: 'CoachPaymentsPausedCancel', file: 'payments-paused-cancel', group: 'Payments', title: 'Payments — cancel their lessons?', note: 'New 2026-12-24 (Batch 39; d40, d42, scenario 4.4). Cancel lessons always asks first, in the owner’s words. Nothing is cancelled until Dana confirms.', setup: st => { withPaused(st, BP_CHEN); ACTIONS.bpCancelAsk('Grace Chen'); } },
  { id: 'CoachPaymentsPausedCancelShared', file: 'payments-paused-cancel-shared', group: 'Payments', title: 'Payments — cancel their lessons, one shared', note: 'New 2026-12-24 (Batch 39; d42, d45). Mia shares Monday, Oct 19 with Ella, so the box adds a sentence about the other family before “This can’t be undone.” Ella keeps her place.', setup: st => { withPaused(st, BP_CHEN); const l = st.lessons.find(x => x.sid === 's1' && x.iso === '2026-10-19'); l.with = [{ sid: 's3', status: 'BOOKED', pay: 'UNPAID', paidBy: null, price: null }]; splitPrice(l); ACTIONS.bpCancelAsk('Grace Chen'); } },
  { id: 'CoachPaymentsPausedKept', file: 'payments-paused-kept', group: 'Payments', title: 'Payments — lessons kept', note: 'New 2026-12-24 (Batch 39; d17, scenario 4.3). Keep lessons changes nothing: every lesson and series stays booked, and the banner goes. The family still can’t book until they’ve paid. The confirmation line is this design’s wording.', setup: st => { withPaused(st, BP_CHEN); ACTIONS.bpKeep('Grace Chen'); } },
  { id: 'CoachPaymentsPausedCancelled', file: 'payments-paused-cancelled', group: 'Payments', title: 'Payments — lessons cancelled', note: 'New 2026-12-24 (Batch 39; d29, d40, scenario 4.5). After Dana confirms: the upcoming lessons are cancelled, uncharged, and the family gets one email. The overdue lessons are still owed. The confirmation line is this design’s wording.', setup: st => { withPaused(st, BP_CHEN); ACTIONS.bpCancelAsk('Grace Chen'); ACTIONS.bpCancel(); } },
  { id: 'CoachPaymentsPausedLifted', file: 'payments-paused-lifted', group: 'Payments', title: 'Payments — paid, booking open again', note: 'New 2026-12-24 (Batch 39; d30, d41, d42, scenario 5.4b). Dana had chosen Cancel. Marking the family’s last overdue lesson paid lets them book again, and says the cancelled lessons don’t come back. After Keep, or no answer, only the usual “marked paid” line shows. Mia’s lesson this morning is unpaid but not overdue, so it doesn’t keep them paused (d37).', setup: st => { bpCancelThenPaid(st); st.ui.pay.filter = 1; } },
  { id: 'CoachPaymentsPausedUndo', file: 'payments-paused-undo', group: 'Payments', title: 'Payments — Undo pauses booking again', note: 'New 2026-12-24 (Batch 39; d39, d41–d43, scenario 5.4c). Undo on the payment that lifted the pause brings it back at once. Dana’s earlier Cancel answer stands, so she isn’t asked again, and she’s told again that the lessons don’t come back.', setup: st => { const p = bpCancelThenPaid(st); st.ui.pay.filter = 1; ACTIONS.mpUndo(p.id, p.k); } },
);
