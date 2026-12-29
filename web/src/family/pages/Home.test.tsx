import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import type { Family } from '../api';
import { APPROVED, LESSONS, TWO_COACHES, WAITING } from '../testData';
import { Home } from './Home';

test('a waiting family is told who they are waiting for, and sees nothing of the coach', () => {
  render(<Home family={WAITING} />);

  expect(screen.getByRole('heading', { name: 'Welcome, Sarah' })).toBeInTheDocument();
  expect(screen.getByText('You’re signed up with Coach Dana.')).toBeInTheDocument();
  expect(screen.getByText('Waiting for Coach Dana to approve your skaters')).toBeInTheDocument();
  expect(screen.getByText(/Until then you won’t see Coach Dana’s times and can’t book\./)).toBeInTheDocument();
  expect(screen.getAllByText('Waiting for approval')).toHaveLength(2);
  expect(screen.queryByText(/555-0142/)).not.toBeInTheDocument();
  expect(screen.queryByText(/email/i)).not.toBeInTheDocument(); // A10: no approval email is promised
});

test('waiting for two coaches lists each one', () => {
  const two: Family = {
    ...WAITING,
    coaches: [...WAITING.coaches, { coachId: null, firstName: 'Ben', lastName: 'Ortiz', status: 'PENDING', skaterNames: ['Jack Park'], waitingNames: ['Jack Park'], details: null }],
  };
  render(<Home family={two} />);

  expect(screen.getByText('Waiting for Coach Dana and Coach Ben to approve your skaters')).toBeInTheDocument();
  expect(screen.getByText('Waiting to approve Jack')).toBeInTheDocument();
  expect(screen.getByText('You’re signed up with Coach Dana and Coach Ben.')).toBeInTheDocument();
});

test('once a coach approves, their chosen contact details and payment types show', () => {
  render(<Home family={APPROVED} />);

  expect(screen.getByText('Jack is waiting for Coach Dana’s approval')).toBeInTheDocument();
  expect(screen.getByText('Contact')).toBeInTheDocument();
  expect(screen.getByText('Payment')).toBeInTheDocument();
  expect(screen.getByText('(205) 555-0142')).toBeInTheDocument();
  expect(screen.getByText('Venmo @dana-skates')).toBeInTheDocument();
  expect(screen.getByText('Cash')).toBeInTheDocument();
  expect(screen.getByText('Approved')).toBeInTheDocument();
});

test('a waiting-for-approval banner can be dismissed for this tab, and comes back when the waiting list changes', async () => {
  window.sessionStorage.clear();
  const { unmount } = render(<Home family={APPROVED} />);
  await userEvent.click(within(screen.getByText('Jack is waiting for Coach Dana’s approval').closest('.banner')!)
    .getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByText('Jack is waiting for Coach Dana’s approval')).not.toBeInTheDocument();
  unmount();

  // Back on Home in the same tab: still dismissed.
  const again = render(<Home family={APPROVED} />);
  expect(screen.queryByText('Jack is waiting for Coach Dana’s approval')).not.toBeInTheDocument();
  again.unmount();

  // Another skater now waiting for the same coach is news, so the banner shows again.
  const more: Family = { ...APPROVED, coaches: APPROVED.coaches.map((coach) => coach.waitingNames.length ? { ...coach, waitingNames: [...coach.waitingNames, 'Ava Park'] } : coach) };
  render(<Home family={more} />);
  expect(screen.getByText('Jack and Ava are waiting for Coach Dana’s approval')).toBeInTheDocument();
  window.sessionStorage.clear();
});

test('a skater a coach declined is shown with no coach', () => {
  const declined: Family = { ...APPROVED, skaters: [APPROVED.skaters[0]!, { ...APPROVED.skaters[1]!, coaches: [] }] };
  render(<Home family={declined} />);
  expect(screen.getByText('Not with a coach yet')).toBeInTheDocument();
});

afterEach(() => vi.useRealTimers());

test('an approved family can book from Home, and sees what’s coming up', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-10T15:00:00Z'));
  render(<Home family={APPROVED} lessons={LESSONS} />);

  // The header button and the Go to card both open booking.
  expect(screen.getAllByRole('link', { name: 'Book a lesson' }).map((link) => link.getAttribute('href')))
    .toEqual(['#/book', '#/book']);
  const today = screen.getByRole('heading', { name: 'Today' }).closest('section')!;
  expect(today).toHaveTextContent('No lessons today');
  // Only today: the next lesson is in Coming up, not here (Polish List, 2026-12-17).
  expect(today).not.toHaveTextContent('Next:');
  expect(today).not.toHaveTextContent('Nov 16');
  const next = screen.getByRole('heading', { name: 'Coming up' }).closest('section')!;
  // The date sits to the right of the name, not under the time (owner, 2026-11-11).
  expect(within(next).getByText('Ava Park').closest('.row__title')).toHaveTextContent('Ava ParkMon, Nov 16');
  expect(next.querySelector('.ac-when')).toHaveTextContent(/^7:00 AM$/);
  expect(next).toHaveTextContent('30 min · $50');
  expect(within(next).getByRole('link', { name: 'All bookings' })).toHaveAttribute('href', '#/bookings');
  expect(next).not.toHaveTextContent('Coach Dana');
  const goTo = screen.getByRole('heading', { name: 'Go to' }).closest('section')!;
  expect(within(goTo).getByRole('link', { name: 'My bookings' })).toHaveAttribute('href', '#/bookings');
  expect(within(goTo).getByRole('link', { name: 'Payments' })).toHaveAttribute('href', '#/payments');
});

test('a lesson today is under Today only, not Coming up; with two coaches each lesson names its coach', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));
  const later = { ...LESSONS[0]!, date: '2026-11-24', startTime: '12:00', startsAtUtc: '2026-11-24T18:00:00Z' };
  render(<Home family={TWO_COACHES} lessons={[...LESSONS, later]} />);

  const today = screen.getByRole('heading', { name: 'Today' }).closest('section')!;
  expect(today).toHaveTextContent('Ava Park');
  expect(today).toHaveTextContent('Coach Dana · 30 min');
  expect(today).not.toHaveTextContent('Mon, Nov 16');
  // Today's 7:00 hasn't started yet, but it stays out of Coming up (owner, 2026-11-11).
  const next = screen.getByRole('heading', { name: 'Coming up' }).closest('section')!;
  expect(next.querySelectorAll('.row')).toHaveLength(1);
  expect(next).toHaveTextContent('Tue, Nov 24');
});

test('nothing booked yet points to booking', () => {
  render(<Home family={APPROVED} lessons={[]} />);
  expect(screen.getByRole('heading', { name: 'Today' }).closest('section')!).toHaveTextContent(/^Today.*No lessons today$/);
  expect(screen.getByRole('heading', { name: 'Coming up' }).closest('section')!).toHaveTextContent('Nothing booked');
});
