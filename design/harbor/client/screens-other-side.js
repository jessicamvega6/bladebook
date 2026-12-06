/* A coach who is also a parent (Batch 33; FeatureDecriptions/Coach Who Is Also a Parent.md; ADR-023 d10, amended
   2026-11-30). The family website's half: a coach signs in here with their coach email and password, the family API
   answers 403, and instead of signing out the website asks whether they're also signing up as a skater.
   Yes signs in again with the note (Cognito ClientMetadata) so the post-authentication trigger adds the Client group;
   the website refreshes its token, the family API answers NO_ACCOUNT, and family sign-up opens, signed in.
   Also here: the code step on the family log-in, for a coach who turned two-step sign-in on (question 6, 2026-11-30).
   Since Batch 35 (owner, 2026-12-03) any family can turn it on under Profile, so this step serves every family with it on.

   The question only shows after a correct password (and code), so it tells a stranger nothing about which emails
   belong to coaches. No link to the coach website (owner, 2026-11-26). */

/** Whoever just logged in: the email typed on Log in. */
const osWho = () => state.auth.email || '';
const osUi = () => (state.ui.os ??= { again: false, wrong: false, fromCoach: false, refused: false });
/** A banner above the card in an authShell page, so the existing pages are drawn unchanged beneath it. */
const osAbove = (html, b) => html.replace('<div class="wcol">', `<div class="wcol">${b}`);

/* ================= The question ================= */
SCREENS['coach-ask'] = () => authShell(card(`
  <div class="os-icon">${ic('users', 24)}</div>
  <h1 class="h1">Are you a coach also signing up for BladeBook as a skater?</h1>
  <p class="lede">You logged in as <b>${esc(osWho())}</b>, which has a coach account. This website is for families booking lessons.</p>
  <ul class="os-list">
    <li>${ic('check', 16)}<span><b>Yes</b>: type your password once more, then add your coach codes and your skaters, like any family.</span></li>
    <li>${ic('lock', 16)}<span>Same email and password here and on your coach website. Your coach account doesn’t change.</span></li>
  </ul>
  <div class="os-btns">${B('No, log out', 'secondary', 'osNo', { lg: true })}${B('Yes, sign up as a skater', 'primary', 'osYes', { lg: true, iconR: 'arrowR' })}</div>`),
  help('Booking with yourself?', 'Add your own coach code at the next step. Your skater then waits for your approval on the Students page, like any other family’s.'),
  { ctx: 'For families', right: '' });

/* ================= Yes: sign in again, with the note ================= */
SCREENS['coach-again'] = () => authShell(card(`
  <h1 class="h1">Type your password again</h1>
  <p class="lede">To add a family side to your account, BladeBook logs you in once more.</p>
  <div class="field"><label class="label" for="os-email">Email</label><input id="os-email" class="ctl" value="${esc(osWho())}" disabled></div>
  ${INP('os-pw', 'Password', 'ui.os.pw', { type: 'password', placeholder: '••••••••', hint: 'The password you use on your coach website.' })}
  ${B('Continue', 'primary', 'osAgain', { block: true, lg: true })}
  <p class="fine center"><a class="link" data-act="osNo">Log out instead</a></p>`),
  '', { ctx: 'For families', right: '' });

/* ================= The code step on the family log-in (coach accounts with two-step sign-in on) ================= */
SCREENS['login-code'] = () => {
  const u = osUi();
  return authShell(card(`
  <h1 class="h1">Enter your sign-in code</h1>
  <p class="lede">Open your authenticator app and type the 6-digit code it shows for <b>BladeBook</b>.</p>
  ${u.wrong ? banner('danger', 'That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.') : ''}
  <div class="label">Code</div>${codeBoxes(u.wrong ? ['', '', '', '', '', ''] : ['4', '8', '2', '', '', ''])}
  ${B(u.again ? 'Continue' : 'Log in', 'primary', u.again ? 'osCodeAgain' : 'osCode', { block: true, lg: true })}
  <p class="fine center">${A_('login', 'Back to log in')}</p>`),
  help('Why a code?', `Two-step sign-in is on for your account, so BladeBook asks for a code after your password. You turn it on and off under Profile; if you also coach, it’s the same setting on your coach website. Lost your phone? <a class="link" href="${href('support')}">Ask BladeBook Support</a>.`),
  { right: `Not you? <a class="link" href="${href('login')}">Log in as someone else</a>` });
};

/* ================= No: logged out, with today's reason ================= */
const osLogin = SCREENS.login;
SCREENS.login = () => osUi().refused
  ? osAbove(osLogin(), banner('info', 'Logged out', 'This sign-in can’t use the family website.'))
  : osLogin();

/* ================= After Yes: family sign-up, signed in ================= */
const osSignup = SCREENS.signup;
SCREENS.signup = () => osUi().fromCoach && (suUi().step || 0) === 0
  ? osAbove(osSignup().replace(/Already have an account\? <a class="link"[^>]*>Log in<\/a>/, ''), banner('success', 'You can now sign up as a family', 'Add the codes of the coaches your skaters take lessons with, then your details and your skaters. You won’t need a new password.'))
  : osSignup();

Object.assign(ACTIONS, {
  osNo() { Object.assign(osUi(), { refused: true, again: false }); state.authed = false; go('login'); },
  osYes() { Object.assign(osUi(), { again: true, wrong: false }); go('coach-again'); },
  osAgain() { go('login-code'); },
  osCode() { osUi().wrong = false; go('coach-ask'); },
  osCodeAgain() { Object.assign(osUi(), { again: false, fromCoach: true }); suUi(); state.ui.su.step = 0; go('signup'); },
});

/* ================= presets ================= */
/** The presets' sample: Coach Dana, logging in on the family website. The pages show whatever email was typed. */
const osAsDana = st => { st.auth.email = 'dana.whitfield@gmail.com'; };
PRESETS.push(
  { id: 'ClientLoginCode', file: 'login-code', group: 'Sign in', title: 'Log in — two-step sign-in code (a coach’s account)', note: 'New 2026-12-03 (Batch 33; question 6, owner 2026-11-30). A coach who turned two-step sign-in on is asked for the code on the family website too, after the password. The same Cognito challenge and wording as the coach website’s (Batch 28). Families without a coach account aren’t offered two-step sign-in and never see this page.', setup: st => { st.authed = false; st.screen = 'login-code'; } },
  { id: 'ClientLoginCodeWrong', file: 'login-code-wrong', group: 'Sign in', title: 'Log in — wrong code', note: 'New 2026-12-03 (Batch 33). A wrong or out-of-date code: the boxes clear.', setup: st => { st.authed = false; st.screen = 'login-code'; st.ui.os = { wrong: true }; } },
  { id: 'ClientCoachAsk', file: 'coach-ask', group: 'Sign in', title: 'A coach logs in — are you also signing up as a skater?', note: 'New 2026-12-03 (Batch 33). Coach Dana logged in here with her coach email and password. The family API refused the sign-in (403); instead of logging her out, the website keeps the sign-in and asks. It shows only after a correct password (and code), so it reveals nothing to someone guessing emails. No link to the coach website (owner, 2026-11-26).', setup: st => { osAsDana(st); st.authed = false; st.screen = 'coach-ask'; } },
  { id: 'ClientCoachAgain', file: 'coach-again', group: 'Sign in', title: 'Yes — type your password again', note: 'New 2026-12-03 (Batch 33). Yes logs in again with a note attached (Cognito’s ClientMetadata), which tells the sign-in trigger to add the family side. The email is the one already signed in and can’t be changed. With two-step sign-in on, the code page follows, with Continue instead of Log in, and the note goes with the code too.', setup: st => { osAsDana(st); st.authed = false; st.screen = 'coach-again'; st.ui.os = { again: true }; } },
  { id: 'ClientCoachNo', file: 'coach-no', group: 'Sign in', title: 'No — logged out', note: 'New 2026-12-03 (Batch 33). No logs out with today’s reason from the family API.', setup: st => { st.authed = false; st.screen = 'login'; st.ui.os = { refused: true }; } },
  { id: 'ClientCoachSignup', file: 'signup-from-coach', group: 'Sign up', title: 'After Yes — family sign-up, already logged in', note: 'New 2026-12-03 (Batch 33). The trigger added the family side; the website refreshed its token and the family API answered NO_ACCOUNT, so family sign-up opens, logged in, as it does today for a family who logged in before finishing. Step 2 then shows the email locked and asks no password, and the email-code step is skipped (already verified). The feature note says sign-up opens “at the skaters step”; it starts at coach codes here, since a family’s coach codes and details come before its skaters. The owner may rule otherwise.', setup: st => { osAsDana(st); st.authed = true; acSu(st, { first: 'Dana', last: 'Whitfield', email: st.auth.email }); st.ui.os = { fromCoach: true }; } },
);
