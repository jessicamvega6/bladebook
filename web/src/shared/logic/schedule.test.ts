/**
 * The schedule logic shared with Java (backend/core ScheduleRules, Slots, Weeks), driven from the same
 * cases: schedule-cases.json at the repo root (ADR-013 decision 3b). Every `expect` there is hand-written.
 */
import { describe, expect, test } from 'vitest';
import cases from '../../../../schedule-cases.json';
import {
  addDays, dateRange, datesBetween, forDate, formatMoney, lessonsOn, oddCentsWarning, parseMoney, problems, range, slots, specialProblems,
  onlyIn, runsText, templateBlocks, tempProblems, TIME_OFF_STARTED, weekStart, type Template,
} from './schedule';

type RawTemplate = Record<string, unknown>;

/** A template as the cases write it: a left-out field takes the default "_about" names. */
function template(raw: RawTemplate): Template {
  return {
    seq: raw.seq as number,
    name: 'name' in raw ? (raw.name as string) : '',
    startTime: raw.startTime as string | null,
    endTime: raw.endTime as string | null,
    lessonMinutes: raw.lessonMinutes as number | null,
    priceMinor: 'priceMinor' in raw ? (raw.priceMinor as number | null) : 5000,
    maxSkaters: 'maxSkaters' in raw ? (raw.maxSkaters as number | null) : 1,
    iceType: 'iceType' in raw ? (raw.iceType as string | null) : 'PUBLIC',
    days: raw.days as number[],
    off: (raw.off as Record<string, string[]>) ?? {},
  };
}

describe('slot expansion (shared cases)', () => {
  test.each(cases.slotExpansion.map((testCase) => [testCase.name, testCase] as const))('%s', (_, testCase) => {
    expect(slots(testCase.startTime, testCase.endTime, testCase.lessonMinutes)).toEqual(testCase.expect);
  });
});

describe('templates become blocks (shared cases)', () => {
  test.each(cases.templateBlocks.map((testCase) => [testCase.name, testCase] as const))('%s', (_, testCase) => {
    const got = templateBlocks((testCase.templates as RawTemplate[]).map(template));
    const flat = (blocksByDay: Record<string, Array<{ seq: number; startTime: string; endTime: string }>>) =>
      Object.entries(blocksByDay)
        .flatMap(([day, blocks]) => blocks.map((block) => `${day} ${block.seq} ${block.startTime}-${block.endTime}`)).sort();
    type BlocksByDay = Record<string, Array<{ seq: number; startTime: string; endTime: string }>>;
    expect(flat(got)).toEqual(flat(testCase.expect as unknown as BlocksByDay));
  });
});

describe('validation (shared cases)', () => {
  test.each(cases.validation.map((testCase) => [testCase.name, testCase] as const))('%s', (_, testCase) => {
    expect(problems((testCase.templates as RawTemplate[]).map(template))).toEqual(testCase.expect);
  });
});

describe('week start (shared cases)', () => {
  test.each(cases.weekStart.map((testCase) => [testCase.name, testCase] as const))('%s', (_, testCase) => {
    expect(weekStart(testCase.date)).toBe(testCase.expect);
  });
});

describe('the rest', () => {
  test('time ranges drop the first meridiem when both match', () => {
    expect(range('06:00', '11:30')).toBe('6–11:30 AM');
    expect(range('10:00', '17:00')).toBe('10 AM–5 PM');
  });

  test('dates add across months', () => {
    expect(addDays('2026-11-29', 3)).toBe('2026-12-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  test('money shows cents only when there are some', () => {
    expect(formatMoney(5000)).toBe('$50');
    expect(formatMoney(4501)).toBe('$45.01');
    expect(formatMoney(125000)).toBe('$1,250');
    expect(formatMoney(0)).toBe('$0');
  });

  test('a typed price becomes cents', () => {
    expect(parseMoney('50')).toBe(5000);
    expect(parseMoney('45.5')).toBe(4550);
    expect(parseMoney(' 45.01 ')).toBe(4501);
    expect(parseMoney('$45')).toBe(4500);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('4.555')).toBeUndefined();
    expect(parseMoney('ten')).toBeUndefined();
    expect(parseMoney('-5')).toBeUndefined();
  });

  test('the odd-cents warning shows only when a shared price does not split evenly (ADR-031 d13)', () => {
    expect(oddCentsWarning(4501, 2)).toBe('Split 2 ways, $45.01 is $22.51 and $22.50. One family will pay a cent more.');
    expect(oddCentsWarning(4500, 2)).toBeNull();
    expect(oddCentsWarning(4501, 1)).toBeNull();
    expect(oddCentsWarning(null, 2)).toBeNull();
  });
});

describe('time off and special schedules', () => {
  const TG = { tempId: 'tg', kind: 'TIME_OFF' as const, displayName: 'Thanksgiving break', startDate: '2026-11-22', endDate: '2026-11-28' };

  test('date ranges read as the design writes them', () => {
    expect(dateRange('2026-12-21', '2026-12-21')).toBe('Dec 21');
    expect(dateRange('2026-12-21', '2026-12-27')).toBe('Dec 21 – 27');
    expect(dateRange('2026-11-30', '2026-12-04')).toBe('Nov 30 – Dec 4');
    expect(datesBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(datesBetween('2026-12-30', '2026-12-29')).toEqual([]);
  });

  test('an overlap names the other one, the shared dates and the way out, as the server does', () => {
    expect(tempProblems('TIME_OFF', '', '2026-11-23', '2026-11-24', [TG], '2026-10-14', null, null)).toEqual([
      'These dates overlap Thanksgiving break (Nov 22 – 28) on Nov 23 – 24. Edit Thanksgiving break to change those days, or choose dates outside it.']);
    expect(tempProblems('TIME_OFF', '', '2026-11-29', '2026-11-30', [TG], '2026-10-14', null, null)).toEqual([]);
    expect(tempProblems('TIME_OFF', 'x', '2026-11-22', '2026-11-30', [TG], '2026-10-14', 'tg', null)).toEqual([]);
  });

  test('missing, backwards, past and too-long ranges are refused in each kind’s words', () => {
    expect(tempProblems('TIME_OFF', '', '', '', [], '2026-10-14', null, null)).toEqual(['Time off needs a first and last day.']);
    expect(tempProblems('SPECIAL', '', '2026-10-20', '2026-10-19', [], '2026-10-14', null, null)).toEqual(['The end date is before the start date.']);
    expect(tempProblems('TIME_OFF', '', '2026-10-13', '2026-10-15', [], '2026-10-14', null, null)).toEqual(['The first day off can’t be in the past.']);
    expect(tempProblems('SPECIAL', '', '2026-10-12', '2026-10-15', [], '2026-10-14', 'c', '2026-10-12')).toEqual([]);
    expect(tempProblems('SPECIAL', '', '2026-11-01', '2026-12-02', [], '2026-10-14', null, null)).toEqual(['A special schedule can be at most 31 days.']);
  });

  test('editing time off: a started one keeps its first day, and its last day can’t move before today (G-30), as the server says', () => {
    // Started Oct 12, today Oct 14: the first day stays; the last day may come in, but not before today.
    expect(tempProblems('TIME_OFF', '', '2026-10-12', '2026-10-14', [], '2026-10-14', 'fb', '2026-10-12')).toEqual([]);
    expect(tempProblems('TIME_OFF', '', '2026-10-15', '2026-10-20', [], '2026-10-14', 'fb', '2026-10-12')).toEqual([TIME_OFF_STARTED]);
    expect(tempProblems('TIME_OFF', '', '2026-10-12', '2026-10-13', [], '2026-10-14', 'fb', '2026-10-12')).toEqual(['The last day can’t be before today.']);
    // Starting today counts as started.
    expect(tempProblems('TIME_OFF', '', '2026-10-15', '2026-10-16', [], '2026-10-14', 'fb', '2026-10-14')).toEqual([TIME_OFF_STARTED]);
    // Not started: both ends move freely; new time off and special schedules are unchanged.
    expect(tempProblems('TIME_OFF', '', '2026-10-20', '2026-10-21', [], '2026-10-14', 'tg', '2026-11-22')).toEqual([]);
    expect(tempProblems('SPECIAL', '', '2026-10-15', '2026-10-16', [], '2026-10-14', 'c', '2026-10-12')).toEqual([]);
  });

  test('onlyIn gives the dates from today on in one range and not the other, as runs', () => {
    const tg = { sd: '2026-11-22', ed: '2026-11-28' };
    expect(onlyIn({ sd: '2026-11-20', ed: '2026-11-26' }, tg, '2026-10-14')).toEqual([['2026-11-20', '2026-11-21']]);
    expect(onlyIn(tg, { sd: '2026-11-20', ed: '2026-11-26' }, '2026-10-14')).toEqual([['2026-11-27', '2026-11-28']]);
    expect(onlyIn(tg, { sd: '2026-11-24', ed: '2026-11-25' }, '2026-10-14')).toEqual([['2026-11-22', '2026-11-23'], ['2026-11-26', '2026-11-28']]);
    expect(onlyIn(tg, { sd: '2026-11-24', ed: '2026-11-25' }, '2026-11-23')).toEqual([['2026-11-23', '2026-11-23'], ['2026-11-26', '2026-11-28']]);
    expect(onlyIn(tg, tg, '2026-10-14')).toEqual([]);
    expect(runsText([['2026-11-20', '2026-11-20'], ['2026-11-27', '2026-11-28']])).toBe('Nov 20 and Nov 27 – 28');
  });

  test('a special schedule’s blocks are checked once for every date, and a time off on one date stays on that date', () => {
    const morning: Template = { seq: 1, name: 'Morning ice', startTime: '06:00', endTime: '11:00', lessonMinutes: 60, priceMinor: 5000, maxSkaters: 1, iceType: 'PUBLIC', days: [], off: { '2026-12-22': ['07:00'] } };
    const overlapping: Template = { ...morning, seq: 2, name: '', startTime: '10:00', endTime: '17:00' };
    expect(specialProblems([morning, overlapping]))
      .toEqual(['On these dates, Morning ice (6–11 AM) and Block 2 (10 AM–5 PM) overlap in time.']);
    expect(lessonsOn(forDate(morning, '2026-12-21'), 1)).toBe(5);
    expect(lessonsOn(forDate(morning, '2026-12-22'), 2)).toBe(4);
  });
});
