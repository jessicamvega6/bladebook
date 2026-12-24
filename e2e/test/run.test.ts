import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addDays, checkRunId, lessonDay, lessonDays, newPassword, newRunId, people, todayIn } from '../lib/run.ts';

describe('a run\'s id and addresses', () => {
  test('a new id is lowercase letters and digits, and differs each time', () => {
    const first = newRunId(), second = newRunId();
    assert.match(first, /^r[a-z0-9]{8,23}$/);
    assert.notEqual(first, second);
    assert.equal(checkRunId(first), first);
  });
  test('an id with anything else in it is refused', () => {
    for (const bad of ['', 'ab', 'Run1', 'r1+x', 'r1@evil.test', 'r1 x', 'r'.repeat(25)]) assert.throws(() => checkRunId(bad), /run id/, bad);
  });
  test('every address carries the id and is on the test domain', () => {
    const cast = people('r1abc', 'e2e.dev.bladebook.org');
    assert.equal(cast.lena.email, 'r1abc-coach-login@e2e.dev.bladebook.org');
    assert.equal(cast.theo.email, 'r1abc-coach-biz@e2e.dev.bladebook.org');
    assert.equal(cast.theo.businessEmail, 'r1abc-coach-biz-reply@e2e.dev.bladebook.org');
    assert.equal(cast.pat.email, 'r1abc-guardian@e2e.dev.bladebook.org');
    assert.equal(cast.sky.email, 'r1abc-adult@e2e.dev.bladebook.org');
  });
  test('every phone number is in 555-01xx', () => {
    const cast = people('r1abc', 'e2e.dev.bladebook.org');
    for (const phone of [cast.lena.phone, cast.theo.phone, cast.pat.phone, cast.sky.phone]) assert.match(phone, /^\d{3}55501\d{2}$/);
    assert.equal(new Set([cast.lena.phone, cast.theo.phone, cast.pat.phone, cast.sky.phone]).size, 4);
  });
});

describe('the run\'s password', () => {
  test('meets the user pool\'s five rules, every time', () => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const password = newPassword();
      assert.ok(password.length >= 8, password.length.toString());
      assert.match(password, /[A-Z]/);
      assert.match(password, /[a-z]/);
      assert.match(password, /[0-9]/);
      assert.match(password, /[!#%*+=?]/);
    }
    assert.notEqual(newPassword(), newPassword());
  });
});

describe('the run\'s lesson dates', () => {
  test('a date in each form the websites show', () => {
    assert.deepEqual(lessonDay('2026-12-23'), {
      iso: '2026-12-23', weekday: 3, short: 'Wed', long: 'Wednesday, December 23', medium: 'Wed, Dec 23', monthDay: 'Dec 23', month: '2026-12',
    });
    assert.equal(lessonDay('2027-01-03').long, 'Sunday, January 3');
    assert.throws(() => lessonDay('2026-02-30'), /isn't a date/);
  });
  test('today is the coach\'s day, not UTC\'s', () => {
    // 03:30 UTC on the 21st is still the 20th in Chicago.
    assert.equal(todayIn('America/Chicago', new Date('2026-12-21T03:30:00Z')), '2026-12-20');
    assert.equal(todayIn('America/Chicago', new Date('2026-12-21T16:00:00Z')), '2026-12-21');
  });
  test('adding days crosses months and years', () => {
    assert.equal(addDays('2026-12-30', 3), '2027-01-02');
    assert.equal(addDays('2027-02-27', 2), '2027-03-01');
  });
  test('the lesson is three days out and the block moves to the day after', () => {
    const days = lessonDays(new Date('2026-12-21T16:00:00Z'));
    assert.equal(days.lesson.iso, '2026-12-24');
    assert.equal(days.movedTo.iso, '2026-12-25');
    assert.notEqual(days.lesson.weekday, days.movedTo.weekday);
  });
  test('a 6:00 AM lesson that day is always more than 24 hours away, even at 11:59 PM', () => {
    const lateEvening = new Date('2026-12-22T05:59:00Z'); // 11:59 PM on the 21st in Chicago
    const days = lessonDays(lateEvening);
    assert.equal(days.lesson.iso, '2026-12-24');
    const lessonStarts = Date.parse('2026-12-24T12:00:00Z'); // 6:00 AM Central Standard Time
    assert.ok(lessonStarts - lateEvening.getTime() > 24 * 3_600_000);
  });
});
