/* A family who is also a coach (Batch 33; FeatureDecriptions/Coach Who Is Also a Parent.md, "Adding the coach side",
   owner 2026-11-30; ADR-023 d10). The coach website's half: a family signs in here with their family email and
   password, the coach API answers 403, and instead of signing out the website asks whether they're also signing up
   as a coach. Yes signs in again with the note (Cognito ClientMetadata) so the post-authentication trigger adds the
   Coach group; the website refreshes its token, the coach API answers NO_PROFILE, and coach sign-up opens at the
   business details, the login email already verified.

   Asked on the coach website's log-in only, not on the rinkside page (same app client). The question only shows
   after a correct password, so it tells a stranger nothing about which emails belong to families. No link to the
   family website (owner, 2026-11-26). Families aren't offered two-step sign-in, so no code step here. */

/** Whoever just logged in: the email typed on Log in. */
const osWho = () => state.auth.email || '';
const osUi = () => (state.ui.os ??= { fromFamily: false, refused: false });
/** A banner above the card in an authShell page, so the existing pages are drawn unchanged beneath it. */
const osAbove = (html, b) => html.replace('<div class="wcol">', `<div class="wcol">${b}`);

/* ================= The question ================= */
SCREENS['family-ask'] = () => authShell(card(`
  <div class="os-icon">${ic('users', 24)}</div>
  <h1 class="h1">Are you a skater or parent also signing up for BladeBook as a coach?</h1>
  <p class="lede">You logged in as <b>${esc(osWho())}</b>, which has a family account. This website is for coaches.</p>
  <ul class="os-list">
    <li>${ic('check', 16)}<span><b>Yes</b>: type your password once more, then set up how families reach and pay you.</span></li>
    <li>${ic('lock', 16)}<span>Same email and password here and on your family website. Your family account doesn’t change.</span></li>
  </ul>
  <div class="os-btns">${B('No, log out', 'secondary', 'osNo', { lg: true })}${B('Yes, sign up as a coach', 'primary', 'osYes', { lg: true, iconR: 'arrowR' })}</div>`),
  help('Your own skaters', 'Families booking with you never see that you also have a family account. If your own skater takes lessons with you, add your coach code on your family website and approve them like any student.'),
  { ctx: 'For coaches', right: '' });

/* ================= Yes: sign in again, with the note ================= */
SCREENS['family-again'] = () => authShell(card(`
  <h1 class="h1">Type your password again</h1>
  <p class="lede">To add a coach side to your account, BladeBook logs you in once more.</p>
  <div class="field"><label class="label" for="os-email">Login email</label><input id="os-email" class="ctl" value="${esc(osWho())}" disabled></div>
  ${INP('os-pw', 'Password', 'ui.os.pw', { type: 'password', placeholder: '••••••••', hint: 'The password you use on your family website.' })}
  ${B('Continue', 'primary', 'osAgain', { block: true, lg: true })}
  <p class="fine center"><a class="link" data-act="osNo">Log out instead</a></p>`),
  '', { ctx: 'For coaches', right: '' });

/* ================= No: logged out, with today's reason ================= */
const osLogin = SCREENS.login;
SCREENS.login = () => osUi().refused
  ? osAbove(osLogin(), banner('info', 'Logged out', 'This sign-in can’t use the coach website.'))
  : osLogin();

/* ================= After Yes: coach sign-up at the business details ================= */
const osSignup = SCREENS.signup;
SCREENS.signup = () => osUi().fromFamily && state.auth.signup === 2
  ? osAbove(osSignup(), banner('success', 'Your login email is already verified', 'It’s the one you use on your family website. Now tell families how to reach and pay you.'))
  : osSignup();

Object.assign(ACTIONS, {
  osNo() { osUi().refused = true; state.authed = false; go('login'); },
  osYes() { go('family-again'); },
  osAgain() { osFamilyCoach(state); go('signup'); },
});
/** A family, now setting up as a coach: the login email is the one they logged in with; names come from the account. */
function osFamilyCoach(st) {
  Object.assign(st.profile, { loginEmail: st.auth.email, businessEmail: st.auth.email });
  st.auth.signup = 2; st.auth.bizSame = true; st.ui.os = { fromFamily: true };
}

/* ================= presets ================= */
/** The presets' sample: Grace Chen, logging in on the coach website. The pages show whatever email was typed. */
const osAsGrace = st => { st.auth.email = 'grace.chen@example.com'; Object.assign(st.profile, { first: 'Grace', last: 'Chen' }); };
PRESETS.push(
  { id: 'CoachFamilyAsk', file: 'family-ask', group: 'Sign in', title: 'A family logs in — are you also signing up as a coach?', note: 'New 2026-12-03 (Batch 33). Grace Chen logged in here with her family email and password. The coach API refused the sign-in (403); instead of logging her out, the website keeps the sign-in and asks. It shows only after a correct password, so it reveals nothing to someone guessing emails. Only on this log-in: the rinkside page keeps today’s refusal. No link to the family website (owner, 2026-11-26).', setup: st => { osAsGrace(st); st.authed = false; st.screen = 'family-ask'; } },
  { id: 'CoachFamilyAgain', file: 'family-again', group: 'Sign in', title: 'Yes — type your password again', note: 'New 2026-12-03 (Batch 33). Yes logs in again with a note attached (Cognito’s ClientMetadata), which tells the sign-in trigger to add the coach side. The email is the one already signed in and can’t be changed.', setup: st => { osAsGrace(st); st.authed = false; st.screen = 'family-again'; } },
  { id: 'CoachFamilyNo', file: 'family-no', group: 'Sign in', title: 'No — logged out', note: 'New 2026-12-03 (Batch 33). No logs out with today’s reason from the coach API.', setup: st => { st.authed = false; st.screen = 'login'; st.ui.os = { refused: true }; } },
  { id: 'CoachFamilySignup', file: 'signup-from-family', group: 'Sign up', title: 'After Yes — business details, email already verified', note: 'New 2026-12-03 (Batch 33). The trigger added the coach side; the website refreshed its token and the coach API answered NO_PROFILE, so coach sign-up opens at the business details (ADR-016), steps 1 and 2 done: the account and its login email already exist. If the account has no first and last name in Cognito, the page asks for them, as the built page already does. When coach sign-up gains its licence gate (ADR-016), this path passes it too.', setup: st => { osAsGrace(st); st.screen = 'signup'; osFamilyCoach(st); } },
);
