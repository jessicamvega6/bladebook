/* Family two-step sign-in: multi-factor authentication (MFA) with an authenticator app (Batch 35; ADR-MASTER §2, amended
   2026-12-03). Copied from the coach's (coach/screens-profile-mfa.js, Batch 28): a Signing in card on Profile, the same
   three setup steps, and turning it off. The code at log-in is client/screens-other-side.js's login-code page, which now
   serves every family that turns it on.

   Words: "two-step sign-in", not "MFA". It's optional. It belongs to the account in Cognito, so for a family who also
   coaches it's one setting: turning it on or off here does the same on the coach website. Cognito has no backup codes;
   a lost phone goes through BladeBook Support (Batch 28). Static designs. */

const FAM_MFA_KEY = 'KRUG S4ZA NBSW Y3DP EBLW 64TM MQQH';
/** A drawn stand-in for the QR code (the real one encodes otpauth://totp/BladeBook:<login email>?secret=…). */
function famMfaQr() {
  const n = 25, cell = 6, finder = (x, y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  let rects = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let on;
    if (finder(x, y)) { const fx = x < 7 ? x : x - (n - 7), fy = y < 7 ? y : y - (n - 7); on = fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4); }
    else on = (hash('fam' + x * 29 + y * 13) % 100) < 46;
    if (on) rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}"/>`;
  }
  return `<svg class="mfa-qr" viewBox="-12 -12 ${n * cell + 24} ${n * cell + 24}" role="img" aria-label="QR code to add BladeBook to your authenticator app"><rect x="-12" y="-12" width="${n * cell + 24}" height="${n * cell + 24}" fill="#fff"/><g fill="#1E292D">${rects}</g></svg>`;
}
const famMfaUi = () => (state.ui.famMfa ??= { on: false, step: 0, wrong: false, since: 'Oct 14' });

/* ================= Profile: the Signing in card ================= */
function famMfaCard() {
  const u = famMfaUi();
  return card(row(`<span class="roundicon">${ic('phone', 16)}</span>${rowTitle(`Two-step sign-in ${u.on ? badge('On', 'success', 'check') : badge('Off', 'neutral')}`,
    u.on ? `On since ${u.since}. When you log in, you type your password and then a code from your authenticator app.`
      : 'Optional. Ask for a code from an app on your phone as well as your password, so nobody can log in with your password alone.')}`,
    u.on ? B('Turn off', 'secondary', 'famMfaOffAsk', { sm: true }) : B('Turn on', 'secondary', 'famMfaStart', { sm: true }), { cls: 'row--boxed' }),
    { title: 'Signing in', sub: `You log in with ${esc(state.me.email)}. To change your password, use Forgot/change password on Log in.` });
}

/* ================= Turning it on ================= */
const FAM_MFA_STEPS = ['Check it’s you', 'Add to the app', 'Type a code'];
const famMfaSteps = i => `<ol class="mfa-steps">${FAM_MFA_STEPS.map((t, k) => `<li class="${k < i ? 'is-done' : k === i ? 'is-now' : ''}"><span>${k < i ? ic('check', 12) : k + 1}</span>${t}</li>`).join('')}</ol>`;
MODALS.famMfaSetup = () => {
  const u = famMfaUi();
  if (u.step === 0) return `
  ${famMfaSteps(0)}
  <h2 class="h2">Turn on two-step sign-in</h2>
  <p class="fine">Each time you log in, you’ll type your password and then a 6-digit code from an app on your phone.</p>
  <div class="mfa-need">${ic('phone', 18)}<div><b>You need an authenticator app</b><span>Google Authenticator or Microsoft Authenticator are free from your phone’s app store. Install one first.</span></div></div>
  ${INP('fam-mfa-pw', 'Your password', 'ui.famMfa.pw', { type: 'password', hint: `For ${esc(state.me.email)}` })}
  <p class="fine">Also a coach on BladeBook? It’s the same setting there: your coach website will ask for the code too.</p>
  <div class="dialog__actions">${B('Cancel', 'secondary', 'closeModal')}${B('Continue', 'primary', 'famMfaNext', { iconR: 'arrowR' })}</div>`;
  if (u.step === 1) return `
  ${famMfaSteps(1)}
  <h2 class="h2">Add BladeBook to the app</h2>
  <div class="mfa-scan">${famMfaQr()}<div class="mfa-scan__how">
    <ol class="mfa-how"><li>Open the authenticator app.</li><li>Tap <b>+</b> or <b>Add account</b>.</li><li>Choose <b>Scan a QR code</b> and point your phone at this code.</li></ol>
    <div class="mfa-phone"><span class="muted-sm">On your phone now?</span>${B('Open in my authenticator app', 'secondary', '', { sm: true })}</div></div></div>
  <details class="mfa-key"${u.showKey ? ' open' : ''}><summary>Can’t scan it? Type a key instead</summary>
    <div class="mfa-key__row"><code class="mono">${FAM_MFA_KEY}</code>${B('Copy', 'ghost', '', { sm: true, icon: 'copy' })}</div>
    <p class="fine">In the app, choose <b>Enter a setup key</b> and name it BladeBook. The key works like a password, so don’t share it.</p></details>
  <div class="dialog__actions">${B('Back', 'secondary', 'famMfaBack')}${B('I’ve added it', 'primary', 'famMfaNext', { iconR: 'arrowR' })}</div>`;
  return `
  ${famMfaSteps(2)}
  <h2 class="h2">Type the code the app shows</h2>
  <p class="fine">The app now lists <b>BladeBook</b> with a 6-digit code. Type it here to finish. The code changes every 30 seconds; any code it shows now works.</p>
  ${u.wrong ? banner('danger', 'That code didn’t match. Check you added BladeBook from this page, then type the newest code.') : ''}
  ${codeBoxes(u.wrong ? ['', '', '', '', '', ''] : ['3', '0', '7', '1', '', ''])}
  <div class="dialog__actions">${B('Back', 'secondary', 'famMfaBack')}${B('Turn on', 'primary', 'famMfaOn')}</div>`;
};

/* ================= Turning it off ================= */
MODALS.famMfaOff = () => `
  <div class="dialog__icon dialog__icon--danger">${ic('lock', 22)}</div>
  <h2 class="h2">Turn off two-step sign-in?</h2>
  <p class="fine">You’ll log in with your password only. To confirm, type a code from your authenticator app.</p>
  ${codeBoxes(['', '', '', '', '', ''])}
  <p class="fine">Also a coach on BladeBook? This turns it off on your coach website too. Turning it on again gives you a new code to add.</p>
  <div class="dialog__actions">${B('Keep it on', 'secondary', 'closeModal')}${B('Turn off', 'danger', 'famMfaOffDo')}</div>`;

Object.assign(ACTIONS, {
  famMfaStart() { Object.assign(famMfaUi(), { step: 0, wrong: false, pw: '', showKey: false }); state.modal = { kind: 'famMfaSetup' }; },
  famMfaNext() { const u = famMfaUi(); u.step = Math.min(2, u.step + 1); u.wrong = false; },
  famMfaBack() { const u = famMfaUi(); u.step = Math.max(0, u.step - 1); u.wrong = false; },
  famMfaOn() { famMfaUi().on = true; state.modal = null; state.flash = 'Two-step sign-in is on. Next time you log in, you’ll be asked for a code from the app.'; },
  famMfaOffAsk() { state.modal = { kind: 'famMfaOff' }; },
  famMfaOffDo() { famMfaUi().on = false; state.modal = null; state.flash = 'Two-step sign-in is off. You’ll log in with your password only.'; },
});

/* ================= presets ================= */
const famMfaAt = (st, o) => { st.screen = 'profile'; st.ui.famMfa = { on: false, step: 0, wrong: false, since: 'Oct 14', ...o }; };
PRESETS.push(
  { id: 'ClientProfileMfaOff', file: 'profile-mfa-off', group: 'Profile', title: 'Profile — two-step sign-in off', note: 'New 2026-12-06 (Batch 35; ADR-MASTER §2, amended 2026-12-03). The Signing in card at the foot of Profile: two-step sign-in is optional for families, as for coaches, and starts off. Static design.', setup: st => famMfaAt(st, {}) },
  { id: 'ClientMfaSetup1', file: 'mfa-setup-1-password', group: 'Profile', title: 'Turn on two-step sign-in — 1 · check it’s you', note: 'New 2026-12-06 (Batch 35). As the coach’s (Batch 28): what it means, the app needed, and the password. A family who also coaches is told it’s the same setting on the coach website (one Cognito account).', setup: st => { famMfaAt(st, {}); st.modal = { kind: 'famMfaSetup' }; } },
  { id: 'ClientMfaSetup2', file: 'mfa-setup-2-scan', group: 'Profile', title: 'Turn on two-step sign-in — 2 · add to the app', note: 'New 2026-12-06 (Batch 35). The QR code (a drawn stand-in) from Cognito’s AssociateSoftwareToken, with the key to type instead. Always a new key, so a lost phone’s old code never works again.', setup: st => { famMfaAt(st, { step: 1 }); st.modal = { kind: 'famMfaSetup' }; } },
  { id: 'ClientMfaSetup3', file: 'mfa-setup-3-code', group: 'Profile', title: 'Turn on two-step sign-in — 3 · type a code', note: 'New 2026-12-06 (Batch 35). The first code proves the app was set up (VerifySoftwareToken); only then is it turned on.', setup: st => { famMfaAt(st, { step: 2 }); st.modal = { kind: 'famMfaSetup' }; } },
  { id: 'ClientMfaSetupWrong', file: 'mfa-setup-3-wrong', group: 'Profile', title: 'Turn on two-step sign-in — wrong code', note: 'New 2026-12-06 (Batch 35). The code didn’t match, so it stays off.', setup: st => { famMfaAt(st, { step: 2, wrong: true }); st.modal = { kind: 'famMfaSetup' }; } },
  { id: 'ClientMfaOn', file: 'profile-mfa-on', group: 'Profile', title: 'Profile — two-step sign-in on', note: 'New 2026-12-06 (Batch 35). Back on Profile with the confirmation; the card shows On since today, and Turn off.', setup: st => { famMfaAt(st, { on: true }); st.flash = 'Two-step sign-in is on. Next time you log in, you’ll be asked for a code from the app.'; } },
  { id: 'ClientMfaOff', file: 'mfa-off', group: 'Profile', title: 'Turn off two-step sign-in', note: 'New 2026-12-06 (Batch 35). Always confirms, with a current code. Lost the phone? That’s BladeBook Support, not this box.', setup: st => { famMfaAt(st, { on: true }); st.modal = { kind: 'famMfaOff' }; } },
);
