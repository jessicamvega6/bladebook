// The writes IAM holds to a list of attributes, besides the support ticket's (tenant-roles.ts): built from
// core's write-attribute-lists.json, the one copy, which core.data's local mode also enforces (LocalRolePolicy). A field
// the code writes without its list entry fails the backend tests before any deploy (2026-12-17).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const lists = JSON.parse(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../backend/core/src/main/resources/bladebook/write-attribute-lists.json'), 'utf8',
)) as { coachCode: string[]; consumerInvite: string[]; latePayment: string[] };

/** What `coach-tenant` may write on a `CODE#` item: its fields and the stamped `requestId`. */
export const CODE_WRITE_ATTRIBUTES: readonly string[] = lists.coachCode;

/**
 * What `consumer-invite` may write on a seat or an ended invitation: the read-only copies (ADR-MASTER §8), its own email
 * guards (owner, 2026-11-18) and the stamped `requestId` (Batch 32b). No PutItem or DeleteItem.
 */
export const INVITE_ATTRIBUTES: readonly string[] = lists.consumerInvite;

/**
 * What `sched-late-payment` may name: on a lesson, the fee it adds and the payment status its condition checks (which it
 * never changes) (Batch 38); on a skater's record, the booking block (Batch 39); and the stamped `requestId`. No PutItem or
 * DeleteItem.
 */
export const LATE_PAYMENT_ATTRIBUTES: readonly string[] = lists.latePayment;
