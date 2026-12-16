/* The late-payment fee on the family website (Batch 38; FeatureDecriptions/Late-Payment Fee.md, owner 2026-12-14;
   spec docs/specs/mvp/late-payment-fee.md §3.2 and §5).
   - Booking pages: the coach's warning, beside the cancellation notice, in the owner's words (d21; d24 with the block
     off). A coach with neither switched on shows nothing (scenario 5.5): Coach Ben, here.
   - Payments: a late lesson is owed as one amount, shown split out, "$60.00 ($50.00 + $10.00 late-payment fee)"
     (d29); ticking it adds the whole amount. A family's own report doesn't stop the fee (d36), so a reported lesson can
     carry one too. No email is sent when a fee is added (d6).
   Static designs (today is Wed, Oct 14): a lesson that ended by Oct 6 and is still unpaid has its fee. */

/** The coach's late-payment warning for the booking pages, or '' when the coach has neither setting on. */
const bkLatePayHelp = c => { const w = latePayWarning(c.first, c.lpf); return w ? help(`Paying Coach ${esc(c.first)}`, esc(w)) : ''; };

/** The Pay page's amount: split out when a late-payment fee was added. */
const payAmtCell = (r, c) => r.fee ? money2(payAmt(r)) : payMoney(r.price, c.cur);
/** Under the lesson: "$60.00 ($50.00 + $10.00 late-payment fee)" (d29). */
const payFeeLine = (r, c) => r.fee ? `<small class="pay-fee">${ic('clock', 12)} ${feeSplit(r.price, r.fee)}</small>` : '';
/** With ui.payPage.lateFees, Coach Dana's late lessons carry their fee: Mia's Oct 5 lesson, reported paid but not yet
    confirmed (d36), and Noah's Sep 28 lesson. */
const payLateRows = (c, rows) => !payUi().lateFees || c.key !== 'dana' ? rows
  : [...rows.map(r => r.id === 'd6' ? { ...r, fee: 10 } : r), { id: 'd9', who: 'Noah', iso: '2026-09-28', t: 960, price: 50, st: 'OWED', sub: 'Present', fee: 10 }];

PRESETS.push(
  { id: 'ClientBookLateFee', file: 'book-calendar-late-fee', group: 'Book a lesson', title: '1 · Pick a day — Coach Dana’s late-payment fee', note: 'New 2026-12-16 (Batch 38; Late-Payment Fee.md d13, d21, scenario 5.1). Coach Dana has the fee and the booking pause on, at $10 and 7 days, so every family is told beside the cancellation notice: “Lessons unpaid 7 days after they end have a $10 late-payment fee, and booking with Dana pauses until they’re paid.” Coach Ben has neither, so his pages say nothing (5.5).', setup: st => { st.screen = 'book'; } },
  { id: 'ClientBookLateFeeNoBlock', file: 'book-calendar-late-fee-no-block', group: 'Book a lesson', title: '1 · Pick a day — late-payment fee, booking not paused', note: 'New 2026-12-16 (Batch 38; d24, scenario 5.2). With the booking pause off, the warning drops its last clause: “Lessons unpaid 7 days after they end have a $10 late-payment fee.”', setup: st => { st.screen = 'book'; st.profile.lpf = { ...st.profile.lpf, block: false, blockDays: '' }; } },
  { id: 'ClientPayLateFee', file: 'payments-late-fee', group: 'Payments', title: 'Payments — a lesson with a late-payment fee', note: 'New 2026-12-16 (Batch 38; d27, d29, d36, scenario 3.2). Noah’s Sep 28 lesson was still unpaid 7 days after it ended, so it’s owed as $60.00, shown split out. Mia’s Oct 5 lesson has its fee too: the family reported it paid, but Coach Dana hadn’t confirmed it by then. No email is sent when a fee is added.', setup: st => { st.screen = 'payments'; st.ui.payPage = { ticked: [], reported: [], lateFees: true }; } },
  { id: 'ClientPayLateFeeTicked', file: 'payments-late-fee-ticked', group: 'Payments', title: 'Payments — a late lesson ticked', note: 'New 2026-12-16 (Batch 38; scenario 3.2). Ticking Noah’s late lesson adds its whole $60.00 to the total: the lesson and its fee are paid together.', setup: st => { st.screen = 'payments'; st.ui.payPage = { ticked: ['d9', 'd1'], reported: [], lateFees: true }; } },
);
