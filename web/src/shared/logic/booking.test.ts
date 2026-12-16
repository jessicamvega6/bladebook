import { describe, expect, test } from 'vitest';
import {
  UNAVAILABLE, blockLabel, blockRuns, byCoach, clamp, clashList, clashWith, duration, inWindow, newKey, overlaps, slotState, sortPicks,
  windowMonths, type Held, type Pick,
} from './booking';

const pick = (coachId: string, date: string, startTime: string): Pick => ({
  coachId, coachFirstName: coachId === 'ben' ? 'Ben' : 'Dana', date, startTime, endTime: startTime, durationMinutes: 30, priceMinor: 5000,
});

describe('the booking window', () => {
  test('the owner’s example: April 24 shows April, May and June', () => {
    expect(windowMonths('2027-04-24', '2027-06-30')).toEqual(['2027-04', '2027-05', '2027-06']);
  });

  test('across the new year', () => {
    expect(windowMonths('2026-11-10', '2027-01-31')).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  test('the edges are inside; a date past them is clamped back (B5)', () => {
    expect(inWindow('2026-11-10', '2026-11-10', '2027-01-31')).toBe(true);
    expect(inWindow('2027-01-31', '2026-11-10', '2027-01-31')).toBe(true);
    expect(inWindow('2026-11-09', '2026-11-10', '2027-01-31')).toBe(false);
    expect(inWindow('2027-02-01', '2026-11-10', '2027-01-31')).toBe(false);
    expect(clamp('2026-11-03', '2026-11-10', '2027-01-31')).toBe('2026-11-10');
    expect(clamp('2027-02-07', '2026-11-10', '2027-01-31')).toBe('2027-01-31');
    expect(clamp('2026-12-25', '2026-11-10', '2027-01-31')).toBe('2026-12-25');
  });
});

test('an unnamed block is labelled from its number (S2)', () => {
  expect(blockLabel('Morning ice', 1)).toBe('Morning ice');
  expect(blockLabel(null, 3)).toBe('Block 3');
  expect(blockLabel('  ', 2)).toBe('Block 2');
});

describe('a time’s state on the day view', () => {
  test('anything started is past, booked or not', () => {
    expect(slotState({ free: true, started: true }, false, false)).toBe('past');
    expect(slotState({ free: false, started: true }, false, true)).toBe('past');
  });

  test('the family’s own lesson, someone else’s, a pick and an open time', () => {
    expect(slotState({ free: false, started: false }, false, true)).toBe('yours');
    expect(slotState({ free: false, started: false }, false, false)).toBe('taken');
    expect(slotState({ free: true, started: false }, true, false)).toBe('picked');
    expect(slotState({ free: true, started: false }, false, false)).toBe('open');
  });
});

test('picks are sorted and grouped by coach, never totalled across coaches', () => {
  const picks = [pick('ben', '2026-11-17', '07:00'), pick('dana', '2026-11-16', '06:30'), pick('dana', '2026-11-16', '06:00')];
  expect(sortPicks(picks).map((pick) => pick.startTime)).toEqual(['06:00', '06:30', '07:00']);
  const groups = byCoach(picks);
  expect(groups.map((group) => group.coachFirstName)).toEqual(['Dana', 'Ben']);
  expect(groups[0]!.picks).toHaveLength(2);
});

test('lengths read as people say them', () => {
  expect(duration(30)).toBe('30 min');
  expect(duration(60)).toBe('1 hr');
  expect(duration(90)).toBe('1 hr 30 min');
});

test('the day’s times split into runs of one block', () => {
  const time = (blockSeq: number, startTime: string) => ({ blockSeq, startTime, endTime: startTime });
  expect(blockRuns([time(1, '06:00'), time(1, '06:30'), time(2, '16:00')]).map((run) => run.length)).toEqual([2, 1]);
});

test('every request gets its own key', () => {
  expect(newKey()).not.toBe(newKey());
});

test('one message for every date that couldn’t be booked (B1)', () => {
  expect(UNAVAILABLE).toBe('That time was taken or no longer exists.');
});

describe('clashes across coaches (ADR-025 d5, amended 2026-11-30; B7)', () => {
  const lesson = (coachId: string, date: string, startTime: string, durationMinutes = 60): Held =>
    ({ coachId, coachFirstName: coachId === 'ben' ? 'Ben' : 'Dana', date, startTime, durationMinutes });
  const at = (pick: Pick, startTime: string, durationMinutes = 30): Pick => ({ ...pick, startTime, durationMinutes });

  test('any overlap clashes; lessons that only touch don’t', () => {
    expect(overlaps('07:30', 60, '08:00', 30)).toBe(true);
    expect(overlaps('08:00', 30, '07:30', 60)).toBe(true);
    expect(overlaps('08:00', 30, '08:00', 30)).toBe(true);
    expect(overlaps('07:00', 60, '08:00', 30)).toBe(false);
    expect(overlaps('08:30', 30, '08:00', 30)).toBe(false);
  });

  test('a time is marked by the skater’s lesson with another coach first, then a pick with another coach', () => {
    const lessons = [lesson('ben', '2026-11-18', '07:30')];
    const picks = [at(pick('ben', '2026-11-18', '07:30'), '07:30', 60)];
    expect(clashWith('dana', '2026-11-18', '08:00', 30, lessons, picks)).toEqual({ coachFirstName: 'Ben', startTime: '07:30', booked: true });
    expect(clashWith('dana', '2026-11-18', '08:00', 30, [], picks)).toEqual({ coachFirstName: 'Ben', startTime: '07:30', booked: false });
  });

  test('the same coach, another day, or a time that only touches is no clash', () => {
    const lessons = [lesson('dana', '2026-11-18', '07:30'), lesson('ben', '2026-11-19', '08:00'), lesson('ben', '2026-11-18', '07:00')];
    expect(clashWith('dana', '2026-11-18', '08:00', 30, lessons, [pick('dana', '2026-11-18', '08:00')])).toBeNull();
  });

  test('every clashing date of a series is listed, each pair once, in date order', () => {
    const lessons = [lesson('ben', '2026-12-02', '07:30'), lesson('ben', '2026-11-25', '07:30')];
    const occ = [pick('dana', '2026-11-18', '08:00'), pick('dana', '2026-11-25', '08:00'), pick('dana', '2026-12-02', '08:00'),
      at(pick('ben', '2026-11-18', '07:30'), '07:30', 60)];
    expect(clashList(occ, lessons)).toEqual([
      { date: '2026-11-18', a: { coachFirstName: 'Dana', startTime: '08:00' }, b: { coachFirstName: 'Ben', startTime: '07:30', booked: false } },
      { date: '2026-11-25', a: { coachFirstName: 'Dana', startTime: '08:00' }, b: { coachFirstName: 'Ben', startTime: '07:30', booked: true } },
      { date: '2026-12-02', a: { coachFirstName: 'Dana', startTime: '08:00' }, b: { coachFirstName: 'Ben', startTime: '07:30', booked: true } },
    ]);
  });

  test('nothing overlapping lists nothing', () => {
    expect(clashList([pick('dana', '2026-11-18', '08:00')], [lesson('ben', '2026-11-18', '07:00')])).toEqual([]);
  });
});
