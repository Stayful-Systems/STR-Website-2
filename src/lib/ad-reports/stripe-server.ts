import 'server-only';

import { adminEmails } from '../admin';
import { recordActivity } from '../activity/log';
import { isPaid } from '../access';
import { adReportDisputeAdminEmail, adReportReceiptEmail } from '../email/ad-reports';
import { paymentFromIntent } from '../payments/rules';
import { recordPayment } from '../payments/server';
import { createAdminClient } from '../supabase/admin';
import { getStripe } from '../stripe/client';
import { ensureStripeCustomer, loadBillingProfile } from '../stripe/customer';
import { returnUrl } from '../stripe/checkout';
import type { AdReportWebhookDeps } from '../stripe/webhook';
import { drainHeldReports } from './drain-hook.ts';
import { onBlockDeclined } from './decline-hook.ts';
import { readAdReportSettings } from './settings-server.ts';
import { liveAdReportStore } from './store.ts';
import { stripeTaxOn } from './rules.ts';
import {
  applyBlockFailed,
  applyBlockPaid,
  chargeNextBlock as charge,
  onCardUpdated as cardUpdated,
  startCardSetup as setup,
  switchOff as off,
  switchOn as on,
  type AdBillingProfile,
  type StripeCoreDeps,
} from './stripe-core.ts';

export type { ChargeResult, SwitchOutcome } from './stripe-core.ts';

const PROFILE_COLS =
  'email, plan, plan_code, plan_source, reports_run, stripe_customer_id, stripe_default_payment_method_id, stripe_subscription_id, stripe_subscription_status, subscription_paused_from, subscription_paused_until, subscription_cancel_at';

async function profileOf(ownerId: string): Promise<AdBillingProfile | null> {
  const { data } = await createAdminClient().from('profiles').select(PROFILE_COLS).eq('id', ownerId).maybeSingle();
  if (!data) return null;
  const p = data as unknown as Record<string, string | number | null>;
  return {
    email: (p.email as string | null) ?? null,
    stripeCustomerId: (p.stripe_customer_id as string | null) ?? null,
    defaultPaymentMethodId: (p.stripe_default_payment_method_id as string | null) ?? null,
    paid: isPaid(p as Parameters<typeof isPaid>[0]),
  };
}

export function liveStripeCoreDeps(): StripeCoreDeps {
  return {
    store: liveAdReportStore(),
    settings: readAdReportSettings,
    stripeTax: stripeTaxOn(),
    profile: profileOf,
    createIntent: (p) =>
      getStripe().paymentIntents.create(
        {
          amount: p.amountPence,
          currency: 'gbp',
          customer: p.customerId,
          payment_method: p.paymentMethodId,
          off_session: true,
          confirm: true,
          description: p.description,
          metadata: p.metadata,
        },
        { idempotencyKey: p.idempotencyKey },
      ),
    retrieveIntent: (id) => getStripe().paymentIntents.retrieve(id),
    recordPayment: async (pi, ownerId) => {
      await recordPayment(paymentFromIntent(pi, ownerId));
    },
    sendReceipt: async (ownerId, p) => {
      const profile = await profileOf(ownerId);
      await adReportReceiptEmail(profile?.email, p).catch(() => false);
    },
    onDeclined: (ownerId, blockNo, o) => onBlockDeclined(ownerId, blockNo, o).catch(() => {}),
    drainHeld: (ownerId) => drainHeldReports(ownerId).catch(() => {}),
    recordActivity: (ownerId, kind, dedupeKey) => recordActivity(ownerId, kind, { source: 'system', dedupeKey }),
    adminDisputeEmail: (ownerId, blockNo) => adReportDisputeAdminEmail(adminEmails(), { ownerId, blockNo }),
    createSetupSession: async ({ ownerId, returnPath }) => {
      const profile = await loadBillingProfile(ownerId);
      if (!profile) return null;
      const customer = await ensureStripeCustomer(profile, profile.email);
      const meta = { kind: 'ad_report_card', user_id: ownerId };
      const session = await getStripe().checkout.sessions.create({
        mode: 'setup',
        currency: 'gbp',
        customer,
        payment_method_types: ['card'],
        client_reference_id: ownerId,
        metadata: meta,
        setup_intent_data: { metadata: meta },
        success_url: returnUrl(returnPath, { card: 'done' }),
        cancel_url: returnUrl(returnPath, { card: 'cancel' }),
      });
      return session.url ?? null;
    },
    now: () => new Date(),
  };
}

export const startCardSetup = (ownerId: string, returnPath: string) => setup(ownerId, returnPath, liveStripeCoreDeps());
export const chargeNextBlock = (ownerId: string) => charge(ownerId, liveStripeCoreDeps());
export const onCardUpdated = (ownerId: string) => cardUpdated(ownerId, liveStripeCoreDeps());
export const switchOn = (ownerId: string) => on(ownerId, liveStripeCoreDeps());
export const switchOff = (ownerId: string) => off(ownerId, liveStripeCoreDeps());

/** What the Stripe webhook calls for the ad_report_card / ad_report_block kinds. */
export function liveAdReportWebhookDeps(): AdReportWebhookDeps {
  return {
    setupPaymentMethod: async (setupIntentId) => {
      const si = await getStripe().setupIntents.retrieve(setupIntentId);
      const pm = si.payment_method;
      return typeof pm === 'string' ? pm : (pm?.id ?? null);
    },
    blockPaid: (p) => applyBlockPaid(liveStripeCoreDeps(), { ownerId: p.userId, blockId: p.blockId, pi: p.pi, size: p.size }),
    blockFailed: (p) => applyBlockFailed(liveStripeCoreDeps(), { ownerId: p.userId, blockId: p.blockId, blockNo: p.blockNo, code: p.code, disputed: p.disputed, paymentIntentId: p.paymentIntentId }),
    cardUpdated: (userId) => cardUpdated(userId, liveStripeCoreDeps()),
    accountNeedsCard: async (userId) => {
      const a = await liveAdReportStore().account(userId);
      return a?.state === 'payment_failed' || a?.state === 'contact_only';
    },
  };
}
