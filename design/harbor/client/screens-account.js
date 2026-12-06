/* Client — account screens: log in, forgot password, sign-up, home, profile, payments (Phase 2).
   Specs: FeatureDecriptions/Client Sign Up, ClientHomeView, ClientProfileView; ADR-002; ADR-007;
   ADR-016 d7a; ADR-022 d6–d7 (a family with no approved skater sees only their own account);
   ADR-026 d4–d5 (share codes, the shared-lesson invitation page); ADR-033 (only a coach's accepted skaters can be
   invited, so there's no seat waiting for the coach and no warning banner).
   Registers SCREENS login / forgot / signup / home / profile / invite / payments, ACTIONS ac* and inv*, MODALS ac*, PRESETS. */

/** A skater's ticked coaches during sign-up; every chosen coach until the family changes it. */
const suSel = (u, key) => (u[key] ??= [...suCids(u)]).filter(id => suCids(u).includes(id));
const acUi = () => (state.ui.ac ??= { fp: 0, newName: '', newMinor: 0, newOrg: 0, newNum: '', adding: false, newCoaches: [], newNone: false, coachAdding: false, coachCode: '', coachKids: [] });
const suUi = () => (state.ui.su ??= { step: 0, code: '', coaches: [], forWho: 1, first: 'Sarah', last: 'Park', phone: '(205) 555-0196', email: 'sarah.park@example.com', pw: '', pw2: '', sms: true, skaters: [], draft: '', draftMinor: 0, draftOrg: 0, draftNum: '', selfOrg: 0, selfNum: '' });
/* Skating organizations a skater can be registered with: Phase 1 takes these three (ADR-029 d2, Learn to Skate USA added
   2026-10-16); Skate Canada and Hockey Canada are Phase 2. The number is required and can't be checked (no API); the coach
   checks it themselves if they want to (FeatureDecriptions/Client Sign Up). */
const SKATE_ORGS = [{ name: 'U.S. Figure Skating', num: 'Member number', eg: 'e.g. 1234567', fmt: '' }, { name: 'USA Hockey', num: 'Registration number', eg: 'e.g. 2027KQ4815MX3T', fmt: ': 14 characters, 9 digits and 5 letters' }, { name: 'Learn to Skate USA', num: 'Member number', eg: 'e.g. 1234567', fmt: '' }];
const orgLine = s => `${SKATE_ORGS[s.org].name} <span class="mono">#${esc(s.num)}</span>`;
/* The number is free text, so it's cleaned (spaces out, uppercase) and its shape checked before it's saved; the cleaned form
   is stored (Client Sign Up; Open-Pending §2b). USA Hockey: 14 characters, 9 digits and 5 letters (the season's check digit
   will be a setting, not code). U.S. Figure Skating's and Learn to Skate USA's formats aren't known yet: letters and digits
   only, up to 20.
   This checks the shape only, never that the number is real. */
const acCleanNum = n => String(n || '').replace(/\s+/g, '').toUpperCase();
function acNumError(org, n) {
  const c = acCleanNum(n), digits = (c.match(/[0-9]/g) || []).length;
  if (!c) return '';
  if (!/^[A-Z0-9]+$/.test(c)) return 'Use letters and numbers only.';
  if (org === 1) return c.length >= 14 && !(c.length === 14 && digits === 9) ? 'USA Hockey numbers are 14 characters: 9 digits and 5 letters.' : '';
  return c.length > 20 ? 'That’s too long for a member number.' : '';
}
const acNumOk = (org, n) => { const c = acCleanNum(n); return !!c && !acNumError(org, n) && (org !== 1 || c.length === 14); };
/** Organization picker plus number field for one skater. base is the ui state path ('ui.su', 'ui.ac'); orgKey/numKey are fields on it. */
const skaterOrgFields = (base, orgKey, numKey, idp, act) => { const u = getPath(base), org = SKATE_ORGS[u[orgKey]]; return `
  <div class="fieldset ac-org"><div class="label">Skating organization</div>${SEG(SKATE_ORGS.map(o => o.name), u[orgKey], act, [], { block: true })}</div>
  ${INP(idp, org.num, `${base}.${numKey}`, { live: true, mono: true, placeholder: org.eg, error: acNumError(u[orgKey], u[numKey]), hint: `From the skater’s ${org.name} membership for this season${org.fmt}. It changes every season.` })}`; };
/* Share codes (ADR-026 d4): every skater has one, issued when the skater is created. A family gives it to a family they
   want to share a lesson with. A skater's code never changes (owner, 2026-10-13).
   Shape (owner, 2026-10-13): the first 3 letters of the first name, filled from the last name if it's shorter (Bo Li → BOL),
   accents dropped, then a dash and 5 random characters from the coach code's look-alike-free set: MIA-4K7QX. */
const SHARE_ALPHABET = 'ABCDEFGHJKMNPQRTVWXYZ2346789';
const acSharePrefix = name => String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
const acShareCode = (name, seed) => { let h = hash(name + seed), c = ''; for (let i = 0; i < 5; i++) { c += SHARE_ALPHABET[h % SHARE_ALPHABET.length]; h = Math.floor(h / SHARE_ALPHABET.length) + 7919 * (i + 1); } return `${acSharePrefix(name)}-${c}`; };
/* Texts to families are Phase 2 (owner, 2026-10-12): until then every reminder and cancellation goes by email. */
const smsLater = () => `<div class="fieldset"><div class="label">Text reminders ${badge('Phase 2', 'neutral')}</div><div class="hint">Texts come in Phase 2. Until then every reminder and cancellation comes by email.</div></div>`;
const SMS_TERMS = 'Texts arrive the morning of a lesson and when a lesson is cancelled. Msg &amp; data rates may apply. Reply STOP to stop, HELP for help. Email reminders always go out.';
const coachPhoto = (sz = 'lg') => avatar(initials(coachName()), sz);
/* Several coaches at sign-up (ADR-025 d2, amended 2026-10-06; designed 2026-10-13). Each code is looked up as it's typed.
   The first coach found carries on as before ("Continue with Dana"); "Add another coach" keeps it and clears the box for the
   next code. Each skater then picks which of those coaches they join, and waits for each one separately. */
/** The coaches chosen so far, plus the one whose code is in the box now. Coach Dana when nothing is entered (static pages). */
const suCids = u => { const f = findCoach(u.code), ids = [...u.coaches]; if (f && !ids.includes(f.id)) ids.push(f.id); return ids.length ? ids : [DANA]; };
const suMulti = u => suCids(u).length > 1;
const suCoachWords = u => suMulti(u) ? 'your coaches' : `Coach ${esc(coachById(suCids(u)[0]).first)}`;
/** A share code typed where a coach code goes: three letters, then a dash (MIA-4K7QX). Only the dash's place tells them
    apart, so a share code typed without its dash gets the ordinary no-match message. */
const acLooksLikeShare = code => /^\s*[a-z]{3}\s*-\s*[a-z0-9]{5}\s*$/i.test(String(code || ''));
const SHARE_IN_COACH_BOX = 'That looks like a skater’s share code. Ask your coach for their coach code.';
/** Code check, as the lookup does it: letters and digits only, 8 of them. */
function acCodeState(code, taken = []) {
  const c = findCoach(code);
  if (!c && acLooksLikeShare(code)) return 'share';
  if (c === null) return 'typing';
  if (!c) return 'wrong';
  return taken.includes(c.id) ? 'dup' : 'found';
}
const famAside = () => help('How signing up works', `Each coach gives you a code. You create an account, add the skater (you or your child), and each coach approves them. Booking with a coach opens as soon as they do.`);
const coachFound = (c, extra = '') => `<div class="found">${avatar(initials(cName(c)))}<div><div class="found__name">Coach ${esc(cName(c))}</div></div>${extra}</div>`;
const coachChip = () => { const ids = suCids(suUi()); return card(`${eyebrow(ids.length > 1 ? 'Signing up with' : 'Signing up with')}${ids.map(id => { const c = coachById(id); return `<div class="found found--plain">${avatar(initials(cName(c)), '')}<div><div class="found__name">Coach ${esc(cName(c))}</div><div class="found__sub mono">${c.code}</div></div></div>`; }).join('')}`); };
/** Add a skater lists only coaches who've approved one of the family's skaters (G-18, owner 2026-11-13): a waiting
 *  family is never given a coach's ID (ADR-MASTER §16). A coach still waiting is reached with "None of my coaches yet"
 *  and then Add a coach with their code. */
const acApprovedCoachIds = () => myCoachIds().filter(cid => myKids().some(k => linkOf(k, cid) === 'ACTIVE'));
const acWaitingCoachIds = () => myCoachIds().filter(cid => !acApprovedCoachIds().includes(cid));
/** Which coaches a skater joins, when there's more than one. act toggles one coach; on is the ticked list. */
const suCoachPick = (ids, on, act, args = []) => ids.length < 2 ? '' : `<div class="fieldset"><div class="label">Which coaches?</div><div class="ac-coachkids">${ids.map(id => { const c = coachById(id); return CHK(`Coach ${esc(cName(c))}`, on.includes(id), act, [...args, id]); }).join('')}</div>${on.length ? '' : `<div class="hint hint--error">${ic('alert', 14)}Pick at least one coach.</div>`}</div>`;

/* ================= Log in, forgot password: BladeBook's own forms, calling Cognito from the browser (ADR-023 d11) ================= */
SCREENS.login = () => authShell(card(`
  <h1 class="h1">Log in</h1><p class="lede">Book lessons and see your skaters’ schedule.</p>
  ${state.auth.notice ? banner('success', state.auth.notice) : ''}
  ${INP('ac-login-email', 'Email', 'auth.email', { type: 'email' })}
  ${INP('ac-login-pw', 'Password', 'auth.pw', { type: 'password', placeholder: '••••••••' })}
  <div class="fine"><a class="link" href="${href('forgot')}">Forgot/change password</a></div>
  ${B('Log in', 'primary', 'acLogin', { block: true, lg: true })}
  <a class="link sup-link" href="${href('support')}">BladeBook Support</a>`),
  help('First time here?', `You need a code from your coach to sign up. <a class="link" href="${href('signup')}">Sign up with a coach code</a>.`));

SCREENS.forgot = () => {
  const u = acUi();
  return authShell(card(u.fp === 0 ? `
    <h1 class="h1">Reset your password</h1><p class="lede">We’ll email a 6-digit code to the address you log in with.</p>
    ${INP('ac-fp-email', 'Email', 'auth.email', { type: 'email' })}
    ${B('Email me a code', 'primary', 'acForgotSend', { block: true, lg: true })}
    <p class="fine center">${A_('login', 'Back to log in')}</p>` : `
    <h1 class="h1">Enter the code and a new password</h1><p class="lede">We sent a code to <b>${esc(state.auth.email || '')}</b>. It expires in an hour.</p>
    <div class="label">Code</div>${codeBoxes(['5', '1', '8', '3', '0', '6'])}
    ${INP('ac-fp-pw', 'New password', 'auth.newpw', { type: 'password', placeholder: 'At least 8 characters' })}
    ${pwRules()}
    ${B('Set new password', 'primary', 'acForgotDone', { block: true, lg: true })}
    <p class="fine center"><a class="link" data-act="acForgotSend">Send a new code</a> · ${A_('login', 'Back to log in')}</p>`),
    help('No email?', 'Check spam for a message from BladeBook. The code goes to the email you log in with.'),
    { right: `Remembered it? <a class="link" href="${href('login')}">Log in</a>` });
};

/* ================= Sign-up (ADR-002) ================= */
SCREENS.signup = () => {
  const u = suUi(), cs = acCodeState(u.code, u.coaches), self = u.forWho === 0, ids = suCids(u), multi = ids.length > 1, who = suCoachWords(u);
  const right = `Already have an account? <a class="link" href="${href('login')}">Log in</a>`;
  if (u.step === 0) {
    const c = findCoach(u.code), added = u.coaches.map(coachById), n = added.length + (cs === 'found' ? 1 : 0);
    // A code in the box that doesn't check out blocks Continue, so a mistyped second coach is never dropped without the family noticing.
    const bad = added.length > 0 && (cs === 'wrong' || cs === 'share' || cs === 'dup');
    return authShell(card(`
    <h1 class="h1">Join your coach on BladeBook</h1><p class="lede">Enter the code your coach gave you. More than one coach? Add each one’s code.</p>
    ${added.map((ac, i) => coachFound(ac, B('Remove', 'ghost', 'acSuDropCoach', { sm: true, args: [i] }))).join('')}
    ${INP('ac-code', added.length ? 'Another coach’s code' : 'Coach code', 'ui.su.code', { live: true, mono: true, placeholder: 'e.g. K7QM-4X9T', error: cs === 'wrong' ? 'That code doesn’t match a coach. Check it with your coach. Codes are 8 letters and numbers.' : cs === 'share' ? SHARE_IN_COACH_BOX : cs === 'dup' ? `Coach ${esc(c.first)} is already on your list.` : '', hint: cs === 'typing' ? 'It links your account to your coach’s lessons.' : '' })}
    ${cs === 'found' ? coachFound(c, badge('Code found', 'success', 'check')) + `<button type="button" class="addrow" data-act="acSuAddCoach">${ic('plus', 16)}Add another coach</button>`
      : !added.length ? `<div class="empty-coach">${ic('user', 20)}<span>Your coach will appear here so you can check it’s the right one.</span></div>` : ''}
    ${B(n > 1 ? `Continue with ${n} coaches` : n === 1 ? `Continue with ${esc((cs === 'found' ? c : added[0]).first)}` : 'Continue', 'primary', 'acSuNext', { block: true, lg: true, iconR: n ? 'arrowR' : '', disabled: !n || bad })}
    <p class="fine center">${bad ? `Fix the code or clear the box to continue with ${n > 1 ? `${n} coaches` : `Coach ${esc(added[0].first)}`}.` : n ? 'Wrong coach? Check the code with them.' : 'No code? Ask your coach. Every coach has their own.'}</p>`), famAside(), { steps: 0, ctx: 'Family sign up', right });
  }

  if (u.step === 1) return authShell(card(`
    <h1 class="h1">About you</h1><p class="lede">The person who books and pays for lessons.</p>
    <div class="fieldset"><div class="label">Who are the lessons for?</div>${SEG(['Me (18 or older)', 'A child I’m guardian of'], u.forWho, 'acSuFor', [], { block: true })}<div class="hint">${self ? 'You’re the skater. Under 18? Your guardian signs up and adds you.' : 'Sign up as yourself. You add your child on step 4.'}</div></div>
    <div class="grid2">${INP('ac-su-first', self ? 'First name' : 'Your first name', 'ui.su.first')}${INP('ac-su-last', self ? 'Last name' : 'Your last name', 'ui.su.last')}</div>
    <div class="grid2">${INP('ac-su-phone', 'Mobile phone', 'ui.su.phone', { type: 'tel' })}${INP('ac-su-email', 'Email', 'ui.su.email', { type: 'email', hint: 'For logging in, confirmations and reminders.' })}</div>
    ${INP('ac-su-pw', 'Password', 'ui.su.pw', { type: 'password', placeholder: 'At least 8 characters' })}
    ${pwRules()}
    ${INP('ac-su-pw2', 'Confirm password', 'ui.su.pw2', { type: 'password', placeholder: 'Type it again', hint: 'Type it again rather than pasting. Pasting is turned off here.' })}
    ${smsLater()}
    <div class="actions"><div>${B('Back', 'ghost', 'acSuBack', { icon: 'arrowL' })}</div><div class="actions__r">${B('Create account', 'primary', 'acSuNext', { lg: true })}</div></div>`),
    `<div class="stack">${coachChip()}${help(self ? 'Skating yourself' : 'Signing up for your child?', self ? 'Reminders, confirmations and payment reminders all come to you.' : 'Sign up as yourself. You add your child as a skater on step 4, and you can add more than one.')}</div>`,
    { steps: 1, ctx: 'Family sign up', right });

  if (u.step === 2) return authShell(card(`
    <div class="mailicon">${ic('mail', 26)}</div>
    <h1 class="h1 center">Check your email</h1><p class="lede center">We sent a 6-digit code to <b>${esc(u.email)}</b>.<br>It expires in 24 hours.</p>
    ${codeBoxes(['4', '8', '2', '9', '', ''])}
    ${B('Verify email', 'primary', 'acSuNext', { block: true, lg: true })}
    <p class="fine center"><a class="link" data-act="noop">Resend code</a> · <a class="link" data-act="acSuBack">Use a different email</a></p>`, { cls: 'card--center' }),
    help('Why a code?', 'It proves the email is yours before lesson reminders go there. Can’t find it? Check spam for “Your verification code” from BladeBook.'),
    { steps: 2, ctx: 'Family sign up', right: '' });

  if (u.step === 3) {
    if (self) return authShell(card(`
      <h1 class="h1">You’re the skater</h1><p class="lede">Check your details. This is who ${who} will see.</p>
      <div class="skater">${avatar(initials(`${u.first} ${u.last}`))}<div class="skater__text"><b>${esc(u.first)} ${esc(u.last)} ${badge('You', 'primary')}</b><small>Adult · from your account details</small></div></div>
      ${CHK('I’m 18 or older', !!u.selfAdult, 'acSuSelfAdult', [], 'If you’re under 18, a guardian needs to sign up and add you as their skater.')}
      ${skaterOrgFields('ui.su', 'selfOrg', 'selfNum', 'ac-su-self-num', 'acSuSelfOrg')}
      ${suCoachPick(ids, suSel(u, 'selfCoaches'), 'acSuSelfCoach')}
      <p class="fine">Booking for someone else? <a class="link" data-act="acSuChangeWho">Change who the lessons are for</a>.</p>
      <div class="actions"><div>${B('Back', 'ghost', 'acSuBack', { icon: 'arrowL' })}</div><div class="actions__r">${B(multi ? 'Send to your coaches' : `Send to ${who}`, 'primary', 'acSuFinish', { lg: true, iconR: 'arrowR', disabled: !u.selfAdult || !acNumOk(u.selfOrg, u.selfNum) || !suSel(u, 'selfCoaches').length })}</div></div>`),
      `<div class="stack">${help('Skating yourself', `${multi ? 'Each coach' : who} still approves you before you can book with them. Booking opens here as soon as they do.`)}${help('Your skater number', 'Every skater needs a current U.S. Figure Skating, USA Hockey or Learn to Skate USA number to sign up. BladeBook can’t check it; your coach may.')}</div>`,
      { steps: 3, ctx: 'Family sign up', right: '' });
    const list = u.skaters.map((s, i) => `<div class="skater">${avatar(initials(s.name))}<div class="skater__text"><b>${esc(s.name)}</b><small>Under 18 · your child · ${orgLine(s)}${multi ? ` · ${coachOr((s.coaches || ids).filter(id => ids.includes(id)), 'and')}` : ''}</small></div>${B('Remove', 'ghost', 'acSuDropSkater', { sm: true, args: [i] })}</div>`).join('');
    return authShell(card(`
      <h1 class="h1">Who’s skating?</h1><p class="lede">Add everyone who will take lessons with ${who}.</p>
      ${list || `<p class="fine">No skaters yet. Add at least one.</p>`}
      <div class="skater skater--edit">
        ${INP('ac-su-skater', 'Skater’s full name', 'ui.su.draft', { placeholder: 'e.g. Ava Park', hint: 'Children under 18. A skater 18 or older signs up for their own account.' })}
        ${skaterOrgFields('ui.su', 'draftOrg', 'draftNum', 'ac-su-skater-num', 'acSuDraftOrg')}
        ${suCoachPick(ids, suSel(u, 'draftCoaches'), 'acSuDraftCoach')}
        <div class="skater__actions">${B(u.skaters.length ? 'Add another skater' : 'Add skater', 'secondary', 'acSuAddSkater', { sm: true, icon: 'plus', disabled: !u.draft.trim() || !acNumOk(u.draftOrg, u.draftNum) || !suSel(u, 'draftCoaches').length })}</div>
      </div>
      <div class="actions"><div>${B('Back', 'ghost', 'acSuBack', { icon: 'arrowL' })}</div><div class="actions__r">${B(multi ? 'Send to your coaches' : `Send to ${who}`, 'primary', 'acSuFinish', { lg: true, iconR: 'arrowR', disabled: !u.skaters.length })}</div></div>`),
      `<div class="stack">${help('What happens next', `${multi ? 'Each coach approves the skaters who chose them' : `${who} approves each skater`} before they can be booked. You can add more skaters and coaches later from your profile.`)}${help('Skater numbers', 'Every skater needs a current U.S. Figure Skating, USA Hockey or Learn to Skate USA number to sign up. BladeBook can’t check it; your coach may.')}</div>`,
      { steps: 3, ctx: 'Family sign up', right: '' });
  }

  const kids = (u.done || []).map(d => typeof d === 'string' ? { name: d, coaches: ids } : d);
  return authShell(card(`
    <div class="hero hero--success hero--stack"><span class="hero__icon">${ic('check', 26)}</span><div><h1 class="h1">You’re in</h1><p class="lede">Signed in as ${esc(u.email)}. One thing left: ${multi ? 'each coach’s approval' : `${who}’s approval`}.</p></div></div>
    <div class="listbox">${kids.map(k => row(`${avatar(initials(k.name), 'sm')}${rowTitle(esc(k.name), `with ${coachOr(k.coaches, 'and')}`)}`, `<span class="ac-kc__list">${k.coaches.map(id => badge(multi ? `Waiting for Coach ${esc(coachById(id).first)}` : 'Waiting for approval', 'warning', 'clock')).join('')}</span>`)).join('')}</div>
    <p class="fine">Booking with ${multi ? 'each coach opens as soon as they approve' : `${who} opens as soon as they approve`}. Check back here.</p>
    ${B('Go to my account', 'primary', 'acSuToHome', { block: true, lg: true })}`),
    help('While you wait', 'Your account shows your profile and your skaters. You can’t see your coach’s times until a skater is approved.'),
    { steps: 4, ctx: 'Family sign up', right: '' });
};

/* ================= Home ================= */
/** One card per coach (owner, 2026-10-13). A coach who hasn't approved any of the family's skaters shows no contact
    details or payment handles: a waiting family reads nothing of that coach (ADR-022 d6, ADR-025 d3). */
const acCoachCard = cid => {
  const p = coachById(cid), contact = [], payment = [], kids = myKids().filter(k => linkOf(k, cid)), ok = kids.some(k => linkOf(k, cid) === 'ACTIVE');
  if (ok && p.showPhone && p.phone) contact.push(`<span>${ic('phone', 14)}${esc(p.phone)}</span>`);
  if (ok && p.showEmail && p.businessEmail) contact.push(`<span>${ic('mail', 14)}${esc(p.businessEmail)}</span>`);
  if (ok) payment.push(...payShown(p).map(([k, v]) => `<span>${ic('card', 14)}${k}${v ? ' ' + esc(v) : ''}</span>`));   // one switch per type (ADR-016 d7)
  // Contact and Payment each get a title; an empty group isn't shown (owner, 2026-11-12).
  const groups = [['Contact', contact], ['Payment', payment]].filter(([, l]) => l.length);
  const multi = multiCoach();
  return card(`<div class="found found--plain">${avatar(initials(cName(p)), '')}<div><div class="found__name">Coach ${esc(cName(p))}</div>${multi ? `<div class="found__sub">${kids.map(k => esc(firstName(k.name))).join(', ')}</div>` : ''}</div>${multi && !ok ? badge('Waiting', 'warning', 'clock') : ''}</div>
    ${!ok ? `<p class="fine">Waiting for Coach ${esc(p.first)} to approve ${kids.map(k => esc(firstName(k.name))).join(' and ')}. Contact details and booking show once they do.</p>`
      : groups.length ? groups.map(([t, l]) => `<div class="ac-group"><div class="eyebrow">${t}</div><div class="ac-contact">${l.join('')}</div></div>`).join('') : `<p class="fine">Reply to any lesson email to reach Coach ${esc(p.first)}.</p>`}`, { title: multi ? '' : 'Your coach', cls: 'ac-coachcard' });
};
const acCoachCards = () => `${multiCoach() ? `<div class="ac-cardshead">Your coaches</div>` : ''}${myCoachIds().map(acCoachCard).join('')}`;
const acLessonRow = l => row(`<span class="ac-when num"><b>${fmtT(l.t)}</b><small>${l.iso === TODAY ? 'Today' : dDow(l.iso)}</small></span>${avatar(initials(nameOf(l)), 'sm')}${rowTitle(esc(nameOf(l)), `${coachTag(l).replace(/^ · /, '')}${coachTag(l) ? ' · ' : ''}${l.len} min · ${money(l.price)}${bkRepeatsLabel(l) ? ' · ' + bkRepeatsLabel(l) : ''}${l.with ? ' · shared' : l.invited ? ' · invited to share' : ''}`)}`,
  isStarted(l) ? statusBadge(l) : badge('Booked', 'primary'));

/** Invitations for this family's skaters that are still open, to answer. */
const acInviteCard = () => {
  const open = invsToMe().filter(i => invStatus(i) === 'SENT');
  if (!open.length) return '';
  return card(open.map(i => { const k = student(i.skater), host = student(i.fromSkater);
    return row(`<span class="roundicon">${ic('users', 18)}</span>${rowTitle(`${esc(i.from)} invited ${esc(firstName(k.name))} to share a lesson with Coach ${esc(cName(invCoach(i)))}`, `${invWhen(i)}${i.series ? ` · ${invDates(i)}` : ''} · with ${esc(shortName(host.name))}`)}`,
      invLink(i.id, 'See the invitation')); }).join(''),
    { title: 'Shared lesson invitations', sub: 'Another family invited your skater to share their lesson.', pad: false, cls: 'card--attn' });
};

/* Per-coach wording (owner, 2026-10-13): every coach a skater is waiting for is named, never only Coach Dana. */
function acHomePending() {
  const kids = myKids(), waits = waitingByCoach(), multi = waits.length > 1;
  const names = list => list.length === 1 ? esc(firstName(list[0].name)) : list.map(k => esc(firstName(k.name))).join(' and ');
  const coaches = coachOr(waits.map(w => w.cid), 'and');
  const lead = waits.length ? (multi ? `Waiting for ${coaches} to approve your skaters` : `Waiting for Coach ${esc(waits[0].c.first)} to approve ${waits[0].kids.length === kids.length && kids.length > 1 ? 'your skaters' : names(waits[0].kids)}`) : '';
  return shell(`
    ${pageHead(`Welcome, ${esc(firstName(state.me.name))}`, `You’re signed up with ${coachOr(myCoachIds(), 'and')}.`)}
    ${waits.length ? `<div class="alertcard ac-wait"><div class="alertcard__head">${ic('clock', 20)}<div><div class="alertcard__title">${lead}</div><div class="alertcard__body">${multi ? 'Until a coach approves, you won’t see their times and can’t book with them.' : `Until then you won’t see Coach ${esc(waits[0].c.first)}’s times and can’t book.`} Each coach checks that they know each family who signs up with their code.</div></div></div>${multi ? `<div class="listbox ac-waitlist">${waits.map(w => row(`${avatar(initials(cName(w.c)), 'sm')}${rowTitle(`Coach ${esc(cName(w.c))}`, `Waiting to approve ${names(w.kids)}`)}`, badge('Waiting', 'warning', 'clock'))).join('')}</div>` : ''}</div>` : ''}
    ${card(kids.map(k => row(`${avatar(initials(k.name), 'sm')}${rowTitle(esc(k.name), `${k.minor ? 'Under 18' : 'Adult'} · signed up ${dShort(k.since)}`)}`, `<span class="ac-kc__list">${acKidCoaches(k).map(id => badge(multiCoach() ? `Waiting for Coach ${esc(coachById(id).first)}` : 'Waiting for approval', 'warning', 'clock')).join('') || NO_COACH_BADGE()}</span>`)).join(''),
      { title: 'Your skaters', pad: false, action: A_('profile', 'Profile') })}
    ${card(`<ol class="ac-steps"><li><b>${multi ? 'Each coach approves' : `Coach ${esc((waits[0] || { c: coachById(DANA) }).c.first)} approves`} each skater.</b> Usually within a day.</li><li><b>Booking opens${multi ? ' with each coach as they approve' : ''}.</b> You’ll see open times and can book single or weekly lessons.</li></ol>`, { title: 'What happens next' })}`);
}

SCREENS.home = () => {
  if (isPendingFamily()) return acHomePending();
  const mine = myLessons(), today = mine.filter(l => l.iso === TODAY);
  const next = mine.filter(l => !isStarted(l) && !bkNoAnswer(l)).slice(0, 4);
  const waits = waitingByCoach();
  return shell(`
    ${pageHead(`Good morning, ${esc(firstName(state.me.name))}`, dLong(TODAY), B('Book a lesson', 'primary', '', { href: href('book'), icon: 'calendar' }))}
    ${bkAskFullCards()}
    ${waits.map(w => banner('warning', `${w.kids.map(k => esc(firstName(k.name))).join(' and ')} ${w.kids.length === 1 ? 'is' : 'are'} waiting for Coach ${esc(w.c.first)}’s approval`, `You can book with Coach ${esc(w.c.first)} once they approve.`)).join('')}
    ${acInviteCard()}
    <div class="split split--today">
      <div class="stack">
        ${card(today.length ? today.map(acLessonRow).join('') : `<div class="pempty"><span class="pempty__icon">${ic('calendar', 22)}</span><b>No lessons today</b><span class="muted">${next[0] ? `Next: ${esc(firstName(nameOf(next[0])))}, ${dDow(next[0].iso)} at ${fmtT(next[0].t)}` : 'Nothing booked yet.'}</span></div>`,
          { title: 'Today', sub: dLong(TODAY), pad: false })}
        ${card(next.length ? next.map(acLessonRow).join('') : `<div class="pempty"><b>Nothing booked</b><span class="muted">${A_('book', 'Book a lesson')}</span></div>`,
          { title: 'Coming up', pad: false, action: A_('bookings', 'All bookings') })}
      </div>
      <div class="stack">
        ${acCoachCards()}
        ${card(`<div class="quick">
          ${[['Book a lesson', 'calendar', href('book')], ['My bookings', 'list', href('bookings')], ['Profile', 'user', href('profile')], ['Payments', 'card', href('payments')]]
            .map(([t, i, h]) => `<a class="quick__item" href="${h}"><span class="quick__icon">${ic(i, 18)}</span><span>${t}</span>${t === 'Payments' ? '<small>Phase 2</small>' : ''}</a>`).join('')}
        </div>`, { title: 'Go to' })}
      </div>
    </div>`, { width: 'wide' });
};

/* ================= Profile ================= */
/* Many coaches (ADR-025 d2, d7). Your coaches lists every coach a skater is with or waiting for. Add a coach: enter that
   coach's code, see who it is, and choose which skaters join; each new link waits for that coach alone. "Coach Sam will see
   that Mia also skates with Coach Dana" is Phase 2 with d4, so it isn't shown. */
/** Code check for adding a coach: the family's own coaches, plus the demo directory. */
function acCoachLookup(code) {
  const raw = String(code || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
  if (raw.length < 8) return { st: 'typing' };
  const c = [coachById(DANA), ...Object.values(state.coaches), ...COACH_DIRECTORY].find(c => c.code.replace(/[^A-Z0-9]/g, '') === raw);
  return c ? { st: 'found', c } : { st: acLooksLikeShare(code) ? 'share' : 'wrong' };
}
const acKidCoaches = k => [DANA, ...Object.keys(state.coaches)].filter(cid => linkOf(k, cid));
/** One badge per coach the skater is with: approved, or waiting for that coach. */
/* A skater added on the profile can start with no coach (ADR-025 item k, amended 2026-11-06): a SKATER# item and a share
   code, no link and no STUDENT# record. They can't be booked, invited or added as a sibling until Add a coach. */
const NO_COACH_BADGE = () => badge('Not with a coach yet', 'neutral', 'info');
const acCoachBadges = k => !acKidCoaches(k).length ? NO_COACH_BADGE() : acKidCoaches(k).map(cid => linkOf(k, cid) === 'ACTIVE' ? badge(`Coach ${esc(coachById(cid).first)}`, 'success', 'check') : badge(`Waiting for Coach ${esc(coachById(cid).first)}`, 'warning', 'clock')).join('');
function acCoachesCard() {
  const u = acUi(), kids = myKids(), ids = myCoachIds();
  const crow = cid => { const c = coachById(cid), with_ = kids.filter(k => linkOf(k, cid)), ok = with_.some(k => linkOf(k, cid) === 'ACTIVE');
    return row(`${avatar(initials(cName(c)), 'sm')}${rowTitle(`Coach ${esc(cName(c))}`, `${with_.map(k => `${esc(firstName(k.name))}${linkOf(k, cid) === 'PENDING' ? ' (waiting)' : ''}`).join(', ')}`)}`,
      ok ? badge('Approved', 'success', 'check') : badge('Waiting for approval', 'warning', 'clock')); };
  let add = `<button type="button" class="addrow" data-act="acCoachStart">${ic('plus', 16)}Add a coach</button>`;
  if (u.coachAdding) {
    const lk = acCoachLookup(u.coachCode), c = lk.c, picked = kids.filter(k => u.coachKids.includes(k.id) && !(c && linkOf(k, c.id)));
    add = `<div class="ac-add">
      ${INP('ac-coach-code', 'Coach code', 'ui.ac.coachCode', { live: true, mono: true, placeholder: 'e.g. K7QM-4X9T', error: lk.st === 'wrong' ? 'That code doesn’t match a coach. Check it with the coach who gave it to you. Codes are 8 letters and numbers.' : lk.st === 'share' ? SHARE_IN_COACH_BOX : '', hint: lk.st === 'typing' ? 'Every coach has their own code. Ask the new coach for theirs.' : '' })}
      ${c ? `<div class="found">${avatar(initials(cName(c)))}<div><div class="found__name">Coach ${esc(cName(c))}</div></div>${badge('Code found', 'success', 'check')}</div>
        <div class="fieldset"><div class="label">Who will skate with Coach ${esc(c.first)}?</div>
          <div class="ac-coachkids">${kids.map(k => { const st = linkOf(k, c.id);
            return st ? `<div class="check ac-check--done"><span class="check__text"><span class="check__label">${esc(k.name)}</span><span class="check__sub">${st === 'ACTIVE' ? `Already Coach ${esc(c.first)}’s student` : `Already waiting for Coach ${esc(c.first)}`}</span></span>${badge(st === 'ACTIVE' ? 'Approved' : 'Waiting', st === 'ACTIVE' ? 'success' : 'warning')}</div>`
              : CHK(esc(k.name), u.coachKids.includes(k.id), 'acCoachKid', [k.id], acKidCoaches(k).length ? `Also with ${acKidCoaches(k).map(id => `Coach ${esc(coachById(id).first)}`).join(', ')}` : ''); }).join('')}</div>
          <div class="hint">Skater not listed? Add them under Skaters and choose “None of my coaches yet”. They’ll then appear here.</div></div>
        ${banner('info', `Coach ${esc(c.first)} approves each skater`, `You can book with Coach ${esc(c.first)} once they do. Your other coaches aren’t affected.`)}` : ''}
      <div class="skater__actions">${B('Cancel', 'ghost', 'acCoachCancel', { sm: true })}${B(c ? `Send to Coach ${esc(c.first)}` : 'Send', 'secondary', 'acCoachSend', { sm: true, icon: 'arrowR', disabled: !c || !picked.length })}</div></div>`;
  }
  return card(`${ids.map(crow).join('') || `<div class="row"><span class="muted">No coaches yet.</span></div>`}${add}`,
    { title: 'Your coaches', sub: 'Each coach approves your skaters and sets their own times and prices.', pad: false });
}
SCREENS.profile = () => {
  const u = acUi(), kids = myKids(), self = state.me.rel === 'Self', multi = multiCoach();
  const status = k => multi ? '' : !acKidCoaches(k).length ? NO_COACH_BADGE() : k.status === 'ACTIVE' ? badge('Approved', 'success', 'check') : k.status === 'PENDING' ? badge('Waiting for approval', 'warning', 'clock') : badge('Not Coach ' + esc(coachFirst()) + '’s student yet', 'neutral');
  const skaterRow = k => row(`${avatar(initials(k.name), 'sm')}${rowTitle(esc(k.name), `${k.minor ? 'Under 18' : 'Adult'}${k.orgNum ? ` · ${orgLine({ org: k.org, num: k.orgNum })}` : ''}`)}`,
    status(k))
    + (multi ? `<div class="ac-code ac-kc"><span class="ac-code__label">Coaches</span><span class="ac-kc__list">${acCoachBadges(k) || '<span class="muted">None yet</span>'}</span></div>` : '')
    + (k.shareCode ? `<div class="ac-code"><span class="ac-code__label">Share code</span><span class="mono ac-code__v">${esc(k.shareCode)}</span><span class="ac-code__btns">${B('Copy', 'ghost', 'acCopyCode', { sm: true, icon: 'copy', args: [k.id] })}</span></div>` : '');
  return shell(`
    ${pageHead('Profile', multi ? 'How your coaches and BladeBook reach you.' : 'How Coach ' + esc(coachFirst()) + ' and BladeBook reach you.')}
    ${card(`
      ${INP('ac-pr-name', self ? 'Your name' : `Your name (${state.me.rel.toLowerCase()})`, 'me.name')}
      <div class="grid2">${INP('ac-pr-phone', 'Mobile phone', 'me.phone', { type: 'tel' })}<div class="fieldset"><div class="label">Email</div><div class="input input--readonly"><span class="input__val">${esc(state.me.email)}</span></div><div class="hint">You log in with this.</div></div></div>
      ${smsLater()}
      <div class="fieldset"><div class="label">Profile picture ${badge('Phase 2', 'neutral')}</div><div class="photo-pick">${avatar(initials(state.me.name), 'lg')}${B('Choose a picture', 'secondary', '', { sm: true, disabled: true })}<span class="hint">Picking a picture comes in Phase 2.</span></div></div>`,
      { title: 'Your details' })}
    ${card(`${kids.map(skaterRow).join('') || `<div class="row"><span class="muted">No skaters.</span></div>`}
      ${kids.length ? `<div class="card__note">${ic('users', 14)} To share a lesson, give a skater’s share code to the other family. They enter it when they book.</div>` : ''}
      ${self ? `<div class="card__note">${ic('info', 14)} You skate yourself. To book for a child, they need their own family account.</div>`
        : u.adding ? `<div class="ac-add">
          ${INP('ac-new-name', 'Skater’s full name', 'ui.ac.newName', { placeholder: 'e.g. Lily Chen', hint: 'Children under 18. A skater 18 or older signs up for their own account.' })}
          ${skaterOrgFields('ui.ac', 'newOrg', 'newNum', 'ac-new-num', 'acNewOrg')}
          <div class="fieldset"><div class="label">Which coaches?</div><div class="ac-coachkids">${acApprovedCoachIds().map(id => { const c = coachById(id); return CHK(`Coach ${esc(cName(c))}`, u.newCoaches.includes(id), 'acNewCoach', [id]); }).join('')}
            ${CHK('None of my coaches yet', !!u.newNone, 'acNewNone', [], 'For a skater who’ll start with a new coach. Use Add a coach when you have their code.')}</div>
            <div class="hint">Pick each coach the new skater will take lessons with, or none yet. You can add more later.</div>
            ${acWaitingCoachIds().length ? `<div class="hint">${coachOr(acWaitingCoachIds(), 'and')} ${acWaitingCoachIds().length > 1 ? 'aren’t' : 'isn’t'} listed until they approve one of your skaters. To add this skater for them now, choose “None of my coaches yet”, then Add a coach with their code.</div>` : ''}</div>
          ${u.newNone ? banner('info', 'Not with a coach yet', 'You can’t book for them, or add them to a shared lesson, until a coach approves them. No coach is told about them until you add one.')
            : u.newCoaches.length > 1 ? banner('info', 'Each coach you pick approves the new skater', 'You can book with a coach once they approve.')
            : banner('info', `${u.newCoaches.length ? `Coach ${esc(coachById(u.newCoaches[0]).first)}` : 'The coach you pick'} approves new skaters`, 'You can book for them once they’re approved.')}
          <div class="skater__actions">${B('Cancel', 'ghost', 'acAddCancel', { sm: true })}${B('Add skater', 'secondary', 'acAddSkater', { sm: true, icon: 'plus', disabled: !u.newName.trim() || !acNumOk(u.newOrg, u.newNum) || !(u.newNone || u.newCoaches.length) })}</div></div>`
        : `<button type="button" class="addrow" data-act="acAddStart">${ic('plus', 16)}Add a skater</button>`}`,
      { title: 'Skaters', sub: multi || kids.some(k => !acKidCoaches(k).length) ? 'Everyone in your family who skates, and the coaches they’re with.' : `Everyone who takes lessons with Coach ${esc(coachFirst())}.`, pad: false })}
    ${acCoachesCard()}
    <div class="actions"><div></div><div class="actions__r">${B('Log out', 'ghost', 'acLogout')}${B('Save', 'primary', 'acSave')}</div></div>`);
};

/* ================= Shared-lesson invitation (ADR-026 d5 steps 3–4, ADR-033) =================
   Opened from the invitation email. It's inside the signed-in shell: opening the link does nothing on its own, and signing
   in proves it's Family B. Shows who invited, the lesson or series, which skater, and clashes with that skater's other
   lessons (ADR-025 d5); Family B goes ahead or declines. Only a skater the coach has already accepted can be invited
   (ADR-033 d1), so going ahead books the seat straight away. The lesson's price is split between the two skaters
   (owner, 2026-10-13; ADR-026 P2). */
const invUi = () => (state.ui.inv ??= { id: null });
const invCur = () => { const mine = invsToMe(); return mine.find(i => i.id === invUi().id) || mine.find(i => invStatus(i) === 'SENT') || mine[0]; };
/** How many skaters split the lesson once the invited skater joins: the booking's skater, anyone already joined, and
    the invited skater (ADR-MASTER "Price shares"; owner, 2026-11-11, B10). */
const invSkaters = (l, inv) => 2 + (l.with || []).filter(w => w.sid !== inv.skater).length;
SCREENS.invite = () => {
  const inv = invCur();
  if (!inv) return shell(card(`<div class="pempty"><span class="pempty__icon">${ic('users', 22)}</span><b>No invitations</b><span class="muted">Nothing to answer right now.</span>${B('Back to home', 'secondary', '', { href: href('home') })}</div>`));
  const ic_ = invCoach(inv), kid = student(inv.skater), kf = esc(firstName(kid.name)), host = esc(shortName(student(inv.fromSkater).name)), coach = esc(ic_.first);
  const ls = invLessons(inv);
  const details = card(`
    ${kv('Invited by', `${esc(inv.from)}, for ${host}`)}
    ${kv('Lesson', inv.series ? `${DOW_LONG[inv.dow]}s at ${fmtT(inv.t)} · ${inv.len} min` : `${dLong(inv.iso)} at ${fmtT(inv.t)} · ${inv.len} min`)}
    ${inv.series ? kv('Dates', invDates(inv)) : ''}
    ${kv('Coach', `Coach ${esc(cName(ic_))} · ${RINK_SHORT}`)}
    ${kv('Skater', esc(kid.name))}
    ${(() => { const l0 = ls[0], full = l0 ? (l0.full ?? l0.price) : 0; return kv('Price', full ? `${money(shareOf(full, invSkaters(l0, inv), invSkaters(l0, inv) - 1))} for ${kf}${inv.series ? ' per lesson' : ''}: the lesson’s ${money(full)}, split between ${invSkaters(l0, inv)} skaters. You pay Coach ${coach} directly.` : `You pay Coach ${coach} directly.`); })()}`, { title: inv.series ? 'The lessons' : 'The lesson' });
  const aside = `<div class="stack">${help('Shared lessons', `Two skaters share one lesson with Coach ${coach}. Each skater’s attendance and payment are kept separately.`)}${inv.series ? help('A repeating lesson', `Going ahead joins ${kf} to every lesson in the series.`) : ''}</div>`;
  const page = (top, body = '') => shell(`${top}<div class="split split--today"><div class="stack">${details}${body}</div>${aside}</div>`, { width: 'wide' });
  const hero = (cls, icon, title, sub) => `<div class="crumb">${crumb('home', 'Home')}</div><div class="hero ${cls}"><span class="hero__icon">${ic(icon, 26)}</span><div><h1 class="h1">${title}</h1><p class="lede">${sub}</p></div></div>`;
  // After answering, the same link shows where the invitation stands.
  if (inv.status === 'CONFIRMED') return page(hero('hero--success', 'check', `${kf} has joined ${host}’s ${inv.series ? 'lessons' : 'lesson'}`, `${inv.series ? `Every lesson in the series is` : 'It’s'} in ${isPendingFamily() ? 'your account' : A_('bookings', 'My bookings')}. Coach ${coach} sees both skaters.`));
  if (inv.status === 'DECLINED') return page(hero('bk-hero--warn', 'x', 'Invitation declined', `We’ve told ${esc(inv.from)}. Nothing was booked for ${kf}.`));
  if (inv.status === 'WITHDRAWN') return page(hero('bk-hero--warn', 'x', `${esc(inv.from)} withdrew this invitation`, `Nothing was booked for ${kf}.`));
  if (invStatus(inv) === 'EXPIRED') return page(hero('bk-hero--warn', 'clock', 'This lesson is no longer available', `It wasn’t answered before it started, so ${kf} wasn’t added.`));
  const clashes = inv.clashes || [];
  return page(pageHead(`${esc(inv.from)} invited ${kf} to share a lesson`, `${host} and ${kf}, together with Coach ${esc(cName(ic_))}${inv.series ? `, ${invWhen(inv)}` : ` on ${invWhen(inv)}`}.`, '', crumb('home', 'Home'))
, `
    ${card(clashes.length ? `${banner('warning', `${plural(clashes.length, 'clash', 'clashes')} with ${kf}’s other lessons`, `${kf} can’t be in two places at once. You can still go ahead and sort out the other lesson.`)}
      <div class="listbox">${clashes.map(c => row(`<span class="roundicon roundicon--warn">${ic('alert', 16)}</span>${rowTitle(esc(c.when), esc(c.what))}`)).join('')}</div>`
      : row(`<span class="roundicon roundicon--ok">${ic('check', 16)}</span>${rowTitle('No clashes', `Nothing else is booked for ${kf} at ${inv.series ? 'these times' : 'that time'}.`)}`), { title: 'Clashes', sub: `Checked against ${kf}’s other lessons, with any coach.` })}
    <div class="actions"><div>${B('Decline', 'secondary', 'invDecline')}</div><div class="actions__r">${B('Go ahead', 'primary', 'invGo', { lg: true, iconR: 'arrowR' })}</div></div>
    <p class="fine">Going ahead adds ${kf} to ${inv.series ? `all ${plural(ls.length, 'lesson')}` : 'the lesson'} now.</p>`);
};

/* ================= Payments (Phase 2) ================= */
SCREENS.payments = () => {
  const p = state.profile, unpaid = myLessons().filter(l => isPast(l) && l.pay === 'UNPAID');
  const total = unpaid.reduce((s, l) => s + l.price, 0);
  const handles = payShown(p);
  return shell(`
    ${pageHead('Payments', 'Lessons Coach ' + esc(coachFirst()) + ' hasn’t marked paid yet.', badge('Phase 2', 'neutral'), crumb('home', 'Home'))}
    ${banner('info', 'Coming in Phase 2', 'This page isn’t in the first release. BladeBook doesn’t take payments: you pay Coach ' + esc(coachFirst()) + ' directly, and they mark the lesson paid.')}
    <div class="stats">${stat('Not marked paid', money(total), plural(unpaid.length, 'lesson'), 'card')}${stat('Skaters', String(myActiveKids().length), myActiveKids().map(k => esc(firstName(k.name))).join(' & '), 'users')}${stat('Notice period', `${p.notice} hours`, 'Late cancels may be charged', 'clock')}</div>
    ${card(unpaid.length ? `<div class="ac-tablewrap"><table class="table"><thead><tr><th>Skater</th><th>Lesson</th><th>Attendance</th><th class="r">Amount</th></tr></thead><tbody>${unpaid.map(l => `<tr><td><span class="cellname">${avatar(initials(nameOf(l)), 'sm')}${esc(nameOf(l))}</span></td><td>${dDow(l.iso)} · ${fmtT(l.t)}</td><td>${statusBadge(l)}</td><td class="r money">${money(l.price)}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="pempty"><span class="pempty__icon">${ic('check', 22)}</span><b>All paid</b><span class="muted">Nothing is waiting to be marked paid.</span></div>`, { title: 'Not marked paid', pad: false })}
    ${card(`<p class="ac-instr">${esc(p.instructions)}</p>${handles.length ? `<div class="ac-contact">${handles.map(([k, v]) => `<span>${ic('card', 14)}${k}${v ? ' ' + esc(v) : ''}</span>`).join('')}</div>` : ''}`, { title: `How to pay Coach ${esc(coachFirst())}` })}`, { width: 'wide' });
};

/* ================= modals ================= */
/* ================= actions ================= */
Object.assign(ACTIONS, {
  acLogin() { state.auth.notice = ''; state.authed = true; go('home'); },
  acLogout() { state.authed = false; state.auth = { email: state.me.email }; go('login'); },
  acForgotSend() { acUi().fp = 1; state.screen = 'forgot'; },
  acForgotDone() { acUi().fp = 0; state.auth.notice = 'Password changed. Log in with your new password.'; go('login'); },
  acSuNext() {
    const u = suUi();
    if (u.step === 0) { if (acCodeState(u.code, u.coaches) === 'found') ACTIONS.acSuAddCoach(); if (!u.coaches.length) return; }
    u.step = Math.min(4, u.step + 1);
  },
  /** Keep the coach whose code is in the box, and clear it for the next code. */
  acSuAddCoach() { const u = suUi(), c = findCoach(u.code); if (!c || u.coaches.includes(c.id)) return; u.coaches.push(c.id); u.code = ''; u.draftCoaches = null; u.selfCoaches = null; },
  acSuDropCoach(i) { const u = suUi(); u.coaches.splice(i, 1); u.draftCoaches = null; u.selfCoaches = null; },
  acSuDraftCoach(id) { const u = suUi(), on = suSel(u, 'draftCoaches'); u.draftCoaches = on.includes(id) ? on.filter(x => x !== id) : [...on, id]; },
  acSuSelfCoach(id) { const u = suUi(), on = suSel(u, 'selfCoaches'); u.selfCoaches = on.includes(id) ? on.filter(x => x !== id) : [...on, id]; },
  acSuBack() { const u = suUi(); u.step = Math.max(0, u.step - 1); },
  acSuFor(i) { suUi().forWho = i; },
  acSuChangeWho() { const u = suUi(); u.forWho = 1; u.step = 1; },
  acSuSms() { const u = suUi(); u.sms = !u.sms; },
  acSuDraftMinor(i) { suUi().draftMinor = i; },
  acSuDraftOrg(i) { suUi().draftOrg = i; },
  acSuSelfOrg(i) { suUi().selfOrg = i; },
  /** A real confirmation: unticked to start, and Send stays off until it's ticked (owner, 2026-11-09). */
  acSuSelfAdult() { const u = suUi(); u.selfAdult = !u.selfAdult; },
  acSuAddSkater() { const u = suUi(); const n = u.draft.trim(), num = acCleanNum(u.draftNum), cs = suSel(u, 'draftCoaches'); if (!n || !acNumOk(u.draftOrg, num) || !cs.length) return; u.skaters.push({ name: n, minor: true, org: u.draftOrg, num, coaches: cs }); u.draft = ''; u.draftNum = ''; u.draftCoaches = null; },
  acSuDropSkater(i) { suUi().skaters.splice(i, 1); },
  acSuFinish() {
    const u = suUi(), self = u.forWho === 0, name = `${u.first} ${u.last}`.trim();
    const rel = ['Self', 'Guardian'][u.forWho];
    const kids = (self ? [{ name, minor: false, org: u.selfOrg, num: acCleanNum(u.selfNum), coaches: suSel(u, 'selfCoaches') }] : u.skaters).map(k => ({ ...k, coaches: (k.coaches || suCids(u)).filter(id => suCids(u).includes(id)) }));
    if (!kids.length || kids.some(k => !acNumOk(k.org, k.num) || !k.coaches.length)) return;
    // The new family exists only in this demo session: each skater is PENDING with each coach they chose (ADR-025 d2).
    state.students = state.students.filter(s => s.client !== name);
    for (const id of suCids(u)) if (id !== DANA && !state.coaches[id]) state.coaches[id] = { ...coachById(id) };
    kids.forEach((k, i) => state.students.push({ id: `n${Date.now() % 100000}${i}`, name: k.name, minor: k.minor, org: k.org, orgNum: k.num, rel, client: name, email: u.email, phone: u.phone, sms: u.sms,
      status: k.coaches.includes(DANA) ? 'PENDING' : 'NONE', links: Object.fromEntries(k.coaches.filter(id => id !== DANA).map(id => [id, 'PENDING'])), since: TODAY, shareCode: acShareCode(k.name, i) }));
    state.me = { name, rel, email: u.email, phone: u.phone, sms: u.sms };
    u.done = kids.map(k => ({ name: k.name, coaches: k.coaches })); u.step = 4;
  },
  acSuToHome() { state.authed = true; state.ui.su = null; go('home'); },
  acSms() { state.me.sms = !state.me.sms; },
  acSave() { for (const s of myKids()) Object.assign(s, { client: state.me.name, email: state.me.email, phone: state.me.phone, sms: state.me.sms }); state.flash = 'Saved.'; },
  acAddStart() { Object.assign(acUi(), { adding: true, newCoaches: [], newNone: false }); },
  acAddCancel() { Object.assign(acUi(), { adding: false, newName: '', newNum: '', newCoaches: [], newNone: false }); },
  acNewMinor(i) { acUi().newMinor = i; },
  acNewOrg(i) { acUi().newOrg = i; },
  /** Picking a coach clears "None of my coaches yet", and the other way round. */
  acNewCoach(id) { const u = acUi(); u.newNone = false; u.newCoaches = u.newCoaches.includes(id) ? u.newCoaches.filter(x => x !== id) : [...u.newCoaches, id]; },
  acNewNone() { const u = acUi(); u.newNone = !u.newNone; if (u.newNone) u.newCoaches = []; },
  /** A new skater waits for each coach the family picked, or, with "None of my coaches yet", has no link at all
      (ADR-025 item k, amended 2026-11-06): only the SKATER# item and a share code. */
  acAddSkater() {
    const u = acUi(), n = u.newName.trim(), num = acCleanNum(u.newNum), cs = u.newNone ? [] : u.newCoaches;
    if (!n || !acNumOk(u.newOrg, num) || !(u.newNone || cs.length)) return;
    state.students.push({ id: `n${Date.now() % 100000}`, name: n, minor: true, org: u.newOrg, orgNum: num, rel: state.me.rel, client: state.me.name, email: state.me.email, phone: state.me.phone, sms: state.me.sms,
      status: cs.includes(DANA) ? 'PENDING' : 'NONE', links: Object.fromEntries(cs.filter(id => id !== DANA).map(id => [id, 'PENDING'])), since: TODAY, shareCode: acShareCode(n, TODAY) });
    Object.assign(u, { adding: false, newName: '', newNum: '', newCoaches: [], newNone: false });
    state.flash = cs.length ? `${n} added. ${coachOr(cs, 'and')} will approve them before you can book with ${cs.length > 1 ? 'them' : 'that coach'}.`
      : `${n} added. They’re not with a coach yet. When you have the coach’s code, use Add a coach.`;
  },
  acCoachStart() { Object.assign(acUi(), { coachAdding: true, coachCode: '', coachKids: [] }); },
  acCoachCancel() { Object.assign(acUi(), { coachAdding: false, coachCode: '', coachKids: [] }); },
  acCoachKid(id) { const u = acUi(); u.coachKids = u.coachKids.includes(id) ? u.coachKids.filter(x => x !== id) : [...u.coachKids, id]; },
  /** Each chosen skater gets a PENDING link with the new coach, approved by that coach alone (ADR-025 d2). */
  acCoachSend() {
    const u = acUi(), lk = acCoachLookup(u.coachCode); if (lk.st !== 'found') return;
    const c = lk.c, kids = myKids().filter(k => u.coachKids.includes(k.id) && !linkOf(k, c.id)); if (!kids.length) return;
    if (c.id !== DANA && !state.coaches[c.id]) state.coaches[c.id] = { ...c };
    for (const k of kids) { if (c.id === DANA) Object.assign(k, { status: 'PENDING', since: TODAY }); else (k.links ??= {})[c.id] = 'PENDING'; }
    Object.assign(u, { coachAdding: false, coachCode: '', coachKids: [] });
    state.flash = `Sent to Coach ${cName(c)}. ${kids.map(k => firstName(k.name)).join(' and ')} can book with Coach ${c.first} once they approve.`;
  },
  acCopyCode(id) { const c = student(id).shareCode; try { navigator.clipboard.writeText(c); } catch (e) { /* static build: no clipboard */ } state.flash = `Copied ${c}.`; },
  invOpen(id) { invUi().id = id; go('invite'); },
  /** Go ahead: the invited seat goes INVITED → BOOKED on every lesson that hasn't started (ADR-033 d3). Only a skater
      ACTIVE with the coach can be invited, so there's nothing to wait for. */
  invGo() {
    const inv = invCur(), kid = student(inv.skater), ls = invLessons(inv).filter(l => !isStarted(l));
    for (const l of ls) { l.with = [...(l.with || []), { sid: kid.id, status: 'BOOKED', pay: 'UNPAID', paidBy: null, price: null }]; splitPrice(l); delete l.invited; }
    inv.status = 'CONFIRMED'; inv.confirmed = TODAY;
    state._scrollTop = true;
  },
  invDecline() { invCur().status = 'DECLINED'; state._scrollTop = true; },
});

/* ================= presets ================= */
const acSu = (st, o) => { st.screen = 'signup'; st.ui.su = { step: 0, code: '', coaches: [], forWho: 1, first: 'Sarah', last: 'Park', phone: '(205) 555-0196', email: 'sarah.park@example.com', pw: 'Skate2026!', pw2: 'Skate2026!', sms: true, skaters: [], draft: '', draftMinor: 0, draftOrg: 0, draftNum: '', selfOrg: 0, selfNum: '', ...o }; };
const acAsSarah = st => Object.assign(st, freshState('sarah'));
const acAsTom = st => Object.assign(st, freshState('tom'));
PRESETS.push(
  { id: 'ClientLogin', file: 'login', group: 'Sign in', title: 'Log in', note: 'New. Cognito sign-in for families, with a way in for families who only have a coach code. BladeBook’s own form: the browser sends what’s typed straight to Cognito, never to BladeBook’s servers (ADR-023 d11, owner 2026-11-09).', setup: st => { st.authed = false; st.screen = 'login'; } },
  { id: 'ClientForgot', file: 'forgot-password', group: 'Sign in', title: 'Forgot password — email a code', note: 'New. Cognito sends a code to the email the family logs in with. BladeBook’s own form: the browser sends what’s typed straight to Cognito, never to BladeBook’s servers (ADR-023 d11, owner 2026-11-09).', setup: st => { st.screen = 'forgot'; } },
  { id: 'ClientForgotCode', file: 'forgot-password-code', group: 'Sign in', title: 'Forgot password — code and new password', note: 'New. The code plus the new password rules. BladeBook’s own form: the browser sends what’s typed straight to Cognito, never to BladeBook’s servers (ADR-023 d11, owner 2026-11-09).', setup: st => { st.screen = 'forgot'; st.ui.ac = { fp: 1, newName: '', newMinor: 0, newOrg: 0, newNum: '', adding: false, newCoaches: [], coachAdding: false, coachCode: '', coachKids: [] }; } },
  { id: 'ClientCodeEmpty', file: 'signup-1-code-empty', group: 'Sign up', title: '1 · Coach code — empty', note: 'Redesigned from ClientCodeEmpty. Continue stays disabled until a code is found.', setup: st => acSu(st, {}) },
  { id: 'ClientCode', file: 'signup-1-code-found', group: 'Sign up', title: '1 · Coach code — found', note: 'Redesigned from ClientCode. The lookup returns only the coach’s name; MVP shows their initials, and the photo is Phase 2 (ADR-016 d5, ADR-022 d7).', setup: st => acSu(st, { code: '7K2Q-M9XT' }) },
  { id: 'ClientCodeWrong', file: 'signup-1-code-wrong', group: 'Sign up', title: '1 · Coach code — no match', note: 'New state. A full-length code that matches no coach; the error says what to do.', setup: st => acSu(st, { code: '7K2Q-M9XR' }) },
  { id: 'ClientCodeShare', file: 'signup-1-share-code', group: 'Sign up', title: '1 · Coach code — a share code typed instead', note: 'New (owner, 2026-10-13). Sarah typed Ava’s friend’s share code, MIA-4K7QX, into the coach-code box. A share code is three letters, a dash and five characters; a coach code is two groups of four with no name in it, so the box can say what went wrong without looking anything up. Typed without its dash, it gets the ordinary no-match message.', setup: st => acSu(st, { code: 'MIA-4K7QX' }) },
  { id: 'ClientCodeTwo', file: 'signup-1-two-coaches', group: 'Sign up', title: '1 · Coach code — a second coach', note: 'New (ADR-025 d2, designed 2026-10-13). Sarah added Coach Dana, pressed Add another coach and typed Coach Ben’s code. Each coach is shown so she can check it’s the right one; Continue counts the coaches.', setup: st => acSu(st, { coaches: [DANA], code: '4R8T-WH6C' }) },
  { id: 'ClientCodeTwoWrong', file: 'signup-1-second-code-wrong', group: 'Sign up', title: '1 · Coach code — second code doesn’t match', note: 'New. Sarah added Coach Dana, pressed Add another coach and mistyped Coach Ben’s code (4R8T-WH6G). Dana stays on the list; the error is on the second box only. Continue is off until the code is fixed or the box cleared, so a mistyped coach is never dropped without her noticing.', setup: st => acSu(st, { coaches: [DANA], code: '4R8T-WH6G' }) },
  { id: 'ClientCodeDup', file: 'signup-1-code-already-added', group: 'Sign up', title: '1 · Coach code — coach already added', note: 'New. Coach Dana and Coach Ben are on the list and Sarah typed Dana’s code again. The box says Dana is already on the list; Continue waits until the box is cleared.', setup: st => acSu(st, { coaches: [DANA, 'ben'], code: '7K2Q-M9XT' }) },
  { id: 'ClientDetails', file: 'signup-2-details', group: 'Sign up', title: '2 · Your details', note: 'Redesigned from ClientDetails. Who the lessons are for, the account fields, password confirm with pasting off, and the SMS opt-in terms (ADR-007). BladeBook’s own form: the browser sends what’s typed straight to Cognito, never to BladeBook’s servers (ADR-023 d11, owner 2026-11-09).', setup: st => acSu(st, { step: 1, code: '7K2Q-M9XT' }) },
  { id: 'ClientVerify', file: 'signup-3-verify', group: 'Sign up', title: '3 · Verify email', note: 'Redesigned from ClientVerify. BladeBook’s own form: the browser sends what’s typed straight to Cognito, never to BladeBook’s servers (ADR-023 d11, owner 2026-11-09).', setup: st => acSu(st, { step: 2, code: '7K2Q-M9XT' }) },
  { id: 'ClientSkaters', file: 'signup-4-skaters', group: 'Sign up', title: '4 · Add skaters', note: 'Redesigned from ClientSkaters. A guardian adds one or more children in one sign-up (ADR-002). Each skater needs their U.S. Figure Skating, USA Hockey or Learn to Skate USA number for this season; only its shape is checked (USA Hockey: 14 characters, 9 digits and 5 letters), so the coach checks it if they care.', setup: st => acSu(st, { step: 3, code: '7K2Q-M9XT', skaters: [{ name: 'Ava Park', minor: true, org: 0, num: '3318246' }], draft: 'Jack Park', draftOrg: 1, draftNum: '2027HN7342PW6R' }) },
  { id: 'ClientSkatersNumError', file: 'signup-4-skaters-number-error', group: 'Sign up', title: '4 · Add skaters — number format', note: 'New state. The number is cleaned (spaces out, uppercase) and its shape checked before it’s saved: a USA Hockey number is 14 characters, 9 digits and 5 letters. This one has 10 digits, so Add skater stays disabled. U.S. Figure Skating’s and Learn to Skate USA’s formats aren’t known yet, so they only allow letters and digits (Open-Pending §2b).', setup: st => acSu(st, { step: 3, code: '7K2Q-M9XT', skaters: [{ name: 'Ava Park', minor: true, org: 0, num: '3318246' }], draft: 'Jack Park', draftOrg: 1, draftNum: '20274q4815mx3t' }) },
  { id: 'ClientSkatersSelf', file: 'signup-4-skater-myself', group: 'Sign up', title: '4 · Skater — myself', note: 'Redesigned from ClientSkatersSelf. An adult signing up for themselves is the skater, and enters their own U.S. Figure Skating, USA Hockey or Learn to Skate USA number. “I’m 18 or older” starts unticked, and Send stays off until it’s ticked (owner, 2026-11-09).', setup: st => acSu(st, { step: 3, code: '7K2Q-M9XT', forWho: 0, first: 'Olivia', last: 'Grant', email: 'olivia.grant@example.com', selfNum: '2904417' }) },
  { id: 'ClientSkatersTwoCoaches', file: 'signup-4-skaters-two-coaches', group: 'Sign up', title: '4 · Add skaters — which coaches', note: 'New. With two coaches, each skater picks which coaches they join; every coach is ticked to start. Ava joins both; Jack is being added for Coach Ben only. Each skater waits for each coach separately.', setup: st => acSu(st, { step: 3, coaches: [DANA, 'ben'], skaters: [{ name: 'Ava Park', minor: true, org: 0, num: '3318246', coaches: [DANA, 'ben'] }], draft: 'Jack Park', draftOrg: 1, draftNum: '2027HN7342PW6R', draftCoaches: ['ben'] }) },
  { id: 'ClientDone', file: 'signup-5-waiting', group: 'Sign up', title: '5 · Waiting for approval', note: 'Redesigned from ClientDone. Each skater waits for the coach; booking opens once approved.', setup: st => acSu(st, { step: 4, code: '7K2Q-M9XT', done: ['Ava Park', 'Jack Park'] }) },
  { id: 'ClientDoneTwo', file: 'signup-5-waiting-two-coaches', group: 'Sign up', title: '5 · Waiting — two coaches', note: 'New. Each skater lists each coach they’re waiting for. Booking with a coach opens once that coach approves.', setup: st => acSu(st, { step: 4, coaches: [DANA, 'ben'], done: [{ name: 'Ava Park', coaches: [DANA, 'ben'] }, { name: 'Jack Park', coaches: ['ben'] }] }) },
  { id: 'ClientHome', file: 'home', group: 'Home', title: 'Home', note: 'New (ClientHomeView). Today’s lessons, what’s coming up, one card per coach (owner, 2026-10-13) with only the contact details each coach switched on — Coach Lauren hasn’t approved Noah, so hers shows none and a banner says Noah is waiting for her — and a button to every page. Shared lessons (ADR-026): Owen Brooks’s invitation for Noah to answer.', setup: st => { st.screen = 'home'; } },
  { id: 'ClientHomeEvery2', file: 'home-every-2-weeks', group: 'Home', title: 'Home — a lesson every 2 weeks', note: 'New state (B12, owner 2026-11-09). Grace made Mia’s Mondays at 6:00 every 2 weeks, so Home says “repeats every 2 weeks”, matching My bookings; Mia’s Wednesdays still say “repeats weekly”. Series repeat every 1 to 4 weeks (ADR-006 d4a).', setup: st => { const a = bkArrangements().find(x => x.sid === 's1' && x.dow === 1 && x.t === 360); ACTIONS.bkRecOpen(a.key); st.ui.bk.rec.mode = 1; st.ui.bk.rec.interval = 2; ACTIONS.bkRecApply(); go('home'); st.flash = ''; } },
  { id: 'ClientHomePending', file: 'home-pending', group: 'Home', title: 'Home — waiting for approval', note: 'New. A family with no approved skater sees only their own account: no schedule, open times or coach contact details (ADR-022 d6).', setup: st => { acAsSarah(st); st.screen = 'home'; } },
  { id: 'ClientHomePendingTwo', file: 'home-pending-two-coaches', group: 'Home', title: 'Home — waiting for two coaches', note: 'New (owner, 2026-10-13). Sarah signed up with Coach Dana and Coach Ben; neither has approved yet, so she still sees only Home and Profile. Each waiting coach is named with the skaters they’re approving, and each coach’s card has no contact details until they approve.', setup: st => { acAsSarah(st); st.students.find(x => x.id === 'p1').links = { ben: 'PENDING' }; st.screen = 'home'; } },
  { id: 'ClientHomeTom', file: 'home-invited', group: 'Home', title: 'Home — Tom, invited to share a lesson', note: 'New (ADR-026 d5, ADR-033). Zoe is already Coach Dana’s student, so Tom sees the whole site. Grace invited Zoe to share Mia’s Friday 8:30, and the invitation waits on Home for Tom to answer. Only a coach’s accepted skaters can be invited, so there’s no waiting for the coach and no warning banner.', setup: st => { acAsTom(st); st.screen = 'home'; } },
  { id: 'ClientProfile', file: 'profile', group: 'Profile', title: 'Profile', note: 'New (ClientProfileView). Contact details, SMS opt-in, skaters and adding one (no Remove: owner, 2026-10-13); adding Lily asks which coaches she joins (ticked: Coach Dana and Coach Ben; owner, 2026-10-13). Only coaches who have approved one of Grace’s skaters are listed: Coach Lauren, still waiting to approve Noah, isn’t, and a hint says how to add Lily for her (G-18, owner 2026-11-13); a new skater needs their U.S. Figure Skating, USA Hockey or Learn to Skate USA number (shape checked) and waits for approval. Each skater shows their share code with Copy; a skater’s code never changes (owner, 2026-10-13).', setup: st => { st.screen = 'profile'; st.ui.ac = { fp: 0, newName: 'Lily Chen', newMinor: 0, newOrg: 0, newNum: '3407715', adding: true, newCoaches: [DANA, 'ben'], coachAdding: false, coachCode: '', coachKids: [] }; } },
  { id: 'ClientProfileAddCoach', file: 'profile-add-coach', group: 'Profile', title: 'Profile — add a coach', note: 'New (ADR-025 d2). Grace’s skaters already have three coaches between them: each skater lists theirs (approved, or waiting for that coach). Your coaches lists each coach with which skaters are theirs. Add a coach: 6P2D-NB4Y finds Coach Marcus Lee, and Grace ticks Mia. Noah stays unticked.', setup: st => { st.screen = 'profile'; Object.assign(acUi(), { coachAdding: true, coachCode: '6P2D-NB4Y', coachKids: ['s1'] }); } },
  { id: 'ClientProfileCoachWrongOne', file: 'profile-add-coach-wrong-one-coach', group: 'Profile', title: 'Profile — add a coach, code doesn’t match (one coach)', note: 'New. Grace before her other coaches: Mia and Noah skate only with Coach Dana. She typed a second coach’s code wrong (6P2D-NB4K). The error says to check it with the coach who gave it; Send stays off and nothing else on the profile changes.', setup: st => { st.students.forEach(k => { delete k.links; }); st.coaches = {}; st.screen = 'profile'; Object.assign(acUi(), { coachAdding: true, coachCode: '6P2D-NB4K', coachKids: [] }); } },
  { id: 'ClientProfileCoachWrong', file: 'profile-add-coach-wrong', group: 'Profile', title: 'Profile — add a coach, code doesn’t match (several coaches)', note: 'New. Grace already has three coaches between them and mistyped Coach Marcus’s code (6P2D-NB4K). Her coaches and skaters are unchanged; there’s no skater list to tick until a code is found, and Send stays off.', setup: st => { st.screen = 'profile'; Object.assign(acUi(), { coachAdding: true, coachCode: '6P2D-NB4K', coachKids: [] }); } },
  { id: 'ClientProfileCoachSent', file: 'profile-coach-sent', group: 'Profile', title: 'Profile — coach added, waiting', note: 'New. After Send to Coach Marcus: Mia waits for Coach Marcus alone. She stays approved with Coach Dana and Coach Ben, and Grace can keep booking with them.', setup: st => { st.screen = 'profile'; Object.assign(acUi(), { coachAdding: true, coachCode: '6P2D-NB4Y', coachKids: ['s1'] }); ACTIONS.acCoachSend(); } },
  { id: 'ClientProfileAddNone', file: 'profile-add-skater-no-coach', group: 'Profile', title: 'Profile — add a skater, none of my coaches yet', note: 'New (ADR-025 item k, amended 2026-11-06). Grace is adding Lily, who will start with a coach none of her skaters has yet. Add a skater always asks which coaches; “None of my coaches yet” clears the coach ticks (and ticking a coach clears it). Lily gets a share code but no link, so no coach is asked to approve someone they’ll never teach, and no decline email follows.', setup: st => { st.screen = 'profile'; Object.assign(acUi(), { adding: true, newName: 'Lily Chen', newMinor: 0, newOrg: 0, newNum: '3407715', newCoaches: [], newNone: true }); } },
  { id: 'ClientProfileAddOneCoach', file: 'profile-add-skater-one-coach', group: 'Profile', title: 'Profile — add a skater, one coach', note: 'New (amended 2026-11-06). Grace before her other coaches: Mia and Noah skate only with Coach Dana. Which coaches? is still asked, with Coach Dana and “None of my coaches yet”, and nothing is ticked to start, so Add skater stays off until Grace chooses.', setup: st => { st.students.forEach(k => { delete k.links; }); st.coaches = {}; st.screen = 'profile'; Object.assign(acUi(), { adding: true, newName: 'Lily Chen', newMinor: 0, newOrg: 0, newNum: '3407715', newCoaches: [], newNone: false }); } },
  { id: 'ClientProfileNoCoach', file: 'profile-skater-no-coach', group: 'Profile', title: 'Profile — skater not with a coach yet', note: 'New (amended 2026-11-06). After Add skater with “None of my coaches yet”: Lily shows “Not with a coach yet” and her share code. She isn’t in Book a lesson’s skater list, can’t be invited, and shows as Not available among Your skaters when sharing a lesson. She doesn’t make the family “waiting” (item i).', setup: st => { st.screen = 'profile'; Object.assign(acUi(), { adding: true, newName: 'Lily Chen', newMinor: 0, newOrg: 0, newNum: '3407715', newCoaches: [], newNone: true }); ACTIONS.acAddSkater(); } },
  { id: 'ClientProfileAddCoachNewSkater', file: 'profile-add-coach-new-skater', group: 'Profile', title: 'Profile — add a coach for a skater with no coach', note: 'New (ADR-025 d2, amended 2026-11-06). Lily was added with no coach. Grace adds Coach Marcus Lee (6P2D-NB4Y) and Lily appears like any existing skater, with no “Also with” line; Grace ticks her. The hint under the list says how to bring in a skater who isn’t listed. On Send, Lily waits for Coach Marcus alone.', setup: st => { st.screen = 'profile'; Object.assign(acUi(), { adding: true, newName: 'Lily Chen', newMinor: 0, newOrg: 0, newNum: '3407715', newCoaches: [], newNone: true }); ACTIONS.acAddSkater(); st.flash = ''; const lily = st.students.find(k => k.name === 'Lily Chen'); Object.assign(acUi(), { coachAdding: true, coachCode: '6P2D-NB4Y', coachKids: [lily.id] }); } },
  { id: 'ClientProfilePending', file: 'profile-pending', group: 'Profile', title: 'Profile — waiting for approval', note: 'New. The same profile for a family still waiting; this is most of what they can see.', setup: st => { acAsSarah(st); st.screen = 'profile'; } },
  { id: 'ClientPayments', file: 'payments', group: 'Phase 2', title: 'Payments', note: 'New, Phase 2. Lessons the coach hasn’t marked paid, with the coach’s payment instructions; BladeBook doesn’t take payments.', setup: st => { st.screen = 'payments'; } },
);
