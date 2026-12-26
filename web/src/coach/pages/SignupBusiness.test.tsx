import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { ApiError } from '../../shared/api/client';
import type { CoachApi } from '../api';
import { currentAcceptance } from '../../shared/legal/versions';
import { SignupBusiness } from './SignupBusiness';

const PHONE_MESSAGE = 'Enter a phone number with its area code, like (205) 555-0142.';
const SAVE = { name: /Save and continue|Finish setup/ };

function renderStep(signup = vi.fn(() => new Promise(() => {})), onDone = vi.fn()) {
  render(<SignupBusiness api={{ signup } as unknown as CoachApi} loginEmail="dana@gmail.com" onDone={onDone} />);
  return { signup, onDone };
}

const agree = () => userEvent.click(screen.getByRole('checkbox', { name: /I agree to the Terms/ }));

async function fillRequired(phone = '(205) 555-0142') {
  await userEvent.type(screen.getByLabelText('First name'), 'Dana');
  await userEvent.type(screen.getByLabelText('Last name'), 'Reyes');
  await userEvent.type(screen.getByLabelText('Business email address'), 'dana@rinkside.com');
  await userEvent.type(screen.getByLabelText('Phone'), phone);
}

test('the phone is required at sign-up: not marked optional, and the server’s reason shows by the field', async () => {
  const { signup, onDone } = renderStep(vi.fn(() => Promise.reject(new ApiError(400, 'INVALID', PHONE_MESSAGE, 'phone'))));

  const phone = screen.getByLabelText('Phone');
  expect(phone.closest('.field')?.textContent).not.toContain('Optional');
  expect(screen.getByText('Families see it only if you switch it on in your profile.')).toBeInTheDocument();

  await fillRequired('123');
  await userEvent.click(screen.getByRole('button', { name: 'No late-payment fee' }));
  await userEvent.click(screen.getByRole('switch', { name: 'Pause booking until balance is paid' }));
  await agree();
  await userEvent.click(screen.getByRole('button', SAVE));

  expect(await screen.findByText(PHONE_MESSAGE)).toBeInTheDocument();
  expect(signup).toHaveBeenCalledWith(expect.objectContaining({ phone: '123' }));
  expect(onDone).not.toHaveBeenCalled();
});

test('Save and continue stays off until every required box is filled in', async () => {
  renderStep();
  const save = screen.getByRole('button', SAVE);
  expect(save).toBeDisabled();

  await userEvent.type(screen.getByLabelText('First name'), 'Dana');
  await userEvent.type(screen.getByLabelText('Last name'), 'Reyes');
  await userEvent.type(screen.getByLabelText('Business email address'), 'dana@rinkside.com');
  expect(save).toBeDisabled();

  await userEvent.type(screen.getByLabelText('Phone'), '   ');
  expect(save).toBeDisabled();

  await userEvent.type(screen.getByLabelText('Phone'), '(205) 555-0142');
  expect(save).toBeEnabled();
});

test('the payment instructions are optional; using the login email needs no business email', async () => {
  renderStep();
  await userEvent.type(screen.getByLabelText('First name'), 'Dana');
  await userEvent.type(screen.getByLabelText('Last name'), 'Reyes');
  await userEvent.type(screen.getByLabelText('Phone'), '(205) 555-0142');
  expect(screen.getByRole('button', SAVE)).toBeDisabled();

  await userEvent.click(screen.getByRole('button', { name: 'Use my login email' }));
  expect(screen.getByRole('button', { name: 'Finish setup' })).toBeEnabled();
});

test('a payment type switched on needs its handle before the button comes on', async () => {
  renderStep();
  await fillRequired();
  const save = screen.getByRole('button', SAVE);
  expect(save).toBeEnabled();

  await userEvent.click(screen.getByRole('switch', { name: 'Venmo' }));
  expect(save).toBeDisabled();

  await userEvent.type(screen.getByLabelText('Venmo handle'), 'dana-skates');
  expect(save).toBeEnabled();

  await userEvent.click(screen.getByRole('switch', { name: 'Cash' }));
  expect(save).toBeEnabled();
});

test('late payments: nothing is picked for the fee, the pause starts on at 1 day, and both must be answered', async () => {
  const { signup } = renderStep();
  await fillRequired();
  expect(screen.getByRole('button', { name: 'Charge a late-payment fee' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'No late-payment fee' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('switch', { name: 'Pause booking until balance is paid' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByLabelText('Days after a lesson ends, before booking pauses')).toHaveValue('1');

  await userEvent.click(screen.getByRole('button', SAVE));
  expect(screen.getByText('Choose whether to charge a late-payment fee.')).toBeInTheDocument();
  expect(screen.getByText('Tick the box to turn on booking pauses, or turn them off.')).toBeInTheDocument();
  expect(signup).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: 'Charge a late-payment fee' }));
  await userEvent.click(screen.getByRole('checkbox', { name: /cancel a blocked family/ }));
  expect(screen.getByLabelText('Days after a lesson ends')).toHaveValue('1'); // one field for both, at the pause's days
  await userEvent.type(screen.getByLabelText('Fee amount (USD)'), '10');
  expect(screen.getByText('“Lessons unpaid 1 day after they end have a $10 late-payment fee, and booking with Dana pauses until they’re paid.”')).toBeInTheDocument();
  await agree();
  await userEvent.click(screen.getByRole('button', SAVE));
  expect(signup).toHaveBeenCalledWith(expect.objectContaining({
    latePayments: { feeOn: true, feeMinor: 1000, feeDays: 1, blockOn: true, blockDays: 1, blockAcknowledged: true } }));
});

test('the box shows here only when step 1 wasn’t agreed to in this tab for this login email', async () => {
  const ready = async () => {
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: 'No late-payment fee' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Pause booking until balance is paid' }));
    await userEvent.click(screen.getByRole('button', SAVE));
  };
  const agreed = currentAcceptance('coach');
  sessionStorage.setItem('bb.coach.signupAccepted', JSON.stringify({ email: 'Dana@gmail.com', ...agreed }));
  const first = render(<SignupBusiness api={{ signup: vi.fn(() => new Promise(() => {})) } as unknown as CoachApi} loginEmail="dana@gmail.com" onDone={vi.fn()} />);
  expect(screen.queryByRole('checkbox', { name: /I agree/ })).not.toBeInTheDocument();
  first.unmount();

  // Someone else's, and a version no longer in force: asked again, and refused until ticked.
  for (const saved of [{ email: 'sam@gmail.com', ...agreed }, { email: 'dana@gmail.com', ...agreed, termsVersion: '0.0' }]) {
    sessionStorage.setItem('bb.coach.signupAccepted', JSON.stringify(saved));
    const signup = vi.fn(() => new Promise(() => {}));
    const { unmount } = render(<SignupBusiness api={{ signup } as unknown as CoachApi} loginEmail="dana@gmail.com" onDone={vi.fn()} />);
    await ready();
    expect(signup).not.toHaveBeenCalled();
    expect(screen.getByText('Tick the box to agree to the Terms and Conditions and the Privacy Policy.')).toBeInTheDocument();
    await agree();
    await userEvent.click(screen.getByRole('button', SAVE));
    expect(signup).toHaveBeenCalledWith(expect.objectContaining({ acceptance: agreed }));
    unmount();
  }
  sessionStorage.clear();
});
