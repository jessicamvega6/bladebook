/**
 * The link that opens a coach's payment app with the amount filled in (Batch 34; Family Pay Buttons.md). BladeBook never
 * moves money: the family confirms in the app. The handle is the coach's own typing, so it is always encoded into a fixed
 * address, never used as one. No note is added (decision 13).
 */
import type { PaidVia } from '../shared/logic/payments';

/** Null for Cash and Other, which open nothing, and for a type with no handle. */
export function payLink(via: PaidVia, handle: string | null, totalMinor: number, currency: string): string | null {
  if (!handle) return null;
  const amount = `${Math.floor(totalMinor / 100)}.${String(totalMinor % 100).padStart(2, '0')}`;
  const name = (prefix: string) => encodeURIComponent(handle.startsWith(prefix) ? handle.slice(prefix.length) : handle);
  switch (via) {
    case 'VENMO': return `https://venmo.com/${name('@')}?txn=pay&amount=${amount}`;
    case 'CASHAPP': return `https://cash.app/$${name('$')}/${amount}`;
    // Without a code PayPal uses the coach's default currency; US dollars need none.
    case 'PAYPAL': return `https://paypal.me/${name('paypal.me/')}/${amount}${currency === 'USD' ? '' : currency}`;
    default: return null;
  }
}
