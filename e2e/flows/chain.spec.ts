// Flows 1 to 6 against dev, as one chain (docs/specs/mvp/end-to-end-flows.md; owner, 2026-12-24): two coaches sign up,
// a guardian and an adult skater sign up with the first coach, she approves them, each books a lesson, and a schedule
// change cancels both. Each step is numbered as in the spec. A step that fails stops the chain, since every later
// step builds on it.
//
// The spec's examples use Wednesday 2026-12-23. A run works its dates out from the day it runs: the lesson is three
// days out, and the schedule change moves the block to the day after.
//
// The run paces its own sign-ups to stay under the firewall's limit on Cognito's sign-in calls (lib/pace.ts), so it
// behaves the same with dev's firewall on or off: the two family sign-ups each wait a few minutes.

import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { Mailbox } from '../lib/mailbox.ts';
import { linksStarting } from '../lib/mime.ts';
import { AuthPacer, isCounted } from '../lib/pace.ts';
import { checkRunId, lessonDays, newPassword, newRunId, people } from '../lib/run.ts';
import { DEV } from '../lib/target.ts';
import {
  acceptReview, bookOneLesson, businessDetails, coachAccount, coachCode, curly, familyAccount, mainNav,
  openBookingDay, timeSlot, upcomingLessons,
} from './pages.ts';

const started = new Date();
const runId = checkRunId(process.env.E2E_RUN_ID || newRunId(started));
const cast = people(runId, DEV.mailDomain);
const password = newPassword();
const mailbox = new Mailbox(started);
const { lesson, movedTo } = lessonDays(started);
/**
 * The firewall allows each address 10 Cognito sign-up and sign-in calls every 5 minutes, and all five browsers share
 * the run's address. Creating an account makes three (sign up, then the two halves of signing in); four is allowed for.
 */
const pacer = new AuthPacer();
const CALLS_PER_ACCOUNT = 4;

const BLOCK = 'Morning freestyle';
const NO_SUCH_COACH = curly('That code doesn\'t match a coach. Check it with your coach. Codes are 8 letters and numbers.');
/** How long the change-data-capture path may take before the run fails (6.3). */
const SAVE_AND_EMAIL_MS = 4 * 60_000;

test.describe.configure({ mode: 'serial' });

const contexts: BrowserContext[] = [];
let lena: Page, theo: Page, pat: Page, sky: Page, stranger: Page;
let lenaCode = '', theoCode = '', confirmLink = '';

test.beforeAll(async ({ browser }) => {
  // One browser profile per person, as each would have.
  const open = async (): Promise<Page> => {
    const context = await browser.newContext();
    context.on('request', (request) => { if (isCounted(request.url(), request.headers()['x-amz-target'])) pacer.record(); });
    contexts.push(context);
    return context.newPage();
  };
  [lena, theo, pat, sky, stranger] = [await open(), await open(), await open(), await open(), await open()];
  console.log(`run ${runId}: lessons on ${lesson.iso} (${lesson.short}), moved to ${movedTo.short}`);
});

test.afterAll(async () => {
  for (const context of contexts) await context.close();
});

test.describe('1. Coach sign-up, business email = login email', () => {
  test('1.1–1.2 the account, then the emailed code verifies the login email', async () => {
    await pacer.room(CALLS_PER_ACCOUNT);
    await coachAccount(lena, mailbox, DEV.coachSite, cast.lena, password);
  });

  test('1.3 step 3 opens with "Use a different email" selected', async () => {
    await expect(lena.locator('.stepper [aria-current="step"]')).toHaveText(/Business details/);
    await expect(lena.locator('.stepper .step__label')).toHaveText(['Account', 'Verify login email', 'Business details', 'Business email']);
    await expect(lena.getByText('You can change any of this later from your profile.')).toBeVisible();
    // The tab still holds the names from step 1.
    await expect(lena.getByLabel('First name')).toHaveCount(0);
    await expect(lena.getByLabel('Last name')).toHaveCount(0);

    const businessEmail = lena.getByRole('group', { name: 'Business email' });
    await expect(businessEmail.getByRole('button', { name: 'Use my login email' })).toHaveAttribute('aria-pressed', 'false');
    await expect(businessEmail.getByRole('button', { name: 'Use a different email' })).toHaveAttribute('aria-pressed', 'true');
    await expect(lena.getByLabel('Business email address')).toHaveValue('');
    await expect(lena.getByText(curly('We\'ll send a confirmation link to this address.'))).toBeVisible();

    await expect(lena.getByLabel('Phone')).toHaveValue('');
    await expect(lena.getByText('Families see it only if you switch it on in your profile.')).toBeVisible();
    await expect(lena.getByLabel('Time zone').locator('option:checked')).toHaveText('Central — Chicago');
    await expect(lena.getByRole('group', { name: 'Currency' }).getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'true');
    await expect(lena.getByText('Chosen once. Every lesson is priced in it.')).toBeVisible();

    await expect(lena.getByLabel('How families pay you')).toHaveValue('');
    await expect(lena.getByText('The below text is included in payment reminder emails.')).toBeVisible();
    await expect(lena.getByText(curly('BladeBook doesn\'t take payments itself.'))).toBeVisible();
    for (const paymentType of ['Cash', 'Venmo', 'Cash App', 'PayPal']) {
      await expect(lena.getByRole('switch', { name: paymentType, exact: true })).toHaveAttribute('aria-checked', 'false');
    }
    await expect(lena.getByLabel(/handle$/)).toHaveCount(0);
    await expect(lena.getByText('Check your handles before you save')).toBeVisible();
    await expect(lena.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
    await expect(lena.getByText(`Emails go out as “${cast.lena.firstName} ${cast.lena.lastName} via BladeBook”`)).toBeVisible();
  });

  test('1.4 "Use my login email" shows the address as verified, and can be switched back', async () => {
    const businessEmail = lena.getByRole('group', { name: 'Business email' });
    await businessEmail.getByRole('button', { name: 'Use my login email' }).click();
    await expect(lena.getByLabel('Business email address')).toHaveCount(0);
    const shown = lena.locator('.input--readonly');
    await expect(shown).toContainText(cast.lena.email);
    await expect(shown).toContainText('Verified');
    await expect(lena.getByText('Same as your login email, so no extra check is needed.')).toBeVisible();
    await expect(lena.getByRole('button', { name: 'Finish setup' })).toBeDisabled();

    await businessEmail.getByRole('button', { name: 'Use a different email' }).click();
    await expect(lena.getByLabel('Business email address')).toHaveValue('');
    await expect(lena.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
    await businessEmail.getByRole('button', { name: 'Use my login email' }).click();
  });

  test('1.5 finishing with the login email: the code works at once and no link is emailed', async () => {
    await businessDetails(lena, cast.lena.phone);
    await lena.getByRole('button', { name: 'Finish setup' }).click();
    await expect(lena.getByRole('heading', { name: curly('You\'re all set') })).toBeVisible();
    await expect(lena.getByText(`Families will reach you at ${cast.lena.email}`)).toBeVisible();
    await expect(lena.getByText('Families enter this to sign up with you.')).toBeVisible();
    await expect(lena.getByText('Not working yet')).toHaveCount(0);
    lenaCode = await coachCode(lena);
  });

  test('1.6 Lena builds her weekly schedule', async () => {
    // "Start" on the all-set page isn't wired up yet, so she goes by the dashboard.
    await lena.getByRole('link', { name: 'Or go to your dashboard' }).click();
    await mainNav(lena).getByRole('link', { name: 'Schedule' }).click();
    await lena.locator('a[href="#/schedule/weekly"]').click();
    await expect(lena.getByRole('heading', { name: 'Your teaching week' })).toBeVisible();

    await lena.getByLabel(/^Name/).fill(BLOCK);
    await lena.getByLabel('Starts', { exact: true }).selectOption({ label: '6:00 AM' });
    await lena.getByLabel('Ends', { exact: true }).selectOption({ label: '7:00 AM' });
    await lena.getByLabel('Lesson length').selectOption({ label: '30 minutes' });
    await lena.getByLabel('Price per lesson').fill('40');
    await lena.getByLabel('Skaters per lesson').selectOption({ label: '1 — private lesson' });
    await lena.getByLabel('Ice type').selectOption({ label: 'Public ice' });
    await lena.getByRole('group', { name: 'Days' }).getByRole('button', { name: lesson.short, exact: true }).click();
    await expect(lena.getByText('No clashes · 2 lessons a week')).toBeVisible();

    await lena.getByRole('button', { name: 'Review changes' }).click();
    await expect(lena.getByText('No booked lessons are affected')).toBeVisible();
    await acceptReview(lena, 'Accept & save', password, pacer);
    await expect(lena.getByRole('heading', { name: 'Saved', exact: true })).toBeVisible({ timeout: SAVE_AND_EMAIL_MS });
    await expect(lena.getByText('No families needed telling.')).toBeVisible();
    // Still nothing but the sign-up code: choosing the login email sends no confirmation link (1.5).
    expect(mailbox.sentTo(cast.lena.email)).toHaveLength(1);
  });
});

test.describe('2. Coach sign-up, a separate business email', () => {
  test('2.1 steps 1 and 2 as for Lena', async () => {
    await pacer.room(CALLS_PER_ACCOUNT);
    await coachAccount(theo, mailbox, DEV.coachSite, cast.theo, password);
  });

  test('2.2 a different business email is sent a link, and the code doesn\'t work yet', async () => {
    await theo.getByLabel('Business email address').fill(cast.theo.businessEmail);
    await businessDetails(theo, cast.theo.phone);
    await theo.getByRole('button', { name: 'Save and continue' }).click();
    await expect(theo.getByRole('heading', { name: 'Confirm your business email' })).toBeVisible();
    await expect(theo.getByText('We sent a link (not a code) to')).toBeVisible();
    await expect(theo.getByText(cast.theo.businessEmail, { exact: true })).toBeVisible();
    await expect(theo.getByText(curly('Families can\'t reach you until this is confirmed. The link works for 3 days.'))).toBeVisible();
    await expect(theo.getByText('Not working yet')).toBeVisible();
    await expect(theo.getByText('Starts working once you confirm your business email.')).toBeVisible();
    theoCode = await coachCode(theo);

    const linkPrefix = `${DEV.coachSite}/#/confirm-email/`;
    const email = await mailbox.waitFor(cast.theo.businessEmail, { matching: (message) => linksStarting(message, linkPrefix).length > 0 });
    const links = linksStarting(email, linkPrefix);
    expect(links).toHaveLength(1);
    // A link, not a code.
    expect(email.text).not.toMatch(/(?<![\d#])\d{6}(?!\d)/);
    confirmLink = links[0]!;
  });

  test('2.3 the code doesn\'t work before the address is confirmed', async () => {
    await stranger.goto(`${DEV.familySite}/#/signup`);
    await stranger.getByLabel('Coach code').fill(theoCode);
    await expect(stranger.getByText(NO_SUCH_COACH)).toBeVisible();
    await expect(stranger.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
    await expect(stranger.getByText('Code found')).toHaveCount(0);
  });

  test('2.4 opening the link and choosing Confirm confirms the address', async () => {
    // In Theo's own tab, where he is signed in: the sign-in lives in the tab.
    await theo.goto(confirmLink);
    await expect(theo.getByText(`Use ${cast.theo.businessEmail} as your business email?`)).toBeVisible();
    await theo.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(theo.getByRole('heading', { name: 'Business email confirmed' })).toBeVisible();
    await expect(theo.getByText('Your coach code works now. Families can sign up with it.')).toBeVisible();

    await theo.goto(`${DEV.coachSite}/#/signup/done`);
    await expect(theo.getByText(`Families will reach you at ${cast.theo.businessEmail}`)).toBeVisible();
    await expect(theo.getByText('Families enter this to sign up with you.')).toBeVisible();
    await expect(theo.getByText('Not working yet')).toHaveCount(0);
    expect(await coachCode(theo)).toBe(theoCode);
  });

  test('2.5 the code works after confirmation', async () => {
    // A fresh page: the sign-up page remembers the answer it got for a code.
    await stranger.goto('about:blank');
    await stranger.goto(`${DEV.familySite}/#/signup`);
    await stranger.getByLabel('Coach code').fill(theoCode);
    await expect(stranger.getByText('Code found')).toBeVisible();
    await expect(stranger.getByText(`Coach ${cast.theo.firstName} ${cast.theo.lastName}`)).toBeVisible();
    await expect(stranger.locator('.found .avatar')).toHaveText('TG');
    await expect(stranger.getByRole('button', { name: `Continue with ${cast.theo.firstName}` })).toBeEnabled();
  });
});

test.describe('3. Family sign-up, a guardian with a minor', () => {
  test('3.1–3.3 the coach\'s code, about you as a guardian, and the emailed code', async () => {
    await pacer.room(CALLS_PER_ACCOUNT);
    await familyAccount(pat, mailbox, DEV.familySite, {
      coachCode: lenaCode, coachFirstName: cast.lena.firstName, coachLastName: cast.lena.lastName, self: false,
      firstName: cast.pat.firstName, lastName: cast.pat.lastName, phone: cast.pat.phone, email: cast.pat.email, password,
    });
    await expect(pat.getByRole('heading', { name: curly('Who\'s skating?') })).toBeVisible();
  });

  test('3.4 adding the child, then sending to the coach', async () => {
    const send = pat.getByRole('button', { name: `Send to Coach ${cast.lena.firstName}` });
    await expect(send).toBeDisabled();
    await pat.getByLabel(curly('Skater\'s full name')).fill(cast.pat.skater.name);
    await pat.getByRole('group', { name: 'Skating organization' }).getByRole('button', { name: cast.pat.skater.org, exact: true }).click();
    await pat.getByLabel('Member number').fill(cast.pat.skater.number);
    await pat.getByRole('button', { name: 'Add skater', exact: true }).click();
    const added = pat.locator('.skater').filter({ hasText: cast.pat.skater.name }).first();
    await expect(added).toContainText('Under 18 · your child');
    await expect(send).toBeEnabled();
    await send.click();

    await expect(pat.getByRole('heading', { name: curly('You\'re in') })).toBeVisible();
    await expect(pat.getByText(curly(`One thing left: Coach ${cast.lena.firstName}'s approval.`))).toBeVisible();
    await expect(pat.locator('.row').filter({ hasText: cast.pat.skater.name })).toContainText('Waiting for approval');
  });

  test('3.5 while waiting, the family can\'t book', async () => {
    await pat.getByRole('button', { name: 'Go to my account' }).click();
    await expect(mainNav(pat).getByRole('link')).toHaveText(['Home', 'Profile']);
    await expect(pat.getByText(/6:00 AM|6:30 AM/)).toHaveCount(0);
    // Asking for the booking page by its address shows no times either.
    await pat.goto(`${DEV.familySite}/#/bookings`);
    await expect(mainNav(pat).getByRole('link')).toHaveText(['Home', 'Profile']);
    await expect(pat.getByRole('heading', { name: 'My bookings' })).toHaveCount(0);
  });
});

test.describe('4. Family sign-up, an adult skating themselves', () => {
  test('4.1 steps 1 to 3, choosing "Me (18 or older)"', async () => {
    await pacer.room(CALLS_PER_ACCOUNT);
    await familyAccount(sky, mailbox, DEV.familySite, {
      coachCode: lenaCode, coachFirstName: cast.lena.firstName, coachLastName: cast.lena.lastName, self: true,
      firstName: cast.sky.firstName, lastName: cast.sky.lastName, phone: cast.sky.phone, email: cast.sky.email, password,
    });
    await expect(sky.getByRole('heading', { name: curly('You\'re the skater') })).toBeVisible();
    await expect(sky.locator('.skater')).toContainText(cast.sky.skater.name);
  });

  test('4.2 sending stays off until "I\'m 18 or older" is ticked', async () => {
    await sky.getByRole('group', { name: 'Skating organization' }).getByRole('button', { name: cast.sky.skater.org, exact: true }).click();
    await sky.getByLabel('Member number').fill(cast.sky.skater.number);
    await expect(sky.getByRole('checkbox', { name: curly('I\'m 18 or older') })).not.toBeChecked();
    await expect(sky.getByRole('button', { name: `Send to Coach ${cast.lena.firstName}` })).toBeDisabled();
  });

  test('4.3 sending with the box ticked', async () => {
    await sky.getByRole('checkbox', { name: curly('I\'m 18 or older') }).check();
    const send = sky.getByRole('button', { name: `Send to Coach ${cast.lena.firstName}` });
    await expect(send).toBeEnabled();
    await send.click();
    await expect(sky.getByRole('heading', { name: curly('You\'re in') })).toBeVisible();
    await expect(sky.locator('.row').filter({ hasText: cast.sky.skater.name })).toContainText('Waiting for approval');
    await sky.getByRole('button', { name: 'Go to my account' }).click();
    await expect(mainNav(sky).getByRole('link')).toHaveText(['Home', 'Profile']);
  });
});

test.describe('5. Coach approval, then booking a lesson', () => {
  const waitingRow = (name: string) => lena.locator('.row').filter({ hasText: name });

  test('5.1 Lena sees both waiting', async () => {
    await mainNav(lena).getByRole('link', { name: /^Students/ }).click();
    await expect(mainNav(lena).getByLabel('2 waiting')).toBeVisible();
    await lena.getByRole('link', { name: /^Waiting for approval\s*2$/ }).click();
    await expect(waitingRow(cast.pat.skater.name)).toContainText(cast.pat.skater.org);
    await expect(waitingRow(cast.pat.skater.name)).toContainText(cast.pat.skater.number);
    await expect(waitingRow(cast.sky.skater.name)).toContainText(cast.sky.skater.org);
    await expect(waitingRow(cast.sky.skater.name)).toContainText(cast.sky.skater.number);
  });

  test('5.2 Lena approves both, and neither family is emailed', async () => {
    await waitingRow(cast.pat.skater.name).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(lena.getByText(`${cast.pat.skater.name} approved. ${cast.pat.firstName} ${cast.pat.lastName} can now book.`)).toBeVisible();
    await waitingRow(cast.sky.skater.name).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(lena.getByText(`${cast.sky.skater.name} approved. ${cast.sky.firstName} ${cast.sky.lastName} can now book.`)).toBeVisible();
    await expect(lena.getByText('Nobody is waiting')).toBeVisible();

    await lena.getByRole('link', { name: /^Students\s*2$/ }).click();
    const roster = lena.locator('table.stu-table');
    await expect(roster.getByRole('row').filter({ hasText: cast.pat.skater.name })).toContainText(cast.pat.skater.number);
    await expect(roster.getByRole('row').filter({ hasText: cast.sky.skater.name })).toContainText(cast.sky.skater.number);
  });

  test('5.3 Pat opens the lesson day from the month', async () => {
    await openBookingDay(pat, lesson);
    await expect(pat.getByText(curly(`Times are in Coach ${cast.lena.firstName}'s time zone, Central`))).toBeVisible();
    await expect(pat.locator('.tl .slot')).toHaveCount(2);
    for (const time of ['6:00 AM', '6:30 AM']) {
      await expect(timeSlot(pat, time)).toHaveAttribute('aria-pressed', 'false');
      await expect(timeSlot(pat, time)).toContainText('$40');
    }
  });

  test('5.4 Pat books Nora\'s lesson and gets the confirmation email', async () => {
    await bookOneLesson(pat, '6:00 AM', 'Nora');
    const booked = pat.locator('section.card').filter({ hasText: `${lesson.medium} · 6:00 AM` });
    await expect(booked).toContainText('30 min · $40');
    await expect(booked).toContainText('1 booked');

    const upcoming = await upcomingLessons(pat);
    const row = upcoming.locator('.row').filter({ hasText: `${lesson.short} · 6:00 AM` });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Nora');
    await expect(row).toContainText('30 min');

    const confirmation = await mailbox.waitFor(cast.pat.email, { matching: (message) => message.subject.startsWith('Booked:') });
    expect(confirmation.subject).toContain('Nora');
    expect(confirmation.text).toContain(`Coach ${cast.lena.firstName}`);
    expect(confirmation.text).toContain('6:00');
    // The code and the confirmation, nothing else: approving sent no email (5.2).
    expect(mailbox.sentTo(cast.pat.email)).toHaveLength(2);
  });

  test('5.5 Sky books the other time, and sees 6:00 only as taken', async () => {
    await openBookingDay(sky, lesson);
    const taken = timeSlot(sky, '6:00 AM');
    await expect(taken).toContainText('Taken');
    await expect(taken).not.toHaveAttribute('aria-pressed', /.*/);
    await expect(sky.locator('main')).not.toContainText('Nora');
    await expect(sky.locator('main')).not.toContainText(cast.pat.lastName);

    await bookOneLesson(sky, '6:30 AM', 'Sky');
    const upcoming = await upcomingLessons(sky);
    await expect(upcoming.locator('.row').filter({ hasText: `${lesson.short} · 6:30 AM` })).toHaveCount(1);
    await mailbox.waitFor(cast.sky.email, { matching: (message) => message.subject.startsWith('Booked:') });
    expect(mailbox.sentTo(cast.sky.email)).toHaveLength(2);
  });
});

test.describe('6. A schedule change that cancels bookings', () => {
  test('6.1 the review page shows what will be cancelled', async () => {
    await mainNav(lena).getByRole('link', { name: 'Schedule' }).click();
    await lena.locator('a[href="#/schedule/weekly"]').click();
    await expect(lena.getByRole('heading', { name: 'Your teaching week' })).toBeVisible();
    // A block must keep a day, so the block moves to the day after: the lesson day's times stop existing.
    const blockDays = lena.getByRole('group', { name: 'Days' });
    await expect(blockDays.getByRole('button', { name: lesson.short, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await blockDays.getByRole('button', { name: lesson.short, exact: true }).click();
    await blockDays.getByRole('button', { name: movedTo.short, exact: true }).click();
    await lena.getByRole('button', { name: 'Review changes' }).click();

    await expect(lena.locator('.stat').filter({ hasText: 'Cancelled' })).toContainText('2 lessons');
    await expect(lena.locator('.stat').filter({ hasText: 'Families emailed' })).toContainText('2');
    const cancelled = lena.locator('section.card').filter({ has: lena.getByRole('heading', { name: '2 lessons will be cancelled' }) });
    await expect(cancelled.locator('.row')).toHaveCount(2);
    await expect(cancelled.locator('.row').filter({ hasText: cast.pat.skater.name })).toContainText(`${lesson.medium} · 6:00 AM`);
    await expect(cancelled.locator('.row').filter({ hasText: cast.sky.skater.name })).toContainText(`${lesson.medium} · 6:30 AM`);
    await expect(lena.getByRole('button', { name: 'Accept & email 2 families', exact: true })).toBeEnabled();
  });

  test('6.2–6.3 accepting saves, and each family is emailed once, in time', async () => {
    await acceptReview(lena, 'Accept & email 2 families', password, pacer);
    // 6.3: a save that never reaches "Saved", or an email that never arrives, fails here. That is the stall in the
    // change-data-capture path this flow is for.
    await expect(lena.getByRole('heading', { name: 'Saved', exact: true })).toBeVisible({ timeout: SAVE_AND_EMAIL_MS });
    await expect(lena.getByText('2 families emailed.')).toBeVisible();

    const isCancellation = (message: { subject: string }) => message.subject.startsWith('Cancelled:');
    for (const [family, skaterFirstName, time] of [[cast.pat, 'Nora', '6:00'], [cast.sky, 'Sky', '6:30']] as const) {
      const email = await mailbox.waitFor(family.email, { matching: isCancellation, timeoutMs: SAVE_AND_EMAIL_MS });
      expect(email.subject).toContain(skaterFirstName);
      expect(email.text).toContain('cancelled');
      expect(email.text).toContain(time);
      expect(linksStarting(email, `${DEV.familySite}/#/book`).length).toBeGreaterThan(0);
    }
    // Once each: a second look, after both have arrived, still finds one apiece.
    await lena.waitForTimeout(15_000);
    expect(mailbox.sentTo(cast.pat.email, isCancellation)).toHaveLength(1);
    expect(mailbox.sentTo(cast.sky.email, isCancellation)).toHaveLength(1);

    for (const [family, time] of [[pat, '6:00 AM'], [sky, '6:30 AM']] as const) {
      const upcoming = await upcomingLessons(family);
      await expect(upcoming.locator('.row').filter({ hasText: `${lesson.short} · ${time}` })).toHaveCount(0);
    }
  });
});
