import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fakes } from '../../test/fakeAuth';
import type { RegistrationBody } from '../api';
import { json, WAITING } from '../testData';
import { currentAcceptance } from '../../shared/legal/versions';
import { Signup } from './Signup';

const DANA = { firstName: 'Dana', lastName: 'Whitfield', initials: 'DW' };
const BEN = { firstName: 'Ben', lastName: 'Ortiz', initials: 'BO' };
let sent: RegistrationBody | undefined;

function serve() {
  sent = undefined;
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/client/coach-codes/7K2QM9XT') return json(200, DANA);
    if (url === '/api/client/coach-codes/4R8TWH6C') return json(200, BEN);
    if (url.startsWith('/api/client/coach-codes/')) return json(404, { error: 'NO_COACH', message: 'x' });
    if (url === '/api/client/me') return json(404, { error: 'NO_ACCOUNT', message: 'Finish signing up first.' });
    if (url === '/api/client/registration') { sent = JSON.parse(init!.body as string); return json(201, WAITING); }
    return json(500, {});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => { sessionStorage.clear(); serve(); });
afterEach(() => vi.unstubAllGlobals());

function start(token: string | null = null) {
  const props = { token, onToken: vi.fn(), onDone: vi.fn(), onSignInAgain: vi.fn() };
  const view = render(<Signup {...props} />);
  return { props, rerender: (token: string) => view.rerender(<Signup {...props} token={token} />) };
}

async function enterCode(code: string) {
  await userEvent.type(screen.getByLabelText(/code/i), code);
}

/** Step 3: Cognito's code (the fake's right one is 123456), which signs the family in. */
async function verify(props: { onToken: ReturnType<typeof vi.fn> }, rerender: (token: string) => void) {
  expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Code'), '123456');
  await userEvent.click(screen.getByRole('button', { name: 'Verify email' }));
  await waitFor(() => expect(props.onToken).toHaveBeenCalledWith(fakes.family.token));
  rerender(fakes.family.token!);
}

const agree = () => userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }));

async function details(user = userEvent) {
  await user.type(screen.getByLabelText('Your first name'), 'Sarah');
  await user.type(screen.getByLabelText('Your last name'), 'Park');
  await user.type(screen.getByLabelText('Mobile phone'), '(205) 555-0196');
  await user.type(screen.getByLabelText('Email'), 'sarah@example.com');
  await user.type(screen.getByLabelText('Password'), 'Skate!2026');
  await user.type(screen.getByLabelText('Confirm password'), 'Skate!2026');
  await agree();
}

test('the code is looked up once it has 8 letters and numbers, and names the coach', async () => {
  start();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await enterCode('7k2q-m9');
  expect(screen.getByText('It links your account to your coach’s lessons.')).toBeInTheDocument();

  await enterCode('xt');

  expect(await screen.findByText('Code found')).toBeInTheDocument();
  expect(screen.getByText('Coach Dana Whitfield')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Continue with Dana' })).toBeEnabled();
});

test('a code that matches no coach, and a share code, each get their message', async () => {
  start();
  await enterCode('AAAA-AAAA');
  expect(await screen.findByText('That code doesn’t match a coach. Check it with your coach. Codes are 8 letters and numbers.')).toBeInTheDocument();

  await userEvent.clear(screen.getByLabelText(/code/i));
  await enterCode('MIA-4K7QX');
  expect(await screen.findByText('That looks like a skater’s share code. Ask your coach for their coach code.')).toBeInTheDocument();
});

test('a second coach is added to the list, and the same coach twice is caught', async () => {
  start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: /Add another coach/ }));
  expect(screen.getByLabelText('Another coach’s code')).toHaveValue('');

  await enterCode('7K2Q-M9XT');
  expect(await screen.findByText('Coach Dana is already on your list.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Continue with Dana' })).toBeDisabled();

  await userEvent.clear(screen.getByLabelText('Another coach’s code'));
  await enterCode('4R8T-WH6C');
  expect(await screen.findByRole('button', { name: 'Continue with 2 coaches' })).toBeEnabled();
});

test('a guardian signs up two children and lands on the waiting page', async () => {
  const { props, rerender } = start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));

  await details();
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  // The password goes to Cognito (here the fake), never to api-client.
  expect(fakes.family.calls).toEqual(['signUp sarah@example.com']);
  await verify(props, rerender);

  expect(await screen.findByRole('heading', { name: 'Who’s skating?' })).toBeInTheDocument();
  const send = screen.getByRole('button', { name: /Send to Coach Dana/ });
  expect(send).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Skater’s full name'), 'Ava Park');
  await userEvent.type(screen.getByLabelText('Member number'), '1234567');
  await userEvent.click(screen.getByRole('button', { name: 'Add skater' }));
  await userEvent.type(screen.getByLabelText('Skater’s full name'), 'Jack Park');
  await userEvent.click(screen.getByRole('button', { name: 'USA Hockey' }));
  await userEvent.type(screen.getByLabelText('Registration number'), '2027 kq48 15mx 3t');
  await userEvent.click(screen.getByRole('button', { name: 'Add another skater' }));
  await userEvent.click(send);

  expect(await screen.findByRole('heading', { name: 'You’re in' })).toBeInTheDocument();
  expect(sent).toEqual({
    firstName: 'Sarah', lastName: 'Park', phone: '(205) 555-0196', relationship: 'GUARDIAN', coachCodes: ['7K2QM9XT'],
    skaters: [
      { name: 'Ava Park', skatingOrg: 'USFS', registrationNumber: '1234567', coachCodes: ['7K2QM9XT'] },
      { name: 'Jack Park', skatingOrg: 'USA_HOCKEY', registrationNumber: '2027 kq48 15mx 3t', coachCodes: ['7K2QM9XT'] },
    ],
    acceptance: currentAcceptance('family'),
  });
  expect(screen.getAllByText('Waiting for approval')).toHaveLength(2);
  expect(screen.queryByText(/email you/i)).not.toBeInTheDocument(); // A10: no approval email is promised
  await userEvent.click(screen.getByRole('button', { name: 'Go to my account' }));
  expect(props.onDone).toHaveBeenCalledWith(WAITING);
});

/** Up to step 4 with one skater added, signed in; then the registration answers with `answer`. */
async function toSend(answer: () => Promise<Response>) {
  const { props, rerender } = start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await details();
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await verify(props, rerender);
  await screen.findByRole('heading', { name: 'Who’s skating?' });
  await userEvent.type(screen.getByLabelText('Skater’s full name'), 'Ava Park');
  await userEvent.type(screen.getByLabelText('Member number'), '1234567');
  await userEvent.click(screen.getByRole('button', { name: 'Add skater' }));
  vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/api/client/registration' ? answer()
    : url === '/api/client/me' ? json(200, WAITING) : json(500, {}))));
  await userEvent.click(screen.getByRole('button', { name: /Send to Coach Dana/ }));
  return props;
}

test('signed up with some coaches but not all: the account is made, so it says so on the last step, not as a dead end', async () => {
  const partial = 'You’re signed up, but we couldn’t send your request to Coach Ben. Add them from your profile.';
  const props = await toSend(() => json(409, { error: 'CONFLICT', message: partial }));
  expect(await screen.findByRole('heading', { name: 'You’re in' })).toBeInTheDocument();
  expect(screen.getByText(partial)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Go to my account' }));
  expect(props.onDone).toHaveBeenCalledWith(WAITING);
});

test('a send whose answer was lost, sent again, is “already signed up”: that’s done, so it moves on', async () => {
  await toSend(() => json(409, { error: 'CONFLICT', message: 'You’re already signed up. Log in to see your account.' }));
  expect(await screen.findByRole('heading', { name: 'You’re in' })).toBeInTheDocument();
  expect(screen.queryByText(/already signed up/)).not.toBeInTheDocument();
});

test('an adult skating themselves sends one skater under their own name', async () => {
  const { props, rerender } = start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await userEvent.click(screen.getByRole('button', { name: 'Me (18 or older)' }));
  await userEvent.type(screen.getByLabelText('First name'), 'Priya');
  await userEvent.type(screen.getByLabelText('Last name'), 'Shah');
  await userEvent.type(screen.getByLabelText('Mobile phone'), '205-555-0144');
  await userEvent.type(screen.getByLabelText('Email'), 'priya@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'Skate!2026');
  await userEvent.type(screen.getByLabelText('Confirm password'), 'Skate!2026');
  await agree();
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await verify(props, rerender);

  expect(await screen.findByRole('heading', { name: 'You’re the skater' })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Member number'), 'lts 4815');
  const send = screen.getByRole('button', { name: /Send to Coach Dana/ });
  const adult = screen.getByRole('checkbox', { name: /I’m 18 or older/ });
  expect(adult).not.toBeChecked(); // a real confirmation (owner, 2026-11-09)
  expect(send).toBeDisabled();
  await userEvent.click(adult);
  expect(send).toBeEnabled();
  await userEvent.click(adult);
  expect(send).toBeDisabled();
  await userEvent.click(adult);
  await userEvent.click(send);

  await waitFor(() => expect(sent?.relationship).toBe('SELF'));
  expect(sent?.skaters).toEqual([{ name: 'Priya Shah', skatingOrg: 'USFS', registrationNumber: 'lts 4815', coachCodes: ['7K2QM9XT'] }]);
});

test('the account is not created until every detail is right', async () => {
  const { props } = start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await details();
  await userEvent.clear(screen.getByLabelText('Confirm password'));
  await userEvent.type(screen.getByLabelText('Confirm password'), 'Skate!2027');

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect(screen.getByText('The passwords don’t match.')).toBeInTheDocument();
  expect(props.onToken).not.toHaveBeenCalled();
});

test('pasting into the confirm-password box is turned off', async () => {
  start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await userEvent.click(screen.getByLabelText('Confirm password'));
  await userEvent.paste('Skate!2026');
  expect(screen.getByLabelText('Confirm password')).toHaveValue('');
});

test('a USA Hockey number is flagged as it is typed and blocks adding the skater', async () => {
  start('tok');
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  expect(screen.getByLabelText('Email')).toHaveValue(''); // a fake token holds no email
  await userEvent.type(screen.getByLabelText('Your first name'), 'Sarah');
  await userEvent.type(screen.getByLabelText('Your last name'), 'Park');
  await userEvent.type(screen.getByLabelText('Mobile phone'), '(205) 555-0196');
  await agree();
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

  await userEvent.type(screen.getByLabelText('Skater’s full name'), 'Jack Park');
  await userEvent.click(screen.getByRole('button', { name: 'USA Hockey' }));
  await userEvent.type(screen.getByLabelText('Registration number'), '20270481500X3T');

  expect(screen.getByText('USA Hockey numbers are 14 characters: 9 digits and 5 letters.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add skater' })).toBeDisabled();
});

test('with two coaches each skater picks which coaches, at least one', async () => {
  start('tok');
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: /Add another coach/ }));
  await enterCode('4R8TWH6C');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with 2 coaches' }));
  await userEvent.type(screen.getByLabelText('Your first name'), 'Sarah');
  await userEvent.type(screen.getByLabelText('Your last name'), 'Park');
  await userEvent.type(screen.getByLabelText('Mobile phone'), '(205) 555-0196');
  await agree();
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

  await userEvent.type(screen.getByLabelText('Skater’s full name'), 'Ava Park');
  await userEvent.type(screen.getByLabelText('Member number'), '1234567');
  await userEvent.click(screen.getByLabelText('Coach Dana Whitfield'));
  await userEvent.click(screen.getByLabelText('Coach Ben Ortiz'));
  expect(screen.getByText('Pick at least one coach.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add skater' })).toBeDisabled();

  await userEvent.click(screen.getByLabelText('Coach Ben Ortiz'));
  await userEvent.click(screen.getByRole('button', { name: 'Add skater' }));
  await userEvent.click(screen.getByRole('button', { name: /Send to your coaches/ }));

  await waitFor(() => expect(sent?.coachCodes).toEqual(['7K2QM9XT', '4R8TWH6C']));
  expect(sent?.skaters[0]?.coachCodes).toEqual(['4R8TWH6C']);
});

test('“Change who the lessons are for” goes back to step 2 with the guardian option chosen, as designed', async () => {
  start('tok');
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await userEvent.click(screen.getByRole('button', { name: 'Me (18 or older)' }));
  await userEvent.type(screen.getByLabelText('First name'), 'Priya');
  await userEvent.type(screen.getByLabelText('Last name'), 'Shah');
  await userEvent.type(screen.getByLabelText('Mobile phone'), '205-555-0144');
  await agree();
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

  await userEvent.click(await screen.findByRole('button', { name: 'Change who the lessons are for' }));

  expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'A child I’m guardian of' })).toHaveAttribute('aria-pressed', 'true');
});

test('an email that already has an account is refused on step 2, by Cognito, not after step 4', async () => {
  const { props } = start();
  fakes.family.taken.add('sarah@example.com');
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await details();

  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByText('You already have an account with this email')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Log in instead' })).toHaveAttribute('href', '#/login');
  expect(props.onToken).not.toHaveBeenCalled();
  expect(fakes.family.token).toBeNull();
  expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
});

test('the email code: a wrong one says so, Resend sends another, and Use a different email goes back', async () => {
  const { props } = start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await details();
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByText(/We sent a 6-digit code to/)).toHaveTextContent('sarah@example.com');
  await userEvent.type(screen.getByLabelText('Code'), '999999');
  await userEvent.click(screen.getByRole('button', { name: 'Verify email' }));
  expect(await screen.findByText('That code isn’t right. Check the email and try again.')).toBeInTheDocument();
  expect(props.onToken).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: 'Resend code' }));
  expect(await screen.findByText('We sent a new code.')).toBeInTheDocument();
  expect(fakes.family.calls).toContain('resendSignUpCode sarah@example.com');

  await userEvent.click(screen.getByRole('button', { name: 'Use a different email' }));
  expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
});

test('the box: never ticked to begin with, its links open a new tab, and no account is made until it is ticked', async () => {
  start();
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  const box = screen.getByRole('checkbox', { name: 'I agree to the Terms and Conditions and the Privacy Policy' });
  expect(box).not.toBeChecked();
  for (const [name, href] of [['Terms and Conditions', '#/terms'], ['Privacy Policy', '#/privacy']]) {
    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
  }

  await details();
  await agree(); // details() ticked it; this clears it
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Tick the box to agree to the Terms and Conditions and the Privacy Policy.');
  expect(fakes.family.calls).toEqual([]);
});

test('signed in already, the same box is asked, its versions are sent, and a refusal comes back to it', async () => {
  start('tok');
  await enterCode('7K2QM9XT');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue with Dana' }));
  await userEvent.click(screen.getByRole('button', { name: 'Me (18 or older)' }));
  await userEvent.type(screen.getByLabelText('First name'), 'Priya');
  await userEvent.type(screen.getByLabelText('Last name'), 'Shah');
  await userEvent.type(screen.getByLabelText('Mobile phone'), '205-555-0144');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Tick the box');

  await agree();
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await userEvent.click(screen.getByRole('checkbox', { name: /18 or older/ }));
  await userEvent.type(screen.getByLabelText(/number/i), '1234567');
  vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
    sent = JSON.parse(init!.body as string);
    return json(400, { error: 'INVALID', message: 'The Terms changed. Reload the page.', field: 'acceptance' });
  }));
  await userEvent.click(screen.getByRole('button', { name: /Send to Coach Dana/ }));

  expect(await screen.findByRole('heading', { name: 'About you' })).toBeInTheDocument();
  expect(sent?.acceptance).toEqual(currentAcceptance('family'));
  expect(screen.getByText('The Terms changed. Reload the page.')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /I agree/ })).not.toBeChecked();
});
