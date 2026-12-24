/* Booking paused for an unpaid balance: the family's side (Batch 39; FeatureDecriptions/Prevent Booking.md, owner
   2026-12-14; spec docs/specs/mvp/prevent-booking.md §3 and §6; ADR-MASTER §12).
   - Booking pages: with a coach who has paused them, the family sees the message and Go to Payments in place of the
     open times (d10, d21), for every skater in the family (d4). The Coach dropdown stays, since other coaches aren't
     affected. No amount is shown (d18).
   - A page left open when the pause starts: the booking is refused, and the result page says so once for that coach,
     not once per date (scenarios 3.5, 3.6). Another coach's lessons in the same request go through.
   - Inviting a skater whose family is paused: a general message that gives nothing away (d34).
   In the presets only: state.paused lists the coaches who have paused this family; state.pausedReported means they have
   reported every overdue lesson paid; state.pausedSkaters lists the skaters of
   other families the coach has paused. */

const bkPaused = cid => (state.paused || []).includes(cid);
/** Once the family has reported every overdue lesson paid, it's the coach's turn, and the message says so (d49). */
const bkPausedText = c => state.pausedReported ? `Waiting for ${esc(c.first)} to confirm your payment.` : `Booking with ${esc(c.first)} is paused until your balance is paid.`;
const bkToPayments = () => B('Go to Payments', 'primary', '', { href: href('payments') });
/** In place of the calendar and the day's times. Times already picked with other coaches can still be booked. */
function bkPausedPage(u, k, cid, c) {
  const others = u.sel.filter(x => x.coach !== cid).length;
  const msg = card(`<div class="bk-paused"><span class="pempty__icon">${ic(state.pausedReported ? 'clock' : 'lock', 24)}</span><h2 class="h2">${bkPausedText(c)}</h2>${bkToPayments()}</div>`);
  return shell(`
    ${pageHead('Book a lesson', `Coach ${esc(cName(c))}`, bkPicker())}
    ${others ? `<div class="split split--tl">${msg}<div class="stack">${card(bkPicksPanel(u, k), { title: 'Your picks', sub: `For ${esc(k.name)}` })}</div></div>` : msg}`, { width: 'wide' });
}
/** The result page's card for a coach whose booking was refused. */
const bkPausedCard = c => card(`<div class="decide"><div>${rowTitle(bkPausedText(c))}</div><div class="decide__btns">${bkToPayments()}</div></div>`, { cls: 'card--attn' });
/** Said to the inviting family at the share step (d34); the family behind the code is never explained. A display name
    ends in its own full stop ("Ella A."), which also ends the sentence. */
const bkShareProblem = (name, coach) => `Problem with booking for ${esc(name.replace(/\.$/, ''))}. Please have them reach out to Coach ${coach}.`;

PRESETS.push(
  { id: 'ClientBookNoRules', file: 'book-calendar-no-pay-rules', group: 'Book a lesson', title: '1 · Pick a day — no late-payment fee, booking not paused', note: 'New 2026-12-24 (Batch 39). Coach Dana has the late-payment fee and the booking pause both off, so Coach Dana’s rules shows Cancelling only.', setup: st => { st.screen = 'book'; st.profile.lpf = { fee: false, amt: '', feeDays: '', block: false, blockDays: '' }; } },
  { id: 'ClientBookBlockOnly', file: 'book-calendar-pause-warning', group: 'Book a lesson', title: '1 · Pick a day — unpaid balances pause booking', note: 'New 2026-12-24 (Batch 39; Prevent Booking.md d28, scenario 3.3). Coach Dana pauses booking but charges no late-payment fee, so every family reads “Unpaid balances will pause booking with Dana.” in Coach Dana’s rules, under Cancelling. Grace isn’t paused here.', setup: st => { st.screen = 'book'; st.profile.lpf = { fee: false, amt: '', feeDays: '', block: true, blockDays: '1' }; } },
  { id: 'ClientBookPaused', file: 'book-paused', group: 'Book a lesson', title: '1 · Pick a day — booking paused', note: 'New 2026-12-24 (Batch 39; d4, d10, d18, d21). Grace’s family is paused with Coach Dana, so the message takes the place of the calendar, for Mia and Noah alike. Coach Ben is still in the dropdown and can be booked as normal. No amount is shown; Go to Payments opens what they owe.', setup: st => { st.screen = 'book'; st.paused = [DANA]; } },
  { id: 'ClientBookPausedReported', file: 'book-paused-reported', group: 'Book a lesson', title: '1 · Pick a day — paused, payment reported', note: 'New 2026-12-24 (Batch 39; d6, d49, scenario 3.1a). Grace has reported every overdue lesson paid, so the message says whose turn it is. Booking stays paused until Coach Dana confirms. A booking refused on a page left open shows the same words.', setup: st => { st.screen = 'book'; st.paused = [DANA]; st.pausedReported = true; } },
  { id: 'ClientBookPausedRefused', file: 'book-result-paused', group: 'Book a lesson', title: '4 · Result — booking paused', note: 'New 2026-12-24 (Batch 39; d36, scenarios 3.5 and 3.6). Grace had the page open when the 2 AM run paused her family, then booked Mia’s Mondays at 9:30 for five weeks. Nothing was booked, and the message shows once, not once per date.', setup: st => { bkSel(st, 's1', [['2026-10-19', 570]]); Object.assign(st.ui.book, { repeat: true, every: 1, until: '2026-11-16' }); st.paused = [DANA]; ACTIONS.bkBook(); } },
  { id: 'ClientBookPausedOneCoach', file: 'book-result-paused-one-coach', group: 'Book a lesson', title: '4 · Result — paused with one of two coaches', note: 'New 2026-12-24 (Batch 39; d4, scenario 2.10). The same page left open, with picks for two coaches. Coach Ben’s lesson is booked; only Coach Dana’s are refused.', setup: st => { bkTwoCoaches(st); st.paused = [DANA]; ACTIONS.bkBook(); } },
  { id: 'ClientSharePaused', file: 'book-share-problem', group: 'Shared lessons', title: 'Confirm — a problem with the other skater', note: 'New 2026-12-24 (Batch 39; d34, d36, scenarios 6.1 and 6.2). Ella’s family is paused with Coach Dana. Grace sees only this general message, as soon as the code is in, and never why. Book stays off until the code is cleared. If the pause starts after the check, the booking is refused with the same message.', setup: st => { st.screen = 'book-times'; bkSel(st, 's1', [['2026-10-19', 570]]); st.ui.book.share = 'ELL-3HTVP'; st.pausedSkaters = ['s3']; st.modal = { kind: 'bkConfirm' }; } },
);
