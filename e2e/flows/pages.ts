// Steps more than one flow takes, written against what a person sees: labels, button names and headings.

import { expect, type Locator, type Page } from '@playwright/test';
import type { Mailbox } from '../lib/mailbox.ts';
import type { AuthPacer } from '../lib/pace.ts';
import { sixDigitCode } from '../lib/mime.ts';
import type { LessonDay } from '../lib/run.ts';

/** The websites write apostrophes as ’; a test that types ' would never match. */
export const curly = (text: string): RegExp =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, '[’\']'));

export const mainNav = (page: Page): Locator => page.getByRole('navigation', { name: 'Main' });

/** The 6-digit code Cognito emailed to the address. */
export async function emailedCode(mailbox: Mailbox, address: string): Promise<string> {
  return sixDigitCode(await mailbox.waitFor(address, { matching: (message) => /\d{6}/.test(message.text) }));
}

export async function enterCode(page: Page, code: string): Promise<void> {
  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Verify email' }).click();
}

/** Coach sign-up steps 1 and 2: the account, then the emailed code. Ends on "How families reach you". */
export async function coachAccount(page: Page, mailbox: Mailbox, site: string, coach: { firstName: string; lastName: string; email: string }, password: string): Promise<void> {
  // Not the bare address: opening a website with no page named signs the tab out.
  await page.goto(`${site}/#/signup`);
  await page.getByLabel('First name').fill(coach.firstName);
  await page.getByLabel('Last name').fill(coach.lastName);
  await page.getByLabel('Login email').fill(coach.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('checkbox', { name: 'I agree to the Terms and Conditions' }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText('Enter the 6-digit code we sent to')).toBeVisible();
  await expect(page.getByText(coach.email, { exact: true })).toBeVisible();
  await enterCode(page, await emailedCode(mailbox, coach.email));
  await expect(page.getByRole('heading', { name: 'How families reach you' })).toBeVisible();
}

/** Step 3's answers that don't depend on which business email is chosen (owner, 2026-12-24: both late-payment settings off). */
export async function businessDetails(page: Page, phone: string): Promise<void> {
  await page.getByLabel('Phone').fill(phone);
  await page.getByLabel('How families pay you').fill('Cash at the rink, before the lesson.');
  await page.getByRole('switch', { name: 'Cash', exact: true }).click();
  await page.getByRole('group', { name: 'Late-payment fee' }).getByRole('button', { name: 'No late-payment fee' }).click();
  const pause = page.getByRole('switch', { name: 'Pause booking until balance is paid' });
  await expect(pause).toHaveAttribute('aria-checked', 'true');
  await pause.click();
  await expect(pause).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Both are off, so families see nothing about late payments or blocked booking.')).toBeVisible();
}

/** The 8 letters and numbers on the coach's code card. */
export async function coachCode(page: Page): Promise<string> {
  const code = (await page.locator('.codecard__code').innerText()).replace(/[^A-Za-z0-9]/g, '');
  expect(code).toMatch(/^[A-Z0-9]{8}$/);
  return code;
}

/** Family sign-up steps 1 to 3: the coach's code, about you, the emailed code. */
export async function familyAccount(page: Page, mailbox: Mailbox, site: string, options: {
  coachCode: string; coachFirstName: string; coachLastName: string; self: boolean;
  firstName: string; lastName: string; phone: string; email: string; password: string;
}): Promise<void> {
  await page.goto(`${site}/#/signup`);
  await page.getByLabel('Coach code').fill(options.coachCode);
  await expect(page.getByText('Code found')).toBeVisible();
  await expect(page.getByText(`Coach ${options.coachFirstName} ${options.coachLastName}`).first()).toBeVisible();
  await page.getByRole('button', { name: `Continue with ${options.coachFirstName}` }).click();

  await expect(page.getByRole('heading', { name: 'About you' })).toBeVisible();
  const who = page.getByRole('group', { name: 'Who are the lessons for?' });
  await who.getByRole('button', { name: options.self ? 'Me (18 or older)' : curly('A child I\'m guardian of') }).click();
  await page.getByLabel(options.self ? 'First name' : 'Your first name', { exact: true }).fill(options.firstName);
  await page.getByLabel(options.self ? 'Last name' : 'Your last name', { exact: true }).fill(options.lastName);
  await page.getByLabel('Mobile phone').fill(options.phone);
  await page.getByLabel('Email', { exact: true }).fill(options.email);
  await page.getByLabel('Password', { exact: true }).fill(options.password);
  await page.getByLabel('Confirm password', { exact: true }).fill(options.password);
  await page.getByRole('checkbox', { name: 'I agree to the Terms and Conditions' }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(options.email, { exact: true })).toBeVisible();
  await enterCode(page, await emailedCode(mailbox, options.email));
}

/**
 * The review page's accept button. A save needs a sign-in from the last 15 minutes; when the chain has taken longer,
 * the website asks for the password again and then saves.
 */
export async function acceptReview(page: Page, button: string, password: string, pacer: AuthPacer): Promise<void> {
  await page.getByRole('button', { name: button, exact: true }).click();
  const again = page.getByRole('dialog').filter({ hasText: curly('Confirm it\'s you') });
  const status = page.getByRole('heading', { name: /^(Saved|Saving your changes)$/ });
  await expect(again.or(status).first()).toBeVisible();
  if (await again.isVisible()) {
    // Signing in again is two more of the calls the firewall counts.
    await pacer.room(3);
    await again.getByLabel('Password', { exact: true }).fill(password);
    await again.getByRole('button', { name: 'Sign in again and save' }).click();
  }
}

/** From the family's Book a lesson month to one day, moving on a month when the day is in the next one. */
export async function openBookingDay(page: Page, day: LessonDay): Promise<void> {
  // A reload: the page loaded before the coach approved still has the family as waiting. More than one, because the
  // approval reaches the family's own records through an event, a few seconds later or longer after a deploy.
  const bookALesson = mainNav(page).getByRole('link', { name: 'Book a lesson' });
  await reloadUntil(page, () => expect(bookALesson).toBeVisible({ timeout: SETTLE_MS }));
  await bookALesson.click();
  await expect(page.getByRole('heading', { name: 'Book a lesson' })).toBeVisible();
  const cell = page.getByRole('button', { name: new RegExp(`^${day.long}, \\d+ open times?`) });
  const nextMonth = page.getByRole('button', { name: 'Next month' });
  await expect(cell.or(nextMonth).first()).toBeVisible();
  if (!(await cell.isVisible())) await nextMonth.click();
  await cell.click();
  await expect(page.getByRole('heading', { name: day.long })).toBeVisible();
}

/** A time on the booking day: a button while it's open, plain text once it's taken. */
export const timeSlot = (page: Page, time: string): Locator =>
  page.locator('.tl .slot').filter({ has: page.locator('.slot__time', { hasText: new RegExp(`^${time} `) }) });

/** Picks one open time and books it, through the confirm box, to the result page. */
export async function bookOneLesson(page: Page, time: string, skaterFirstName: string): Promise<void> {
  await timeSlot(page, time).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm.getByRole('heading', { name: `Book for ${skaterFirstName}` })).toBeVisible();
  await confirm.getByRole('button', { name: 'Book 1 lesson', exact: true }).click();
  await expect(page.getByRole('heading', { name: `1 lesson booked for ${skaterFirstName}` })).toBeVisible({ timeout: 60_000 });
}

/**
 * My bookings' Upcoming row for one lesson, once it is there (`booked`) or gone. Reloaded until it is: the page reads the
 * family's lessons from an index that trails the booking or the cancellation by a moment.
 */
export async function upcomingLesson(page: Page, when: string, booked: boolean): Promise<Locator> {
  const upcoming = page.locator('section.card').filter({ has: page.getByRole('heading', { name: 'Upcoming', exact: true }) });
  const row = upcoming.locator('.row').filter({ hasText: when });
  await reloadUntil(page, async () => {
    await mainNav(page).getByRole('link', { name: 'My bookings' }).click({ timeout: SETTLE_MS });
    await expect(upcoming).toBeVisible({ timeout: SETTLE_MS });
    await expect(row).toHaveCount(booked ? 1 : 0, { timeout: SETTLE_MS });
  });
  return row;
}

/** How long one load of a page gets to show what's looked for, before the next reload. */
const SETTLE_MS = 5_000;
/** How long a change made on one website gets to show on the other. */
const ARRIVES_MS = 90_000;

/** Reloads the page, then looks; again, a little later each time, until `shows` passes. */
async function reloadUntil(page: Page, shows: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await page.reload();
    await shows();
  }).toPass({ timeout: ARRIVES_MS, intervals: [1_000, 2_000, 5_000] });
}
