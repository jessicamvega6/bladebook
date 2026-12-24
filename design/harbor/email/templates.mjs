/* BladeBook emails — every MVP email, written once as blocks and built into SES templates.
   Each template's strings use SES's Handlebars placeholders: {{name}}, {{#if name}}…{{else}}…{{/if}},
   {{#each list}}…{{/each}}. Nothing else (no helpers): SES does no date or money formatting, so the
   sending Lambda passes every date, time and amount already formatted in the coach's timezone and currency.
   Source of the list: FeatureDecriptions/Email templates Needed: (MVP only; Phase 2 and undecided emails
   are listed in README.md and not drawn). Wording follows the Harbor design's sample copy
   (design/harbor/coach/screens-money-profile.js, MP_TEMPLATES) where it exists. */

/* ---------- shared sample data (the Harbor demo: Coach Dana Whitfield, Wed Oct 14 2026) ---------- */
const COACH = {
  coachName: 'Dana Whitfield', coachFirst: 'Dana', coachInitials: 'DW',
  coachBusinessEmail: 'dana@whitfieldskating.com',
};
const URLS = {
  myBookingsUrl: 'https://family.bladebook.org/#/bookings',
  bookUrl: 'https://family.bladebook.org/#/book',
  homeUrl: 'https://family.bladebook.org/#/home',
};
const FAMILY = { ...COACH, ...URLS, familyFirst: 'Grace', noticeHours: '24' };
const COACH_SELF = {
  coachFirst: 'Dana',
  rinksideUrl: 'https://app.bladebook.org/rinkside/',
  calendarUrl: 'https://app.bladebook.org/#/calendar',
  lessonsUrl: 'https://app.bladebook.org/#/lessons',
  paymentsUrl: 'https://app.bladebook.org/#/payments',
};

/* The Chen family's upcoming lessons in the Batch 39 samples, the same four as on the coach's Payments page. */
const PAUSED_LESSONS = [
  { date: 'Fri, Oct 16', time: '7:00 AM', skater: 'Noah C.' },
  { date: 'Mon, Oct 19', time: '6:00 AM', skater: 'Mia C.' },
  { date: 'Fri, Oct 23', time: '7:00 AM', skater: 'Noah C.' },
  { date: 'Mon, Oct 26', time: '6:00 AM', skater: 'Mia C.' },
];
/* The same lessons in the coach's email: one line per weekly series (Prevent Booking.md d49). */
const PAUSED_SERIES = [
  { date: 'Fri, Oct 16', time: '7:00 AM', skater: 'Noah C.', frequency: 'weekly until Oct 23' },
  { date: 'Mon, Oct 19', time: '6:00 AM', skater: 'Mia C.', frequency: 'weekly until Oct 26' },
];

/* Who each email comes from. Family emails: From "<coach> via BladeBook", Reply-To the coach's
   business email (ADR-016 d8). Coach emails: From "BladeBook", Reply-To no-reply. */
const FROM_FAMILY = { from: '{{coachName}} via BladeBook <lessons@{domain}>', replyTo: '{{coachBusinessEmail}}' };
const FROM_COACH = { from: 'BladeBook <lessons@{domain}>', replyTo: 'no-reply@{domain}' };
/* BladeBook Support's emails to an account (Batch 37; owner, 2026-12-16): From support@, Reply-To the support mailbox
   (a deploy-time setting, never in the repository), so a reply reaches the owner. */
const FROM_SUPPORT = { from: 'BladeBook Support <support@{domain}>', replyTo: 'the support mailbox' };

export const TEMPLATES = [
  /* =========================== To families =========================== */
  {
    name: 'booking-confirmation', group: 'families', title: 'Booking confirmation',
    when: 'When a family books one or more lessons.', sender: 'λ Booking confirmation', switchable: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{#if oneLesson}}Booked: {{skaterNames}}’s lesson on {{firstDate}}{{else}}Booked: {{lessonCount}} lessons with Coach {{coachFirst}}{{/if}}',
    preheader: '{{#if oneLesson}}{{firstDate}} at {{firstTime}} at {{rink}}.{{else}}Starting {{firstDate}} at {{firstTime}}.{{/if}}',
    eyebrow: 'Lesson booked',
    headline: '{{#if oneLesson}}{{skaterNames}} is booked{{else}}{{skaterNames}} {{#if plural}}are{{else}}is{{/if}} booked for {{lessonCount}} lessons{{/if}}',
    blocks: [
      'Hi {{familyFirst}},',
      'Here’s what you booked with Coach {{coachFirst}}:',
      { lessons: { each: 'lessons', primary: '{{#if series}}Starts {{/if}}{{date}} · {{time}}', secondary: '{{#if series}}{{frequency}} until {{until}} · {{/if}}{{skater}} · {{length}} · {{rink}}{{#if sharedWith}} · shared with {{sharedWith}}{{/if}}', aside: '{{price}}' } },
      { if: 'repeats', then: [{ notice: { tone: 'info', text: 'Repeating lessons are booked on every date up to their end date. You can change or stop them on My bookings.' } }] },
      'Need to cancel? Use My bookings. Cancelling within {{noticeHours}} hours of a lesson may mean a fee.',
      { button: { label: 'See my bookings', href: '{{myBookingsUrl}}' } },
    ],
    sample: {
      ...FAMILY, oneLesson: false, plural: true, skaterNames: 'Mia and Noah', lessonCount: '4', firstDate: 'Wed, Oct 21', firstTime: '6:30 AM', rink: 'Pelham Civic Center',
      repeats: true,
      lessons: [
        { series: true, date: 'Wed, Oct 21', time: '6:30 AM', frequency: 'Every 2 weeks', until: 'Wed, Nov 18', skater: 'Mia', length: '30 min', rink: 'Pelham Civic Center', price: '$50 each' },
        { series: false, date: 'Thu, Oct 22', time: '7:00 AM', skater: 'Noah', length: '30 min', rink: 'Pelham Civic Center', price: '$50' },
      ],
    },
  },
  {
    name: 'day-of-reminder', group: 'families', title: 'Day-of reminder',
    when: 'The morning of a lesson day: one email per family per coach per day, listing each of that day’s lessons with the coach (G-37, owner 2026-11-13; per coach because each family email carries its coach’s Reply-To).', sender: 'λ Day-of reminder', switchable: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: 'Today: {{skaterNames}}’s lesson{{#if plural}}s{{/if}} at {{firstTime}}',
    preheader: 'With Coach {{coachFirst}} at {{rink}}.',
    eyebrow: 'Today',
    headline: '{{skaterNames}} skate{{#if plural}}{{else}}s{{/if}} with Coach {{coachFirst}} today',
    blocks: [
      'Hi {{familyFirst}},',
      { lessons: { each: 'lessons', primary: '{{time}} · {{skater}}', secondary: '{{length}} · {{rink}}{{#if sharedWith}} · shared with {{sharedWith}}{{/if}}' } },
      'See you at the rink.',
      { fine: 'Can’t make it? Cancel on My bookings. The lesson is inside Coach {{coachFirst}}’s {{noticeHours}}-hour notice period, so a fee may apply.' },
      { button: { label: 'See my bookings', href: '{{myBookingsUrl}}', secondary: true } },
    ],
    sample: {
      ...FAMILY, skaterNames: 'Mia and Noah', plural: true, firstTime: '6:30 AM', rink: 'Pelham Civic Center',
      lessons: [
        { time: '6:30 AM', skater: 'Mia', length: '30 min', rink: 'Pelham Civic Center' },
        { time: '7:00 AM', skater: 'Noah', length: '30 min', rink: 'Pelham Civic Center', sharedWith: 'Leo M.' },
      ],
    },
  },
  {
    name: 'payment-reminder', group: 'families', title: 'Payment reminder',
    when: 'After a lesson is checked in.', sender: 'λ Payment reminder', switchable: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{skater}}’s lesson on {{date}}: {{amount}}',
    preheader: '{{amount}} for {{skater}}’s lesson with Coach {{coachFirst}}.',
    eyebrow: 'Payment',
    headline: '{{skater}}’s lesson on {{date}}',
    blocks: [
      'Hi {{familyFirst}},',
      '{{skater}} had a lesson with Coach {{coachFirst}} on <b>{{date}} at {{time}}</b>. Here’s what’s owed:',
      { amount: { label: '{{#if shared}}{{skater}}’s share of the shared lesson{{else}}Amount for this lesson{{/if}}', value: '{{amount}}' } },
      { h: 'How to pay Coach {{coachFirst}}' },
      { lines: 'instructionLines' },
      { if: 'methods', then: [{ lessons: { each: 'methods', primary: '{{label}}', aside: '{{handle}}' } }] },
      // "Questions? Reply…" is in every family email's footer, so the body doesn't repeat it.
      { fine: 'Already paid? You don’t need to do anything.' },
      { fine: 'You pay Coach {{coachFirst}} directly. BladeBook doesn’t handle payments.' },
    ],
    sample: {
      ...FAMILY, skater: 'Mia', date: 'Wed, Oct 14', time: '6:30 AM', amount: '$50', shared: false,
      instructionLines: [{ line: 'Please pay within a week of the lesson.' }, { line: 'Cash is fine at the rink, or use one of these:' }],
      methods: [{ label: 'Venmo', handle: '@dana-skates' }, { label: 'Cash App', handle: '$DanaWhitfield' }, { label: 'Cash', handle: 'At the rink' }],
    },
  },
  /* Batch 34 (FeatureDecriptions/Family Pay Buttons.md, owner 2026-12-03): the same email with a Pay button that opens
     the family website's Payments page with this lesson ticked. Design only until Batch 34 sends payUrl. */
  {
    name: 'payment-reminder-batch34', group: 'families', title: 'Payment reminder, with Pay (Batch 34)', designOnly: true,
    when: 'After a lesson is checked in. Replaces the payment reminder in Batch 34.', sender: 'λ Payment reminder', switchable: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{skater}}’s lesson on {{date}}: {{amount}}',
    preheader: '{{amount}} for {{skater}}’s lesson with Coach {{coachFirst}}.',
    eyebrow: 'Payment',
    headline: '{{skater}}’s lesson on {{date}}',
    blocks: [
      'Hi {{familyFirst}},',
      '{{skater}} had a lesson with Coach {{coachFirst}} on <b>{{date}} at {{time}}</b>. Here’s what’s owed:',
      { amount: { label: '{{#if shared}}{{skater}}’s share of the shared lesson{{else}}Amount for this lesson{{/if}}', value: '{{amount}}' } },
      { button: { label: 'Pay Coach {{coachFirst}}', href: '{{payUrl}}' } },
      { fine: 'Opens your Payments page on BladeBook with this lesson ticked. You can tick other lessons too, then choose how you pay.' },
      { h: 'How to pay Coach {{coachFirst}}' },
      { lines: 'instructionLines' },
      { if: 'methods', then: [{ lessons: { each: 'methods', primary: '{{label}}', aside: '{{handle}}' } }] },
      { fine: 'Already paid? You don’t need to do anything.' },
      { fine: 'You pay Coach {{coachFirst}} directly. BladeBook doesn’t handle payments.' },
    ],
    sample: {
      ...FAMILY, skater: 'Mia', date: 'Wed, Oct 14', time: '6:30 AM', amount: '$50', shared: false,
      payUrl: 'https://family.bladebook.org/#payments?lesson=SAMPLE',
      instructionLines: [{ line: 'Please pay within a week of the lesson.' }, { line: 'Cash is fine at the rink, or use one of these:' }],
      methods: [{ label: 'Venmo', handle: '@dana-skates' }, { label: 'Cash App', handle: '$DanaWhitfield' }, { label: 'Cash', handle: 'At the rink' }],
    },
  },
  /* Batch 38 (FeatureDecriptions/Late-Payment Fee.md d13, d22, d24; Prevent Booking.md d24): Batch 34's reminder with
     the advance warning, one sentence built from flags. lateDate is the lesson's end plus the coach's days. With
     neither the fee nor the block on, no warning (spec 5.5). Design only until Batch 38 sends the fields. */
  ...[['payment-reminder-batch38', 'Payment reminder, late-payment fee warned (Batch 38)', true],
      ['payment-reminder-batch38-no-block', 'Payment reminder, late-payment fee warned, booking not paused (Batch 38)', false]].map(([name, title, blockOn]) => ({
    name, group: 'families', title, designOnly: true,
    when: `After a lesson is checked in, when the coach has the late-payment fee on${blockOn ? ' and booking paused until paid' : ' and the booking pause off'}. No email is sent when the fee is added (d6).`, sender: 'λ Payment reminder', switchable: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{skater}}’s lesson on {{date}}: {{amount}}',
    preheader: '{{amount}} for {{skater}}’s lesson with Coach {{coachFirst}}.',
    eyebrow: 'Payment',
    headline: '{{skater}}’s lesson on {{date}}',
    blocks: [
      'Hi {{familyFirst}},',
      '{{skater}} had a lesson with Coach {{coachFirst}} on <b>{{date}} at {{time}}</b>. Here’s what’s owed:',
      { amount: { label: '{{#if shared}}{{skater}}’s share of the shared lesson{{else}}Amount for this lesson{{/if}}', value: '{{amount}}' } },
      { if: 'lateWarning', then: [{ notice: { tone: 'warning', text: 'If this is still unpaid on <b>{{lateDate}}</b>, {{#if feeOn}}a {{lateFee}} late-payment fee will be added{{#if blockOn}} and booking with {{coachFirst}} will pause until it’s paid{{/if}}{{else}}booking with {{coachFirst}} will pause until it’s paid{{/if}}.' } }] },
      { button: { label: 'Pay Coach {{coachFirst}}', href: '{{payUrl}}' } },
      { fine: 'Opens your Payments page on BladeBook with this lesson ticked. You can tick other lessons too, then choose how you pay.' },
      { h: 'How to pay Coach {{coachFirst}}' },
      { lines: 'instructionLines' },
      { if: 'methods', then: [{ lessons: { each: 'methods', primary: '{{label}}', aside: '{{handle}}' } }] },
      { fine: 'Already paid? You don’t need to do anything.' },
      { fine: 'You pay Coach {{coachFirst}} directly. BladeBook doesn’t handle payments.' },
    ],
    sample: {
      ...FAMILY, skater: 'Mia', date: 'Wed, Oct 14', time: '6:30 AM', amount: '$50', shared: false,
      lateWarning: true, feeOn: true, blockOn, lateFee: '$10', lateDate: 'Wed, Oct 21',
      payUrl: 'https://family.bladebook.org/#payments?lesson=SAMPLE',
      instructionLines: [{ line: 'Please pay within a week of the lesson.' }, { line: 'Cash is fine at the rink, or use one of these:' }],
      methods: [{ label: 'Venmo', handle: '@dana-skates' }, { label: 'Cash App', handle: '$DanaWhitfield' }, { label: 'Cash', handle: 'At the rink' }],
    },
  })),
  {
    name: 'lesson-cancelled-by-coach', group: 'families', title: 'Lesson cancelled by the coach',
    when: 'When the coach cancels one lesson. (A day or a week is time off, so it sends the schedule-change email, worded as a cancel: owner, 2026-11-21.)', sender: 'λ Change notifier', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{#if oneLesson}}Cancelled: {{skaterNames}}’s lesson on {{firstDate}}{{else}}Cancelled: {{lessonCount}} lessons with Coach {{coachFirst}}{{/if}}',
    preheader: 'You won’t be charged.',
    eyebrow: 'Lesson cancelled',
    headline: 'Coach {{coachFirst}} cancelled {{#if oneLesson}}a lesson{{else}}{{lessonCount}} lessons{{/if}}',
    blocks: [
      'Hi {{familyFirst}},',
      'Coach {{coachFirst}} can’t teach {{#if oneLesson}}this lesson{{else}}these lessons{{/if}}, so {{#if oneLesson}}it’s{{else}}they’re{{/if}} cancelled:',
      { lessons: { each: 'lessons', primary: '{{date}} · {{time}}', secondary: '{{skater}} · {{rink}}', strike: true } },
      { notice: { tone: 'success', text: 'You won’t be charged.' } },
      { button: { label: 'Book another time', href: '{{bookUrl}}' } },
    ],
    sample: {
      ...FAMILY, oneLesson: true, skaterNames: 'Mia', firstDate: 'Wed, Oct 21', lessonCount: '1',
      lessons: [{ date: 'Wed, Oct 21', time: '6:30 AM', skater: 'Mia', rink: 'Pelham Civic Center' }],
    },
  },
  /* Batch 39 (FeatureDecriptions/Prevent Booking.md d29, d40, d42): the coach chose Cancel for a family whose booking is
     paused. Its own email: it names the reason, and its button goes to Payments. The reason stays out of the subject and
     the preheader, so an inbox preview doesn't show it. Design only until Batch 39 sends it. */
  {
    name: 'lessons-cancelled-unpaid', group: 'families', title: 'Lessons cancelled for an unpaid balance (Batch 39)', designOnly: true,
    when: 'When the coach chooses Cancel lessons for a family whose booking is paused. One email per family, listing every cancelled lesson. Nothing is sent when booking is first paused (d19).', sender: 'λ Change notifier', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: 'Your lessons with {{coachFirst}} have been cancelled',
    preheader: 'Open this email to see which lessons.',
    eyebrow: 'Lessons cancelled',
    headline: 'Your lessons with {{coachFirst}} have been cancelled',
    blocks: [
      'Hi {{familyFirst}},',
      '{{coachFirst}} has cancelled your upcoming lessons because of an unpaid balance:',
      { lessons: { each: 'lessons', primary: '{{date}}, {{time}} — {{skater}}', strike: true } },
      'Any recurring lessons have ended and will need to be booked again. You won’t be charged for these cancellations.',
      'Once your balance is paid, you can book with {{coachFirst}} again.',
      { button: { label: 'Go to Payments', href: '{{paymentsUrl}}' } },
    ],
    sample: {
      ...FAMILY, paymentsUrl: 'https://family.bladebook.org/#/payments',
      lessons: PAUSED_LESSONS,
    },
  },
  {
    name: 'schedule-change', group: 'families', title: 'Schedule change',
    when: 'When a coach’s schedule save, time off, or Cancel this day or rest of week cancels or re-prices a family’s lessons. One email per family per save (ADR-020). With only cancellations it reads as a cancel, like a single lesson’s (owner, 2026-11-21, I35).', sender: 'λ Change notifier', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{#if onlyCancelled}}{{#if oneLesson}}Cancelled: {{skaterNames}}’s lesson on {{firstDate}}{{else}}Cancelled: {{lessonCount}} lessons with Coach {{coachFirst}}{{/if}}{{else}}Changes to your upcoming lessons with Coach {{coachFirst}}{{/if}}',
    preheader: '{{#if onlyCancelled}}You won’t be charged.{{else}}{{#if cancelled}}Some lessons are cancelled. {{/if}}{{#if priceDown}}Good news: some lessons cost less. {{/if}}{{#if priceUp}}Some later lessons have a new price.{{/if}}{{/if}}',
    eyebrow: '{{#if onlyCancelled}}Lesson cancelled{{else}}Schedule change{{/if}}',
    headline: '{{#if onlyCancelled}}Coach {{coachFirst}} cancelled {{#if oneLesson}}a lesson{{else}}{{lessonCount}} lessons{{/if}}{{else}}Coach {{coachFirst}} changed their schedule{{/if}}',
    blocks: [
      'Hi {{familyFirst}},',
      { if: 'onlyCancelled', then: [
        'Coach {{coachFirst}} can’t teach {{#if oneLesson}}this lesson{{else}}these lessons{{/if}}, so {{#if oneLesson}}it’s{{else}}they’re{{/if}} cancelled:',
        { lessons: { each: 'cancelled', primary: '{{date}} · {{time}}', secondary: '{{skater}}', strike: true } },
        { notice: { tone: 'success', text: 'You won’t be charged.' } },
        { button: { label: 'Book another time', href: '{{bookUrl}}' } },
      ], else: [
      'This changes some of your upcoming lessons.',
      { if: 'cancelled', then: [
        { h: 'Cancelled' },
        { lessons: { each: 'cancelled', primary: '{{date}} · {{time}}', secondary: '{{skater}}', strike: true } },
        { fine: 'You won’t be charged for these. Book another time on BladeBook.' },
      ] },
      { if: 'priceDown', then: [
        { h: 'Good news: {{priceDownSummary}}' },
        { lessons: { each: 'priceDown', primary: '{{date}} · {{time}}', secondary: '{{skater}}', aside: '<s>{{oldPrice}}</s> {{newPrice}}' } },
      ] },
      { if: 'priceUp', then: [
        { h: 'New price' },
        { lessons: { each: 'priceUp', primary: '{{date}} · {{time}}', secondary: '{{skater}}', aside: '{{oldPrice}} → <b>{{newPrice}}</b>' } },
        { fine: 'A higher price applies only to lessons more than {{noticeHours}} hours away. If you’d rather not keep a lesson at the new price, you can cancel it on My bookings with no charge until the notice period starts.' },
      ] },
      { button: { label: 'See my bookings', href: '{{myBookingsUrl}}' } },
      ] },
    ],
    sample: {
      ...FAMILY,
      onlyCancelled: false,
      cancelled: [{ date: 'Mon, Nov 2', time: '6:00 AM', skater: 'Mia' }],
      priceDown: [], priceDownSummary: '',
      priceUp: [{ date: 'Wed, Nov 4', time: '6:30 AM', skater: 'Mia', oldPrice: '$50', newPrice: '$55' }, { date: 'Wed, Nov 11', time: '6:30 AM', skater: 'Mia', oldPrice: '$50', newPrice: '$55' }],
    },
    variants: [{
      slug: 'only-cancelled', label: 'only cancellations',
      when: 'A day or the rest of the week cancelled, time off, or a dropped block, with no price change: the same template, worded as a cancel (owner, 2026-11-21, I35).',
      sample: {
        ...FAMILY, onlyCancelled: true, oneLesson: false, skaterNames: 'Mia', firstDate: 'Mon, Nov 2', lessonCount: '2',
        cancelled: [{ date: 'Mon, Nov 2', time: '6:00 AM', skater: 'Mia' }, { date: 'Mon, Nov 2', time: '6:30 AM', skater: 'Mia' }],
        priceDown: [], priceDownSummary: '', priceUp: [],
      },
    }],
  },
  {
    name: 'skater-approved', group: 'families', title: 'Skater approved',
    when: 'When the coach approves a skater. With several coaches, one per coach.', sender: 'λ Student link sync', switchable: false,
    ...FROM_FAMILY, to: 'sarah.park@example.com',
    subject: '{{skater}} can now book lessons with Coach {{coachFirst}}',
    preheader: 'Coach {{coachFirst}} approved {{skater}}. Booking is open.',
    eyebrow: 'You’re all set',
    headline: 'Coach {{coachFirst}} approved {{skater}}',
    blocks: [
      'Hi {{familyFirst}},',
      'Good news: Coach {{coachName}} approved {{skater}}. You can see Coach {{coachFirst}}’s open times and book lessons now.',
      { button: { label: 'Book a lesson', href: '{{bookUrl}}' } },
      { fine: 'Sign in with the email and password you used to sign up.' },
    ],
    sample: { ...FAMILY, familyFirst: 'Sarah', skater: 'Ava' },
  },
  {
    name: 'signup-declined', group: 'families', title: 'Sign-up declined',
    when: 'When the coach declines a new skater (ADR-002 d2b).', sender: 'λ Student link sync', always: true,
    ...FROM_FAMILY, to: 'sarah.park@example.com',
    subject: 'Your sign-up with {{coachName}}',
    preheader: '{{skater}}’s sign-up wasn’t accepted.',
    eyebrow: 'Sign-up',
    headline: 'About {{skater}}’s sign-up',
    blocks: [
      'Hi {{familyFirst}},',
      '{{coachName}} doesn’t have room for new students right now, so {{skater}}’s sign-up wasn’t accepted.',
      'If you have questions, reply to this email and it goes to Coach {{coachFirst}}.',
    ],
    sample: { ...FAMILY, familyFirst: 'Sarah', skater: 'Ava' },
  },
  {
    name: 'skater-removed', group: 'families', title: 'Skater removed by the coach',
    when: 'When the coach removes a skater and that cancels upcoming lessons. Not sent when nothing was cancelled.', sender: 'λ Student link sync', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{skater}}’s upcoming lessons with Coach {{coachFirst}} are cancelled',
    preheader: 'You won’t be charged for them.',
    eyebrow: 'Lessons cancelled',
    headline: '{{skater}}’s upcoming lessons are cancelled',
    blocks: [
      'Hi {{familyFirst}},',
      'Coach {{coachName}} is no longer teaching {{skater}}, so these upcoming lessons are cancelled:',
      { lessons: { each: 'lessons', primary: '{{date}} · {{time}}', secondary: '{{rink}}', strike: true } },
      { notice: { tone: 'success', text: 'You won’t be charged for these lessons. Past lessons stay on your account.' } },
      'If you have questions, reply to this email and it goes to Coach {{coachFirst}}.',
    ],
    sample: {
      ...FAMILY, skater: 'Noah',
      lessons: [{ date: 'Fri, Oct 16', time: '7:00 AM', rink: 'Pelham Civic Center' }, { date: 'Fri, Oct 23', time: '7:00 AM', rink: 'Pelham Civic Center' }],
    },
  },

  /* ---------- Shared lessons (ADR-026, ADR-031, ADR-033) ---------- */
  {
    name: 'share-invitation', group: 'shared', title: 'Invitation to share a lesson',
    when: 'To the invited family, when another family enters their skater’s share code, or invites a skater onto a freed place (ADR-031 d10). One email per invitation, listing every date it covers (G-38, owner 2026-11-13); a series is one line with its start, how often and its end date (owner, 2026-11-25).', sender: 'λ Invite (consumer-invite)', always: true,
    ...FROM_FAMILY, to: 'tom.okafor@example.com',
    subject: '{{inviterName}} invited {{skater}} to share {{#if oneLesson}}a lesson{{else}}{{lessonCount}} lessons{{/if}}',
    preheader: '{{#if oneLesson}}{{date}} at {{time}}{{else}}Starting {{date}} at {{time}}{{/if}} with Coach {{coachFirst}}. {{skater}}’s share is {{share}}{{#if oneLesson}}{{else}} a lesson{{/if}}.',
    eyebrow: 'Shared lesson invitation',
    headline: '{{inviterName}} invited {{skater}} to share {{#if oneLesson}}a lesson{{else}}{{lessonCount}} lessons{{/if}}',
    blocks: [
      'Hi {{familyFirst}},',
      '{{inviterName}} invited {{skater}} to share {{inviterSkater}}’s {{#if oneLesson}}lesson{{else}}lessons{{/if}} with Coach {{coachFirst}}. The price is split, so {{skater}}’s share is {{share}}{{#if oneLesson}}{{else}} a lesson{{/if}}.',
      { if: 'oneLesson',
        then: [{ details: { rows: [['When', '{{date}} at {{time}}'], ['Where', '{{rink}}'], ['Length', '{{length}}'], ['{{skater}}’s share', '<b>{{share}}</b> (the lesson is {{fullPrice}})']] } }],
        else: [
          { lessons: { each: 'lessons', primary: '{{#if series}}Starts {{/if}}{{date}} · {{time}}{{#if series}} · {{frequency}} until {{until}}{{/if}}', aside: '{{share}}' } },
          { details: { rows: [['Where', '{{rink}}'], ['Length', '{{length}}'], ['Each lesson', '{{fullPrice}}, split between the skaters']] } },
        ] },
      '{{#if oneLesson}}If you accept, {{skater}} is booked straight away. If nobody answers before the lesson starts, the invitation expires and nothing is booked.{{else}}You can accept or decline each date. Each date you accept is booked straight away; a date nobody answers before it starts expires, and nothing is booked for it.{{/if}}',
      { button: { label: 'See the invitation', href: '{{invitationUrl}}' } },
      { fine: 'The button opens BladeBook and asks you to sign in. Nothing changes until you choose Accept or Decline there.' },
    ],
    sample: {
      ...FAMILY, familyFirst: 'Tom', inviterName: 'Grace Chen', inviterSkater: 'Mia', skater: 'Zoe',
      oneLesson: false, lessonCount: '3', date: 'Fri, Oct 16', time: '8:30 AM', rink: 'Pelham Civic Center', length: '30 min', share: '$25', fullPrice: '$50',
      lessons: [
        { series: true, date: 'Fri, Oct 16', time: '8:30 AM', frequency: 'Every week', until: 'Fri, Oct 30', share: '$25 each' },
      ],
      invitationUrl: 'https://family.bladebook.org/#/invite/8f2c1a',
    },
  },
  {
    name: 'share-invitation-declined', group: 'shared', title: 'Shared lesson invitation declined',
    when: 'To the inviting family, when the invited family declines. One email per answer, listing every date declined (G-38).', sender: 'λ Invite (consumer-invite)', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{inviteeName}} declined the invitation for {{inviteeSkater}}',
    preheader: '{{#if oneLesson}}{{skater}}’s lesson on {{date}} goes ahead as a private lesson.{{else}}{{skater}}’s {{lessonCount}} lessons go ahead as private lessons.{{/if}}',
    eyebrow: 'Shared lesson',
    headline: '{{inviteeSkater}} won’t be joining',
    blocks: [
      'Hi {{familyFirst}},',
      '{{inviteeName}} declined your invitation for {{inviteeSkater}} to share {{skater}}’s {{#if oneLesson}}lesson. The lesson goes ahead as a private lesson for {{skater}}.{{else}}lessons. These go ahead as private lessons for {{skater}}:{{/if}}',
      { if: 'oneLesson',
        then: [{ details: { rows: [['When', '{{date}} at {{time}}'], ['Where', '{{rink}}'], ['Price', '{{price}}']] } }],
        else: [
          { lessons: { each: 'lessons', primary: '{{date}} · {{time}}' } },
          { details: { rows: [['Where', '{{rink}}'], ['Price', '{{price}} a lesson']] } },
        ] },
      { button: { label: 'See my bookings', href: '{{myBookingsUrl}}', secondary: true } },
    ],
    sample: {
      ...FAMILY, inviteeName: 'Tom Okafor', inviteeSkater: 'Zoe', skater: 'Mia', oneLesson: false, lessonCount: '2', date: 'Fri, Oct 16', time: '8:30 AM',
      rink: 'Pelham Civic Center', price: '$50',
      lessons: [{ date: 'Fri, Oct 16', time: '8:30 AM' }, { date: 'Fri, Oct 23', time: '8:30 AM' }],
    },
  },
  {
    name: 'share-invitation-withdrawn', group: 'shared', title: 'Shared lesson invitation withdrawn',
    when: 'To the invited family, when the inviting family withdraws the invitation. One email per invitation, listing every date (G-38).', sender: 'λ Invite (consumer-invite)', always: true,
    ...FROM_FAMILY, to: 'tom.okafor@example.com',
    subject: '{{inviterName}} withdrew the invitation for {{skater}}',
    preheader: 'Nothing was booked for {{skater}}.',
    eyebrow: 'Shared lesson',
    headline: 'The invitation was withdrawn',
    blocks: [
      'Hi {{familyFirst}},',
      '{{inviterName}} withdrew the invitation for {{skater}} to share {{#if oneLesson}}the lesson with Coach {{coachFirst}} on <b>{{date}} at {{time}}</b>.{{else}}{{lessonCount}} lessons with Coach {{coachFirst}}:{{/if}}',
      { if: 'oneLesson', then: [], else: [{ lessons: { each: 'lessons', primary: '{{date}} · {{time}}', strike: true } }] },
      { notice: { tone: 'info', text: 'Nothing was booked for {{skater}}, and you don’t need to do anything.' } },
    ],
    sample: {
      ...FAMILY, familyFirst: 'Tom', inviterName: 'Grace Chen', skater: 'Zoe', oneLesson: false, lessonCount: '2', date: 'Fri, Oct 16', time: '8:30 AM',
      lessons: [{ date: 'Fri, Oct 16', time: '8:30 AM' }, { date: 'Fri, Oct 23', time: '8:30 AM' }],
    },
  },
  {
    name: 'share-no-longer-available', group: 'shared', title: 'Shared lesson no longer available',
    when: 'To the invited family, when the invitation reaches the lesson’s start unanswered, or they try to accept and the lesson has gone or their skater is no longer the coach’s student. Dates that end together are one email (G-38).', sender: 'λ Invite (consumer-invite)', always: true,
    ...FROM_FAMILY, to: 'tom.okafor@example.com',
    subject: '{{inviterName}}’s invitation is no longer available',
    preheader: 'Nothing was booked for {{skater}}.',
    eyebrow: 'Shared lesson',
    headline: '{{#if oneLesson}}This invitation is no longer available{{else}}These dates are no longer available{{/if}}',
    blocks: [
      'Hi {{familyFirst}},',
      '{{inviterName}}’s invitation for {{skater}} to share {{#if oneLesson}}the lesson with Coach {{coachFirst}} on <b>{{date}} at {{time}}</b> is no longer available, so {{skater}} wasn’t added.{{else}}these lessons with Coach {{coachFirst}} is no longer available, so {{skater}} wasn’t added to them:{{/if}}',
      { if: 'oneLesson', then: [], else: [{ lessons: { each: 'lessons', primary: '{{date}} · {{time}}', strike: true } }] },
      { notice: { tone: 'info', text: 'Nothing was booked for {{skater}}, and you won’t be charged.' } },
      { button: { label: 'Book a lesson', href: '{{bookUrl}}', secondary: true } },
    ],
    sample: {
      ...FAMILY, familyFirst: 'Tom', inviterName: 'Grace Chen', skater: 'Zoe', oneLesson: true, lessonCount: '1', date: 'Fri, Oct 16', time: '8:30 AM',
      lessons: [{ date: 'Fri, Oct 16', time: '8:30 AM' }],
    },
  },
  {
    name: 'share-joined', group: 'shared', title: 'Shared lesson joined',
    when: 'To both families, when the invited skater joins (ADR-031 d14). The same template, worded for each side by isInviter. One email to each family per answer, listing every date joined (G-38); a series is one line with its start, how often and its end date (owner, 2026-11-25).', sender: 'λ Invite (consumer-invite)', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com and tom.okafor@example.com',
    subject: '{{#if isInviter}}{{otherSkater}} is sharing {{skater}}’s {{#if oneLesson}}lesson on {{date}}{{else}}{{lessonCount}} lessons from {{date}}{{/if}}{{else}}{{skater}} is booked to share {{#if oneLesson}}a lesson on {{date}}{{else}}{{lessonCount}} lessons from {{date}}{{/if}}{{/if}}',
    preheader: '{{skater}}’s share is {{share}}{{#if oneLesson}}{{else}} a lesson{{/if}}.',
    eyebrow: 'Shared lesson booked',
    headline: '{{skater}} and {{otherSkater}} are sharing {{#if oneLesson}}a lesson{{else}}{{lessonCount}} lessons{{/if}}',
    blocks: [
      'Hi {{familyFirst}},',
      '{{#if isInviter}}{{otherFamily}} accepted your invitation. {{otherSkater}} is now sharing {{skater}}’s {{#if oneLesson}}lesson{{else}}lessons{{/if}} with Coach {{coachFirst}}, so the price is split.{{else}}{{skater}} is booked to share {{otherSkater}}’s {{#if oneLesson}}lesson{{else}}lessons{{/if}} with Coach {{coachFirst}}.{{/if}}',
      { if: 'oneLesson',
        then: [{ details: { rows: [['When', '{{date}} at {{time}}'], ['Where', '{{rink}}'], ['Skaters', '{{skater}} and {{otherSkater}}'], ['{{skater}}’s share', '<b>{{share}}</b> (the lesson is {{fullPrice}})']] } }],
        else: [
          { lessons: { each: 'lessons', primary: '{{#if series}}Starts {{/if}}{{date}} · {{time}}{{#if series}} · {{frequency}} until {{until}}{{/if}}', aside: '{{share}}' } },
          { details: { rows: [['Where', '{{rink}}'], ['Skaters', '{{skater}} and {{otherSkater}}'], ['Each lesson', '{{fullPrice}}, split between the skaters']] } },
        ] },
      'Need to cancel? Use My bookings. Cancelling within {{noticeHours}} hours of a lesson may mean a fee.',
      { button: { label: 'See my bookings', href: '{{myBookingsUrl}}' } },
    ],
    sample: {
      ...FAMILY, isInviter: true, otherFamily: 'Tom Okafor', skater: 'Mia', otherSkater: 'Zoe', oneLesson: false, lessonCount: '3', date: 'Fri, Oct 16', time: '8:30 AM',
      rink: 'Pelham Civic Center', share: '$25', fullPrice: '$50',
      lessons: [
        { series: true, date: 'Fri, Oct 16', time: '8:30 AM', frequency: 'Every week', until: 'Fri, Oct 30', share: '$25 each' },
      ],
    },
  },
  {
    name: 'share-other-cant-make-it', group: 'shared', title: 'Shared lesson — the other skater can’t make it',
    when: 'To the family who stays, when the other skater leaves before the notice period. The lesson is private at the full price at once; the family keeps it or cancels with no charge by the start of the notice period or 7 days after the other skater left, whichever comes first, and no answer keeps it (owner, 2026-11-23; ADR-031 d8). One email per leaving family’s change, listing every date with its own answer-by time (G-38).', sender: 'λ Change notifier', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: '{{#if oneLesson}}{{skater}}’s lesson on {{date}} is now private: keep or cancel{{else}}{{lessonCount}} of {{skater}}’s lessons are now private: keep or cancel{{/if}}',
    preheader: '{{otherSkater}} can’t make it, so the price is now {{fullPrice}}. {{#if oneLesson}}Cancel with no charge by {{answerBy}}.{{else}}The first date can be cancelled with no charge until {{answerBy}}.{{/if}}',
    eyebrow: 'The price changed',
    headline: '{{otherSkater}} can’t make {{skater}}’s shared {{#if oneLesson}}lesson{{else}}lessons{{/if}}',
    blocks: [
      'Hi {{familyFirst}},',
      '{{#if oneLesson}}{{otherSkater}} won’t be at the lesson they were sharing with {{skater}}, so it’s now a private lesson for {{skater}} at the full price. You can keep it, or cancel it with no charge.{{else}}{{otherSkater}} won’t be at {{lessonCount}} lessons they were sharing with {{skater}}, so they’re now private lessons for {{skater}} at the full price. For each date, you can keep it, or cancel it with no charge.{{/if}}',
      { if: 'oneLesson',
        then: [
          { details: { rows: [['When', '{{date}} at {{time}}'], ['Where', '{{rink}}'], ['New price', 'Private lesson at the full <b>{{fullPrice}}</b> ({{skater}}’s share was {{share}})'], ['Cancel it', 'No charge, until {{answerBy}}']] } },
          { notice: { tone: 'warning', title: 'No answer keeps the lesson', text: 'If you don’t answer by {{answerBy}}, {{skater}} keeps the lesson at {{fullPrice}}.' } },
        ],
        else: [
          { lessons: { each: 'lessons', primary: '{{date}} · {{time}}', secondary: 'Answer by {{answerBy}}' } },
          { details: { rows: [['Where', '{{rink}}'], ['New price', 'Private lesson at the full <b>{{fullPrice}}</b> each ({{skater}}’s share was {{share}})'], ['Cancel a date', 'No charge, until its answer-by time']] } },
          { notice: { tone: 'warning', title: 'No answer keeps the lessons', text: 'A date you don’t answer by its time stays booked at {{fullPrice}}. The first is due {{answerBy}}.' } },
        ] },
      { button: { label: 'Keep or cancel on My bookings', href: '{{myBookingsUrl}}' } },
      { fine: 'The button opens BladeBook and asks you to sign in.' },
    ],
    sample: {
      ...FAMILY, skater: 'Mia', otherSkater: 'Owen B.', oneLesson: false, lessonCount: '3', date: 'Mon, Oct 19', time: '6:00 AM', rink: 'Pelham Civic Center',
      fullPrice: '$50', share: '$25', answerBy: 'Sun, Oct 18 at 6:00 AM',
      lessons: [
        { date: 'Mon, Oct 19', time: '6:00 AM', answerBy: 'Sun, Oct 18 at 6:00 AM' },
        { date: 'Mon, Oct 26', time: '6:00 AM', answerBy: 'Wed, Oct 21 at 9:15 AM' },
        { date: 'Mon, Nov 2', time: '6:00 AM', answerBy: 'Wed, Oct 21 at 9:15 AM' },
      ],
    },
  },
  {
    name: 'share-dates-cancelled', group: 'shared', title: 'Shared lesson dates cancelled',
    when: 'To the family who stays, when they choose “Cancel all remaining dates” (ADR-031 d9). The coach isn’t emailed.', sender: 'λ Change notifier', always: true,
    ...FROM_FAMILY, to: 'grace.chen@example.com',
    subject: 'Cancelled: {{lessonCount}} of {{skater}}’s shared lessons',
    preheader: 'No charge for any of them.',
    eyebrow: 'Lessons cancelled',
    headline: 'You cancelled {{lessonCount}} lessons',
    blocks: [
      'Hi {{familyFirst}},',
      'As you asked, these remaining dates of {{skater}}’s shared lesson with Coach {{coachFirst}} are cancelled:',
      { lessons: { each: 'lessons', primary: '{{date}} · {{time}}', secondary: '{{rink}}', strike: true } },
      { notice: { tone: 'success', text: 'You won’t be charged for any of them.' } },
      { button: { label: 'Book another time', href: '{{bookUrl}}', secondary: true } },
    ],
    sample: {
      ...FAMILY, skater: 'Mia', lessonCount: '3',
      lessons: [{ date: 'Mon, Oct 26', time: '6:00 AM', rink: 'Pelham Civic Center' }, { date: 'Mon, Nov 2', time: '6:00 AM', rink: 'Pelham Civic Center' }, { date: 'Mon, Nov 9', time: '6:00 AM', rink: 'Pelham Civic Center' }],
    },
  },

  /* =========================== To the coach =========================== */
  {
    name: 'coach-morning', group: 'coach', title: 'Morning email',
    when: 'Around 7 AM on days with lessons, to the coach’s login email (ADR-023). Switch is Phase 2.', sender: 'λ Day-of reminder', switchable: true,
    ...FROM_COACH, to: 'dana.whitfield@gmail.com (login email)',
    subject: 'Today: {{lessonCount}} lessons, starting at {{firstTime}}',
    preheader: 'Open the rinkside app to check skaters in.',
    eyebrow: '{{today}}',
    headline: '{{lessonCount}} lessons today',
    blocks: [
      'Good morning, {{coachFirst}}.',
      { button: { label: 'Open the rinkside app', href: '{{rinksideUrl}}' } },
      { fine: 'Check skaters in from your phone. It uses the same email and password as the coach website.' },
      { h: 'Your lessons' },
      { lessons: { each: 'lessons', primary: '{{time}} · {{skaters}}', secondary: '{{length}} · {{rink}}{{#if shared}} · shared{{/if}}' } },
    ],
    sample: {
      ...COACH_SELF, today: 'Wed, Oct 14', lessonCount: '5', firstTime: '6:00 AM',
      lessons: [
        { time: '6:00 AM', skaters: 'Sam R. & Leo M.', length: '30 min', rink: 'Pelham Civic Center', shared: true },
        { time: '6:30 AM', skaters: 'Mia C.', length: '30 min', rink: 'Pelham Civic Center' },
        { time: '7:00 AM', skaters: 'Noah C.', length: '30 min', rink: 'Pelham Civic Center' },
        { time: '8:30 AM', skaters: 'Owen B.', length: '30 min', rink: 'Pelham Civic Center' },
        { time: '10:00 AM', skaters: 'Leo M.', length: '45 min', rink: 'Pelham Civic Center' },
      ],
    },
  },
  {
    name: 'coach-late-cancellation', group: 'coach', title: 'A family cancelled late',
    when: 'When a family cancels inside the coach’s notice period (ADR-009). One email per cancellation, listing every late lesson in it (G-38). Earlier cancellations send nothing.', sender: 'λ Change notifier', always: true,
    ...FROM_COACH, to: 'dana.whitfield@gmail.com (login email)',
    subject: '{{#if oneLesson}}Late cancellation: {{skater}}, {{date}} at {{time}}{{else}}Late cancellations: {{lessonCount}} lessons from {{familyName}}{{/if}}',
    preheader: '{{familyName}} cancelled inside your {{noticeHours}}-hour notice period.',
    eyebrow: 'Late cancellation',
    headline: '{{#if oneLesson}}{{skater}} cancelled {{date}} at {{time}}{{else}}{{familyName}} cancelled {{lessonCount}} lessons late{{/if}}',
    blocks: [
      { if: 'oneLesson',
        then: [
          '{{familyName}} cancelled {{skater}}’s lesson on <b>{{date}} at {{time}}</b>, inside your {{noticeHours}}-hour notice period. You may charge a late cancellation fee.',
          { details: { rows: [['Lesson', '{{date}} at {{time}}'], ['Where', '{{rink}}'], ['Cancelled', '{{cancelledAt}}'], ['Family', '{{familyName}}']] } },
          '{{#if sharedWith}}{{sharedWith}} keeps the lesson at their share.{{else}}The time is open for booking again.{{/if}}',
        ],
        else: [
          '{{familyName}} cancelled these lessons inside your {{noticeHours}}-hour notice period. You may charge a late cancellation fee for each.',
          { lessons: { each: 'lessons', primary: '{{date}} · {{time}}', secondary: '{{skater}}{{#if sharedWith}} · {{sharedWith}} keeps the lesson at their share{{/if}}' } },
          { details: { rows: [['Where', '{{rink}}'], ['Cancelled', '{{cancelledAt}}'], ['Family', '{{familyName}}']] } },
        ] },
      { button: { label: 'See your calendar', href: '{{calendarUrl}}' } },
    ],
    sample: {
      ...COACH_SELF, familyName: 'Grace Chen', skater: 'Mia C.', oneLesson: true, lessonCount: '1', date: 'Fri, Oct 16', time: '8:30 AM', rink: 'Pelham Civic Center',
      cancelledAt: 'Thu, Oct 15 at 7:42 PM', noticeHours: '24', sharedWith: '',
      lessons: [{ date: 'Fri, Oct 16', time: '8:30 AM', skater: 'Mia C.', sharedWith: '' }],
    },
  },
  /* Batch 39 (Prevent Booking.md d9, d38, d42): sent once per new block by the 2 AM run. The choice is made on Payments,
     never from the email. No amount. Design only until Batch 39 sends it. */
  {
    name: 'coach-booking-paused', group: 'coach', title: 'Booking paused: keep or cancel (Batch 39)', designOnly: true,
    when: 'When a family’s booking is paused for an unpaid balance: at the 2 AM Central run, once per new pause. One line per weekly series (d49). Not sent when the family has no upcoming lessons (d47). If the coach never answers, the lessons stay booked.', sender: 'λ Late-payment run', always: true,
    ...FROM_COACH, to: 'dana@whitfieldskating.com (business email, else login email)',
    subject: '{{familyName}} family: booking paused for an unpaid balance',
    preheader: 'Keep or cancel their upcoming lessons.',
    eyebrow: 'Booking paused',
    headline: 'Keep or cancel the {{familyName}} family’s lessons?',
    blocks: [
      'The {{familyName}} family has a balance more than {{days}} overdue, so they can’t book new lessons with you until it’s paid.',
      'They still have these lessons booked:',
      { lessons: { each: 'lessons', primary: '{{date}}, {{time}} — {{skater}}{{#if frequency}} ({{frequency}}){{/if}}' } },
      'Do you want to keep these lessons or cancel them? If you don’t choose, they stay booked.',
      { button: { label: 'Choose on Payments', href: '{{paymentsUrl}}' } },
    ],
    sample: { ...COACH_SELF, familyName: 'Chen', days: '7 days', lessons: PAUSED_SERIES },
  },
  /* No total since Batch 36 (owner, 2026-12-21): unpaid late cancellations count in the Unpaid figure on Payments and
     Today, and a total here leaving them out would disagree with it. Late cancellations aren't listed. */
  {
    name: 'coach-unpaid-weekly', group: 'coach', title: 'Unpaid lessons',
    when: 'Weekly, Monday morning: every past lesson unpaid for more than 7 days, listed every week until it is marked paid or waived (ADR-018, amended 2026-11-12). No total, and late cancellations aren’t listed; they’re on Payments (Batch 36; owner, 2026-12-21).', sender: 'λ Unpaid-lesson reminder', switchable: true,
    ...FROM_COACH, to: 'dana.whitfield@gmail.com (login email)',
    subject: '{{lessonCount}} lessons are still unpaid',
    preheader: 'Mark each one paid or waived on Payments.',
    eyebrow: 'Weekly · unpaid lessons',
    headline: '{{lessonCount}} lessons are still unpaid',
    blocks: [
      'You have unpaid lessons from more than {{threshold}} ago. Please mark each one as paid or waived.',
      { lessons: { each: 'lessons', primary: '{{date}} · {{time}} · {{skater}}{{#if note}} · {{note}}{{/if}}', aside: '{{amount}}' } },
      { button: { label: 'Open Payments', href: '{{paymentsUrl}}' } },
      'A lesson stays on this list every Monday until you mark it paid or waived.',
    ],
    sample: {
      ...COACH_SELF, lessonCount: '4', threshold: '7 days',
      lessons: [{ date: 'Fri, Sep 4', time: '6:30 AM', skater: 'Leo M.', amount: '$50', note: 'No-show' }, { date: 'Fri, Oct 2', time: '6:00 AM', skater: 'Ella A.', amount: '$25', note: 'Shared lesson · their share' }, { date: 'Mon, Oct 5', time: '8:30 AM', skater: 'Owen B.', amount: '$50', note: 'Attendance not recorded' }, { date: 'Fri, Oct 9', time: '6:30 AM', skater: 'Ella A.', amount: '$50', note: '' }],
    },
  },
  /* Batch 38 (Late-Payment Fee.md d38, scenario 3.8): the weekly list shows a lesson with its fee split out, as
     Payments does. feeSplit is set only on a line with an unwaived fee. No total, as the sent email since Batch 36
     (owner, 2026-12-21). Design only until Batch 38 sends it. */
  {
    name: 'coach-unpaid-weekly-batch38', group: 'coach', title: 'Unpaid lessons, with late-payment fees (Batch 38)', designOnly: true,
    when: 'Weekly, Monday morning, as the unpaid-lessons email: a lesson whose late-payment fee was added is listed at the whole amount, split out.', sender: 'λ Unpaid-lesson reminder', switchable: true,
    ...FROM_COACH, to: 'dana.whitfield@gmail.com (login email)',
    subject: '{{lessonCount}} lessons are still unpaid',
    preheader: 'Mark each one paid or waived on Payments.',
    eyebrow: 'Weekly · unpaid lessons',
    headline: '{{lessonCount}} lessons are still unpaid',
    blocks: [
      'You have unpaid lessons from more than {{threshold}} ago. Please mark each one as paid or waived.',
      { lessons: { each: 'lessons', primary: '{{date}} · {{time}} · {{skater}}{{#if note}} · {{note}}{{/if}}', secondary: '{{#if feeSplit}}{{feeSplit}}{{/if}}', aside: '{{amount}}' } },
      { button: { label: 'Open Payments', href: '{{paymentsUrl}}' } },
      'A lesson stays on this list every Monday until you mark it paid or waived. You can waive a late-payment fee alone on Payments.',
    ],
    sample: {
      ...COACH_SELF, lessonCount: '4', threshold: '7 days',
      lessons: [
        { date: 'Fri, Sep 4', time: '6:30 AM', skater: 'Leo M.', amount: '$60.00', note: 'No-show', feeSplit: '$60.00 ($50.00 + $10.00 late-payment fee)' },
        { date: 'Fri, Oct 2', time: '6:00 AM', skater: 'Ella A.', amount: '$35.00', note: 'Shared lesson · their share', feeSplit: '$35.00 ($25.00 + $10.00 late-payment fee)' },
        { date: 'Mon, Oct 5', time: '8:30 AM', skater: 'Owen B.', amount: '$50.00', note: 'Attendance not recorded', feeSplit: '' },
        { date: 'Mon, Oct 5', time: '6:30 AM', skater: 'Mia C.', amount: '$60.00', note: '', feeSplit: '$60.00 ($50.00 + $10.00 late-payment fee)' },
      ],
    },
  },
  {
    name: 'coach-lessons-passed', group: 'coach', title: 'Lessons that passed before they could be cancelled',
    when: 'When a stuck schedule change finishes after some of its lessons’ times (ADR-010, LESSON_PASSED).', sender: 'λ Change notifier', always: true,
    ...FROM_COACH, to: 'dana.whitfield@gmail.com (login email)',
    subject: '{{lessonCount}} lessons passed before they could be cancelled',
    preheader: 'You can waive them and contact the families.',
    eyebrow: 'Schedule change',
    headline: 'Some lessons couldn’t be cancelled in time',
    blocks: [
      'Your schedule change has finished. These lessons were due to be cancelled, but their time passed before the cancellation could be applied:',
      { lessons: { each: 'lessons', primary: '{{date}} · {{time}}', secondary: '{{skater}} · {{familyName}}' } },
      'The families weren’t told these were cancelled. You can waive the lessons on Payments, and reply to the families yourself.',
      { button: { label: 'Open Payments', href: '{{paymentsUrl}}' } },
    ],
    sample: { ...COACH_SELF, lessonCount: '2', lessons: [{ date: 'Mon, Nov 2', time: '6:00 AM', skater: 'Mia C.', familyName: 'Grace Chen' }, { date: 'Mon, Nov 2', time: '6:30 AM', skater: 'Owen B.', familyName: 'Priya Banerjee' }] },
  },
  {
    name: 'business-email-confirmation', group: 'coach', title: 'Confirm your business email',
    when: 'To a coach’s new business email, at sign-up step 4 or from Profile. Sent by BladeBook, not Cognito.', sender: 'api-coach (not yet named in architecture.md)', always: true,
    ...FROM_COACH, to: 'dana@whitfieldskating.com (the new address)',
    subject: 'Confirm your business email for BladeBook',
    preheader: 'Families will reply to this address once it’s confirmed.',
    eyebrow: 'Business email',
    headline: 'Confirm this email address',
    blocks: [
      'Hi {{coachFirst}},',
      'You asked to use <b>{{newEmail}}</b> as your business email on BladeBook. Families’ replies to your lesson emails will come here.',
      { button: { label: 'Confirm this address', href: '{{confirmUrl}}' } },
      { fine: 'The button opens BladeBook. Sign in if asked, then choose Confirm. The link works once, for 3 days, until {{expiresAt}}.' },
      { fine: 'Didn’t ask for this? You can ignore this email. Nothing changes until the address is confirmed.' },
    ],
    sample: { coachFirst: 'Dana', newEmail: 'dana@whitfieldskating.com', confirmUrl: 'https://app.bladebook.org/#/confirm-email/4b7e9d', expiresAt: 'Fri, Oct 16 at 8:15 AM' },
  },

  /* =========================== To BladeBook Support =========================== */
  /* Batch 28b (owner, 2026-12-07): the ticket, with its full details, to the support mailbox only. Every value is what
     was typed on a signed-out form, so nothing here is trusted; SES escapes each {{value}} in the HTML. */
  {
    name: 'support-ticket', group: 'support', title: 'A support ticket',
    when: 'To the support mailbox, when someone sends the BladeBook Support form on the coach website, the rinkside page or the family website (Batch 28b).', sender: 'api-coach or api-client (the Support form)', always: true,
    from: 'BladeBook Support <lessons@{domain}>', replyTo: 'no-reply@{domain}', to: 'the support mailbox (a deploy-time setting)',
    subject: 'Support ticket: turn off two-step sign-in ({{side}})',
    preheader: 'Check the details against the account before emailing its login address.',
    eyebrow: 'Support ticket',
    headline: 'Someone asked to turn off two-step sign-in',
    blocks: [
      'The BladeBook Support form was sent from the {{side}} website. Nothing has changed on any account.',
      { details: { rows: [['Ticket', '{{ticketId}}'], ['Sent', '{{sentAt}}'], ['Name', '{{name}}'], ['Login email', '{{email}}'], ['{{memberLabel}}', '{{memberName}}'], ['{{countLabel}}', '{{count}}'], ['Phone ends in', '{{phoneLast4}}']] } },
      { fine: 'Follow docs/runbooks/mfa-support.md. Check these details against the account, then write to the account’s login email from Cognito, never the address typed here.' },
    ],
    sample: { side: 'coach', ticketId: '3f9c2a71-5d4e-4b8a-9c1f-2e7d6a5b4c30', sentAt: 'Mon, Dec 7, 2026 at 7:05 PM UTC', name: 'Dana Whitfield', email: 'dana.whitfield@gmail.com', memberLabel: 'One student', memberName: 'Mia Chen', countLabel: 'How many students', count: '24', phoneLast4: '0142' },
  },

  /* =========================== From BladeBook Support, to the account =========================== */
  /* Batch 37 (owner, 2026-12-16): the two emails of docs/runbooks/mfa-support.md steps 3 and 4, sent by
     support-ticket.sh as support-admin to the account's login email from Cognito, never an address typed in the ticket.
     From support@, Reply-To the support mailbox, so the person's reply reaches the owner. Each names the ticket ID and
     nothing typed in the form. */
  {
    name: 'support-mfa-confirm', group: 'support-account', title: 'Did you ask to turn off two-step sign-in?',
    when: 'To the account’s login email, once the ticket’s details match the account (mfa-support.md step 3): support-ticket.sh emailed <ticketId>.', sender: 'support-ticket.sh, as support-admin', always: true,
    ...FROM_SUPPORT, to: 'the account’s login email, from Cognito',
    subject: 'Did you ask to turn off two-step sign-in on BladeBook?',
    preheader: 'If it was you, reply within 48 hours with your ticket number. Nothing changes unless you do.',
    eyebrow: 'Two-step sign-in',
    headline: 'Did you ask to turn off two-step sign-in?',
    blocks: [
      'Hi,',
      'Someone sent the BladeBook Support form asking to turn off two-step sign-in on the BladeBook account for this email address.',
      { notice: { tone: 'info', title: 'If it was you', text: 'Reply to this email within 48 hours with your ticket number, shown below. We’ll turn two-step sign-in off, and you can then log in with your password.' } },
      'Nothing changes on your account unless you reply.',
      { notice: { tone: 'warning', title: 'If it wasn’t you', text: 'Don’t reply. Someone may know your password, so change it: on the BladeBook Log in page, choose Forgot/change password.' } },
      { details: { rows: [['Ticket', '{{ticketId}}']] } },
    ],
    sample: { ticketId: '3f9c2a71-5d4e-4b8a-9c1f-2e7d6a5b4c30' },
  },
  {
    name: 'support-mfa-turned-off', group: 'support-account', title: 'Two-step sign-in is off',
    when: 'To the account’s login email, once two-step sign-in is off and every session is signed out (mfa-support.md step 4): support-ticket.sh turn-off <ticketId>.', sender: 'support-ticket.sh, as support-admin', always: true,
    ...FROM_SUPPORT, to: 'the account’s login email, from Cognito',
    subject: 'Two-step sign-in is off on your BladeBook account',
    preheader: 'Log in with your password. You can turn it on again under Profile.',
    eyebrow: 'Two-step sign-in',
    headline: 'Two-step sign-in is off',
    blocks: [
      'Hi,',
      'As you asked, two-step sign-in is now off on your BladeBook account. Every device that was logged in has been logged out, including the lost one.',
      'You can log in with your email and password.',
      { button: { label: 'Log in to BladeBook', href: '{{logInUrl}}' } },
      { notice: { tone: 'info', title: 'Want it on again?', text: 'Turn two-step sign-in on under {{#if coach}}Profile → Account{{else}}Profile{{/if}}. It sets up from scratch with a new QR code, so the lost phone’s code no longer works.' } },
      { details: { rows: [['Ticket', '{{ticketId}}']] } },
    ],
    sample: { ticketId: '3f9c2a71-5d4e-4b8a-9c1f-2e7d6a5b4c30', coach: true, logInUrl: 'https://app.bladebook.org/' },
  },
];

/* =========================== Sent by Cognito =========================== */
/* Not an SES template. Cognito fills in only {####} (the code) and {username}, and with no custom message
   trigger (owner, 2026-11-06) it sends this one message for every code: sign-up, forgot password and a
   changed email. So it names no coach or family and states no expiry (24 hours for a sign-up code, 1 hour
   for a password code). Pasted into the user pool's message settings (see README). */
export const COGNITO = [
  {
    name: 'cognito-code', group: 'cognito', title: 'Verification code',
    when: 'Every code Cognito sends: sign-up (family step 3, coach step 2), forgot password, and a family’s changed email. One message for all three.', sender: 'Cognito (the user pool’s verification message)',
    from: 'BladeBook <lessons@{domain}>', replyTo: 'no-reply@{domain}', to: 'the address being confirmed',
    subject: 'Your BladeBook code: {####}',
    preheader: 'Enter this code on the BladeBook page that asked for it.',
    eyebrow: 'Your code', headline: 'Your BladeBook code',
    blocks: [
      'Enter this code on the BladeBook page that asked for it:',
      { code: '{####}' },
      { fine: 'Didn’t ask for a code? You can ignore this email. Nothing changes without it.' },
    ],
  },
];
