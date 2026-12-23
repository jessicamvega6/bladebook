/**
 * Booking requests that failed without an answer (ADR-MASTER section 7, "A resubmission that drops a slot"; Batch 24).
 * The server may have booked some of their lessons, so when the family books again with the same coach for the same skater
 * and leaves a series out, the result page asks whether to keep it.
 *
 * Kept in this tab's session storage, so a reload after the error doesn't forget them: IDs, dates and times, no names.
 * Only repeating requests: the question is about a series.
 */
import { DAYS_LONG, dayOfWeek, todayIn } from '../shared/logic/schedule';
import type { BookBody, MyBookings, MyLesson, MySeries } from './api';

const STORE = 'bb.family.failedBookings';

type Attempt = Pick<BookBody, 'coachId' | 'studentId' | 'idempotencyKey' | 'picks'>;

function read(): Attempt[] {
  try { return JSON.parse(sessionStorage.getItem(STORE) ?? '[]') as Attempt[]; } catch { return []; }
}

function write(attempts: Attempt[]): void {
  try { sessionStorage.setItem(STORE, JSON.stringify(attempts)); } catch { /* no storage: the question isn't asked */ }
}

export function rememberFailed({ repeat, coachId, studentId, idempotencyKey, picks }: BookBody): void {
  if (!repeat) return;
  write([...read().filter((attempt) => attempt.idempotencyKey !== idempotencyKey), { coachId, studentId, idempotencyKey, picks }]);
}

export function forget(keys: string[]): void {
  write(read().filter((attempt) => !keys.includes(attempt.idempotencyKey)));
}

/** Failed attempts for the same coach and skater as a request that went through; its own key isn't one. */
export const earlierThan = (body: BookBody): Attempt[] =>
  read().filter((attempt) => attempt.coachId === body.coachId && attempt.studentId === body.studentId && attempt.idempotencyKey !== body.idempotencyKey);

/** A series an earlier attempt booked that the new request leaves out. {@code future}: what Cancel them would cancel. */
export interface Dropped { series: MySeries; future: MyLesson[]; today: boolean }

const slot = (weekday: string, startTime: string) => `${weekday.toUpperCase()} ${startTime.slice(0, 5)}`;

/** Matched by the request's own key, so a series booked any other way is never asked about. */
export function droppedSeries(attempts: Attempt[], body: BookBody, bookings: MyBookings): Dropped[] {
  const wanted = new Set(body.repeat ? body.picks.map((pick) => slot(DAYS_LONG[dayOfWeek(pick.date)]!, pick.startTime)) : []);
  const keys = new Set(attempts.map((attempt) => attempt.idempotencyKey));
  return (bookings.series ?? [])
    .filter((series) => !!series.requestKey && keys.has(series.requestKey) && !wanted.has(slot(series.weekday, series.startTime)))
    .map((series) => {
      const lessons = bookings.upcoming.filter((lesson) => lesson.coachId === series.coachId && lesson.recurrenceId === series.recurrenceId);
      const today = todayIn(lessons[0]?.coachTz ?? 'UTC');
      return { series, future: lessons.filter((lesson) => lesson.date > today), today: lessons.some((lesson) => lesson.date === today) };
    })
    // Cancelling starts tomorrow, so with only today's lesson left there is nothing to decide.
    .filter((dropped) => dropped.future.length > 0);
}
