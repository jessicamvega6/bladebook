/**
 * The coach website's sign-in clock (ADR-023 d6, amended 2026-12-01, Batch 20). The sign-in lasts 60 minutes from the
 * last time the password was entered (the token's `auth_time`; a refresh doesn't reset it). 5 minutes before the end
 * the website asks for the password to stay signed in; past the end it asks again, keeping the page.
 */

export const SIGN_IN_MINUTES = 60;
export const WARN_MINUTES = 5;
/** How often the open page looks at the clock; it also looks when the tab comes back into view. */
export const CHECK_EVERY_MS = 30_000;

const MINUTE = 60_000;

/** Where a sign-in stands: plenty left, inside the last 5 minutes, or run out. */
export type SignInStage = 'fine' | 'warn' | 'over';

export function signInStage(signedInAt: number, now: number): SignInStage {
  const end = signedInAt + SIGN_IN_MINUTES * MINUTE;
  if (now >= end) return 'over';
  return now >= end - WARN_MINUTES * MINUTE ? 'warn' : 'fine';
}

/** Whole minutes left, rounded up, so the box never says 0 while time remains. */
export function minutesLeft(signedInAt: number, now: number): number {
  return Math.max(0, Math.ceil((signedInAt + SIGN_IN_MINUTES * MINUTE - now) / MINUTE));
}
