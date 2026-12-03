/* BladeBook Support (Batch 28; FeatureDecriptions/Support.md, owner 2026-12-03). Signed out: the person asking can't log
   in. A page of frequently asked questions (FAQ) on passwords and two-step sign-in, then the two-step sign-in form.
   Reached from Log in (here and on the rinkside page) and from the code step's "Lost your phone?".
   The coach website takes coach tickets (api-coach); the family website has its own page and form (api-client).
   Static designs only: the pages aren't wired up in the demo. */

const supShell = (main, aside = '') => authShell(main, aside, { ctx: 'BladeBook Support', right: `<a class="link" href="${href('login')}">Back to log in</a>` });
const supQ = (q, a) => `<div class="sup-q"><h3 class="sup-q__q">${q}</h3><div class="sup-q__a">${a}</div></div>`;

/* ================= The FAQ ================= */
SCREENS.support = () => supShell(`<div class="sup-stack">
  ${card(`<h1 class="h1">BladeBook Support</h1>
    <p class="lede">Help with logging in to the coach website and the rinkside page.</p>`)}
  ${card(`
    ${supQ('I forgot my password', `On Log in, choose <b>Forgot your password?</b> We email a 6-digit code to your login email; type it with a new password. You don’t need to contact us.`)}
    ${supQ('My password doesn’t work', 'Check Caps Lock and that it’s the email you log in with. After five wrong passwords, wait a few minutes before trying again. Still stuck? Reset it with <b>Forgot your password?</b>')}
    ${supQ('The code email hasn’t come', 'Look in spam for an email from BladeBook. It goes to your login email, not your business email. Codes last an hour; you can ask for a new one.')}`, { title: 'Password' })}
  ${card(`
    ${supQ('My codes don’t work', 'Codes depend on your phone’s clock. In your phone’s settings, set the date and time to automatic, then type the newest code. Each one lasts 30 seconds.')}
    ${supQ('I lost my phone, got a new one, or deleted the authenticator app', 'Without the app you can’t get a code, and BladeBook has no backup codes. Ask us to turn two-step sign-in off (below). Then log in with your password and turn it on again with your new phone: it sets up from scratch, so the old phone’s codes stop working.')}
    ${supQ('How turning it off works', `<ol class="numlist">
      <li>Send the form below.</li>
      <li>We check your details against your account.</li>
      <li>We email your <b>login email</b> to ask if the request was yours.</li>
      <li>Reply within 48 hours and we turn two-step sign-in off and sign you out everywhere. No reply in 48 hours and nothing changes; you’d need to send a new request.</li></ol>
      <p class="fine">We never ask for your password.</p>`)}`, { title: 'Two-step sign-in' })}
  ${card(`<div class="sup-cta"><div>${rowTitle('Still can’t log in with two-step sign-in?', 'Ask us to turn it off.')}</div>${B('Ask BladeBook Support', 'primary', '', { href: href('support-form') })}</div>`, { cls: 'card--attn' })}</div>`);

/* ================= The form ================= */
SCREENS['support-form'] = () => supShell(card(`
  <h1 class="h1">Turn off two-step sign-in</h1>
  <p class="lede">Tell us who you are so we can find your account. We’ll only ever reply to your BladeBook login email.</p>
  <div class="grid2">${INP('sup-first', 'First name', 'ui.sup.first')}${INP('sup-last', 'Last name', 'ui.sup.last')}</div>
  ${INP('sup-email', 'Login email', 'ui.sup.email', { type: 'email', hint: 'The email you log in to BladeBook with.' })}
  <div class="grid2">${INP('sup-count', 'How many students do you have?', 'ui.sup.count', { type: 'number' })}${INP('sup-student', 'One student’s name', 'ui.sup.student')}</div>
  ${INP('sup-phone', 'Last 4 digits of your phone number', 'ui.sup.phone', { mono: true, placeholder: '0142', hint: 'The phone number on your BladeBook profile.' })}
  ${B('Send', 'primary', '', { block: true, lg: true, href: href('support-sent') })}
  <p class="fine center">This form is for two-step sign-in only. For a password, use <a class="link" href="${href('forgot')}">Forgot your password?</a></p>`),
  help('Why these questions?', 'They help us check the request is really yours before we email you. Nothing changes on your account until you reply to that email.'));

/* ================= Sent ================= */
SCREENS['support-sent'] = () => supShell(card(`
  <div class="mailicon">${ic('mail', 26)}</div>
  <h1 class="h1 center">Thanks. We’ve got your request.</h1>
  <p class="lede center">If the details match a BladeBook account, you’ll get an email from <b>BladeBook Support</b> at that account’s login email with what to do next.</p>
  <p class="fine center">Reply to it within 48 hours to have two-step sign-in turned off. With no reply, nothing changes and you’d need to send a new request.</p>
  ${B('Back to log in', 'secondary', '', { block: true, href: href('login') })}`, { cls: 'card--center' }));

/* ================= presets ================= */
const supForm = st => { st.ui.sup = { first: 'Dana', last: 'Whitfield', email: 'dana.whitfield@gmail.com', count: '24', student: 'Mia Chen', phone: '0142' }; };
PRESETS.push(
  { id: 'CoachSupport', file: 'support', group: 'Sign in', title: 'BladeBook Support', note: 'New 2026-12-03 (Batch 28; FeatureDecriptions/Support.md). Signed out. Reached from Log in, the rinkside page’s log-in, and Lost your phone? on the code step. Password problems point to Forgot your password?; two-step sign-in problems end in the form. Static design only.', setup: st => { st.authed = false; st.screen = 'support'; } },
  { id: 'CoachSupportForm', file: 'support-form', group: 'Sign in', title: 'BladeBook Support — the two-step sign-in form', note: 'New 2026-12-03 (owner). A coach gives name, login email, how many students, one student’s name and the last 4 digits of their phone (required since 2026-12-03). Sent to api-coach, saved as a ticket and emailed to the owner. The firewall rate-limits it. Static design only.', setup: st => { st.authed = false; st.screen = 'support-form'; supForm(st); } },
  { id: 'CoachSupportSent', file: 'support-sent', group: 'Sign in', title: 'BladeBook Support — sent', note: 'New 2026-12-03 (owner). The same message whether or not the email has an account, so the form can’t be used to learn which emails are registered. The support mailbox’s address is decided later. Static design only.', setup: st => { st.authed = false; st.screen = 'support-sent'; } },
);
