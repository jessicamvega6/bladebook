import { expect, test } from 'vitest';
import { payLink } from './payLinks';

test('each app opens with the coach’s handle and the amount', () => {
  expect(payLink('VENMO', '@dana-skates', 10000, 'USD')).toBe('https://venmo.com/dana-skates?txn=pay&amount=100.00');
  expect(payLink('CASHAPP', '$DanaWhitfield', 2251, 'USD')).toBe('https://cash.app/$DanaWhitfield/22.51');
  expect(payLink('PAYPAL', 'paypal.me/danaskates', 5005, 'USD')).toBe('https://paypal.me/danaskates/50.05');
});

test('PayPal carries the currency when it isn’t US dollars', () => {
  expect(payLink('PAYPAL', 'paypal.me/elise', 11000, 'CAD')).toBe('https://paypal.me/elise/110.00CAD');
});

test('Cash, Other and a missing handle open nothing', () => {
  expect(payLink('CASH', null, 5000, 'USD')).toBeNull();
  expect(payLink('OTHER', null, 5000, 'USD')).toBeNull();
  expect(payLink('VENMO', null, 5000, 'USD')).toBeNull();
});

test('a handle can’t change where the link goes', () => {
  for (const handle of ['@/evil.example/x', '@x?amount=1#', '@https://evil.example', '@a&txn=charge']) {
    const url = new URL(payLink('VENMO', handle, 5000, 'USD')!);
    expect(url.origin).toBe('https://venmo.com');
    expect([...url.searchParams]).toEqual([['txn', 'pay'], ['amount', '50.00']]);
  }
});
