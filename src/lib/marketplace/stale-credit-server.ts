import 'server-only';

/**
 * Deal feed (queue Batch 1): finds the opens due a stale-deal credit and grants it. One
 * function (grantStaleCredit) does a grant, for the hourly cron and for the admin button
 * alike; the cron calls it for each due open, the button for one open with the time
 * window ignored. The credit ledger (src/lib/credit/ledger.ts) is called, never changed.
 *
 * Logs carry an open id and pence only: never an address or a listing.
 */
import { grant } from '../credit/ledger';
import { getStripe } from '../stripe/client';
import type { CardRefundDeps } from '../deal-charges/stale-refund';
import { chunk, type Admin } from './server';
import { readDealFeedSettings } from './deal-feed-settings-server';
import { STALE_REASONS, purchasesBeforeGone, settleStale, stalePence, staleRunMode, type LedgerRow, type StaleDeps, type StaleGrantOutcome } from './stale-credit';
import type { DealFeedSettings } from './deal-feed-settings';

/** The cron looks this far back for deals that went; an older one is the admin button's. */
export const STALE_LOOKBACK_DAYS = 30;
const OPEN_COLUMNS = 'id, user_id, deal_id, status, opened_at, transaction_id, stale_credit_at';

interface OpenRow {
  id: string;
  user_id: string;
  deal_id: string;
  status: string;
  opened_at: string;
  transaction_id: number | null;
  stale_credit_at: string | null;
}

interface GoneDeal {
  id: string;
  status: string;
  retired_reason: string | null;
  retired_at: string | null;
}

/** What the member was actually debited for this open and its completed full reports. */
async function spentOn(admin: Admin, open: OpenRow, retiredAt: string | null): Promise<number> {
  const debitIds: number[] = [];
  if (open.transaction_id !== null) debitIds.push(Number(open.transaction_id));
  const { data: purchases, error: purchaseErr } = await admin.from('analysis_purchases').select('transaction_ids, created_at').eq('user_id', open.user_id).eq('deal_id', open.deal_id).eq('status', 'complete');
  if (purchaseErr) throw new Error('purchases unreadable');
  // Only what was bought before the deal went (a report bought on a deal already gone is not credited back).
  for (const p of purchasesBeforeGone((purchases ?? []) as { transaction_ids: (number | string)[] | null; created_at: string | null }[], retiredAt)) for (const t of p.transaction_ids ?? []) debitIds.push(Number(t));
  if (debitIds.length === 0) return 0;
  const ids = [...new Set(debitIds)];
  const [debits, refunds] = await Promise.all([
    admin.from('credit_transactions').select('id, user_id, kind, amount_pence, metadata').in('id', ids).eq('kind', 'debit'),
    admin.from('credit_transactions').select('id, user_id, kind, amount_pence, metadata').eq('kind', 'refund').in('metadata->>refund_of', ids.map(String)),
  ]);
  if (debits.error || refunds.error) throw new Error('ledger unreadable');
  return stalePence([...((debits.data ?? []) as LedgerRow[]), ...((refunds.data ?? []) as LedgerRow[])], ids, open.user_id);
}

async function dealOf(admin: Admin, dealId: string): Promise<GoneDeal | null> {
  const { data } = await admin.from('marketplace_deals').select('id, status, retired_reason, retired_at').eq('id', dealId).maybeSingle();
  return (data as GoneDeal | null) ?? null;
}

const PAID_OR_DONE = ['succeeded', 'fulfilled', 'fulfil_failed', 'refunded', 'disputed'];

/** The card side: the deal_charges row, the Stripe refund, and the mark. Logs carry a charge id only. */
function cardDepsFor(admin: Admin): CardRefundDeps {
  return {
    async findCharge(userId, dealId) {
      const { data, error } = await admin.from('deal_charges').select('id, status, refunded_at, total_pence, payment_intent_id').eq('user_id', userId).eq('deal_id', dealId).eq('kind', 'deal').in('status', PAID_OR_DONE).order('created_at', { ascending: false }).limit(1);
      // The table not existing yet (switch never turned on, migration not applied) means no card charge: stale credits keep working.
      if (error && (error.code === '42P01' || error.code === 'PGRST205')) return null;
      if (error) throw new Error('charge unreadable');
      const r = (data ?? [])[0] as { id: string; status: string; refunded_at: string | null; total_pence: number | null; payment_intent_id: string | null } | undefined;
      return r ? { id: r.id, status: r.status, refundedAt: r.refunded_at, totalPence: r.total_pence === null ? null : Number(r.total_pence) } : null;
    },
    async refund(chargeId, key) {
      const { data, error } = await admin.from('deal_charges').select('payment_intent_id').eq('id', chargeId).maybeSingle();
      const pi = (data as { payment_intent_id: string | null } | null)?.payment_intent_id;
      if (error || !pi) throw new Error('no payment intent to refund');
      try {
        await getStripe().refunds.create({ payment_intent: pi, reason: 'requested_by_customer', metadata: { kind: 'deal_charge', charge_id: chargeId } }, { idempotencyKey: key });
      } catch (err) {
        // Already refunded in full (the key has expired, or an admin did it): the money is back, so only the mark is left.
        if ((err as { code?: string })?.code === 'charge_already_refunded') return;
        console.error(`[stale-credit] charge ${chargeId}: stripe refund failed:`, (err as { code?: string })?.code ?? 'error');
        throw err;
      }
    },
    async markRefunded(chargeId, atIso) {
      // The webhook may have marked it refunded first (no reason yet): keep that row and add the reason. Never touches a disputed row.
      const { error } = await admin.from('deal_charges').update({ status: 'refunded', refunded_at: atIso, refund_reason: 'stale', updated_at: atIso }).eq('id', chargeId).in('status', ['succeeded', 'fulfilled', 'fulfil_failed']);
      if (error) console.error(`[stale-credit] charge ${chargeId}: mark refunded failed:`, error.code ?? 'error');
      return !error;
    },
  };
}

function depsFor(admin: Admin, deal: GoneDeal): StaleDeps {
  return {
    card: cardDepsFor(admin),
    spentPence: (open) => spentOn(admin, open as OpenRow, deal.retired_at),
    async grant(userId, pence, sourceRef, description) {
      await grant(userId, 'adjustment', pence, { sourceRef, description });
    },
    async stamp(openId, pence, atIso) {
      const { error } = await admin.from('deal_opens').update({ stale_credit_at: atIso, stale_credit_pence: pence }).eq('id', openId).is('stale_credit_at', null);
      if (error) console.error(`[stale-credit] open ${openId}: stamp failed:`, error.code ?? 'error');
      return !error;
    },
  };
}

/** Grants the credit for one open if it is due. `dry` works out the amount and writes nothing. */
export async function grantStaleCredit(admin: Admin, open: OpenRow, deal: GoneDeal, settings: DealFeedSettings, opts: { ignoreWindow?: boolean; dry?: boolean; now?: Date } = {}): Promise<StaleGrantOutcome> {
  const out = await settleStale(depsFor(admin, deal), open, deal, settings, opts);
  if (out.ok && 'card' in out && out.card.refunded) console.info(`[stale-credit] open ${open.id}: charge ${out.card.chargeId} refunded to card, ${out.pence}`);
  if (out.ok && out.granted) console.info(`[stale-credit] open ${open.id}: ${out.pence} credited back`);
  if (!out.ok && out.code === 'failed') console.error(`[stale-credit] open ${open.id}: failed`);
  return out;
}

/** The admin button: one open id, the time window ignored, the switch not needed. */
export async function grantStaleCreditById(admin: Admin, openId: string): Promise<StaleGrantOutcome> {
  if (!/^[0-9a-f-]{36}$/i.test(openId)) return { ok: false, code: 'missing' };
  const { data, error } = await admin.from('deal_opens').select(OPEN_COLUMNS).eq('id', openId).maybeSingle();
  if (error || !data) return { ok: false, code: error ? 'failed' : 'missing' };
  const open = data as unknown as OpenRow;
  const deal = await dealOf(admin, open.deal_id);
  if (!deal) return { ok: false, code: 'missing' };
  return grantStaleCredit(admin, open, deal, await readDealFeedSettings(), { ignoreWindow: true });
}

export interface StaleRunSummary {
  dry: boolean;
  enabled: boolean;
  days: number;
  lookbackDays: number;
  /** Open rows read for deals that went in the look-back. */
  considered: number;
  /** Due and, on a real run, credited. */
  due: number;
  credited: number;
  /** Total pence credited (or, on a dry run, that would be). */
  pence: number;
  failed: number;
  /** Card-paid opens: refunded to the card (or, on a dry run, that would be) and their total pence. */
  cardRefunds: number;
  cardPence: number;
  /** Open id, charge id and pence only. */
  cardRows: { openId: string; chargeId: string; pence: number }[];
  /** Open ids and pence only. */
  rows: { openId: string; pence: number }[];
  ms?: number;
}

export async function runStaleCredits(admin: Admin, opts: { dry: boolean; now?: Date }): Promise<StaleRunSummary> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  const settings = await readDealFeedSettings();
  const summary: StaleRunSummary = { dry: opts.dry, enabled: settings.staleCreditEnabled, days: settings.staleCreditDays, lookbackDays: STALE_LOOKBACK_DAYS, considered: 0, due: 0, credited: 0, pence: 0, failed: 0, cardRefunds: 0, cardPence: 0, cardRows: [], rows: [] };
  // A real run does nothing while the switch is off; a dry run lists what it would do, so it can be read before the switch is turned on.
  if (staleRunMode(settings, opts.dry) === 'skip') return summary;
  const since = new Date(now.getTime() - STALE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data: gone, error } = await admin.from('marketplace_deals').select('id, status, retired_reason, retired_at').eq('status', 'retired').in('retired_reason', [...STALE_REASONS]).gte('retired_at', since).limit(5000);
  if (error) {
    console.error('[stale-credit] gone deals unreadable:', error.code ?? 'error');
    summary.failed += 1;
    return summary;
  }
  const deals = new Map(((gone ?? []) as GoneDeal[]).map((d) => [d.id, d]));
  for (const some of chunk([...deals.keys()], 150)) {
    const { data, error: openErr } = await admin.from('deal_opens').select(OPEN_COLUMNS).in('deal_id', some).eq('status', 'open').is('stale_credit_at', null);
    if (openErr) {
      // Without the Deal feed block the column is not there yet: nothing to do, and nothing wrong.
      console.error('[stale-credit] opens unreadable:', openErr.code ?? 'error');
      summary.failed += 1;
      return summary;
    }
    for (const open of (data ?? []) as unknown as OpenRow[]) {
      summary.considered += 1;
      const deal = deals.get(open.deal_id);
      if (!deal) continue;
      const out = await grantStaleCredit(admin, open, deal, settings, { dry: opts.dry, now });
      if (!out.ok) {
        if (out.code === 'failed') summary.failed += 1;
        continue;
      }
      summary.due += 1;
      if ('card' in out) {
        summary.cardRefunds += 1;
        summary.cardPence += out.pence;
        summary.cardRows.push({ openId: open.id, chargeId: out.card.chargeId, pence: out.pence });
        continue;
      }
      if (out.granted) summary.credited += 1;
      summary.pence += out.pence;
      if (out.pence > 0) summary.rows.push({ openId: open.id, pence: out.pence });
    }
  }
  summary.ms = Date.now() - started;
  return summary;
}
