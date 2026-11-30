import { blockPrice, type AdAccountState } from './rules.ts';
import type { AdReportSettings } from './settings.ts';
import type { AdReportStore } from './store.ts';

/**
 * Batch 69, Phase 3: the Stripe side of ad reports as rules over injected
 * dependencies, so it runs under `node --test`. Live wiring: stripe-server.ts.
 *
 *   startCardSetup   a Stripe Checkout page that saves a card (mode setup)
 *   chargeNextBlock  one prepaid block, off-session, from the saved card
 *   onCardUpdated    a new card pays an outstanding block, then held reports run
 *   switchOn / Off   the member's switch
 *
 * A block payment carries ONLY these metadata keys: kind, user_id, block_no,
 * block_id, size. Never a landlord, a lead or an address. Nothing here logs a
 * lead; no function throws (a failure is an outcome).
 */

export const BLOCK_METADATA_KEYS = ['kind', 'user_id', 'block_no', 'block_id', 'size'] as const;
export const DEFAULT_CARD_RETURN = '/leads/ads/reports';

/** What the rules need of a PaymentIntent. */
export interface IntentLike {
  id: string;
  status: string;
  amount?: number | null;
  amount_received?: number | null;
  currency?: string | null;
  created?: number | null;
  metadata?: Record<string, string | null | undefined> | null;
}

export interface AdBillingProfile {
  email: string | null;
  stripeCustomerId: string | null;
  defaultPaymentMethodId: string | null;
  /** isPaid(profile): a paying member, not a trial. */
  paid: boolean;
}

export interface IntentParams {
  amountPence: number;
  customerId: string;
  paymentMethodId: string;
  description: string;
  metadata: Record<string, string>;
  idempotencyKey: string;
}

export interface StripeCoreDeps {
  store: Pick<AdReportStore, 'blockOpen' | 'blockPaid' | 'blockFailed' | 'account' | 'upsertAccount' | 'hasUnpaidBlock'>;
  settings(): Promise<Pick<AdReportSettings, 'blockSize' | 'pricePence'>>;
  stripeTax: boolean;
  profile(ownerId: string): Promise<AdBillingProfile | null>;
  createIntent(p: IntentParams): Promise<IntentLike>;
  /** Total paid (idempotent on the Stripe id). */
  recordPayment(pi: IntentLike, ownerId: string): Promise<unknown>;
  sendReceipt(ownerId: string, p: { size: number; amountPence: number }): Promise<unknown>;
  /** Phase 6's alerts; called once per decline run. */
  onDeclined(ownerId: string, blockNo: number, opts: { disputed: boolean }): Promise<unknown>;
  /** Phase 6: run the held reports, oldest first. */
  drainHeld(ownerId: string): Promise<unknown>;
  recordActivity(ownerId: string, kind: 'ad_reports_switched_on', dedupeKey: string): Promise<unknown>;
  adminDisputeEmail(ownerId: string, blockNo: number): Promise<unknown>;
  createSetupSession(p: { ownerId: string; returnPath: string }): Promise<string | null>;
  now(): Date;
}

export type ChargeOutcome = 'paid' | 'declined' | 'plan_ended' | 'in_flight' | 'error';
export interface ChargeResult {
  outcome: ChargeOutcome;
  /** The decline code when declined ('no_card' for a missing card). */
  code?: string;
}

/** A relative path on this site only, else the default. */
export function safeReturnPath(p: string | null | undefined): string {
  return typeof p === 'string' && /^\/(?!\/)[^\s\\]*$/.test(p) ? p : DEFAULT_CARD_RETURN;
}

export async function startCardSetup(ownerId: string, returnPath: string, deps: StripeCoreDeps): Promise<{ url: string } | null> {
  try {
    const url = await deps.createSetupSession({ ownerId, returnPath: safeReturnPath(returnPath) });
    return url ? { url } : null;
  } catch (err) {
    console.warn('[ad-reports] card setup failed:', (err as { code?: string }).code ?? 'error');
    return null;
  }
}

function stripeCode(err: unknown): string {
  const e = err as { code?: unknown; decline_code?: unknown; raw?: { code?: unknown } } | null;
  const c = e?.code ?? e?.raw?.code ?? e?.decline_code;
  return typeof c === 'string' && c ? c.slice(0, 80) : 'error';
}

/** The block was paid (our own charge or the webhook's copy): once only, so a repeat sends no second receipt. */
export async function applyBlockPaid(
  deps: Pick<StripeCoreDeps, 'store' | 'recordPayment' | 'sendReceipt'>,
  p: { ownerId: string; blockId: string; pi: IntentLike; size: number },
): Promise<{ applied: boolean }> {
  const { applied } = await deps.store.blockPaid(p.blockId, p.pi.id);
  await deps.recordPayment(p.pi, p.ownerId);
  if (applied) {
    const amountPence = Math.round(Number(p.pi.amount_received ?? p.pi.amount ?? 0));
    await deps.sendReceipt(p.ownerId, { size: p.size, amountPence });
  }
  return { applied };
}

/** A declined (or disputed) block payment: the decline hook fires on the first failure only; a dispute always (once applied). */
export async function applyBlockFailed(
  deps: Pick<StripeCoreDeps, 'store' | 'onDeclined' | 'adminDisputeEmail'>,
  p: { ownerId: string; blockId: string; blockNo: number; code: string; disputed?: boolean },
): Promise<{ applied: boolean; firstFailure: boolean }> {
  const disputed = p.disputed === true;
  const r = await deps.store.blockFailed(p.blockId, p.code, disputed);
  if (disputed) {
    if (r.applied) {
      await deps.onDeclined(p.ownerId, p.blockNo, { disputed: true });
      await deps.adminDisputeEmail(p.ownerId, p.blockNo);
    }
  } else if (r.firstFailure) {
    await deps.onDeclined(p.ownerId, p.blockNo, { disputed: false });
  }
  return r;
}

/** Charges the next prepaid block from the saved card. Never throws. */
export async function chargeNextBlock(ownerId: string, deps: StripeCoreDeps): Promise<ChargeResult> {
  try {
    const profile = await deps.profile(ownerId);
    if (!profile || !profile.paid) {
      const acct = await deps.store.account(ownerId);
      if (acct?.state === 'active') await deps.store.upsertAccount(ownerId, { state: 'plan_ended' });
      return { outcome: 'plan_ended' };
    }
    const settings = await deps.settings();
    const price = blockPrice(settings, deps.stripeTax);
    const size = settings.blockSize;
    const block = await deps.store.blockOpen(ownerId, size, price.pricePence, price.vatPence);
    // Another attempt is running (or the block is already being paid): never a second PaymentIntent.
    if (block.inFlight) return { outcome: 'in_flight' };
    const fail = async (code: string): Promise<ChargeResult> => {
      await applyBlockFailed(deps, { ownerId, blockId: block.blockId, blockNo: block.blockNo, code });
      return { outcome: 'declined', code };
    };
    if (!profile.stripeCustomerId || !profile.defaultPaymentMethodId) return fail('no_card');

    let pi: IntentLike;
    try {
      pi = await deps.createIntent({
        amountPence: price.amountPence,
        customerId: profile.stripeCustomerId,
        paymentMethodId: profile.defaultPaymentMethodId,
        description: `Stayful ad reports: ${size} reports`,
        metadata: {
          kind: 'ad_report_block',
          user_id: ownerId,
          block_no: String(block.blockNo),
          block_id: block.blockId,
          size: String(size),
        },
        idempotencyKey: `adblock:${ownerId}:${block.blockNo}:${block.attempt}`,
      });
    } catch (err) {
      return fail(stripeCode(err));
    }
    if (pi.status === 'succeeded') {
      await applyBlockPaid(deps, { ownerId, blockId: block.blockId, pi, size });
      return { outcome: 'paid' };
    }
    return fail(pi.status === 'requires_action' ? 'authentication_required' : `status_${pi.status}`.slice(0, 80));
  } catch (err) {
    console.error('[ad-reports] charge failed:', (err as { code?: string }).code ?? 'error');
    return { outcome: 'error' };
  }
}

export type CardUpdatedOutcome = 'skipped' | 'paid' | 'declined' | 'plan_ended' | 'in_flight' | 'error';

/** A new or updated card: pay what is owed, and on success run the held reports. Never throws. */
export async function onCardUpdated(ownerId: string, deps: StripeCoreDeps): Promise<{ outcome: CardUpdatedOutcome }> {
  try {
    const acct = await deps.store.account(ownerId);
    if (!acct) return { outcome: 'skipped' };
    const failedState = acct.state === 'payment_failed' || acct.state === 'contact_only';
    if (!failedState && !(acct.switchedOn && (await deps.store.hasUnpaidBlock(ownerId)))) return { outcome: 'skipped' };
    const r = await chargeNextBlock(ownerId, deps);
    if (r.outcome === 'paid') {
      await deps.drainHeld(ownerId);
      return { outcome: 'paid' };
    }
    return { outcome: r.outcome };
  } catch (err) {
    console.error('[ad-reports] card update failed:', (err as { code?: string }).code ?? 'error');
    return { outcome: 'error' };
  }
}

export type SwitchOutcome = 'on' | 'not_paid' | 'needs_card' | 'error';

export async function switchOn(ownerId: string, deps: StripeCoreDeps): Promise<{ outcome: SwitchOutcome; charge?: ChargeResult }> {
  try {
    const profile = await deps.profile(ownerId);
    if (!profile || !profile.paid) return { outcome: 'not_paid' };
    if (!profile.defaultPaymentMethodId) return { outcome: 'needs_card' };
    const acct = await deps.store.account(ownerId);
    const keep: AdAccountState[] = ['active', 'payment_failed', 'contact_only'];
    const state: AdAccountState = acct && keep.includes(acct.state) ? acct.state : 'active';
    await deps.store.upsertAccount(ownerId, { switchedOn: true, state });
    await deps.recordActivity(ownerId, 'ad_reports_switched_on', `ad_reports_on:${ownerId}:${deps.now().toISOString().slice(0, 10)}`);
    const available = acct ? acct.slotsPaid - acct.slotsUsed - acct.slotsReserved : 0;
    if (available <= 0 && (acct?.slotsPaid ?? 0) === 0) return { outcome: 'on', charge: await chargeNextBlock(ownerId, deps) };
    return { outcome: 'on' };
  } catch (err) {
    console.error('[ad-reports] switch on failed:', (err as { code?: string }).code ?? 'error');
    return { outcome: 'error' };
  }
}

/** Off: slots are kept, ad-coded leads are held. */
export async function switchOff(ownerId: string, deps: Pick<StripeCoreDeps, 'store'>): Promise<{ outcome: 'off' | 'error' }> {
  try {
    await deps.store.upsertAccount(ownerId, { switchedOn: false, state: 'off' });
    return { outcome: 'off' };
  } catch (err) {
    console.error('[ad-reports] switch off failed:', (err as { code?: string }).code ?? 'error');
    return { outcome: 'error' };
  }
}
