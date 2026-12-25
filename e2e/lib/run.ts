// One run's made-up people, its password and its lesson dates (docs/specs/mvp/end-to-end-flows.md, "Assumed in every
// example"). Every address carries the run's id, so each run signs up fresh accounts.

import { randomBytes, randomInt } from 'node:crypto';

export const COACH_TIMEZONE = 'America/Chicago';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'] as const;

/** Lowercase letters and digits only, so it is safe in an email address. */
export function newRunId(now: Date = new Date()): string {
  return `r${now.getTime().toString(36)}${randomBytes(3).toString('hex')}`;
}

export function checkRunId(runId: string): string {
  if (!/^[a-z0-9]{4,24}$/.test(runId)) throw new Error('the run id must be 4 to 24 lowercase letters and digits');
  return runId;
}

/**
 * Meets the user pool's five rules: at least 8 characters, an uppercase letter, a lowercase letter, a digit and a
 * symbol. Made for one run, kept in memory, never written anywhere.
 */
export function newPassword(): string {
  const pick = (from: string) => from[randomInt(from.length)]!;
  return `${pick('ABCDEFGHJKLMNPQRSTUVWXYZ')}${pick('abcdefghijkmnpqrstuvwxyz')}${pick('23456789')}${pick('!#%*+=?')}${randomBytes(15).toString('base64url')}`;
}

export interface People {
  readonly lena: { readonly firstName: 'Lena'; readonly lastName: 'Holt'; readonly email: string; readonly phone: string };
  readonly theo: { readonly firstName: 'Theo'; readonly lastName: 'Grant'; readonly email: string; readonly businessEmail: string; readonly phone: string };
  readonly pat: { readonly firstName: 'Pat'; readonly lastName: 'Rowe'; readonly email: string; readonly phone: string;
    readonly skater: { readonly name: 'Nora Rowe'; readonly short: 'Nora R.'; readonly org: 'U.S. Figure Skating'; readonly number: string } };
  readonly sky: { readonly firstName: 'Sky'; readonly lastName: 'Brennan'; readonly email: string; readonly phone: string;
    readonly skater: { readonly name: 'Sky Brennan'; readonly short: 'Sky B.'; readonly org: 'Learn to Skate USA'; readonly number: string } };
}

/** Phone numbers are in 555-01xx, which is never a real number. */
export function people(runId: string, mailDomain: string): People {
  const address = (who: string) => `${checkRunId(runId)}-${who}@${mailDomain}`;
  return {
    lena: { firstName: 'Lena', lastName: 'Holt', email: address('coach-login'), phone: '2055550191' },
    theo: { firstName: 'Theo', lastName: 'Grant', email: address('coach-biz'), businessEmail: address('coach-biz-reply'), phone: '2055550194' },
    pat: { firstName: 'Pat', lastName: 'Rowe', email: address('guardian'), phone: '2055550192',
      skater: { name: 'Nora Rowe', short: 'Nora R.', org: 'U.S. Figure Skating', number: '9100001' } },
    sky: { firstName: 'Sky', lastName: 'Brennan', email: address('adult'), phone: '2055550193',
      skater: { name: 'Sky Brennan', short: 'Sky B.', org: 'Learn to Skate USA', number: 'LTS9100002' } },
  };
}

/** A calendar date, as `2026-12-23`, with the forms the websites show it in. */
export interface LessonDay {
  readonly iso: string;
  /** 0 is Sunday. */
  readonly weekday: number;
  /** "Wed": the weekly editor's day button. */
  readonly short: string;
  /** "Wednesday, December 23": the booking page's day. */
  readonly long: string;
  /** "Wed, Dec 23": the review page and the booking result. */
  readonly medium: string;
  /** "Dec 23". */
  readonly monthDay: string;
  /** "2026-12": the booking page's month. */
  readonly month: string;
}

export function lessonDay(iso: string): LessonDay {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) throw new Error(`${iso} isn't a date`);
  const weekday = date.getUTCDay();
  const monthDay = `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
  return {
    iso,
    weekday,
    short: DAYS[weekday]!,
    long: `${DAYS_LONG[weekday]}, ${MONTHS_LONG[date.getUTCMonth()]} ${date.getUTCDate()}`,
    medium: `${DAYS[weekday]}, ${monthDay}`,
    monthDay,
    month: iso.slice(0, 7),
  };
}

/** Today's date where the coach is. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * The run's lesson day: three days after today where the coach is, so a 6:00 AM lesson is always more than the
 * 24-hour notice period away, whatever time the run starts. The day the schedule change moves the block to is the
 * day after, so the lesson day's times stop existing.
 */
export function lessonDays(now: Date = new Date()): { readonly lesson: LessonDay; readonly movedTo: LessonDay } {
  const lesson = addDays(todayIn(COACH_TIMEZONE, now), 3);
  return { lesson: lessonDay(lesson), movedTo: lessonDay(addDays(lesson, 1)) };
}
