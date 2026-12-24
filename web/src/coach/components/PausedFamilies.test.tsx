import { expect, test } from 'vitest';
import { pauseNote } from './PausedFamilies';

test('the note is only for a pause whose lessons were cancelled', () => {
  expect(pauseNote(null)).toBeNull();
  expect(pauseNote({ paused: false, skaters: ['Mia R.'], lessonsCancelled: false })).toBeNull();
  expect(pauseNote({ paused: true, skaters: ['Mia R.', 'Ava R.'], lessonsCancelled: true })).toBe('Booking for Mia R. and Ava R. is paused again. '
    + 'Undo doesn’t bring back the lessons you cancelled. Any recurring lessons will need to be booked again.');
});
