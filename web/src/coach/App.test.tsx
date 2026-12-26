import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { groupsFromToken } from '../shared/auth';
import { fakes, MFA_CODE } from '../test/fakeAuth';
import { currentAcceptance } from '../shared/legal/versions';
import { App } from './App';
import type { Profile } from './api';


const PENDING: Profile = {
  firstName: 'Dana', lastName: 'Whitfield', initials: 'DW', loginEmail: 'dana@gmail.com',
  businessEmail: null, pendingBusinessEmail: 'lessons@dana.com', emails: [], phone: null, coachTimezone: 'America/New_York',
  currency: 'USD', requiredNoticeHours: 24, coachCode: '7K2Q-M9XT', codeWorks: false, paymentInstructions: null,
  paymentTypes: [], showPhone: false, showEmail: false, emailSwitches: { morning: true, unpaid: true, lateCancellation: true },
  latePayments: { feeOn: false, feeMinor: null, feeDays: null, blockOn: false, blockDays: null, blockAcknowledged: null },
};

/** GET /api/coach/today (Batch 22): one lesson, booked and still to come. */
const TODAY = {
  coachTimezone: 'America/New_York', currency: 'USD', today: '2026-11-16', now: '08:15', weekStart: '2026-11-15', weekEnd: '2026-11-21',
  lessons: [{ startTime: '09:00', durationMinutes: 30, held: false, next: true,
    skaters: [{ studentId: 'ava', name: 'Ava Park', amountMinor: 5000, currency: 'USD', attendance: 'BOOKED' }] }],
  nextLessonDate: null, week: { count: 1, amounts: { USD: 5000 } }, unpaid: { count: 0, amounts: {} },
};

function json(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

beforeEach(() => {
  sessionStorage.clear();
  window.location.hash = '';
});
afterEach(() => vi.unstubAllGlobals());

test('with no sign-in, Log in shows, with no stand-in', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute('href', '#/forgot');
  expect(screen.getByRole('link', { name: 'Create a coach account' })).toHaveAttribute('href', '#/signup');
  expect(screen.queryByText(/stand-in/i)).not.toBeInTheDocument();
});

test('logging in goes to Today; a wrong password says so and clears the password', async () => {
  window.location.hash = '#/login';
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/students'
    ? json(200, { active: [], pending: [] })
    : url === '/api/coach/today' ? json(200, TODAY) : json(200, PENDING)));
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Login email'), 'dana@gmail.com');
  await userEvent.type(screen.getByLabelText('Password'), 'wrong');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toHaveValue('');

  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('heading', { name: /, Dana$/ })).toBeInTheDocument();
  expect(window.location.hash).toBe('#/today');
});

test('sign-up steps 1–2: the account at Cognito, the email code, then step 3 with the names from step 1', async () => {
  window.location.hash = '#/signup';
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/profile'
    ? json(404, { error: 'NO_PROFILE', message: 'Finish setting up your account first.' }) : json(200, { active: [], pending: [] })));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Start coaching on BladeBook' })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('First name'), 'Dana');
  await userEvent.type(screen.getByLabelText('Last name'), 'Whitfield');
  await userEvent.type(screen.getByLabelText('Login email'), 'dana@gmail.com');
  await userEvent.type(screen.getByLabelText('Password'), 'short');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.getByText('Use a password that meets every rule below.')).toBeInTheDocument();
  expect(fakes.coach.calls).toEqual([]);

  await userEvent.clear(screen.getByLabelText('Password'));
  await userEvent.type(screen.getByLabelText('Password'), 'Skate!2026');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Tick the box to agree');
  expect(fakes.coach.calls).toEqual([]);
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
  expect(screen.getByText('dana@gmail.com')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Code'), '123456');
  await userEvent.click(screen.getByRole('button', { name: 'Verify email' }));

  expect(await screen.findByRole('heading', { name: 'How families reach you' })).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: /I agree/ })).not.toBeInTheDocument(); // agreed on step 1
  expect(fakes.coach.calls).toEqual(['signUp dana@gmail.com', 'confirmSignUp dana@gmail.com 123456']);
});

test('forgot password: a code to the login email, then a new password, back to log in with a note', async () => {
  window.location.hash = '#/forgot';
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Login email'), 'dana@gmail.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  await userEvent.type(await screen.findByLabelText('Code'), '123456');
  await userEvent.type(screen.getByLabelText('New password'), 'New-pass1');
  await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
  expect(await screen.findByText('Password changed. Log in with your new password.')).toBeInTheDocument();
  expect(window.location.hash).toBe('#/login');
});

test('Profile → Account: the login email, Change password at Cognito, and Log out', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/profile/account';
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/students' ? json(200, { active: [], pending: [] }) : json(200, PENDING)));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Signing in' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('dana@gmail.com')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
  const dialog = within(screen.getByRole('dialog'));
  await userEvent.type(dialog.getByLabelText('Current password'), 'wrong');
  await userEvent.type(dialog.getByLabelText('New password'), 'New-pass1');
  await userEvent.click(dialog.getByRole('button', { name: 'Change password' }));
  expect(await dialog.findByText('Your current password isn’t right.')).toBeInTheDocument();
  await userEvent.clear(dialog.getByLabelText('Current password'));
  await userEvent.type(dialog.getByLabelText('Current password'), 'Old-pass1');
  await userEvent.click(dialog.getByRole('button', { name: 'Change password' }));
  expect(await screen.findByText('Password changed.')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(fakes.coach.token).toBeNull();
});

test('after a coach logs out, the next sign-in never shows that coach’s Today: a family account sees Loading, then Log in', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  // The family's profile request is held open, so the page between sign-in and the answer can be checked.
  let answerFamily: (response: Response) => void = () => undefined;
  let profiles = 0;
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url === '/api/coach/students') return json(200, { active: [], pending: [] });
    if (url === '/api/coach/today') return json(200, TODAY);
    profiles += 1;
    return profiles === 1 ? json(200, PENDING) : new Promise<Response>((resolve) => { answerFamily = resolve; });
  }));
  render(<App />);
  expect(await screen.findByRole('heading', { name: /, Dana$/ })).toBeInTheDocument();

  window.location.hash = '#/profile/account';
  await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
  await userEvent.type(await screen.findByLabelText('Login email'), 'parent@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  await waitFor(() => expect(profiles).toBe(2));
  expect(screen.getByRole('status')).toHaveTextContent('Loading');
  expect(screen.queryByRole('heading', { name: /, Dana$/ })).not.toBeInTheDocument();
  expect(screen.queryByText('Dana Whitfield')).not.toBeInTheDocument();

  answerFamily(new Response(JSON.stringify({ error: 'NOT_A_COACH', message: 'This is a family account. Log in on the family site.' }),
    { status: 403, headers: { 'Content-Type': 'application/json' } }));
  expect(await screen.findByText('This is a family account. Log in on the family site.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(fakes.coach.token).toBeNull();
});

/** The coach API as it answers by the token's groups: 403 without Coach, then NO_PROFILE until step 3 is saved. */
function coachApiByGroup() {
  vi.stubGlobal('fetch', vi.fn(() => (groupsFromToken(fakes.coach.token ?? '').includes('Coach')
    ? json(404, { error: 'NO_PROFILE', message: 'Finish setting up your account first.' })
    : json(403, { error: 'FORBIDDEN', message: 'This sign-in can\'t use the coach website.' }))));
}

async function familyLogsIn(email = 'grace.chen@example.com') {
  fakes.coach.groups.set(email, ['Client']);
  coachApiByGroup();
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Login email'), email);
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
}

test('a family logging in here is asked whether they’re also signing up as a coach (Batch 33)', async () => {
  await familyLogsIn();
  expect(await screen.findByRole('heading', { name: 'Are you a skater or parent also signing up for BladeBook as a coach?' })).toBeInTheDocument();
  expect(screen.getByText(/You logged in as/)).toHaveTextContent('You logged in as grace.chen@example.com, which has a family account.');
  expect(screen.queryByRole('link', { name: /family website/i })).not.toBeInTheDocument(); // no link to the other site
});

test('No logs the family out with the API’s reason', async () => {
  await familyLogsIn();
  await userEvent.click(await screen.findByRole('button', { name: 'No, log out' }));
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.getByText('This sign-in can\'t use the coach website.')).toBeInTheDocument();
  expect(fakes.coach.token).toBeNull();
});

test('Yes: the password again with the note, then coach sign-up at the business details, email already verified', async () => {
  await familyLogsIn();
  await userEvent.click(await screen.findByRole('button', { name: 'Yes, sign up as a coach' }));
  expect(await screen.findByRole('heading', { name: 'Type your password again' })).toBeInTheDocument();
  expect(screen.getByLabelText('Login email')).toHaveValue('grace.chen@example.com');
  expect(screen.getByLabelText('Login email')).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: 'How families reach you' })).toBeInTheDocument();
  expect(screen.getByText('Your login email is already verified')).toBeInTheDocument();
  expect(fakes.coach.calls).toContain('signIn grace.chen@example.com +addOtherSide');
  expect(groupsFromToken(fakes.coach.token!)).toEqual(['Client', 'Coach']);
});

test('Yes with two-step sign-in on: the code carries the note too', async () => {
  fakes.coach.mfa.add('grace.chen@example.com');
  fakes.coach.groups.set('grace.chen@example.com', ['Client']);
  coachApiByGroup();
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Login email'), 'grace.chen@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.type(await screen.findByLabelText('Code'), MFA_CODE);
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Yes, sign up as a coach' }));
  await userEvent.type(await screen.findByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await userEvent.type(await screen.findByLabelText('Code'), MFA_CODE);
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: 'How families reach you' })).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /I agree/ })).not.toBeChecked(); // a family adding the coach side agrees here
  expect(fakes.coach.calls).toContain(`confirmSignInCode ${MFA_CODE} +addOtherSide`);
});

test('an account in neither group isn’t asked: logged out as before', async () => {
  fakes.coach.groups.set('lost@example.com', []);
  coachApiByGroup();
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Login email'), 'lost@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('This sign-in can\'t use the coach website.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: /Are you a skater/ })).not.toBeInTheDocument();
});

test('a signed-in coach with no profile gets step 3, and a different email leads to step 4', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  sessionStorage.setItem('bb.coach.signupNames', JSON.stringify({ firstName: 'Dana', lastName: 'Whitfield' }));
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/coach/profile') return json(404, { error: 'NO_PROFILE', message: 'Finish setting up your account first.' });
    if (url === '/api/coach/signup' && init?.method === 'POST') return json(201, PENDING);
    return json(500, {});
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<App />);
  expect(await screen.findByRole('heading', { name: 'How families reach you' })).toBeInTheDocument();

  await userEvent.type(screen.getByLabelText('Business email address'), 'lessons@dana.com');
  await userEvent.type(screen.getByLabelText('Phone'), '(205) 555-0142');
  await userEvent.click(screen.getByRole('button', { name: 'No late-payment fee' }));
  await userEvent.click(screen.getByRole('checkbox', { name: /cancel a blocked family/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  expect(await screen.findByRole('heading', { name: 'Confirm your business email' })).toBeInTheDocument();
  expect(screen.getByText('Not working yet')).toBeInTheDocument();

  const sent = JSON.parse(fetchMock.mock.calls.find(([u]) => u === '/api/coach/signup')![1]!.body as string);
  expect(sent).toMatchObject({ firstName: 'Dana', useLoginEmail: false, businessEmail: 'lessons@dana.com', currency: 'USD',
    coachTimezone: 'America/Chicago', // Central by default
    latePayments: { feeOn: false, feeMinor: null, feeDays: null, blockOn: true, blockDays: 1, blockAcknowledged: true } });
});

test('step 3 saved but its email wasn’t sent: on into Today, which says so and offers Resend', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  sessionStorage.setItem('bb.coach.signupNames', JSON.stringify({ firstName: 'Dana', lastName: 'Whitfield' }));
  let saved = false;
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/coach/profile') return saved ? json(200, PENDING) : json(404, { error: 'NO_PROFILE', message: 'Finish setting up your account first.' });
    if (url === '/api/coach/signup' && init?.method === 'POST') {
      saved = true;
      return json(409, { error: 'CONFLICT', message: 'We saved the address but couldn’t send its email. Try Resend link in a minute.' });
    }
    if (url === '/api/coach/students') return json(200, { active: [], pending: [] });
    if (url === '/api/coach/today') return json(200, TODAY);
    return json(500, {});
  }));

  render(<App />);
  await screen.findByRole('heading', { name: 'How families reach you' });
  await userEvent.type(screen.getByLabelText('Business email address'), 'lessons@dana.com');
  await userEvent.type(screen.getByLabelText('Phone'), '(205) 555-0142');
  await userEvent.click(screen.getByRole('button', { name: 'No late-payment fee' }));
  await userEvent.click(screen.getByRole('checkbox', { name: /cancel a blocked family/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  expect(await screen.findByRole('heading', { name: /, Dana$/ })).toBeInTheDocument();
  expect(screen.getByText('We saved the address but couldn’t send its email. Try Resend link in a minute.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'How families reach you' })).not.toBeInTheDocument();
});

test('step 3 sent again after its answer was lost (“already set up”) carries on as if it had answered', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  sessionStorage.setItem('bb.coach.signupNames', JSON.stringify({ firstName: 'Dana', lastName: 'Whitfield' }));
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/coach/profile' && init?.method !== 'POST') {
      return (vi.mocked(fetch).mock.calls.filter(([u]) => u === '/api/coach/signup').length
        ? json(200, PENDING) : json(404, { error: 'NO_PROFILE', message: 'Finish setting up your account first.' }));
    }
    if (url === '/api/coach/signup') return json(409, { error: 'CONFLICT', message: 'Your account is already set up.' });
    return json(500, {});
  }));

  render(<App />);
  await screen.findByRole('heading', { name: 'How families reach you' });
  await userEvent.type(screen.getByLabelText('Business email address'), 'lessons@dana.com');
  await userEvent.type(screen.getByLabelText('Phone'), '(205) 555-0142');
  await userEvent.click(screen.getByRole('button', { name: 'No late-payment fee' }));
  await userEvent.click(screen.getByRole('checkbox', { name: /cancel a blocked family/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  expect(await screen.findByRole('heading', { name: 'Confirm your business email' })).toBeInTheDocument();
  expect(screen.queryByText('Your account is already set up.')).not.toBeInTheDocument();
});

test('a field error from the API is shown on that field', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  sessionStorage.setItem('bb.coach.signupNames', JSON.stringify({ firstName: 'Dana', lastName: 'Whitfield' }));
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/profile'
    ? json(404, { error: 'NO_PROFILE', message: 'x' })
    : json(400, { error: 'INVALID', message: 'Enter an email address like name@example.com.', field: 'businessEmail' })));

  render(<App />);
  await screen.findByRole('heading', { name: 'How families reach you' });
  await userEvent.type(screen.getByLabelText('Business email address'), 'lessons@dana');
  await userEvent.type(screen.getByLabelText('Phone'), '(205) 555-0142');
  await userEvent.click(screen.getByRole('button', { name: 'No late-payment fee' }));
  await userEvent.click(screen.getByRole('checkbox', { name: /cancel a blocked family/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  expect(await screen.findByText('Enter an email address like name@example.com.')).toBeInTheDocument();
  expect(screen.getByLabelText('Business email address')).toHaveAttribute('aria-invalid', 'true');
});

test('an expired sign-in returns to sign-in with a note', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  vi.stubGlobal('fetch', vi.fn(() => json(401, { error: 'SIGN_IN_AGAIN', message: 'Please sign in again.' })));

  render(<App />);

  expect(await screen.findByText('You’ve been signed in for a while. Please sign in again.')).toBeInTheDocument();
  await waitFor(() => expect(fakes.coach.token).toBeNull());
});

test('a coach with a profile lands on Today with the pending-code banner', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/students'
    ? json(200, { active: [], pending: [] })
    : url === '/api/coach/today' ? json(200, TODAY) : json(200, PENDING)));

  render(<App />);

  expect(await screen.findByRole('heading', { name: /, Dana$/ })).toBeInTheDocument();
  expect(screen.getByText('Your code starts working once you confirm your business email')).toBeInTheDocument();
});

test('overview: a signed-in coach with a working code and a family waiting sees the whole Today screen', async () => {
  const profile: Profile = { ...PENDING, businessEmail: 'lessons@dana.com', pendingBusinessEmail: null, codeWorks: true };
  const skater = (id: string, name: string) => ({
    studentId: id, familyId: 'park', status: 'PENDING', studentName: name, isMinor: true, relationship: 'GUARDIAN',
    clientName: 'Sarah Park', clientEmail: 'sarah@example.com', clientPhone: '(205) 555-0196', skatingOrg: 'USFS',
    registrationNumber: '1234567', signedUpAt: '2026-11-09T15:00:00Z',
  });
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/students'
    ? json(200, { active: [], pending: [skater('a', 'Ava Park'), skater('j', 'Jack Park')] })
    : url === '/api/coach/today' ? json(200, TODAY) : json(200, profile)));

  render(<App />);

  // Greeting
  expect(await screen.findByRole('heading', { level: 1, name: /, Dana$/ })).toBeInTheDocument();

  // Navigation: Today is the current page; the waiting count reaches the Students tab; later batches are shown disabled.
  const nav = within(screen.getByRole('navigation', { name: 'Main' }));
  expect(nav.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  expect(nav.getByRole('link', { name: 'Calendar' })).toHaveAttribute('href', '#/calendar');
  expect(nav.getByRole('link', { name: 'Schedule' })).toHaveAttribute('href', '#/schedule');
  expect(nav.getByRole('link', { name: /^Students/ })).toHaveAttribute('href', '#/students');
  expect(await nav.findByLabelText('2 waiting')).toBeInTheDocument();
  expect(nav.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '#/profile');
  expect(nav.getByRole('link', { name: 'Lessons' })).toHaveAttribute('href', '#/lessons');
  expect(nav.getByRole('link', { name: 'Payments' })).toHaveAttribute('href', '#/payments');
  expect(screen.getByText('Dana Whitfield')).toBeInTheDocument();

  // The code works, so there is no "not working yet" banner.
  expect(screen.queryByText('Your code starts working once you confirm your business email')).not.toBeInTheDocument();

  // New families to approve
  expect(screen.getByRole('heading', { name: 'New families to approve' })).toBeInTheDocument();
  expect(screen.getByText('Sarah Park', { selector: '.row__title' })).toBeInTheDocument();
  expect(screen.getByText('Ava Park & Jack Park · signed up Nov 9')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Review sign-ups' })).toHaveAttribute('href', '#/students/pending');

  // The figures (Batch 22).
  expect(await screen.findByText('$50 booked')).toBeInTheDocument();
  expect(screen.getByText('Waiting for approval').closest('.stat')).toHaveTextContent('2 skatersSarah Park');

  // The way to the rinkside page (Batch 7).
  expect(screen.getByText('Heading to the rink?')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open the rinkside page' })).toHaveAttribute('href', '/rinkside/');
  // Today's lessons
  expect(screen.getByRole('heading', { name: 'Today’s lessons' })).toBeInTheDocument();
  expect(screen.getByText('1 lesson · Pelham Civic Center')).toBeInTheDocument();
  expect(screen.getByText('Ava Park', { selector: '.row__title' })).toBeInTheDocument();
  expect(screen.getByText('Next')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Day view' })).toHaveAttribute('href', '#/calendar/day/2026-11-16');
  expect(screen.getByRole('link', { name: 'Edit weekly schedule' })).toHaveAttribute('href', '#/schedule/weekly');
});

test('signed out after too many wrong passwords, Log in says so', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/today';
  vi.stubGlobal('fetch', vi.fn(() => json(401, { error: 'WRONG_PASSWORDS', message: 'You were signed out after too many wrong passwords. Your changes weren’t saved.' })));
  render(<App />);
  expect(await screen.findByText('You were signed out after too many wrong passwords. Your changes weren’t saved.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
});

test('opening the plain address starts at sign-in, signed out, even after a coach signed in', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '';
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(fakes.coach.token).toBeNull();
});

// ------------------------------------------------- the 60-minute sign-in (Batch 20)

const MINUTE = 60_000;
const READY: Profile = { ...PENDING, businessEmail: 'lessons@dana.com', pendingBusinessEmail: null, codeWorks: true };

/** Today, its students and the profile, all answering. */
function todayServer() {
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/students' ? json(200, { active: [], pending: [] })
    : url === '/api/coach/today' ? json(200, TODAY) : json(200, READY)));
}

/** The auth_time inside the fake sign-in's token, in milliseconds. */
const authTime = () => (JSON.parse(atob(fakes.coach.token!.split('.')[1]!)) as { auth_time: number }).auth_time * 1000;

test('5 minutes before the hour, Stay signed in? asks for the password; Not now closes it and leaves the coach signed in', async () => {
  fakes.coach.signedInAs('dana@gmail.com', Date.now() - 56 * MINUTE);
  window.location.hash = '#/today';
  todayServer();
  render(<App />);

  const box = await screen.findByRole('dialog', { name: 'Stay signed in?' });
  expect(within(box).getByText('Your sign-in runs out in 4 minutes. Enter your password to stay signed in. Your changes are kept.')).toBeInTheDocument();
  expect(within(box).getByText('Warning: several wrong passwords will sign you out, and your changes won’t be saved.')).toBeInTheDocument();
  expect(within(box).getByText('For dana@gmail.com')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: /, Dana$/ })).toBeInTheDocument();   // Today stays behind it

  await userEvent.click(within(box).getByRole('button', { name: 'Not now' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(fakes.coach.calls).toEqual([]);
  expect(fakes.coach.token).not.toBeNull();
});

test('the password in Stay signed in? signs in afresh, restarting the 60 minutes, on the same page', async () => {
  const before = Date.now() - 57 * MINUTE;
  fakes.coach.signedInAs('dana@gmail.com', before);
  window.location.hash = '#/today';
  todayServer();
  render(<App />);

  const box = await screen.findByRole('dialog', { name: 'Stay signed in?' });
  await userEvent.click(within(box).getByRole('button', { name: 'Stay signed in' }));
  expect(within(box).getByText('Enter your password.')).toBeInTheDocument();
  await userEvent.type(within(box).getByLabelText('Password'), 'wrong');
  await userEvent.click(within(box).getByRole('button', { name: 'Stay signed in' }));
  expect(await within(box).findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
  expect(within(box).getByLabelText('Password')).toHaveValue('');

  await userEvent.type(within(box).getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(within(box).getByRole('button', { name: 'Stay signed in' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(fakes.coach.calls).toEqual(['confirmPassword dana@gmail.com', 'confirmPassword dana@gmail.com']);
  expect(authTime()).toBeGreaterThan(before + 50 * MINUTE);
  expect(screen.getByRole('heading', { name: /, Dana$/ })).toBeInTheDocument();
  expect(window.location.hash).toBe('#/today');
});

test('the clock is looked at again when the tab comes back: the warning, then Sign in again at 60 minutes', async () => {
  const start = Date.now();
  fakes.coach.signedInAs('dana@gmail.com', start - 50 * MINUTE);
  window.location.hash = '#/today';
  todayServer();
  render(<App />);
  await screen.findByRole('heading', { name: /, Dana$/ });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(start + 6 * MINUTE);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    const warn = await screen.findByRole('dialog', { name: 'Stay signed in?' });
    expect(within(warn).getByText(/runs out in 4 minutes/)).toBeInTheDocument();
    await userEvent.click(within(warn).getByRole('button', { name: 'Not now' }));

    // Closed for the warning, but not for the end: at 60 minutes it asks again, with Log out in place of Not now.
    vi.setSystemTime(start + 11 * MINUTE);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    const over = await screen.findByRole('dialog', { name: 'Sign in again' });
    expect(within(over).getByText('Your sign-in has run out. Enter your password to carry on. Your changes are kept.')).toBeInTheDocument();
    expect(within(over).queryByRole('button', { name: 'Not now' })).not.toBeInTheDocument();
    await userEvent.click(within(over).getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(fakes.coach.token).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('a request refused past 60 minutes keeps the schedule editor and its edits; the password lets the coach carry on', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/schedule/weekly';
  const MORNING = { seq: 1, name: 'Morning ice', startTime: '06:00', endTime: '08:00', lessonMinutes: 30, priceMinor: 5000, maxSkaters: 1,
    iceType: 'BFSC_FREESTYLE', days: [1, 3], off: {} };
  let previews = 0;
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url === '/api/coach/students') return json(200, { active: [], pending: [] });
    if (url === '/api/coach/schedule') return json(200, { scheduleVersion: 1, exists: true, templates: [MORNING] });
    if (url === '/api/coach/schedule/temps') return json(200, []);
    if (url === '/api/coach/schedule/preview') {
      previews += 1;
      return previews === 1 ? json(401, { error: 'SIGN_IN_AGAIN', message: 'Please sign in again.' })
        : json(200, { cancel: [], reprice: [], kept: [], checkedIn: [], families: 0, big: [] });
    }
    return json(200, READY);
  }));
  render(<App />);

  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.clear(screen.getByLabelText(/^Name/));
  await userEvent.type(screen.getByLabelText(/^Name/), 'Dawn ice');
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));

  const box = await screen.findByRole('dialog', { name: 'Sign in again' });
  expect(fakes.coach.calls).toEqual([]);   // not signed out
  await userEvent.type(within(box).getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(within(box).getByRole('button', { name: 'Sign in again' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  // The refused request isn't resent: back to editing, the edit is still there, and Review works with the new sign-in.
  await userEvent.click(screen.getAllByRole('button', { name: /Back/ })[0]!);
  expect(await screen.findByRole('heading', { name: 'Edit Dawn ice' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  expect(await screen.findByRole('button', { name: 'Accept & save' })).toBeInTheDocument();
  expect(window.location.hash).toBe('#/schedule/weekly');
});

test('the third wrong password in Sign in again signs the coach out, saying why (I33)', async () => {
  fakes.coach.signedInAs('dana@gmail.com', Date.now() - 61 * MINUTE);
  window.location.hash = '#/today';
  todayServer();
  render(<App />);

  const box = await screen.findByRole('dialog', { name: 'Sign in again' });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await userEvent.type(within(box).getByLabelText('Password'), 'wrong');
    await userEvent.click(within(box).getByRole('button', { name: 'Sign in again' }));
    if (attempt < 2) await within(box).findByText('That email and password don’t match. Check them and try again.');
  }
  expect(await screen.findByText('You were signed out after too many wrong passwords. Your changes weren’t saved.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(fakes.coach.token).toBeNull();
});

// ------------------------------------------------------------------ two-step sign-in (Batch 28a)

test('with two-step sign-in on, Log in asks for the app’s code after the password; a wrong code clears the boxes', async () => {
  fakes.coach.mfa.add('dana@gmail.com');
  window.location.hash = '#/login';
  todayServer();
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Login email'), 'dana@gmail.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  expect(await screen.findByRole('heading', { name: 'Enter your sign-in code' })).toBeInTheDocument();
  expect(screen.getByText('Lost your phone?')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ask BladeBook Support' })).toHaveAttribute('href', '#/support'); // Batch 28b
  expect(fakes.coach.token).toBeNull();
  await userEvent.type(screen.getByLabelText('Code'), '111111');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.')).toBeInTheDocument();
  expect(screen.getByLabelText('Code')).toHaveValue('');

  await userEvent.type(screen.getByLabelText('Code'), MFA_CODE);
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('heading', { name: /, Dana$/ })).toBeInTheDocument();
  expect(fakes.coach.calls).toEqual(['signIn dana@gmail.com', 'confirmSignInCode 111111', `confirmSignInCode ${MFA_CODE}`]);
});

test('Back to log in from the code step starts again with the password', async () => {
  fakes.coach.mfa.add('dana@gmail.com');
  window.location.hash = '#/login';
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Login email'), 'dana@gmail.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Back to log in' }));
  expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toHaveValue('');
});

test('Profile → Account turns two-step sign-in on: the password, the QR code and key, then the app’s first code', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  window.location.hash = '#/profile/account';
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/students' ? json(200, { active: [], pending: [] }) : json(200, PENDING)));
  render(<App />);
  expect(await screen.findByText('Off')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));

  let dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('heading', { name: 'Turn on two-step sign-in' })).toBeInTheDocument();
  expect(dialog.getByText('You need an authenticator app')).toBeInTheDocument();
  await userEvent.type(dialog.getByLabelText('Your password'), 'Right-pw1');
  await userEvent.click(dialog.getByRole('button', { name: 'Continue' }));

  dialog = within(await screen.findByRole('dialog'));
  expect(await dialog.findByRole('heading', { name: 'Add BladeBook to the app' })).toBeInTheDocument();
  expect(dialog.getByRole('img', { name: 'QR code to add BladeBook to your authenticator app' })).toBeInTheDocument();
  expect(dialog.getByRole('link', { name: 'Open in my authenticator app' }).getAttribute('href')).toMatch(/^otpauth:\/\/totp\/BladeBook:/);
  expect(dialog.getByText('TEST KEY')).toBeInTheDocument();
  await userEvent.click(dialog.getByRole('button', { name: 'I’ve added it' }));

  expect(dialog.getByRole('heading', { name: 'Type the code the app shows' })).toBeInTheDocument();
  await userEvent.type(dialog.getByLabelText('Code'), '111111');
  await userEvent.click(dialog.getByRole('button', { name: 'Turn on' }));
  expect(await dialog.findByText('That code didn’t match. Check you added BladeBook from this page, then type the newest code.')).toBeInTheDocument();
  expect(fakes.coach.mfa.has('dana@gmail.com')).toBe(false);

  await userEvent.type(dialog.getByLabelText('Code'), MFA_CODE);
  await userEvent.click(dialog.getByRole('button', { name: 'Turn on' }));
  expect(await screen.findByText('Two-step sign-in is on. Next time you log in, you’ll be asked for a code from the app.')).toBeInTheDocument();
  expect(fakes.coach.mfa.has('dana@gmail.com')).toBe(true);
  expect(screen.getByText('On')).toBeInTheDocument();
  // Cognito doesn't record when (owner, 2026-12-07): no date.
  expect(screen.queryByText(/On since/)).not.toBeInTheDocument();
  expect(fakes.coach.calls).toEqual(['confirmPassword dana@gmail.com', 'startMfa dana@gmail.com', 'finishMfa 111111', `finishMfa ${MFA_CODE}`]);
});

test('turning it off asks for the password and a code (owner, 2026-12-07); a wrong code leaves it on', async () => {
  fakes.coach.signedInAs('dana@gmail.com');
  fakes.coach.mfa.add('dana@gmail.com');
  window.location.hash = '#/profile/account';
  vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/coach/students' ? json(200, { active: [], pending: [] }) : json(200, PENDING)));
  render(<App />);
  expect(await screen.findByText('On')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Turn off two-step sign-in?' }));
  await userEvent.type(dialog.getByLabelText('Password'), 'Right-pw1');
  await userEvent.type(dialog.getByLabelText('Code from your authenticator app'), '111111');
  await userEvent.click(dialog.getByRole('button', { name: 'Turn off' }));
  expect(await dialog.findByText('That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.')).toBeInTheDocument();
  expect(fakes.coach.mfa.has('dana@gmail.com')).toBe(true);

  await userEvent.type(dialog.getByLabelText('Password'), 'Right-pw1');
  await userEvent.type(dialog.getByLabelText('Code from your authenticator app'), MFA_CODE);
  await userEvent.click(dialog.getByRole('button', { name: 'Turn off' }));
  expect(await screen.findByText('Two-step sign-in is off. You’ll log in with your password only.')).toBeInTheDocument();
  expect(fakes.coach.mfa.has('dana@gmail.com')).toBe(false);
  expect(screen.getByText('Off')).toBeInTheDocument();
});

test('with two-step sign-in on, Stay signed in? asks for the code too; a wrong code isn’t a wrong password', async () => {
  fakes.coach.signedInAs('dana@gmail.com', Date.now() - 57 * MINUTE);
  fakes.coach.mfa.add('dana@gmail.com');
  window.location.hash = '#/today';
  todayServer();
  render(<App />);
  const box = await screen.findByRole('dialog', { name: 'Stay signed in?' });
  const code = await within(box).findByLabelText('Code from your authenticator app');
  for (let attempt = 0; attempt < 3; attempt++) {
    await userEvent.type(within(box).getByLabelText('Password'), 'Right-pw1');
    await userEvent.type(code, '111111');
    await userEvent.click(within(box).getByRole('button', { name: 'Stay signed in' }));
    expect(await within(box).findByText('That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.')).toBeInTheDocument();
  }
  // Three wrong codes: still signed in (only wrong passwords count, I33).
  expect(fakes.coach.token).not.toBeNull();
  await userEvent.type(within(box).getByLabelText('Password'), 'Right-pw1');
  await userEvent.type(code, MFA_CODE);
  await userEvent.click(within(box).getByRole('button', { name: 'Stay signed in' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(fakes.coach.calls.at(-1)).toBe(`confirmPassword dana@gmail.com ${MFA_CODE}`);
});

test('Log in links to BladeBook Support, whose form is sent signed out and ends on sent (Batch 28b)', async () => {
  window.location.hash = '#/login';
  const fetch = vi.fn(() => json(202, { status: 'received' }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  expect(await screen.findByRole('link', { name: 'BladeBook Support' })).toHaveAttribute('href', '#/support');

  window.location.hash = '#/support';
  expect(await screen.findByRole('heading', { name: 'BladeBook Support' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('link', { name: 'Ask BladeBook Support' }));
  expect(await screen.findByRole('heading', { name: 'Turn off two-step sign-in' })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('First name'), 'Dana');
  await userEvent.type(screen.getByLabelText('Last name'), 'Whitfield');
  await userEvent.type(screen.getByLabelText('Login email'), 'dana@example.com');
  await userEvent.type(screen.getByLabelText('How many students do you have?'), '24');
  await userEvent.type(screen.getByLabelText('One student’s name'), 'Mia Chen');
  await userEvent.type(screen.getByLabelText('Last 4 digits of your phone number'), '0142');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));

  expect(await screen.findByRole('heading', { name: 'Thanks. We’ve got your request.' })).toBeInTheDocument();
  expect(window.location.hash).toBe('#/support/sent');
  expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('/api/coach/support-tickets');
});

test('the Terms and Privacy pages open signed out, each saying its version and date', async () => {
  window.location.hash = '#/terms';
  const { unmount } = render(<App />);
  expect(await screen.findByRole('heading', { name: 'BladeBook Terms and Conditions' })).toBeInTheDocument();
  expect(screen.getByText('Version:').parentElement).toHaveTextContent(`Version: ${currentAcceptance('coach').termsVersion}`);
  expect(screen.getByText('Effective date:')).toBeInTheDocument();
  unmount();

  window.location.hash = '#/privacy';
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'BladeBook Privacy Policy for Coaches' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Privacy Policy for families' })).toHaveAttribute('href', '/family/#/privacy');
});
