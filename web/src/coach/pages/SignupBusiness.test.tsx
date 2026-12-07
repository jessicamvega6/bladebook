import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { ApiError } from '../../shared/api/client';
import type { CoachApi } from '../api';
import { SignupBusiness } from './SignupBusiness';

const PHONE_MESSAGE = 'Enter a phone number with its area code, like (205) 555-0142.';

test('the phone is required at sign-up: not marked optional, and the server’s reason shows by the field', async () => {
  const signup = vi.fn(() => Promise.reject(new ApiError(400, 'INVALID', PHONE_MESSAGE, 'phone')));
  const onDone = vi.fn();
  render(<SignupBusiness api={{ signup } as unknown as CoachApi} loginEmail="dana@gmail.com" onDone={onDone} />);

  const phone = screen.getByLabelText('Phone');
  expect(phone.closest('.field')?.textContent).not.toContain('Optional');
  expect(screen.getByText('Families see it only if you switch it on in your profile.')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: /Save and continue|Finish setup/ }));

  expect(await screen.findByText(PHONE_MESSAGE)).toBeInTheDocument();
  expect(signup).toHaveBeenCalledWith(expect.objectContaining({ phone: '' }));
  expect(onDone).not.toHaveBeenCalled();
});
