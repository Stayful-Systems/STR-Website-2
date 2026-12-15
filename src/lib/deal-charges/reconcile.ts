/**
 * Academy Batch 17, Phase 4: settles deal charge rows left 'pending' (an unclear Stripe error, a lost response).
 * Pure: Stripe and the database come in through deps. `dry` lists and writes nothing. Logs carry ids and codes only.
 * Fulfilment is added by Phase 5.
 */
import { settleSucceeded, type ChargeRow, type ChargeStore } from './charge-core.ts';

export const RECONCILE_AFTER_MS = 10 * 60 * 1000;
export const NOT_CHARGED_AFTER_MS = 30 * 60 * 1000;

export interface FoundIntent {
  id: string;
  status: string;
  amount: number;
}

export interface ReconcileDeps {
  store: ChargeStore;
  /** The PaymentIntents whose metadata.charge_id is this id (newest first). */
  findIntents(chargeId: string): Promise<FoundIntent[]>;
  now(): Date;
  log(msg: string): void;
}

export type ReconcileAction = 'succeeded' | 'failed_declined' | 'failed_not_charged' | 'waiting';
export interface ReconcileItem {
  id: string;
  action: ReconcileAction;
}
export interface ReconcileResult {
  dry: boolean;
  checked: number;
  items: ReconcileItem[];
  errors: number;
}

export function decideRow(row: ChargeRow, intents: FoundIntent[], now: Date): ReconcileAction {
  if (intents.some((i) => i.status === 'succeeded')) return 'succeeded';
  const live = intents.filter((i) => i.status !== 'requires_payment_method' && i.status !== 'canceled');
  if (live.length > 0) return 'waiting';
  if (intents.length > 0) return 'failed_declined';
  return now.getTime() - new Date(row.createdAt).getTime() > NOT_CHARGED_AFTER_MS ? 'failed_not_charged' : 'waiting';
}

export async function runReconcile(deps: ReconcileDeps, opts: { dry: boolean }): Promise<ReconcileResult> {
  const now = deps.now();
  const rows = await deps.store.pendingBefore(new Date(now.getTime() - RECONCILE_AFTER_MS).toISOString());
  const result: ReconcileResult = { dry: opts.dry, checked: rows.length, items: [], errors: 0 };
  for (const row of rows) {
    try {
      const intents = await deps.findIntents(row.id);
      const action = decideRow(row, intents, now);
      result.items.push({ id: row.id, action });
      if (opts.dry || action === 'waiting') continue;
      if (action === 'succeeded') {
        const pi = intents.find((i) => i.status === 'succeeded')!;
        await settleSucceeded(deps.store, row, { id: pi.id, amount: pi.amount }, now);
      } else if (action === 'failed_declined') {
        await deps.store.update(row.id, { status: 'failed', failureCode: 'card_declined', paymentIntentId: intents[0]?.id ?? null });
      } else {
        await deps.store.update(row.id, { status: 'failed', failureCode: 'not_charged' });
      }
    } catch (err) {
      result.errors += 1;
      deps.log(`deal charge ${row.id}: reconcile error ${(err as { code?: string })?.code ?? 'unknown'}`);
    }
  }
  return result;
}
