import { describe, expect, test } from 'vitest';
import { formatPhone } from './phone';

describe('formatPhone', () => {
  test('a 10-digit number takes the one shape, however it was typed', () => {
    expect(formatPhone('2055550142')).toBe('(205) 555-0142');
    expect(formatPhone('205.555.0142')).toBe('(205) 555-0142');
    expect(formatPhone('205-555-0142')).toBe('(205) 555-0142');
    expect(formatPhone(' (205)555 0142 ')).toBe('(205) 555-0142');
  });

  test('the country code 1 is dropped, with or without a +', () => {
    expect(formatPhone('+1 205 555 0142')).toBe('(205) 555-0142');
    expect(formatPhone('12055550142')).toBe('(205) 555-0142');
    expect(formatPhone('1-205-555-0142')).toBe('(205) 555-0142');
  });

  test('an already tidy number stays the same', () => {
    expect(formatPhone('(205) 555-0142')).toBe('(205) 555-0142');
  });

  test('anything else comes back as typed, so the form can say what is wrong', () => {
    expect(formatPhone('+44 20 7946 0958')).toBe('+44 20 7946 0958');
    expect(formatPhone('555-0142')).toBe('555-0142');
    expect(formatPhone('205555014299')).toBe('205555014299');
    expect(formatPhone('205-555-O142')).toBe('205-555-O142');
    expect(formatPhone('')).toBe('');
  });
});
