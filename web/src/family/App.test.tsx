import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { groupsFromToken } from '../shared/auth';
import { fakes, MFA_CODE } from '../test/fakeAuth';
import { App } from './App';
import { APPROVED, LESSONS, json, WAITING } from './testData';

beforeEach(() => { sessionStorage.clear(); window.location.hash = ''; });
afterEach(() => vi.unstubAllGlobals());

test('signed out, Log in shows, with Forgot/change password (I32) and no stand-in', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Forgot/change password' })).toHaveAttribute('href', '#/forgot');
  expect(screen.queryByText(/stand-in/i)).not.toBeInTheDocument();
});

test('a wrong password says so the same way for any email, and clears the password', async () => {
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'sarah@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'wrong');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toHaveValue('');
});

test('two-step sign-in: the password, then the app’s code; a wrong code says so and clears the boxes (Batch 33)', async () => {
  fakes.family.mfa.add('sarah@example.com');
  vi.stubGlobal('fetch', vi.fn(() => json(200, WAITING)));
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'sarah@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('heading', { name: 'Enter your sign-in code' })).toBeInTheDocument();
  expect(screen.getByText('Lost your phone?')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Code'), '111111');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.')).toBeInTheDocument();
  expect(screen.getByLabelText('Code')).toHaveValue('');
  await userEvent.type(screen.getByLabelText('Code'), MFA_CODE);
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('heading', { name: 'Welcome, Sarah' })).toBeInTheDocument();
});

test('Back to log in from the code step starts again with the password', async () => {
  fakes.family.mfa.add('sarah@example.com');
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'sarah@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Back to log in' }));
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toHaveValue('');
});

/** The family API as it answers by the token's groups: 403 without Client, then NO_ACCOUNT until sign-up is done. */
function familyApiByGroup() {
  vi.stubGlobal('fetch', vi.fn(() => (groupsFromToken(fakes.family.token ?? '').includes('Client')
    ? json(404, { error: 'NO_ACCOUNT', message: 'Finish signing up first.' })
    : json(403, { error: 'FORBIDDEN', message: 'This sign-in can\'t use the family website.' }))));
}

async function coachLogsIn(email = 'dana@gmail.com') {
  fakes.family.groups.set(email, ['Coach']);
  familyApiByGroup();
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), email);
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
}

test('a coach logging in here is asked whether they’re also signing up as a skater (Batch 33)', async () => {
  await coachLogsIn();
  expect(await screen.findByRole('heading', { name: 'Are you a coach also signing up for BladeBook as a skater?' })).toBeInTheDocument();
  expect(screen.getByText(/You logged in as/)).toHaveTextContent('You logged in as dana@gmail.com, which has a coach account.');
  expect(screen.queryByRole('link', { name: /coach website/i })).not.toBeInTheDocument(); // no link to the other site
});

test('No logs the coach out with the API’s reason', async () => {
  await coachLogsIn();
  await userEvent.click(await screen.findByRole('button', { name: 'No, log out' }));
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.getByText('This sign-in can\'t use the family website.')).toBeInTheDocument();
  expect(fakes.family.token).toBeNull();
});

test('Yes: the password again with the note, then family sign-up, already logged in', async () => {
  await coachLogsIn();
  await userEvent.click(await screen.findByRole('button', { name: 'Yes, sign up as a skater' }));
  expect(await screen.findByRole('heading', { name: 'Type your password again' })).toBeInTheDocument();
  expect(screen.getByLabelText('Email')).toHaveValue('dana@gmail.com');
  expect(screen.getByLabelText('Email')).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Password'), 'wrong');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: 'Join your coach on BladeBook' })).toBeInTheDocument();
  expect(screen.getByText('You can now sign up as a family')).toBeInTheDocument();
  expect(screen.queryByText('Already have an account?')).not.toBeInTheDocument();
  expect(fakes.family.calls).toContain('signIn dana@gmail.com +addOtherSide');
  expect(groupsFromToken(fakes.family.token!)).toEqual(['Coach', 'Client']);
});

test('Yes with two-step sign-in on: the code carries the note too', async () => {
  fakes.family.mfa.add('dana@gmail.com');
  fakes.family.groups.set('dana@gmail.com', ['Coach']);
  familyApiByGroup();
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'dana@gmail.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.type(await screen.findByLabelText('Code'), MFA_CODE);
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Yes, sign up as a skater' }));
  await userEvent.type(await screen.findByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: 'Enter your sign-in code' })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Code'), MFA_CODE);
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: 'Join your coach on BladeBook' })).toBeInTheDocument();
  expect(fakes.family.calls).toContain(`confirmSignInCode ${MFA_CODE} +addOtherSide`);
});

test('an account in neither group (a sign-up that never got its group) isn’t asked: logged out as before', async () => {
  fakes.family.groups.set('lost@example.com', []);
  familyApiByGroup();
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'lost@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('This sign-in can\'t use the family website.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: /Are you a coach/ })).not.toBeInTheDocument();
});

test('forgot password: a code, then a new password, back to log in with a note', async () => {
  window.location.hash = '#/forgot';
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'sarah@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  expect(await screen.findByText(/We sent a code to/)).toHaveTextContent('sarah@example.com');
  await userEvent.type(screen.getByLabelText('Code'), '123456');
  await userEvent.type(screen.getByLabelText('New password'), 'New-pass1');
  await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
  expect(await screen.findByText('Password changed. Log in with your new password.')).toBeInTheDocument();
  expect(fakes.family.calls).toEqual(['forgotPassword sarah@example.com', 'confirmForgotPassword sarah@example.com 123456']);
});

test('a log-in whose email was never verified goes to the code, then sign-up from the coach code', async () => {
  fakes.family.unconfirmed.add('sarah@example.com');
  vi.stubGlobal('fetch', vi.fn(() => json(404, { error: 'NO_ACCOUNT', message: 'Finish signing up first.' })));
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'sarah@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
  expect(fakes.family.calls).toContain('resendSignUpCode sarah@example.com');
  await userEvent.type(screen.getByLabelText('Code'), '123456');
  await userEvent.click(screen.getByRole('button', { name: 'Verify email' }));
  expect(await screen.findByRole('heading', { name: 'Join your coach on BladeBook' })).toBeInTheDocument();
});

test('logging in shows a waiting family only Home and Profile', async () => {
  vi.stubGlobal('fetch', vi.fn(() => json(200, WAITING)));
  render(<App />);

  await userEvent.type(await screen.findByLabelText('Email'), 'sarah@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

  expect(await screen.findByRole('heading', { name: 'Welcome, Sarah' })).toBeInTheDocument();
  const nav = screen.getByRole('navigation', { name: 'Main' });
  expect(nav).toHaveTextContent('HomeProfile');
});

test('signed in with no family yet, sign-up starts at the coach code', async () => {
  fakes.family.signedInAs('sarah@example.com');
  window.location.hash = '#/home';
  vi.stubGlobal('fetch', vi.fn(() => json(404, { error: 'NO_ACCOUNT', message: 'Finish signing up first.' })));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Join your coach on BladeBook' })).toBeInTheDocument();
});

test('an old sign-in goes back to log in with a note', async () => {
  fakes.family.signedInAs('sarah@example.com');
  window.location.hash = '#/home';
  vi.stubGlobal('fetch', vi.fn(() => json(401, { error: 'SIGN_IN_AGAIN', message: 'Please log in again.' })));
  render(<App />);
  expect(await screen.findByText('You’ve been logged in for a while. Please log in again.')).toBeInTheDocument();
});

test('opening the plain address starts at log in, signed out, even after a family logged in', async () => {
  fakes.family.signedInAs('sarah@example.com');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(fakes.family.token).toBeNull();
});

test('a link to a page inside the site keeps the sign-in', async () => {
  fakes.family.signedInAs('sarah@example.com');
  window.location.hash = '#/home';
  vi.stubGlobal('fetch', vi.fn(() => json(200, WAITING)));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Welcome, Sarah' })).toBeInTheDocument();
});

test('an approved family’s menu opens Book a lesson and My bookings', async () => {
  fakes.family.signedInAs('sarah@example.com');
  window.location.hash = '#/home';
  const fetchMock = vi.fn((url: string) => json(200, url === '/api/client/lessons' ? LESSONS : url === '/api/client/invitations' ? [] : APPROVED));
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);

  const nav = await screen.findByRole('navigation', { name: 'Main' });
  expect(within(nav).getByRole('link', { name: 'Book a lesson' })).toHaveAttribute('href', '#/book');
  expect(within(nav).getByRole('link', { name: 'My bookings' })).toHaveAttribute('href', '#/bookings');
  // Home reads the family's lessons for Today and Coming up.
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/client/lessons', expect.anything()));
  expect(await screen.findByRole('heading', { name: 'Coming up' })).toBeInTheDocument();
});

test('#/bookings opens My bookings for an approved family', async () => {
  fakes.family.signedInAs('sarah@example.com');
  window.location.hash = '#/bookings';
  vi.stubGlobal('fetch', vi.fn((url: string) => json(200, url === '/api/client/bookings' ? { upcoming: LESSONS, recent: [] } : APPROVED)));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'My bookings' })).toBeInTheDocument();
  expect(await screen.findByText('Ava · 30 min · $50')).toBeInTheDocument();
});

test('a waiting family going to #/bookings gets Home', async () => {
  fakes.family.signedInAs('sarah@example.com');
  window.location.hash = '#/bookings';
  vi.stubGlobal('fetch', vi.fn(() => json(200, WAITING)));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Welcome, Sarah' })).toBeInTheDocument();
});

test('Log in links to BladeBook Support; its form goes to api-client and ends on sent (Batch 28b)', async () => {
  const fetch = vi.fn(() => json(202, { status: 'received' }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  expect(await screen.findByRole('link', { name: 'BladeBook Support' })).toHaveAttribute('href', '#/support');

  window.location.hash = '#/support/form';
  expect(await screen.findByRole('heading', { name: 'Turn off two-step sign-in' })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('First name'), 'Grace');
  await userEvent.type(screen.getByLabelText('Last name'), 'Chen');
  await userEvent.type(screen.getByLabelText('Email'), 'grace@example.com');
  await userEvent.type(screen.getByLabelText('A skater’s name'), 'Mia Chen');
  await userEvent.type(screen.getByLabelText('How many skaters do you have?'), '2');
  await userEvent.type(screen.getByLabelText('Last 4 digits of your phone'), '0110');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));

  expect(await screen.findByRole('heading', { name: 'Thanks. We’ve got your request.' })).toBeInTheDocument();
  expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('/api/client/support-tickets');
});

// ------------------------------------------------------------------ two-step sign-in on Profile (Batch 35)

function profileAs(email: string) {
  fakes.family.signedInAs(email);
  window.location.hash = '#/profile';
  vi.stubGlobal('fetch', vi.fn(() => json(200, APPROVED)));
  render(<App />);
}

test('Profile turns two-step sign-in on: the password, the QR code and key, then the app’s first code', async () => {
  profileAs('sarah@example.com');
  const card = within((await screen.findByRole('heading', { name: 'Signing in' })).closest('.card') as HTMLElement);
  expect(card.getByText('You log in with sarah@example.com. To change your password, use Forgot/change password on Log in.')).toBeInTheDocument();
  expect(await card.findByText('Off')).toBeInTheDocument();
  expect(card.getByText(/^Optional\. Ask for a code/)).toBeInTheDocument();
  await userEvent.click(card.getByRole('button', { name: 'Turn on' }));

  let dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('heading', { name: 'Turn on two-step sign-in' })).toBeInTheDocument();
  expect(dialog.getByText('Also a coach on BladeBook? It’s the same setting there: your coach website will ask for the code too.')).toBeInTheDocument();
  expect(dialog.getByText('Warning: several wrong passwords will sign you out.')).toBeInTheDocument();
  expect(dialog.queryByText(/rinkside|schedule/)).not.toBeInTheDocument();
  await userEvent.type(dialog.getByLabelText('Your password'), 'Right-pw1');
  await userEvent.click(dialog.getByRole('button', { name: 'Continue' }));

  dialog = within(await screen.findByRole('dialog'));
  expect(await dialog.findByRole('heading', { name: 'Add BladeBook to the app' })).toBeInTheDocument();
  expect(dialog.getByRole('img', { name: 'QR code to add BladeBook to your authenticator app' })).toBeInTheDocument();
  expect(dialog.getByRole('link', { name: 'Open in my authenticator app' }).getAttribute('href')).toMatch(/^otpauth:\/\/totp\/BladeBook:sarah/);
  expect(dialog.getByText('TEST KEY')).toBeInTheDocument();
  await userEvent.click(dialog.getByRole('button', { name: 'I’ve added it' }));

  await userEvent.type(dialog.getByLabelText('Code'), '111111');
  await userEvent.click(dialog.getByRole('button', { name: 'Turn on' }));
  expect(await dialog.findByText('That code didn’t match. Check you added BladeBook from this page, then type the newest code.')).toBeInTheDocument();
  expect(fakes.family.mfa.has('sarah@example.com')).toBe(false);

  await userEvent.type(dialog.getByLabelText('Code'), MFA_CODE);
  await userEvent.click(dialog.getByRole('button', { name: 'Turn on' }));
  expect(await screen.findByText('Two-step sign-in is on. Next time you log in, you’ll be asked for a code from the app.')).toBeInTheDocument();
  expect(fakes.family.mfa.has('sarah@example.com')).toBe(true);
  expect(card.getByText('On')).toBeInTheDocument();
  // Cognito doesn't record when (owner, 2026-12-21, as for coaches): no date.
  expect(screen.queryByText(/On since/)).not.toBeInTheDocument();
  expect(fakes.family.calls).toEqual(['confirmPassword sarah@example.com', 'startMfa sarah@example.com', 'finishMfa 111111', `finishMfa ${MFA_CODE}`]);
});

test('turning it off asks for the password and a code (owner, 2026-12-21); a wrong code leaves it on', async () => {
  fakes.family.mfa.add('sarah@example.com');
  profileAs('sarah@example.com');
  expect(await screen.findByText('On')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Turn off two-step sign-in?' }));
  expect(dialog.getByText('Also a coach on BladeBook? This turns it off on your coach website too. Turning it on again gives you a new code to add.')).toBeInTheDocument();
  await userEvent.type(dialog.getByLabelText('Password'), 'Right-pw1');
  await userEvent.type(dialog.getByLabelText('Code from your authenticator app'), '111111');
  await userEvent.click(dialog.getByRole('button', { name: 'Turn off' }));
  expect(await dialog.findByText('That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.')).toBeInTheDocument();
  expect(fakes.family.mfa.has('sarah@example.com')).toBe(true);

  await userEvent.type(dialog.getByLabelText('Password'), 'Right-pw1');
  await userEvent.type(dialog.getByLabelText('Code from your authenticator app'), MFA_CODE);
  await userEvent.click(dialog.getByRole('button', { name: 'Turn off' }));
  expect(await screen.findByText('Two-step sign-in is off. You’ll log in with your password only.')).toBeInTheDocument();
  expect(fakes.family.mfa.has('sarah@example.com')).toBe(false);
  expect(screen.getByText('Off')).toBeInTheDocument();
  expect(fakes.family.calls).toContain('turnOffMfa sarah@example.com');
});

test('the third wrong password in a row signs the family out, and Log in says why (owner, 2026-12-21; I33)', async () => {
  profileAs('sarah@example.com');
  await userEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
  const dialog = within(screen.getByRole('dialog'));
  for (let attempt = 0; attempt < 2; attempt++) {
    await userEvent.type(dialog.getByLabelText('Your password'), 'wrong');
    await userEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    expect(await dialog.findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
    expect(fakes.family.token).not.toBeNull();
  }
  await userEvent.type(dialog.getByLabelText('Your password'), 'wrong');
  await userEvent.click(dialog.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.getByText('You were signed out after too many wrong passwords.')).toBeInTheDocument();
  expect(fakes.family.token).toBeNull();
});

test('a wrong code when turning it off isn’t a wrong password: three leave the family signed in', async () => {
  fakes.family.mfa.add('sarah@example.com');
  profileAs('sarah@example.com');
  await userEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Turn off two-step sign-in?' }));
  for (let attempt = 0; attempt < 3; attempt++) {
    await userEvent.type(dialog.getByLabelText('Password'), 'Right-pw1');
    await userEvent.type(dialog.getByLabelText('Code from your authenticator app'), '111111');
    await userEvent.click(dialog.getByRole('button', { name: 'Turn off' }));
    expect(await dialog.findByText('That code didn’t work. Type the code the app shows now. Each one only lasts 30 seconds.')).toBeInTheDocument();
  }
  expect(fakes.family.token).not.toBeNull();
  expect(fakes.family.mfa.has('sarah@example.com')).toBe(true);
});

test('the payment reminder’s link survives Log in and opens Payments (Batch 34)', async () => {
  window.location.hash = '#/payments?lesson=2026-11-16%2306%3A00%23ava';
  vi.stubGlobal('fetch', vi.fn((url: string) => json(200, url.includes('/payments') ? [] : APPROVED)));
  render(<App />);
  await userEvent.type(await screen.findByLabelText('Email'), 'sarah@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByRole('heading', { name: 'Payments' })).toBeInTheDocument();
  expect(window.location.hash).toBe('#/payments?lesson=2026-11-16%2306%3A00%23ava');
});
