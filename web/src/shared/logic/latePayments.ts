/**
 * What both websites say about paying a coach late (Batch 38; FeatureDecriptions/Late-Payment Fee.md; Prevent Booking.md
 * decisions 24 and 28). The coach's preview of the families' sentences uses the same functions as the families' pages.
 */
import { plural } from './booking';
import { DAYS, addDays, dayOfWeek, formatMoney, shortDate } from './schedule';

/** Null {@code feeMinor} and {@code feeDays}: the fee is off. Null {@code blockDays}: the booking pause is off. */
export interface LateTerms { feeMinor: number | null; currency: string; feeDays: number | null; blockDays: number | null }

const sign = (currency: string) => (currency === 'CAD' ? 'CA' : '');
/** "$10", or "$10.50" with cents. */
const shortMoney = (minor: number, currency: string) => `${sign(currency)}${formatMoney(minor)}`;
/** Always with cents: "$60.00". */
export const exactMoney = (minor: number, currency: string) =>
  `${sign(currency)}$${Math.floor(minor / 100).toLocaleString('en-US')}.${String(minor % 100).padStart(2, '0')}`;

/** "$60.00 ($50.00 + $10.00 late-payment fee)" (decision 29). */
export const feeSplit = (shareMinor: number, feeMinor: number, currency: string) =>
  `${exactMoney(shareMinor + feeMinor, currency)} (${exactMoney(shareMinor, currency)} + ${exactMoney(feeMinor, currency)} late-payment fee)`;

/** The booking page's warning, or '' when the coach has neither on. */
export function bookingWarning(coach: string, terms: LateTerms): string {
  if (terms.feeMinor && terms.feeDays) {
    return `Lessons unpaid ${plural(terms.feeDays, 'day')} after they end have a ${shortMoney(terms.feeMinor, terms.currency)} late-payment fee${
      terms.blockDays ? `, and booking with ${coach} pauses until they’re paid` : ''}.`;
  }
  return terms.blockDays ? `Unpaid balances will pause booking with ${coach}.` : '';
}

/** The payment reminder email's sentence for a lesson that ended on {@code lessonDate}, or ''. */
export function reminderWarning(coach: string, terms: LateTerms, lessonDate: string): string {
  const days = terms.feeMinor && terms.feeDays ? terms.feeDays : terms.blockDays;
  if (!days) return '';
  const date = addDays(lessonDate, days);
  const start = `If this is still unpaid on ${DAYS[dayOfWeek(date)]}, ${shortDate(date)},`;
  if (terms.feeMinor && terms.feeDays) {
    return `${start} a ${shortMoney(terms.feeMinor, terms.currency)} late-payment fee will be added${
      terms.blockDays ? ` and booking with ${coach} will pause until it’s paid` : ''}.`;
  }
  return `${start} booking with ${coach} will pause until it’s paid.`;
}

/** What a family whose booking is paused is told, the same as the server's refusal (Prevent Booking.md, decision 21). */
export const pausedMessage = (coachFirstName: string) =>
  `Booking with ${coachFirstName} is paused until your balance is paid. Already paid? You can book again once ${coachFirstName} confirms it.`;
