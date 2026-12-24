import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { ApiError } from '../../shared/api/client';
import type { FamilyApi, PayCoach, PayLesson } from '../api';
import { Payments } from './Payments';

afterEach(() => vi.restoreAllMocks());

const lesson = (date: string, overrides: Partial<PayLesson> = {}): PayLesson => ({
  key: `SEAT#${date}#06:00#ava`, studentId: 'ava', studentName: 'Ava Park', date, startTime: '06:00', durationMinutes: 30, amountMinor: 5000,
  currency: 'USD', status: 'OWED', why: 'PRESENT', canPay: true, report: null, ...overrides,
});
const DANA: PayCoach = {
  coachId: 'dana', firstName: 'Dana', lastName: 'Whitfield', currency: 'USD', requiredNoticeHours: 24, paymentInstructions: 'Within a week, please.',
  choices: [{ via: 'CASH', handle: null }, { via: 'VENMO', handle: '@dana-skates' }, { via: 'OTHER', handle: null }],
  toPay: [
    lesson('2026-11-16', { status: 'PENDING', why: 'NOT_STARTED', canPay: false }),
    lesson('2026-11-09'),
    lesson('2026-11-02', { why: 'CANCELLED_LATE', key: 'CANCELLED#x#b#SEAT#2026-11-02#06:00#ava' }),
  ],
  done: [lesson('2026-10-26', { status: 'PAID', why: null, canPay: false })], hasOlder: false,
};
const BEN: PayCoach = { ...DANA, coachId: 'ben', firstName: 'Ben', lastName: 'Ortiz', toPay: [lesson('2026-11-10', { amountMinor: 6000 })], done: [] };
const REPORT = { via: 'VENMO' as const, at: '2026-11-16T18:00:00Z' };

function show(coaches: PayCoach[], overrides: Partial<FamilyApi> = {}, route = '#/payments') {
  const api = {
    payments: vi.fn(() => Promise.resolve(coaches)),
    reportPaid: vi.fn(() => Promise.resolve({ totalMinor: 10000, currency: 'USD', report: REPORT })),
    undoReport: vi.fn(() => Promise.resolve()), ...overrides,
  };
  const onError = vi.fn();
  render(<Payments api={api as unknown as FamilyApi} route={route} onError={onError} />);
  return { api, onError };
}
const section = async (name: string) => (await screen.findByRole('heading', { name })).closest('section')!;
const appWindow = () => {
  const opened = { opener: {}, location: { href: '' }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window);
  return opened;
};

test('one section per coach, nothing ticked, and a lesson that hasn’t started has no checkbox', async () => {
  show([DANA, BEN]);
  const dana = await section('Coach Dana Whitfield');
  expect(dana).toHaveTextContent('Owed $100 · plus pending · 24-hour notice period');
  const boxes = within(dana).getAllByRole('checkbox');
  expect(boxes).toHaveLength(2);
  boxes.forEach((box) => expect(box).not.toBeChecked());
  expect(within(dana).getByText('You can pay once it starts')).toBeInTheDocument();
  expect(within(dana).getByText('Cancelled late')).toBeInTheDocument();
  expect(within(dana).getByText('Coach Dana marked it paid')).toBeInTheDocument();
  expect(within(dana).getByRole('button', { name: 'Pay Coach Dana' })).toBeDisabled();
});

test('ticking adds to that coach’s total only', async () => {
  show([DANA, BEN]);
  const dana = await section('Coach Dana Whitfield');
  for (const box of within(dana).getAllByRole('checkbox')) await userEvent.click(box);
  expect(within(dana).getByRole('button', { name: 'Pay Coach Dana · $100' })).toBeEnabled();
  expect(within(await section('Coach Ben Ortiz')).getByRole('button', { name: 'Pay Coach Ben' })).toBeDisabled();
});

test('choosing Venmo saves the report, then opens it with the total; Undo takes it back', async () => {
  const opened = appWindow();
  let finish: (value: { totalMinor: number; currency: string; report: typeof REPORT }) => void = () => {};
  const { api } = show([DANA], { reportPaid: vi.fn(() => new Promise<{ totalMinor: number; currency: string; report: typeof REPORT }>((resolve) => { finish = resolve; })) });
  const dana = await section('Coach Dana Whitfield');
  for (const box of within(dana).getAllByRole('checkbox')) await userEvent.click(box);
  await userEvent.click(within(dana).getByRole('button', { name: 'Pay Coach Dana · $100' }));
  const dialog = screen.getByRole('dialog', { name: 'Pay Coach Dana $100' });
  expect(dialog).toHaveTextContent('Coach Dana’s note: Within a week, please.');
  expect(dialog).toHaveTextContent('You can undo it until then.');
  await userEvent.click(within(dialog).getByRole('button', { name: /Venmo/ }));
  expect(opened.location.href).toBe(''); // not before it's saved
  expect(opened.opener).toBeNull();
  finish({ totalMinor: 10000, currency: 'USD', report: REPORT });
  await waitFor(() => expect(opened.location.href).toBe('https://venmo.com/dana-skates?txn=pay&amount=100.00'));
  expect(api.reportPaid).toHaveBeenCalledWith('dana', [DANA.toPay[1], DANA.toPay[2]], 'VENMO', 10000);
  expect(screen.getByText('Reported to Coach Dana: 2 lessons paid by Venmo.')).toBeInTheDocument();
  expect(within(dana).getAllByText('Reported paid')).toHaveLength(2);

  await userEvent.click(within(dana).getByRole('button', { name: /Undo for Ava’s lesson on Mon, Nov 9/ }));
  expect(await screen.findByText('Report taken back.')).toBeInTheDocument();
  expect(within(dana).getAllByText('Reported paid')).toHaveLength(1);
  expect(within(dana).getAllByRole('checkbox')).toHaveLength(1);
});

test('Cash is a checkbox that only saves', async () => {
  const open = vi.spyOn(window, 'open');
  const { api } = show([BEN]);
  await userEvent.click(await screen.findByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Pay Coach Ben · $60' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Cash' }));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Reported to Coach Ben: 1 lesson paid by Cash.')).toBeInTheDocument();
  expect(api.reportPaid).toHaveBeenCalledWith('ben', BEN.toPay, 'CASH', 6000);
  expect(open).not.toHaveBeenCalled();
});

test('if the report isn’t saved, no app opens and the list is read again', async () => {
  const opened = appWindow();
  const { api, onError } = show([BEN], { reportPaid: vi.fn(() => Promise.reject(new ApiError(409, 'CONFLICT', 'One of these lessons has changed.'))) });
  await userEvent.click(await screen.findByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Pay Coach Ben · $60' }));
  await userEvent.click(screen.getByRole('button', { name: /Venmo/ }));
  expect(await screen.findByText('One of these lessons has changed.')).toBeInTheDocument();
  expect(opened.close).toHaveBeenCalled();
  expect(opened.location.href).toBe('');
  await waitFor(() => expect(api.payments).toHaveBeenCalledTimes(2));
  expect(onError).not.toHaveBeenCalled();
});

test('the reminder email’s lesson starts ticked, and can be unticked', async () => {
  show([DANA], {}, '#/payments?lesson=2026-11-09%2306%3A00%23ava');
  const box = await screen.findByRole('checkbox', { name: 'Pay for Ava’s lesson on Mon, Nov 9, 6:00 AM' });
  await waitFor(() => expect(box).toBeChecked());
  expect(screen.getByText(/is ticked. Tick any others you’re paying Coach Dana for too/)).toBeInTheDocument();
  await userEvent.click(box);
  expect(box).not.toBeChecked();
});

test('the email’s lesson that hasn’t started says when it can be paid', async () => {
  show([DANA], {}, '#/payments?lesson=2026-11-16%2306%3A00%23ava');
  expect(await screen.findByText(/can be paid for once it starts/)).toBeInTheDocument();
  screen.getAllByRole('checkbox').forEach((box) => expect(box).not.toBeChecked());
});

test('Canadian dollars are marked, and Show older reads the rest', async () => {
  const { api } = show([{ ...BEN, currency: 'CAD', toPay: [lesson('2026-11-10', { currency: 'CAD' })], hasOlder: true }]);
  expect(await screen.findByText('CA$50')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  await waitFor(() => expect(api.payments).toHaveBeenLastCalledWith(true));
});

test('a late lesson shows its fee split out, and ticking it adds the whole amount', async () => {
  const late = lesson('2026-11-09', { amountMinor: 6000, lateFeeMinor: 1000 });
  show([{ ...DANA, toPay: [late, lesson('2026-11-12')] }]);
  const dana = await section('Coach Dana Whitfield');
  expect(dana).toHaveTextContent('Owed $110');
  expect(within(dana).getAllByText(/late-payment fee/)).toHaveLength(1);
  expect(within(dana).getByText(/late-payment fee/)).toHaveTextContent('$60.00 ($50.00 + $10.00 late-payment fee)');
  await userEvent.click(within(dana).getAllByRole('checkbox')[0]!);
  expect(within(dana).getByRole('button', { name: 'Pay Coach Dana · $60' })).toBeEnabled();
});
