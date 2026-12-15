import 'server-only';

/** Live wiring for fulfilment (fulfil-core.ts): the open and full analysis a charge paid for, the refund, the retries. */
import { createAdminClient } from '../supabase/admin';
import { getStripe } from '../stripe/client';
import { openDeal } from '../marketplace/open';
import { PAID_VISIBILITY } from '../marketplace/visibility';
import { claimDealAnalysisRun, runDealAnalysis, startDealAnalysis } from '../analysis/deal-analysis';
import { alertDealCharge } from './alerts-server';
import { liveChargeStore } from './charge-server';
import { fulfil as fulfilCore, runFulfilRetries, type FulfilCronResult, type FulfilDeps, type FulfilOutcome, type FulfilStep, type FulfilStore } from './fulfil-core';
import type { ChargeRow } from './charge-core';

const GONE_CODES = new Set(['gone', 'just_gone', 'missing']);

export function liveFulfilStore(): FulfilStore {
  const base = liveChargeStore();
  const admin = () => createAdminClient();
  return {
    get: (id) => base.get(id),
    update: async (id, patch, from) => {
      const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
      const col: Record<string, string> = { status: 'status', failureCode: 'failure_code', fulfilledAt: 'fulfilled_at', refundedAt: 'refunded_at', refundReason: 'refund_reason' };
      for (const [k, v] of Object.entries(patch)) body[col[k]] = v;
      const { data, error } = await admin().from('deal_charges').update(body).eq('id', id).in('status', from).select('id');
      if (error) throw new Error(`update failed: ${error.code ?? 'error'}`);
      return (data ?? []).length > 0;
    },
    claim: async (id, tries, leaseMs) => {
      const now = new Date();
      const stale = new Date(now.getTime() - leaseMs).toISOString();
      const { data, error } = await admin()
        .from('deal_charges')
        .update({ failure_code: `fulfilling:${tries}`, updated_at: now.toISOString() })
        .eq('id', id)
        .in('status', ['succeeded', 'fulfil_failed'])
        .or(`failure_code.is.null,failure_code.not.like.fulfilling:%,updated_at.lt.${stale}`)
        .select('id');
      if (error) throw new Error(`claim failed: ${error.code ?? 'error'}`);
      return (data ?? []).length > 0;
    },
    claimAlert: async (id) => {
      const { data, error } = await admin().from('deal_charges').update({ alerted_at: new Date().toISOString() }).eq('id', id).is('alerted_at', null).select('id');
      if (error) throw new Error(`alert claim failed: ${error.code ?? 'error'}`);
      return (data ?? []).length > 0;
    },
    releaseAlert: async (id) => {
      await admin().from('deal_charges').update({ alerted_at: null }).eq('id', id);
    },
    fulfilDue: async (iso) => {
      const cols = 'id';
      const { data } = await admin().from('deal_charges').select(cols).or(`and(status.eq.succeeded,created_at.lt.${iso}),status.eq.fulfil_failed`).order('created_at').limit(100);
      const rows: ChargeRow[] = [];
      for (const r of (data ?? []) as { id: string }[]) {
        const full = await base.get(r.id);
        if (full) rows.push(full);
      }
      return rows;
    },
  };
}

type StartInput = Parameters<typeof startDealAnalysis>[0];

/** The deal kind's work: open (paid by this charge, no credit) then the full analysis (house spend). */
async function runDealLive(row: ChargeRow): Promise<FulfilStep> {
  const dealId = row.dealId;
  if (!dealId) return { ok: false, code: 'error', detail: 'no deal' };
  const opened = await openDeal({ userId: row.userId, adminUser: false, dealId, visibility: PAID_VISIBILITY, paidByCharge: row.id });
  if (!opened.ok) return GONE_CODES.has(opened.code) ? { ok: false, code: 'deal_gone' } : { ok: false, code: 'error', detail: `open:${opened.code}` };
  const started = await startDealAnalysis({ supabase: createAdminClient() as unknown as StartInput['supabase'], userId: row.userId, adminUser: false, dealId, withPmi: false, quotedBasePence: 0, paidByCharge: row.id });
  if (!started.ok) return started.code === 'already_done' ? { ok: true } : { ok: false, code: 'error', detail: `start:${started.code}` };
  const claim = await claimDealAnalysisRun(row.userId, started.purchaseId, dealId);
  if (!claim.ok) return claim.code === 'already_done' ? { ok: true } : { ok: false, code: 'error', detail: `claim:${claim.code}` };
  const run = await runDealAnalysis(claim.purchase, { adminUser: false, paidByCharge: row.id });
  return run.ok ? { ok: true } : { ok: false, code: 'error', detail: `run:${run.code}` };
}

export function liveFulfilDeps(): FulfilDeps {
  return {
    store: liveFulfilStore(),
    runDeal: runDealLive,
    refund: async (row, key) => {
      if (!row.paymentIntentId) throw new Error('no payment intent to refund');
      await getStripe().refunds.create({ payment_intent: row.paymentIntentId, reason: 'requested_by_customer', metadata: { kind: 'deal_charge', charge_id: row.id } }, { idempotencyKey: key });
    },
    alert: (kind, id) => alertDealCharge(kind, id),
    now: () => new Date(),
    log: (m) => console.warn(`[deal-charges] ${m}`),
  };
}

/** Turns a paid charge into what it paid for. Awaited by the unlock action; the cron calls it again for failures. */
export const fulfilCharge = (chargeId: string): Promise<FulfilOutcome> => fulfilCore(chargeId, liveFulfilDeps());

export const fulfilDealCharges = (dry: boolean): Promise<FulfilCronResult> => runFulfilRetries(liveFulfilDeps(), { dry });

/** /api/analyse finished a paid analyser run: the charge is fulfilled (only from succeeded or fulfil_failed). Never throws. */
export async function markAnalyserFulfilled(chargeId: string): Promise<void> {
  try {
    await createAdminClient()
      .from('deal_charges')
      .update({ status: 'fulfilled', failure_code: null, fulfilled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', chargeId)
      .eq('kind', 'analyser')
      .in('status', ['succeeded', 'fulfil_failed']);
  } catch (err) {
    console.error('[deal-charges] could not mark analyser fulfilled:', (err as { code?: string })?.code ?? 'error');
  }
}
