/**
 * Academy Batch 17 Phase 7: the stale-deal refund to the card. A deal paid by card (a deal_charges row, kind
 * 'deal') that goes off the market inside the stale window is refunded to the card, once, instead of settling
 * at 0 on the credit ledger (the ledger debited nothing for it). Pure, with the reads and the Stripe call passed
 * in; the live versions are in src/lib/marketplace/stale-credit-server.ts. Logs carry ids and pence only.
 */

/** The charge row, as far as the decision needs it. */
export interface CardCharge {
  id: string;
  status: string;
  refundedAt: string | null;
  totalPence: number | null;
}

export interface CardRefundDeps {
  /** The deal charge for this member and deal (kind 'deal'), or null when the open was not paid by card. Throws when unreadable. */
  findCharge(userId: string, dealId: string): Promise<CardCharge | null>;
  /** Refunds the whole PaymentIntent with the given idempotency key. Throws on a Stripe error. */
  refund(chargeId: string, key: string): Promise<void>;
  /** Marks the row refunded (reason 'stale'); false on a write error. */
  markRefunded(chargeId: string, atIso: string): Promise<boolean>;
}

/** The Stripe idempotency key: one refund per charge, however often it is retried. */
export const staleRefundKey = (chargeId: string): string => `dealcharge-stale:${chargeId}`;

/** Statuses a stale refund may act on. */
export const REFUNDABLE_STATUSES: ReadonlySet<string> = new Set(['succeeded', 'fulfilled', 'fulfil_failed']);

export type CardOutcome =
  | { kind: 'not_card' }
  | { kind: 'already'; chargeId: string }
  | { kind: 'dry'; chargeId: string; pence: number }
  | { kind: 'refunded'; chargeId: string; pence: number }
  | { kind: 'failed' };

/**
 * Refunds one due card-paid open. The caller has already checked the open is due (staleVerdict).
 * Stripe error: the row is not marked, nothing is stamped, the next run tries again.
 */
export async function refundStaleCard(deps: CardRefundDeps, open: { user_id: string; deal_id: string }, opts: { dry?: boolean; now?: Date } = {}): Promise<CardOutcome> {
  let charge: CardCharge | null;
  try {
    charge = await deps.findCharge(open.user_id, open.deal_id);
  } catch {
    return { kind: 'failed' };
  }
  if (!charge) return { kind: 'not_card' };
  if (charge.refundedAt !== null || !REFUNDABLE_STATUSES.has(charge.status)) return { kind: 'already', chargeId: charge.id };
  const pence = charge.totalPence ?? 0;
  if (opts.dry) return { kind: 'dry', chargeId: charge.id, pence };
  try {
    await deps.refund(charge.id, staleRefundKey(charge.id));
  } catch {
    return { kind: 'failed' };
  }
  if (!(await deps.markRefunded(charge.id, (opts.now ?? new Date()).toISOString()))) return { kind: 'failed' };
  return { kind: 'refunded', chargeId: charge.id, pence };
}
