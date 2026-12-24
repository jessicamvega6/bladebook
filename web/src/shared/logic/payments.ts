/** How a lesson was paid, as both websites name it. */
import { shortDate } from './schedule';

export type PaidVia = 'CASH' | 'CASHAPP' | 'VENMO' | 'PAYPAL' | 'OTHER';

export const VIA: Record<PaidVia, string> = { CASH: 'Cash', CASHAPP: 'Cash App', VENMO: 'Venmo', PAYPAL: 'PayPal', OTHER: 'Other' };

/** A family's report that it paid (Batch 34): with what, and when it said so. */
export interface PaymentReport { via: PaidVia; at: string }

/** "Venmo · Oct 14", with the date where the reader is. */
export function reportText(report: PaymentReport): string {
  const at = new Date(report.at);
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  return `${VIA[report.via]} · ${shortDate(day)}`;
}
