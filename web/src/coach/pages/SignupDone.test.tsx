import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import type { Profile } from '../api';
import { SignupDone } from './SignupDone';

const READY: Profile = {
  firstName: 'Dana', lastName: 'Whitfield', initials: 'DW', loginEmail: 'dana@gmail.com',
  businessEmail: 'lessons@dana.com', pendingBusinessEmail: null, emails: [], phone: null, coachTimezone: 'America/Chicago',
  currency: 'USD', requiredNoticeHours: 24, coachCode: '7K2Q-M9XT', codeWorks: true, paymentInstructions: null,
  paymentTypes: [], showPhone: false, showEmail: false, emailSwitches: { morning: true, unpaid: true, lateCancellation: true },
  latePayments: { feeOn: false, feeMinor: null, feeDays: null, blockOn: false, blockDays: null, blockAcknowledged: null },
};

test('Start opens the weekly schedule editor', () => {
  render(<SignupDone profile={READY} />);
  expect(screen.getByRole('link', { name: 'Start' })).toHaveAttribute('href', '#/schedule/weekly');
});

test('the weekly schedule is no longer marked as a later batch', () => {
  render(<SignupDone profile={READY} />);
  expect(screen.getByText('Build your repeating weekly schedule')).toBeInTheDocument();
  expect(screen.queryByText('Next batch')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument();
});
