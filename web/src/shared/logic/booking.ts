/**
 * The booking pages' rules that don't need the screen (FeatureDecriptions/Bookings:; ADR-MASTER section 7). Dates
 * are the coach's ISO dates ("2026-11-16") and times the coach's "HH:mm"; the server's are the authority.
 */
import { addMonths } from './schedule';

/** The one message for every date that couldn't be booked, whatever the cause (B1, owner 2026-11-08; wording 2026-11-09). */
export const UNAVAILABLE = 'That time was taken or no longer exists.';

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "2026-11" for each month the window touches: the three months the booking page shows. */
export function windowMonths(first: string, last: string): string[] {
  const out: string[] = [];
  for (let month = `${first.slice(0, 8)}01`; month <= last; month = addMonths(month, 1)) out.push(month.slice(0, 7));
  return out;
}

export const inWindow = (date: string, first: string, last: string) => date >= first && date <= last;

/** A date held to the window: the day view never leaves it (B5, owner 2026-11-08). */
export const clamp = (date: string, first: string, last: string) => (date < first ? first : date > last ? last : date);

/** A block with no name is labelled from its stored number (S2, ruled 2026-11-08). */
export const blockLabel = (name: string | null, seq: number) => (name && name.trim() ? name.trim() : `Block ${seq}`);

/** One picked time, kept as the family moves between days and coaches. */
export interface Pick {
  coachId: string; coachFirstName: string; date: string; startTime: string; endTime: string;
  durationMinutes: number; priceMinor: number;
  /** Its block takes 2 or more skaters, so the confirm pop-up offers the share box (Batch 11). */
  shareable?: boolean;
}

export const samePick = (pick: Pick, coachId: string, date: string, startTime: string) =>
  pick.coachId === coachId && pick.date === date && pick.startTime === startTime;

export const sortPicks = (picks: Pick[]) =>
  [...picks].sort((left, right) => (left.date + left.startTime).localeCompare(right.date + right.startTime));

/** Picks grouped by coach, in first-picked order of coaches; each family pays each coach on their own (ADR-025 d7). */
export function byCoach(picks: Pick[]): Array<{ coachId: string; coachFirstName: string; picks: Pick[] }> {
  const out: Array<{ coachId: string; coachFirstName: string; picks: Pick[] }> = [];
  for (const pick of sortPicks(picks)) {
    let group = out.find((existing) => existing.coachId === pick.coachId);
    if (!group) out.push(group = { coachId: pick.coachId, coachFirstName: pick.coachFirstName, picks: [] });
    group.picks.push(pick);
  }
  return out;
}

/** "1 hr 30 min", "45 min". */
export function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60), remainder = minutes % 60;
  return `${hours} hr${remainder ? ` ${remainder} min` : ''}`;
}

/** What a time is on the day view. */
export type SlotState = 'open' | 'picked' | 'taken' | 'yours' | 'past';

export function slotState(time: { free: boolean; started: boolean }, picked: boolean, yours: boolean): SlotState {
  // Every time that has already started says "Past", booked or not (owner, 2026-10-13).
  if (time.started) return 'past';
  if (yours) return 'yours';
  if (!time.free) return 'taken';
  return picked ? 'picked' : 'open';
}

/** The day's times in runs of one block, for the timeline's sections and the "Not on the ice" gaps between them. */
export function blockRuns<T extends { blockSeq: number; startTime: string; endTime: string }>(times: T[]): T[][] {
  const runs: T[][] = [];
  for (const time of times) {
    const last = runs[runs.length - 1];
    if (last && last[0]!.blockSeq === time.blockSeq) last.push(time); else runs.push([time]);
  }
  return runs;
}

/** A new idempotency key for each request; the same key goes with a retry (ADR-006 d4b). */
export function newKey(): string {
  return crypto.randomUUID();
}

// ------------------------------------------------------------- repeating (Batch 9)

export interface Repeat { on: boolean; every: number; until: string }

/** "every week", "every 2 weeks". */
export const everyLabel = (weeks: number) => (weeks === 1 ? 'every week' : `every ${weeks} weeks`);
/** "Repeats weekly", "Every 2 weeks": a lesson's badge (B12). */
export const repeatsBadge = (weeks: number) => (weeks === 1 ? 'Repeats weekly' : `Every ${weeks} weeks`);
/** "repeats weekly", "repeats every 2 weeks": in a lesson's line (B12). */
export const repeatsText = (weeks: number) => (weeks === 1 ? 'repeats weekly' : `repeats every ${weeks} weeks`);

const addDaysIso = (date: string, days: number) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};

/** The last end date a series may have: 12 months after its first pick. */
export const maxUntil = (picks: Pick[]) => addDaysIso(picks.map((pick) => pick.date).sort()[0] ?? '', 365);

/** What's wrong with the repeat choice, worded as the server words it; '' when fine. */
export function untilError(picks: Pick[], repeat: Repeat): string {
  if (!repeat.on) return '';
  const first = picks.map((pick) => pick.date).sort()[0] ?? '';
  if (!repeat.until) return 'Pick an end date.';
  if (repeat.until < first) return 'The end date is before your first lesson.';
  if (repeat.until > maxUntil(picks)) return 'A repeating booking can run up to 12 months.';
  return '';
}

/** Every date a request books: each pick, or with repeat each pick every N weeks up to the end date. */
/** One of the skater's lessons, with any coach, for the clash warning: the booking page's {@code skaterLessons}. */
export interface Held { coachId: string; coachFirstName: string; date: string; startTime: string; durationMinutes: number }
/** What a time overlaps: the skater's lesson ({@code booked}) or a pick, with another coach. */
export interface ClashHit { coachFirstName: string; startTime: string; booked: boolean }
/** One clashing date in the confirm pop-up: {@code a} is the pick's date, {@code b} what it overlaps. */
export interface Clash { date: string; a: { coachFirstName: string; startTime: string }; b: ClashHit }

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Any overlap in time clashes; lessons that only touch (one ends at 8:00, the next starts at 8:00) don't (ADR-025 b).
 * Each coach's local times compare as they are: MVP coaches share one rink (ADR-025 d5, amended 2026-11-30).
 */
export const overlaps = (aStart: string, aLen: number, bStart: string, bLen: number) =>
  minutes(aStart) < minutes(bStart) + bLen && minutes(bStart) < minutes(aStart) + aLen;

/**
 * The skater's lesson, or else a pick, with a coach other than {@code coachId} that this time overlaps, or null.
 * A warning, never a refusal (ADR-025 d5).
 */
export function clashWith(coachId: string, date: string, startTime: string, durationMinutes: number,
  lessons: Held[], picks: Pick[]): ClashHit | null {
  const hit = (item: Held | Pick) =>
    item.coachId !== coachId && item.date === date && overlaps(startTime, durationMinutes, item.startTime, item.durationMinutes);
  const lesson = lessons.find(hit);
  if (lesson) return { coachFirstName: lesson.coachFirstName, startTime: lesson.startTime, booked: true };
  const pick = picks.find(hit);
  return pick ? { coachFirstName: pick.coachFirstName, startTime: pick.startTime, booked: false } : null;
}

/** Every date the request would book that clashes, each pair listed once, in date and time order: none left out (B7). */
export function clashList(occ: Pick[], lessons: Held[]): Clash[] {
  const out: Clash[] = [];
  const seen = new Set<string>();
  for (const occurrence of occ) {
    const clash = clashWith(occurrence.coachId, occurrence.date, occurrence.startTime, occurrence.durationMinutes, lessons, occ);
    if (!clash) continue;
    const pair = [`${occurrence.coachFirstName}${occurrence.startTime}`, `${clash.coachFirstName}${clash.startTime}`].sort();
    const key = [occurrence.date, ...pair].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      date: occurrence.date, a: { coachFirstName: occurrence.coachFirstName, startTime: occurrence.startTime }, b: clash,
    });
  }
  return out.sort((left, right) => (left.date + left.a.startTime).localeCompare(right.date + right.a.startTime));
}

export function occurrences(picks: Pick[], repeat: Repeat): Array<Pick & { first: string }> {
  const out: Array<Pick & { first: string }> = [];
  for (const pick of picks) {
    if (!repeat.on) { out.push({ ...pick, first: pick.date }); continue; }
    const stepDays = 7 * repeat.every;
    for (let occurrenceDate = pick.date; occurrenceDate <= repeat.until; occurrenceDate = addDaysIso(occurrenceDate, stepDays)) {
      out.push({ ...pick, date: occurrenceDate, first: pick.date });
    }
  }
  return out;
}
