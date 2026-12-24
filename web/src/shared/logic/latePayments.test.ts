import { expect, test } from 'vitest';
import { bookingWarning, feeSplit, reminderWarning, type LateTerms } from './latePayments';

const BOTH: LateTerms = { feeMinor: 1000, currency: 'USD', feeDays: 7, blockDays: 7 };

test('the booking page’s warning, in the owner’s words', () => {
  expect(bookingWarning('Dana', BOTH)).toBe('Lessons unpaid 7 days after they end have a $10 late-payment fee, and booking with Dana pauses until they’re paid.');
  expect(bookingWarning('Dana', { ...BOTH, blockDays: null })).toBe('Lessons unpaid 7 days after they end have a $10 late-payment fee.');
  expect(bookingWarning('Dana', { ...BOTH, feeMinor: 1050, feeDays: 1, blockDays: null })).toBe('Lessons unpaid 1 day after they end have a $10.50 late-payment fee.');
  expect(bookingWarning('Dana', { ...BOTH, feeMinor: null, feeDays: null })).toBe('Unpaid balances will pause booking with Dana.');
  expect(bookingWarning('Dana', { ...BOTH, feeMinor: null, feeDays: null, blockDays: null })).toBe('');
});

test('the reminder names the date', () => {
  expect(reminderWarning('Dana', BOTH, '2026-11-16')).toBe('If this is still unpaid on Mon, Nov 23, a $10 late-payment fee will be added and booking with Dana will pause until it’s paid.');
  expect(reminderWarning('Dana', { ...BOTH, blockDays: null }, '2026-11-16')).toBe('If this is still unpaid on Mon, Nov 23, a $10 late-payment fee will be added.');
  expect(reminderWarning('Dana', { ...BOTH, feeMinor: null, feeDays: null, blockDays: 1 }, '2026-11-16')).toBe('If this is still unpaid on Tue, Nov 17, booking with Dana will pause until it’s paid.');
  expect(reminderWarning('Dana', { ...BOTH, feeMinor: null, feeDays: null, blockDays: null }, '2026-11-16')).toBe('');
});

test('an amount owed with its fee is always split out with cents', () => {
  expect(feeSplit(5000, 1000, 'USD')).toBe('$60.00 ($50.00 + $10.00 late-payment fee)');
  expect(feeSplit(125050, 1000, 'CAD')).toBe('CA$1,260.50 (CA$1,250.50 + CA$10.00 late-payment fee)');
});
