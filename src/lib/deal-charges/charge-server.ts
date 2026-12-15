import 'server-only';

/** Live wiring for the charge engine (charge-core.ts) and its reconcile cron (reconcile.ts). */
import Stripe from 'stripe';
import { createAdminClient } from '../supabase/admin';
import { getStripe } from '../stripe/client';
import { loadBillingProfile } from '../stripe/customer';
import { loadDealById } from '../marketplace/server';
import { readDealChargeSettings } from './settings-server';
import { decidePayerFor } from './payer-server';
import {
  chargeUse as chargeUseCore,
  retryCharge as retryChargeCore,
  webhookDisputed,
  webhookFailed,
  webhookPaid,
  webhookRefunded,
  type ChargeDeps,
  type ChargeOutcome,
  type ChargePatch,
  type ChargeRow,
  type ChargeStatus,
  type ChargeStore,
  type ChargeUse,
} from './charge-core';
import { alertDealCharge } from './alerts-server';
import { runReconcile, type ReconcileDeps, type ReconcileResult } from './reconcile';

const COLS =
  'id, user_id, kind, status, total_pence, net_pence, vat_pence, stripe_customer_id, payment_method_id, payment_intent_id, attempt, failure_code, created_at, deal_id, property_key, alerted_at';

type Raw = {
  id: string;
  user_id: string;
  kind: 'deal' | 'analyser';
  status: ChargeStatus;
  total_pence: number | null;
  net_pence: number | null;
  vat_pence: number | null;
  stripe_customer_id: string | null;
  payment_method_id: string | null;
  payment_intent_id: string | null;
  attempt: number;
  failure_code: string | null;
  created_at: string;
  deal_id: string | null;
  property_key: string | null;
  alerted_at: string | null;
};

const rowOf = (r: Raw): ChargeRow => ({
  id: r.id,
  userId: r.user_id,
  kind: r.kind,
  status: r.status,
  totalPence: r.total_pence ?? 0,
  netPence: r.net_pence ?? 0,
  vatPence: r.vat_pence ?? 0,
  customerId: r.stripe_customer_id,
  paymentMethodId: r.payment_method_id,
  paymentIntentId: r.payment_intent_id,
  attempt: r.attempt,
  failureCode: r.failure_code,
  createdAt: r.created_at,
  dealId: r.deal_id,
  propertyKey: r.property_key,
  alertedAt: r.alerted_at,
});

const COLUMN: Record<keyof ChargePatch, string> = {
  status: 'status',
  paymentIntentId: 'payment_intent_id',
  failureCode: 'failure_code',
  attempt: 'attempt',
  chargedAt: 'charged_at',
  refundedAt: 'refunded_at',
  fulfilledAt: 'fulfilled_at',
  refundReason: 'refund_reason',
  customerId: 'stripe_customer_id',
  paymentMethodId: 'payment_method_id',
};

export function liveChargeStore(): ChargeStore {
  const admin = () => createAdminClient();
  return {
    claim: async (a) => {
      const { data, error } = await admin().rpc('deal_charge_claim', {
        p_user: a.userId,
        p_kind: a.use.kind,
        p_deal_id: a.use.kind === 'deal' ? a.use.dealId : null,
        p_property_key: a.use.kind === 'analyser' ? a.use.propertyKey : null,
        p_net: a.netPence,
        p_vat: a.vatPence,
        p_payer: a.payer,
        p_customer: a.customerId,
        p_pm: a.paymentMethodId,
        p_cap: a.cap,
      });
      if (error) throw new Error(`claim failed: ${error.code ?? 'error'}`);
      const r = data as { ok: boolean; id?: string; code?: string; status?: ChargeStatus };
      if (r.ok && r.id) return { ok: true, id: r.id };
      if (r.code === 'already' && r.id) return { ok: false, code: 'already', id: r.id, status: r.status ?? 'pending' };
      if (r.code === 'cap') return { ok: false, code: 'cap' };
      throw new Error('claim answered unexpectedly');
    },
    get: async (id) => {
      const { data } = await admin().from('deal_charges').select(COLS).eq('id', id).maybeSingle();
      return data ? rowOf(data as unknown as Raw) : null;
    },
    update: async (id, patch) => {
      const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const [k, v] of Object.entries(patch)) body[COLUMN[k as keyof ChargePatch]] = v;
      const { error } = await admin().from('deal_charges').update(body).eq('id', id);
      if (error) throw new Error(`update failed: ${error.code ?? 'error'}`);
    },
    recordPayment: async (p) => {
      const { error } = await admin()
        .from('member_payments')
        .upsert(
          { id: p.id, user_id: p.userId, kind: 'deal_charge', amount_pence: p.amountPence, currency: 'gbp', plan_code: null, payment_intent_id: p.paymentIntentId, paid_at: p.paidAt },
          { onConflict: 'id', ignoreDuplicates: true },
        );
      if (error) throw new Error(`payment not recorded: ${error.code ?? 'error'}`);
    },
    pendingBefore: async (iso) => {
      const { data } = await admin().from('deal_charges').select(COLS).eq('status', 'pending').lt('created_at', iso).order('created_at').limit(100);
      return ((data ?? []) as unknown as Raw[]).map(rowOf);
    },
  };
}

function liveChargeDeps(): ChargeDeps {
  return {
    store: liveChargeStore(),
    settings: readDealChargeSettings,
    dealLive: async (dealId) => {
      const deal = await loadDealById(createAdminClient(), dealId);
      return Boolean(deal && deal.status !== 'retired' && deal.status !== 'pending_verify' && deal.status !== 'pending_check');
    },
    decidePayer: async (userId) => (await decidePayerFor(userId)).decision,
    receiptEmail: async (userId) => (await loadBillingProfile(userId))?.email ?? null,
    createIntent: async (p, key) => {
      const pi = await getStripe().paymentIntents.create(p, { idempotencyKey: key });
      return { id: pi.id, status: pi.status };
    },
    cancelIntent: async (id) => {
      await getStripe().paymentIntents.cancel(id);
    },
    describeError: (err) => {
      const e = err as { type?: string; code?: string | null; decline_code?: string | null; payment_intent?: { id?: string } | null };
      const isCard = err instanceof Stripe.errors.StripeCardError || e?.type === 'StripeCardError';
      return { type: isCard ? 'StripeCardError' : e?.type, code: e?.code ?? null, declineCode: e?.decline_code ?? null, paymentIntentId: e?.payment_intent?.id ?? null };
    },
    now: () => new Date(),
    log: (m) => console.warn(`[deal-charges] ${m}`),
  };
}

export const chargeUse = (userId: string, use: ChargeUse): Promise<ChargeOutcome> => chargeUseCore(userId, use, liveChargeDeps());
export const retryCharge = (chargeId: string): Promise<ChargeOutcome> => retryChargeCore(chargeId, liveChargeDeps());

/** What the Stripe webhook calls for kind 'deal_charge' (metadata.charge_id). */
export function liveDealChargeWebhook() {
  const store = liveChargeStore();
  return {
    paid: (chargeId: string, pi: { id: string; amount: number }) => webhookPaid(store, chargeId, pi, new Date()),
    failed: (chargeId: string, code: string) => webhookFailed(store, chargeId, code),
    refunded: (chargeId: string) => webhookRefunded(store, chargeId, new Date()),
    // The admin hears of a dispute once: only the webhook call that moved the row to 'disputed' sends the email.
    disputed: (chargeId: string) => webhookDisputed(store, chargeId, async (id) => void (await alertDealCharge('disputed', id))),
  };
}

function liveReconcileDeps(): ReconcileDeps {
  return {
    store: liveChargeStore(),
    findIntents: async (chargeId) => {
      const found = await getStripe().paymentIntents.search({ query: `metadata['charge_id']:'${chargeId.replace(/[^0-9a-f-]/gi, '')}'`, limit: 10 });
      return found.data.map((p) => ({ id: p.id, status: p.status, amount: p.amount_received || p.amount }));
    },
    now: () => new Date(),
    log: (m) => console.warn(`[deal-charges] ${m}`),
  };
}

export const reconcileDealCharges = (dry: boolean): Promise<ReconcileResult> => runReconcile(liveReconcileDeps(), { dry });
