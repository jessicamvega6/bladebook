import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { SupportFaq, SupportForm, SupportSent } from './Support';

afterEach(() => vi.unstubAllGlobals());

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

async function fillCoach() {
  await userEvent.type(screen.getByLabelText('First name'), 'Dana');
  await userEvent.type(screen.getByLabelText('Last name'), 'Whitfield');
  await userEvent.type(screen.getByLabelText('Login email'), 'dana@example.com');
  await userEvent.type(screen.getByLabelText('How many students do you have?'), '24');
  await userEvent.type(screen.getByLabelText('One student’s name'), 'Mia Chen');
  await userEvent.type(screen.getByLabelText('Last 4 digits of your phone number'), '0142');
}

test('the coach form sends what was typed to api-coach, signed out, then says it was sent', async () => {
  const fetch = vi.fn(() => json(202, { status: 'received' }));
  vi.stubGlobal('fetch', fetch);
  const onSent = vi.fn();
  render(<SupportForm side="coach" onSent={onSent} />);
  await fillCoach();
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));

  expect(onSent).toHaveBeenCalled();
  const [path, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(path).toBe('/api/coach/support-tickets');
  expect(init.method).toBe('POST');
  expect(new Headers(init.headers).get('Authorization')).toBeNull();
  expect(JSON.parse(init.body as string)).toEqual({
    firstName: 'Dana', lastName: 'Whitfield', email: 'dana@example.com', count: 24, memberName: 'Mia Chen', phoneLast4: '0142',
  });
});

test('the family form asks for a skater and goes to api-client', async () => {
  const fetch = vi.fn(() => json(202, { status: 'received' }));
  vi.stubGlobal('fetch', fetch);
  render(<SupportForm side="family" onSent={() => undefined} />);
  await userEvent.type(screen.getByLabelText('First name'), 'Grace');
  await userEvent.type(screen.getByLabelText('Last name'), 'Chen');
  await userEvent.type(screen.getByLabelText('Email'), 'grace@example.com');
  await userEvent.type(screen.getByLabelText('A skater’s name'), 'Mia Chen');
  await userEvent.type(screen.getByLabelText('How many skaters do you have?'), '2');
  await userEvent.type(screen.getByLabelText('Last 4 digits of your phone'), '0110');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('/api/client/support-tickets');
  expect(screen.getByRole('link', { name: 'Forgot/change password' })).toHaveAttribute('href', '#/forgot');
});

test('nothing is sent until every field is right, and each wrong one says why', async () => {
  const fetch = vi.fn(() => json(202, {}));
  vi.stubGlobal('fetch', fetch);
  render(<SupportForm side="coach" onSent={() => undefined} />);
  await userEvent.type(screen.getByLabelText('Last 4 digits of your phone number'), '12');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByText('Enter your first name.')).toBeInTheDocument();
  expect(screen.getByText('Enter how many students you have.')).toBeInTheDocument();
  expect(screen.getByText('Enter one student’s name.')).toBeInTheDocument();
  expect(screen.getByText('Enter the last 4 digits of your phone number.')).toBeInTheDocument();
});

test('a field the API refuses is marked; the firewall\'s refusal says to wait', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockImplementationOnce(() => json(400, { error: 'INVALID', message: 'Enter a name.', field: 'memberName' }))
    .mockImplementationOnce(() => json(403, {})));
  const onSent = vi.fn();
  render(<SupportForm side="coach" onSent={onSent} />);
  await fillCoach();
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('This form has been sent too many times from here. Wait 10 minutes and try again.')).toBeInTheDocument();
  expect(onSent).not.toHaveBeenCalled();
});

test('the FAQ ends in the form; the family\'s says two-step sign-in is optional', () => {
  const { unmount } = render(<SupportFaq side="coach" />);
  expect(screen.getByRole('link', { name: 'Ask BladeBook Support' })).toHaveAttribute('href', '#/support/form');
  expect(screen.queryByText(/Two-step sign-in is optional/)).not.toBeInTheDocument();
  unmount();
  render(<SupportFaq side="family" />);
  expect(screen.getByText(/Two-step sign-in is optional/)).toBeInTheDocument();
});

test('sent says the same thing whatever happened, and goes back to log in', () => {
  render(<SupportSent side="coach" />);
  expect(screen.getByRole('heading', { name: 'Thanks. We’ve got your request.' })).toBeInTheDocument();
  expect(screen.getByText(/If the details match a BladeBook account/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to log in' })).toHaveAttribute('href', '#/login');
});
