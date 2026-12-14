/**
 * Academy Batch 17, Phase 4: the charge engine. Pure: every outside thing arrives through ChargeDeps.
 * A paid use is never left without a record, and a row is never marked failed when Stripe might have charged.
 * Logs carry ids and codes only.
 */
import type { DealChargeSettings } from './settings.ts';
import type { PayerDecision } from './payer.ts';
import { chargePrice, formatPounds, idempotencyKey } from './rules.ts';

export type ChargeUse = { kind: 'deal'; dealId: string } | { kind: 'analyser'; propertyKey: string };

export type ChargeStatus = 'pending' | 'requires_action' | 'failed' | 'succeeded' | 'fulfilled' | 'fulfil_failed' | 'refunded' | 'disputed';

export interface ChargeRow {
  id: string;
  userId: string;
  kind: 'deal' | 'analyser';
  status: ChargeStatus;
  totalPence: number;
  netPence: number;
  vatPence: number;
  customerId: string | null;
  paymentMethodId: string | null;
  paymentIntentId: string | null;
  attempt: number;
  failureCode: string | null;
  createdAt: string;
  /** Phase 5: what the charge was for (deal kind: the deal; analyser kind: the property key). */
  dealId?: string | null;
  propertyKey?: string | null;
  alertedAt?: string | null;
}

export type ChargePatch = Partial<{
  status: ChargeStatus;
  paymentIntentId: string | null;
  failureCode: string | null;
  attempt: number;
  chargedAt: string | null;
  refundedAt: string | null;
  fulfilledAt: string | null;
  refundReason: string | null;
  customerId: string | null;
  paymentMethodId: string | null;
}>;

export interface ClaimArgs {
  userId: string;
  use: ChargeUse;
  netPence: number;
  vatPence: number;
  payer: 'academy' | 'intelligence';
  customerId: string;
  paymentMethodId: string;
  cap: number;
}
export type ClaimResult = { ok: true; id: string } | { ok: false; code: 'already'; id: string; status: ChargeStatus } | { ok: false; code: 'cap' };

export interface PaymentRow {
  id: string;
  userId: string;
  amountPence: number;
  paymentIntentId: string;
  paidAt: string;
}

export interface ChargeStore {
  claim(a: ClaimArgs): Promise<ClaimResult>;
  get(id: string): Promise<ChargeRow | null>;
  update(id: string, patch: ChargePatch): Promise<void>;
  /** Writes the member_payments row; a second copy with the same id changes nothing. */
  recordPayment(p: PaymentRow): Promise<void>;
  pendingBefore(iso: string): Promise<ChargeRow[]>;
}

export interface IntentParams {
  amount: number;
  currency: 'gbp';
  customer: string;
  payment_method: string;
  off_session: true;
  confirm: true;
  receipt_email?: string;
  description: string;
  metadata: { kind: 'deal_charge'; charge_id: string; user_id: string };
}
export interface IntentResult {
  id: string;
  status: string;
}

/** An error from Stripe as far as this engine cares. */
export interface StripeFailure {
  type?: string;
  code?: string | null;
  declineCode?: string | null;
  paymentIntentId?: string | null;
}

export interface ChargeDeps {
  store: ChargeStore;
  settings(): Promise<DealChargeSettings>;
  dealLive(dealId: string): Promise<boolean>;
  decidePayer(userId: string): Promise<PayerDecision>;
  receiptEmail(userId: string): Promise<string | null>;
  createIntent(p: IntentParams, idempotencyKey: string): Promise<IntentResult>;
  cancelIntent(id: string): Promise<void>;
  /** Maps a thrown error to what is known about it. */
  describeError(err: unknown): StripeFailure;
  now(): Date;
  log(msg: string): void;
}

export type ChargeOutcome =
  | { code: 'off' }
  | { code: 'deal_gone' }
  | { code: 'needs_card'; reason: 'none' | 'expired' | 'not_usable'; target: 'academy' | 'intelligence' }
  | { code: 'already'; id: string; status: ChargeStatus }
  | { code: 'cap'; cap: number }
  | { code: 'charged'; id: string }
  | { code: 'declined'; id: string; failure: string }
  | { code: 'pending'; id: string };

/** Stripe error codes that mean the card, not Stripe, said no. */
const CARD_ERROR_TYPES = new Set(['StripeCardError', 'card_error']);

export function describeIntent(kind: 'deal' | 'analyser', vatPence: number): string {
  const base = kind === 'deal' ? 'Stayful Intelligence deal report' : 'Stayful Intelligence deal analysis';
  return vatPence > 0 ? `${base} (includes ${formatPounds(vatPence)} VAT)` : base;
}

const SETTLEABLE: ReadonlySet<ChargeStatus> = new Set(['pending', 'requires_action', 'failed']);

/**
 * A payment that Stripe reports as taken: row succeeded (never a downgrade of fulfilled, refunded and the rest),
 * payment recorded once. Shared by the charge, the webhook and the reconcile cron.
 */
export async function settleSucceeded(store: ChargeStore, row: ChargeRow, pi: { id: string; amount: number }, now: Date): Promise<'settled' | 'unchanged'> {
  const iso = now.toISOString();
  let result: 'settled' | 'unchanged' = 'unchanged';
  if (SETTLEABLE.has(row.status)) {
    await store.update(row.id, { status: 'succeeded', paymentIntentId: pi.id, failureCode: null, chargedAt: iso });
    result = 'settled';
  } else if (!row.paymentIntentId) {
    await store.update(row.id, { paymentIntentId: pi.id });
  }
  if (result === 'settled' || row.status === 'succeeded' || row.status === 'fulfilled' || row.status === 'fulfil_failed') {
    await store.recordPayment({ id: `pi:${pi.id}`, userId: row.userId, amountPence: pi.amount, paymentIntentId: pi.id, paidAt: iso });
  }
  return result;
}

/** Steps (f): one attempt on a claimed row. */
async function attempt(row: ChargeRow, kind: 'deal' | 'analyser', deps: ChargeDeps): Promise<ChargeOutcome> {
  const { store } = deps;
  if (!row.customerId || !row.paymentMethodId) {
    await store.update(row.id, { status: 'failed', failureCode: 'no_card' });
    return { code: 'declined', id: row.id, failure: 'no_card' };
  }
  const email = await deps.receiptEmail(row.userId).catch(() => null);
  const params: IntentParams = {
    amount: row.totalPence,
    currency: 'gbp',
    customer: row.customerId,
    payment_method: row.paymentMethodId,
    off_session: true,
    confirm: true,
    ...(email ? { receipt_email: email } : {}),
    description: describeIntent(kind, row.vatPence),
    metadata: { kind: 'deal_charge', charge_id: row.id, user_id: row.userId },
  };
  try {
    const pi = await deps.createIntent(params, idempotencyKey(row.id, row.attempt));
    if (pi.status === 'succeeded') {
      await settleSucceeded(store, row, { id: pi.id, amount: row.totalPence }, deps.now());
      return { code: 'charged', id: row.id };
    }
    if (pi.status === 'requires_action' || pi.status === 'requires_payment_method' || pi.status === 'canceled') {
      const failure = pi.status === 'requires_payment_method' ? 'card_declined' : pi.status === 'canceled' ? 'canceled' : 'authentication_required';
      await deps.cancelIntent(pi.id).catch(() => {});
      await store.update(row.id, { status: 'failed', failureCode: failure, paymentIntentId: pi.id });
      return { code: 'declined', id: row.id, failure };
    }
    // processing or anything else: the money may be on its way; the cron settles it.
    await store.update(row.id, { status: 'pending', failureCode: 'unclear', paymentIntentId: pi.id });
    return { code: 'pending', id: row.id };
  } catch (err) {
    const f = deps.describeError(err);
    if (f.code === 'authentication_required') {
      if (f.paymentIntentId) await deps.cancelIntent(f.paymentIntentId).catch(() => {});
      await store.update(row.id, { status: 'failed', failureCode: 'authentication_required', ...(f.paymentIntentId ? { paymentIntentId: f.paymentIntentId } : {}) });
      return { code: 'declined', id: row.id, failure: 'authentication_required' };
    }
    if (f.type && CARD_ERROR_TYPES.has(f.type)) {
      const failure = f.code ?? f.declineCode ?? 'card_declined';
      await store.update(row.id, { status: 'failed', failureCode: failure, ...(f.paymentIntentId ? { paymentIntentId: f.paymentIntentId } : {}) });
      return { code: 'declined', id: row.id, failure };
    }
    deps.log(`deal charge ${row.id}: unclear Stripe error ${f.type ?? 'unknown'}`);
    await store.update(row.id, { status: 'pending', failureCode: 'unclear' });
    return { code: 'pending', id: row.id };
  }
}

export async function chargeUse(userId: string, use: ChargeUse, deps: ChargeDeps): Promise<ChargeOutcome> {
  const settings = await deps.settings();
  if (!settings.enabled) return { code: 'off' };
  if (use.kind === 'deal' && !(await deps.dealLive(use.dealId))) return { code: 'deal_gone' };

  const payer = await deps.decidePayer(userId);
  if (payer.kind === 'needs_card') return { code: 'needs_card', reason: payer.reason, target: payer.target };

  const price = chargePrice(settings);
  const claim = await deps.store.claim({
    userId,
    use,
    netPence: price.netPence,
    vatPence: price.vatPence,
    payer: payer.kind,
    customerId: payer.customerId,
    paymentMethodId: payer.paymentMethodId,
    cap: settings.dailyCap,
  });
  if (!claim.ok) {
    if (claim.code === 'already') return { code: 'already', id: claim.id, status: claim.status };
    return { code: 'cap', cap: settings.dailyCap };
  }
  const row = await deps.store.get(claim.id);
  if (!row) return { code: 'pending', id: claim.id };
  return attempt(row, use.kind, deps);
}

/** A failed row after a card update: a new attempt, a new idempotency key, the same row. */
export async function retryCharge(chargeId: string, deps: ChargeDeps): Promise<ChargeOutcome> {
  const settings = await deps.settings();
  if (!settings.enabled) return { code: 'off' };
  const row = await deps.store.get(chargeId);
  if (!row || row.status !== 'failed') return { code: 'already', id: chargeId, status: row?.status ?? 'failed' };
  const payer = await deps.decidePayer(row.userId);
  if (payer.kind === 'needs_card') return { code: 'needs_card', reason: payer.reason, target: payer.target };
  const next = row.attempt + 1;
  await deps.store.update(row.id, { status: 'pending', failureCode: null, attempt: next, customerId: payer.customerId, paymentMethodId: payer.paymentMethodId });
  const fresh: ChargeRow = { ...row, status: 'pending', failureCode: null, attempt: next, customerId: payer.customerId, paymentMethodId: payer.paymentMethodId };
  return attempt(fresh, row.kind, deps);
}

/** Webhook helpers (all keyed on the charge id in the PaymentIntent's metadata). */
export async function webhookPaid(store: ChargeStore, chargeId: string, pi: { id: string; amount: number }, now: Date): Promise<string> {
  const row = await store.get(chargeId);
  if (!row) return 'no charge row';
  const r = await settleSucceeded(store, row, pi, now);
  return r === 'settled' ? 'deal charge succeeded' : `deal charge already ${row.status}`;
}

export async function webhookFailed(store: ChargeStore, chargeId: string, code: string): Promise<string> {
  const row = await store.get(chargeId);
  if (!row) return 'no charge row';
  if (row.status !== 'pending') return `deal charge stays ${row.status}`;
  await store.update(row.id, { status: 'failed', failureCode: code });
  return 'deal charge failed';
}

export async function webhookRefunded(store: ChargeStore, chargeId: string, now: Date): Promise<string> {
  const row = await store.get(chargeId);
  if (!row) return 'no charge row';
  if (row.status === 'refunded') return 'deal charge already refunded';
  await store.update(row.id, { status: 'refunded', refundedAt: now.toISOString() });
  return 'deal charge refunded';
}

export async function webhookDisputed(store: ChargeStore, chargeId: string, onDisputed?: (chargeId: string) => Promise<void>): Promise<string> {
  const row = await store.get(chargeId);
  if (!row) return 'no charge row';
  if (row.status === 'refunded' || row.status === 'disputed') return `deal charge stays ${row.status}`;
  await store.update(row.id, { status: 'disputed' });
  // The alert goes out once: only the call that changed the row sends it. A failed alert never fails the webhook.
  if (onDisputed) await onDisputed(row.id).catch(() => {});
  return 'deal charge disputed';
}
