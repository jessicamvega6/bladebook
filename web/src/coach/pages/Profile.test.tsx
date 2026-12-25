import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { ApiError } from '../../shared/api/client';
import type { CoachApi, Profile } from '../api';
import { ProfileBusinessEmail, ProfileEmailsYouGet, ProfilePayments, ProfileVisibility, SAVED_SHOWN_MS } from './Profile';

const DANA: Profile = {
  firstName: 'Dana', lastName: 'Whitfield', initials: 'DW', loginEmail: 'dana@gmail.com',
  businessEmail: 'dana@gmail.com', pendingBusinessEmail: null, emails: [], phone: null, coachTimezone: 'America/Chicago',
  currency: 'USD', requiredNoticeHours: 24, coachCode: '7K2Q-M9XT', codeWorks: true, paymentInstructions: null,
  paymentTypes: [], showPhone: false, showEmail: false, emailSwitches: { morning: true, unpaid: true, lateCancellation: true },
  latePayments: { feeOn: false, feeMinor: null, feeDays: null, blockOn: false, blockDays: null, blockAcknowledged: null },
};
const WITH: Profile = { ...DANA, phone: '(205) 555-0142', businessEmail: 'lessons@dana.com',
  paymentTypes: [{ type: 'CASH', on: true, handle: null }, { type: 'VENMO', on: true, handle: '@dana-skates' }, { type: 'PAYPAL', on: false, handle: 'paypal.me/dana' }] };

test('Visibility & texts shows what families can see, both switches off to start, and saves them', async () => {
  const saveVisibility = vi.fn((b: { showPhone: boolean; showEmail: boolean }) => Promise.resolve({ ...WITH, ...b }));
  const onChange = vi.fn();
  render(<ProfileVisibility api={{ saveVisibility } as unknown as CoachApi} profile={WITH} onChange={onChange} />);
  expect(screen.getByRole('link', { name: 'Visibility & texts' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('Only families you’ve approved. Never someone who has only entered your coach code.')).toBeInTheDocument();
  const phone = screen.getByRole('switch', { name: 'Phone number' });
  const email = screen.getByRole('switch', { name: 'Email address' });
  expect(phone).toHaveAttribute('aria-checked', 'false');
  expect(email).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByText('(205) 555-0142')).toBeInTheDocument();
  expect(screen.getByText('Payment types').closest('.toggle-row')).toHaveTextContent('Cash · Venmo @dana-skates. Each has its own switch under Payments.');
  expect(screen.getByRole('switch', { name: 'Text me when a family cancels late' })).toBeDisabled();

  await userEvent.click(phone);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(saveVisibility).toHaveBeenCalledWith({ showPhone: true, showEmail: false });
  expect(await screen.findByText('Saved.')).toBeInTheDocument();
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ showPhone: true }));
});

test('Emails you get shows the three switches on to start and saves a change', async () => {
  const saveEmailSwitches = vi.fn((b: Profile['emailSwitches']) => Promise.resolve({ ...WITH, emailSwitches: b }));
  const onChange = vi.fn();
  render(<ProfileEmailsYouGet api={{ saveEmailSwitches } as unknown as CoachApi} profile={WITH} onChange={onChange} />);
  expect(screen.getByRole('link', { name: 'Emails you get' })).toHaveAttribute('aria-current', 'page');
  const morning = screen.getByRole('switch', { name: 'Morning email' });
  expect(morning).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('switch', { name: 'Unpaid lessons' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('switch', { name: 'A family cancelled late' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('link', { name: 'Today page' })).toHaveAttribute('href', '#/today');

  await userEvent.click(morning);
  expect(morning).toHaveAttribute('aria-checked', 'false');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(saveEmailSwitches).toHaveBeenCalledWith({ morning: false, unpaid: true, lateCancellation: true });
  expect(await screen.findByText('Saved.')).toBeInTheDocument();
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ emailSwitches: { morning: false, unpaid: true, lateCancellation: true } }));
});

test('Emails you get shows why a save failed and keeps the choice', async () => {
  const saveEmailSwitches = vi.fn(() => Promise.reject(new Error('Something went wrong. Try again.')));
  render(<ProfileEmailsYouGet api={{ saveEmailSwitches } as unknown as CoachApi} profile={WITH} onChange={vi.fn()} />);
  await userEvent.click(screen.getByRole('switch', { name: 'Unpaid lessons' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Unpaid lessons' })).toHaveAttribute('aria-checked', 'false');
});

test('with the late-cancellation email off, the example text points at Payments', () => {
  const off: Profile = { ...WITH, emailSwitches: { morning: true, unpaid: true, lateCancellation: false } };
  render(<ProfileVisibility api={{} as unknown as CoachApi} profile={off} onChange={vi.fn()} />);
  expect(screen.getByText(/See Payments\.$/)).toBeInTheDocument();
  expect(screen.queryByText(/See email\.$/)).not.toBeInTheDocument();
});

test('switching on a phone that isn’t there shows the server’s reason by the switch', async () => {
  const saveVisibility = vi.fn(() => Promise.reject(new ApiError(400, 'INVALID', 'Add your phone number under Details first.', 'showPhone')));
  render(<ProfileVisibility api={{ saveVisibility } as unknown as CoachApi} profile={DANA} onChange={vi.fn()} />);
  expect(screen.getByText('No phone number yet. Add one under Details.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('switch', { name: 'Phone number' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Add your phone number under Details first.')).toBeInTheDocument();
});

// ---- Business email (Batch 14; design: profile-email) ----

const LIST: Profile = {
  ...DANA,
  emails: [
    { address: 'dana@gmail.com', current: true, login: true, waiting: false, linkExpiresAt: null },
    { address: 'club@dana.com', current: false, login: false, waiting: false, linkExpiresAt: null },
    { address: 'lessons@dana.com', current: false, login: false, waiting: true, linkExpiresAt: '2099-11-19T20:15:00Z' },
    { address: 'old@dana.com', current: false, login: false, waiting: true, linkExpiresAt: '2020-01-01T00:00:00Z' },
  ],
};

test('Business email lists the login email, confirmed addresses and those waiting for their link', () => {
  render(<ProfileBusinessEmail api={{} as CoachApi} profile={LIST} onChange={vi.fn()} />);
  expect(screen.getByRole('link', { name: 'Business email' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: /dana@gmail.com\s*Current · confirmed/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /club@dana.com\s*Confirmed/ })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText(/The link works until Thu, Nov 19 at 2:15 PM\./)).toBeInTheDocument();
  expect(screen.getByText('The link has expired. Resend it to get a new one.')).toBeInTheDocument();
  // the current address and the login email can't be removed; the others can
  expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(3);
  expect(screen.queryByRole('button', { name: 'I’ve clicked the link' })).not.toBeInTheDocument();
});

test('Use a new address sends its confirmation link', async () => {
  const addBusinessEmail = vi.fn(() => Promise.resolve(LIST));
  const onChange = vi.fn();
  render(<ProfileBusinessEmail api={{ addBusinessEmail } as unknown as CoachApi} profile={DANA} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', { name: 'Use a new address' }));
  await userEvent.type(screen.getByLabelText('New business email'), 'lessons');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation link' }));
  expect(screen.getByText('Enter an email address like you@example.com.')).toBeInTheDocument();
  expect(addBusinessEmail).not.toHaveBeenCalled();

  await userEvent.type(screen.getByLabelText('New business email'), '@dana.com');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation link' }));
  expect(addBusinessEmail).toHaveBeenCalledWith('lessons@dana.com');
  expect(await screen.findByText('Confirmation link sent to lessons@dana.com.')).toBeInTheDocument();
  expect(onChange).toHaveBeenCalledWith(LIST);
});

test('an address already on the list is refused by the box', async () => {
  const addBusinessEmail = vi.fn(() => Promise.reject(new ApiError(400, 'INVALID', 'That address is already on your list.', 'address')));
  render(<ProfileBusinessEmail api={{ addBusinessEmail } as unknown as CoachApi} profile={LIST} onChange={vi.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'Use a new address' }));
  await userEvent.type(screen.getByLabelText('New business email'), 'club@dana.com');
  await userEvent.click(screen.getByRole('button', { name: 'Send confirmation link' }));
  expect(await screen.findByText('That address is already on your list.')).toBeInTheDocument();
  expect(screen.getByLabelText('New business email')).toHaveAttribute('aria-invalid', 'true');
});

test('Resend link and Remove act on that address', async () => {
  const resendLink = vi.fn(() => Promise.resolve(LIST));
  const removeBusinessEmail = vi.fn(() => Promise.resolve(LIST));
  render(<ProfileBusinessEmail api={{ resendLink, removeBusinessEmail } as unknown as CoachApi} profile={LIST} onChange={vi.fn()} />);
  await userEvent.click(screen.getAllByRole('button', { name: 'Resend link' })[0]!);
  expect(resendLink).toHaveBeenCalledWith('lessons@dana.com');
  expect(await screen.findByText('Sent a new link to lessons@dana.com. The one sent before no longer works.')).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!);
  expect(removeBusinessEmail).toHaveBeenCalledWith('club@dana.com');
});

test('picking a confirmed address and saving makes it the business email', async () => {
  const chooseBusinessEmail = vi.fn(() => Promise.resolve({ ...LIST, businessEmail: 'club@dana.com' }));
  render(<ProfileBusinessEmail api={{ chooseBusinessEmail } as unknown as CoachApi} profile={LIST} onChange={vi.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: /club@dana.com\s*Confirmed/ }));
  expect(screen.getByRole('button', { name: /club@dana.com\s*Current · confirmed/ })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(chooseBusinessEmail).toHaveBeenCalledWith('club@dana.com');
  expect(await screen.findByText('Saved.')).toBeInTheDocument();
});

test('Saved. sits beside Save and goes after 30 seconds; saving again brings it back', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const saveVisibility = vi.fn((b: { showPhone: boolean; showEmail: boolean }) => Promise.resolve({ ...WITH, ...b }));
    render(<ProfileVisibility api={{ saveVisibility } as unknown as CoachApi} profile={WITH} onChange={vi.fn()} />);
    const save = screen.getByRole('button', { name: 'Save' });

    await user.click(save);
    const note = await screen.findByText('Saved.');
    expect(note.parentElement).toBe(save.parentElement);

    act(() => { vi.advanceTimersByTime(SAVED_SHOWN_MS - 1_000); });
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();

    await user.click(save);
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

// ---- Late payments (Batch 38; design: profile-payments-late-*) ----

const LATE: Profile = { ...WITH, latePayments: { feeOn: true, feeMinor: 1000, feeDays: 7, blockOn: true, blockDays: 7, blockAcknowledged: null } };

test('late payments: a $0 fee or no days is refused and nothing is saved', async () => {
  const savePayments = vi.fn(() => Promise.resolve(LATE));
  render(<ProfilePayments api={{ savePayments } as unknown as CoachApi} profile={LATE} onChange={vi.fn()} />);
  expect(screen.getByLabelText('Fee amount (USD)')).toHaveValue('10.00');
  expect(screen.queryByRole('checkbox', { name: /cancel a blocked family/ })).not.toBeInTheDocument(); // already agreed
  await userEvent.clear(screen.getByLabelText('Fee amount (USD)'));
  await userEvent.type(screen.getByLabelText('Fee amount (USD)'), '0');
  await userEvent.clear(screen.getByLabelText('Days after a lesson ends'));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Nothing saved. Check the late-payment settings.')).toBeInTheDocument();
  expect(screen.getByText('Enter an amount above $0.00.')).toBeInTheDocument();
  expect(screen.getByText('Enter at least 1 day.')).toBeInTheDocument();
  expect(savePayments).not.toHaveBeenCalled();
});

test('late payments: one switched off leaves the other its days; the pause asks again when it comes back on', async () => {
  const savePayments = vi.fn(() => Promise.resolve(LATE));
  render(<ProfilePayments api={{ savePayments } as unknown as CoachApi} profile={LATE} onChange={vi.fn()} />);
  const fee = screen.getByRole('switch', { name: 'Late-payment fee' });
  const pause = screen.getByRole('switch', { name: 'Pause booking until balance is paid' });
  await userEvent.click(fee);
  expect(screen.getByLabelText('Days after a lesson ends, before booking pauses')).toHaveValue('7');
  await userEvent.click(fee);
  expect(screen.getByLabelText('Fee amount (USD)')).toHaveValue(''); // blank again, its days the pause's
  expect(screen.getByLabelText('Days after a lesson ends')).toHaveValue('7');
  await userEvent.type(screen.getByLabelText('Fee amount (USD)'), '12.50');
  await userEvent.click(pause);
  await userEvent.click(pause);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Tick the box to turn on booking pauses, or turn them off.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('checkbox', { name: /cancel a blocked family/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(savePayments).toHaveBeenCalledWith(expect.objectContaining({
    latePayments: { feeOn: true, feeMinor: 1250, feeDays: 7, blockOn: true, blockDays: 7, blockAcknowledged: true } }));
});

test('late payments: with both off, families are told nothing', async () => {
  render(<ProfilePayments api={{} as CoachApi} profile={WITH} onChange={vi.fn()} />);
  expect(screen.getByText('Both are off, so families see nothing about late payments or blocked booking.')).toBeInTheDocument();
  expect(screen.queryByLabelText(/Days after/)).not.toBeInTheDocument();
});
