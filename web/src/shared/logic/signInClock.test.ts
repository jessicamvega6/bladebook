import { expect, test } from 'vitest';
import { minutesLeft, signInStage } from './signInClock';

const AT = Date.UTC(2026, 11, 1, 14, 0, 0);
const min = (m: number) => AT + m * 60_000;

test('fine until 55 minutes, then the warning, then over at 60', () => {
  expect(signInStage(AT, AT)).toBe('fine');
  expect(signInStage(AT, min(55) - 1)).toBe('fine');
  expect(signInStage(AT, min(55))).toBe('warn');
  expect(signInStage(AT, min(60) - 1)).toBe('warn');
  expect(signInStage(AT, min(60))).toBe('over');
  expect(signInStage(AT, min(240))).toBe('over');
});

test('minutes left round up and stop at 0', () => {
  expect(minutesLeft(AT, min(55))).toBe(5);
  expect(minutesLeft(AT, min(55) + 1)).toBe(5);
  expect(minutesLeft(AT, min(59) + 1)).toBe(1);
  expect(minutesLeft(AT, min(60))).toBe(0);
  expect(minutesLeft(AT, min(90))).toBe(0);
});
