import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { emailKey } from '../supabase/email-key';
import { getStripe } from './client';
import { savePaymentMethod } from './customer';
import { grantPlanCycle, grantTopup, grantUpgradeDifference } from './grants';
import { expirePlanSource, grant, planSourcePattern } from '../credit/ledger';
import { annualInvoiceYear } from './plan-credit';
import { planForPriceId } from './prices';
import { cardNeedsUpdateEmail, paymentFailedEmail } from '../email/billing';
import { queueFunnelSync } from '../crm/monday-funnel/queue-server';
import { getPlan } from '../credit/plans';
import { recordSubscriptionEvent } from '../billing/subscription-events';
import { recordActivity } from '../activity/log';
import { recordConversion } from '../meta/conversions';
import { recordDispute, recordPayment, recordRefund } from '../payments/server';
import { clawbackStarterPack, grantStarterPack, settleStarterPack } from '../starter-pack/grant-server';
import { monthlyPence } from '../billing/churn';
import { cancelTrialForRefund, linkAcademyPurchase } from '../academy/deps';
import { liveAdReportWebhookDeps } from '../ad-reports/stripe-server';
import { finishDealCardSetup } from '../deal-charges/card-server';
import { liveDealChargeWebhook } from '../deal-charges/charge-server';
import type { AcademyWebhookDeps, WebhookDeps } from './webhook';

type UserRow = {
  id: string;
  email: string | null;
  plan_code: string | null;
  plan_source: string | null;
  cancel_reason: string | null;
  cancel_reason_comment: string | null;
  subscription_cancel_at: string | null;
  subscription_paused_until: string | null;
  stripe_subscription_status: string | null;
};

// The last five are what the churn log needs and the profile write alone did
// not: the reason captured when the cancellation was SCHEDULED (read on the way
// out, while it is still on the row), and the previous state, so a genuinely
// new pause or cancellation can be told from Stripe re-sending the same object.
const SELECT =
  'id, email, plan_code, plan_source, cancel_reason, cancel_reason_comment, subscription_cancel_at, subscription_paused_until, stripe_subscription_status';

/** The pence already taken back under `base` and `base:<n>`: the negative adjustments a refund or dispute wrote. */
async function takenUnder(userId: string, base: string): Promise<number> {
  const admin = createAdminClient();
  const [exact, later] = await Promise.all([
    admin.from('credit_grants').select('amount_pence').eq('user_id', userId).eq('kind', 'adjustment').eq('source_ref', base),
    admin.from('credit_grants').select('amount_pence').eq('user_id', userId).eq('kind', 'adjustment').like('source_ref', `${base}:%`),
  ]);
  if (exact.error) throw new Error(exact.error.message);
  if (later.error) throw new Error(later.error.message);
  return [...(exact.data ?? []), ...(later.data ?? [])].reduce((sum, r) => sum + Math.max(0, -(Number((r as { amount_pence: unknown }).amount_pence) || 0)), 0);
}

/**
 * Batch 31a: the Stayful Academy's webhook wiring. The purchase is written
 * once per payment intent (on conflict do nothing; a replay reads the existing
 * row and fills its card, customer and consent where they are empty); linking and refunds are src/lib/academy/deps.ts. Logs carry ids only.
 */
function liveAcademyWebhookDeps(): AcademyWebhookDeps {
  const admin = createAdminClient();
  return {
    recordPurchase: async (p) => {
      const { error } = await admin.from('academy_purchases').upsert(
        {
          email: emailKey(p.email),
          stripe_customer_id: p.customerId,
          stripe_payment_intent_id: p.paymentIntentId,
          stripe_payment_method_id: p.paymentMethodId,
          amount_pence: p.amountPence,
          paid_at: p.paidAt,
          stripe_checkout_session_id: p.checkoutSessionId,
          terms_accepted_at: p.termsAcceptedAt,
        },
        { onConflict: 'stripe_payment_intent_id', ignoreDuplicates: true },
      );
      if (error) throw new Error(`academy purchase write failed: ${error.message}`);
      // A row an earlier delivery wrote without some of these (e.g. Stripe could not be asked) gets them
      // now; a value already there is never overwritten.
      const fill: Array<[string, string | null]> = [
        ['stripe_payment_method_id', p.paymentMethodId],
        ['stripe_customer_id', p.customerId],
        ['terms_accepted_at', p.termsAcceptedAt],
      ];
      for (const [col, value] of fill) {
        if (!value) continue;
        const { error: fillError } = await admin
          .from('academy_purchases')
          .update({ [col]: value, updated_at: new Date().toISOString() })
          .eq('stripe_payment_intent_id', p.paymentIntentId)
          .is(col, null);
        if (fillError) throw new Error(`academy purchase write failed: ${fillError.message}`);
      }
      const { data, error: readError } = await admin.from('academy_purchases').select('id').eq('stripe_payment_intent_id', p.paymentIntentId).maybeSingle();
      if (readError) throw new Error(`academy purchase read failed: ${readError.message}`);
      return data ? { id: String((data as { id: string }).id) } : null;
    },
    linkAfterPurchase: async (purchaseId, userId) => {
      const r = await linkAcademyPurchase(purchaseId, userId, 'auto');
      return `academy link ${r.outcome} (${r.decision})${r.subscriptionId ? ` ${r.subscriptionId}` : ''}`;
    },
    cancelTrialForRefund: async (paymentIntentId, fullyRefunded) => {
      const r = await cancelTrialForRefund(paymentIntentId, fullyRefunded);
      return `academy refund ${r.outcome}${r.purchaseId ? ` (purchase ${r.purchaseId})` : ''}`;
    },
    // Batch 34: whose trial a refunded Academy payment started, so only that trial's credit is removed.
    trialFor: async (paymentIntentId) => {
      const { data, error } = await admin.from('academy_purchases').select('user_id, trial_subscription_id').eq('stripe_payment_intent_id', paymentIntentId).maybeSingle();
      if (error) throw new Error(`academy purchase read failed: ${error.message}`);
      const row = data as { user_id: string | null; trial_subscription_id: string | null } | null;
      return row ? { userId: row.user_id, subscriptionId: row.trial_subscription_id } : null;
    },
  };
}

/** The real dependencies for handleStripeEvent (the tests inject fakes). */
export function liveWebhookDeps(): WebhookDeps {
  const admin = createAdminClient();
  const stripe = getStripe();
  // Batch 21 (B3): a failed read throws, so the route answers 500 and Stripe
  // sends the event again. Reading `.data` alone turned a transient Supabase
  // error into "no user", which marked the event processed for ever: the
  // member was charged and never credited.
  const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<UserRow | null> => {
    const { data, error } = await q;
    if (error) throw new Error(`profile lookup failed: ${error.message}`);
    return (data as UserRow | null) ?? null;
  };
  // Batch 21 (B39): an email that matches more than one profile matches none.
  const byEmail = async (email: string): Promise<UserRow | null> => {
    const { data, error } = await admin.from('profiles').select(SELECT).eq('email', emailKey(email)).limit(2);
    if (error) throw new Error(`profile lookup failed: ${error.message}`);
    const rows = (data ?? []) as UserRow[];
    if (rows.length > 1) console.error(`[stripe/webhook] ${rows.length} profiles share an email; not matching the payment by email`);
    return rows.length === 1 ? rows[0] : null;
  };
  return {
    findUserBySubscription: (id) => one(admin.from('profiles').select(SELECT).eq('stripe_subscription_id', id).maybeSingle()),
    findUserByCustomer: (id) => one(admin.from('profiles').select(SELECT).eq('stripe_customer_id', id).maybeSingle()),
    findUserByEmail: byEmail,
    findUserById: (id) => one(admin.from('profiles').select(SELECT).eq('id', id).maybeSingle()),
    updateProfile: async (userId, patch) => {
      const { error } = await admin.from('profiles').update(patch).eq('id', userId);
      if (error) throw new Error(error.message);
    },
    grantPlanCycle: (userId, planCode, sourceRef, periodEnd, email) => grantPlanCycle(userId, planCode, sourceRef, periodEnd, { email }),
    grantUpgradeDifference,
    grantTopup: (userId, amountPence, sourceRef, email) => grantTopup(userId, amountPence, sourceRef, { email }),
    // Batch 34 (plan credit rollover): plan credit is removed only by source (a refunded or disputed plan
    // invoice, a forfeited Academy trial); ending, pausing or downgrading a plan keeps it.
    expirePlanSource: (userId, match, maxPence, reason, opts) => expirePlanSource(userId, match, maxPence, reason, opts),
    planInvoiceForPayment: async (paymentIntentId) => {
      // The invoice's plan, from its line's price (as invoice.paid read it).
      const planOf = (invoice: { lines?: { data?: Array<{ pricing?: { price_details?: { price?: string | { id: string } | null } | null } | null }> } | null }) => {
        const price = invoice.lines?.data?.[0]?.pricing?.price_details?.price;
        return planForPriceId(typeof price === 'string' ? price : (price?.id ?? null));
      };
      // The payment row written when the invoice was paid (src/lib/payments), keyed inv:<invoice>.
      const { data, error } = await admin.from('member_payments').select('id, user_id, amount_pence, plan_code').eq('payment_intent_id', paymentIntentId).eq('kind', 'subscription').limit(1);
      if (error) throw new Error(`payment lookup failed: ${error.message}`);
      const row = (data ?? [])[0] as { id: string; user_id: string; amount_pence: number; plan_code: string | null } | undefined;
      if (row && row.id.startsWith('inv:')) {
        const invoiceId = row.id.slice(4);
        // An annual plan's credit is its year's slot grants: Stripe gives the subscription and the year (a failure throws; Stripe retries).
        let annual = null;
        if (row.plan_code === 'pro_annual' || !row.plan_code) {
          const invoice = await stripe.invoices.retrieve(invoiceId);
          annual = annualInvoiceYear(invoice, row.plan_code ?? planOf(invoice));
        }
        return { userId: row.user_id, invoiceId, paidPence: Number(row.amount_pence) || 0, annual };
      }
      // That row is bookkeeping and may be missing: ask Stripe which invoice the payment paid. A failure throws (Stripe retries).
      const list = await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: paymentIntentId }, limit: 5 });
      const paid = list.data.find((p) => p.status === 'paid') ?? null;
      const invoiceId = paid ? (typeof paid.invoice === 'string' ? paid.invoice : paid.invoice?.id ?? null) : null;
      if (!invoiceId) return null;
      const invoice = await stripe.invoices.retrieve(invoiceId);
      if (!invoice.parent?.subscription_details?.subscription) return null;
      const customerId = typeof invoice.customer === 'string' ? invoice.customer : (invoice.customer?.id ?? null);
      const user = customerId ? await one(admin.from('profiles').select(SELECT).eq('stripe_customer_id', customerId).maybeSingle()) : null;
      return user ? { userId: user.id, invoiceId, paidPence: Number(invoice.amount_paid) || 0, annual: annualInvoiceYear(invoice, planOf(invoice)) } : null;
    },
    planInvoiceCredit: async (userId, invoiceId, reason, annual) => {
      // The same grants credit_expire_plan_source matches (planInvoiceScope): inv:<id>, or the annual year's slots.
      const base = admin.from('credit_grants').select('id, amount_pence').eq('user_id', userId).eq('kind', 'plan');
      const { data: grants, error } = annual
        ? await base.like('source_ref', planSourcePattern({ prefix: `annual:${annual.subscriptionId}:` })).gte('created_at', annual.from).lt('created_at', annual.to)
        : await base.eq('source_ref', `inv:${invoiceId}`);
      if (error) throw new Error(`plan grant lookup failed: ${error.message}`);
      const rows = (grants ?? []) as { id: string; amount_pence: number | string }[];
      if (rows.length === 0) return { grantedPence: 0, removedPence: 0 };
      const grantedPence = rows.reduce((sum, r) => sum + (Number(r.amount_pence) || 0), 0);
      const { data: tx, error: txError } = await admin
        .from('credit_transactions')
        .select('amount_pence')
        .eq('user_id', userId)
        .eq('kind', 'expire')
        .in('grant_id', rows.map((r) => r.id))
        .eq('metadata->>reason', reason);
      if (txError) throw new Error(`plan clawback lookup failed: ${txError.message}`);
      const removedPence = ((tx ?? []) as { amount_pence: number | string }[]).reduce((sum, r) => sum + Math.max(0, -(Number(r.amount_pence) || 0)), 0);
      return { grantedPence, removedPence };
    },
    restorePlanCredit: async (userId, sourceRef, amountPence, description) => {
      const { data: existing, error } = await admin.from('credit_grants').select('id').eq('source_ref', sourceRef).maybeSingle();
      if (error) throw new Error(`plan grant lookup failed: ${error.message}`);
      if (existing) return false;
      // Idempotent on its source_ref in the database too (credit_grant returns the existing grant).
      await grant(userId, 'plan', amountPence, { sourceRef, description });
      return true;
    },
    subscriptionHasPaidInvoice: async (_userId, subscriptionId) => {
      // member_payments carries no subscription id, so Stripe is asked; a failure throws (Stripe retries).
      const list = await stripe.invoices.list({ subscription: subscriptionId, status: 'paid', limit: 100 });
      return list.data.some((inv) => (Number(inv.amount_paid) || 0) > 0);
    },
    savePaymentMethod,
    retrievePaymentIntent: async (id) => {
      try {
        return await stripe.paymentIntents.retrieve(id);
      } catch {
        return null;
      }
    },
    retrievePaymentIntentStrict: async (id) => {
      try {
        return await stripe.paymentIntents.retrieve(id);
      } catch (err) {
        if ((err as { code?: string }).code === 'resource_missing') return null;
        throw err;
      }
    },
    retrieveSubscription: async (id) => {
      try {
        return await stripe.subscriptions.retrieve(id);
      } catch {
        return null;
      }
    },
    listSubscriptions: async (customerId) => {
      try {
        return (await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 })).data;
      } catch (err) {
        console.error('[stripe/webhook] could not list subscriptions', customerId, err);
        return [];
      }
    },
    refundTopup: async (userId, sourceRef, amountPence, reason) => {
      // Claw back what was refunded / disputed as a negative adjustment (the
      // member may have spent some of it; the ledger goes negative until the
      // next credit repays it). A dispute is one amount, once per source. A
      // refund is cumulative (Batch 21, B36): `amountPence` is the charge's
      // total refunded so far, and only the part not yet taken back is taken,
      // under `<source>:refunded` the first time and `<source>:refunded:<total>`
      // for a later partial refund, as the starter pack does.
      const base = `${sourceRef}:${reason}`;
      const target = Math.abs(amountPence);
      if (reason !== 'refunded') {
        await grant(userId, 'adjustment', -target, { sourceRef: base, description: 'Top-up disputed — credit reversed' });
        return;
      }
      const taken = await takenUnder(userId, base);
      const diff = Math.round(target - taken);
      if (diff <= 0) return;
      await grant(userId, 'adjustment', -diff, { sourceRef: taken > 0 ? `${base}:${Math.round(target)}` : base, description: 'Top-up refunded — credit reversed' });
    },
    // Batch 21 (B17): a dispute closed in the member's favour gives back what was taken under `pi:<id>:disputed` (a top-up's one adjustment, or a pack's cumulative clawback).
    restoreDisputedCredit: async (userId, paymentIntentId) => {
      const taken = await takenUnder(userId, `pi:${paymentIntentId}:disputed`);
      if (taken <= 0) return 0;
      await grant(userId, 'adjustment', taken, { sourceRef: `pi:${paymentIntentId}:dispute_won`, description: 'Dispute closed in your favour — credit restored' });
      return taken;
    },
    // Batch 20: Monday's row (plan, group, First payment, Cancel date) follows through the funnel queue.
    onSubscriptionStarted: async (email) => queueFunnelSync((await byEmail(email))?.id, 'plan'),
    onSubscriptionCancelled: async (email) => queueFunnelSync((await byEmail(email))?.id, 'plan'),
    paymentFailedEmail: async (email, planCode) => paymentFailedEmail(email, { planName: (await getPlan(planCode))?.name ?? null }),
    cardNeedsUpdateEmail: (email) => cardNeedsUpdateEmail(email),
    logActivity: (a) => recordActivity(a.userId, a.kind, { dedupeKey: a.dedupeKey, source: a.source, extras: a.extras }),
    // Batch 23: the auto top-up link's checkout switches auto top-up on, only if it is still off.
    enableAutoTopup: async (userId, amountPence, thresholdPence) => {
      const { data, error } = await createAdminClient().from('profiles').update({ auto_topup_amount_pence: amountPence, auto_topup_threshold_pence: thresholdPence }).eq('id', userId).is('auto_topup_amount_pence', null).select('id');
      if (error) {
        console.error('[stripe/webhook] auto top-up switch-on failed:', error.message);
        return false;
      }
      return (data ?? []).length === 1;
    },
    // Batch 19: awaited, as the webhook has no browser and must not return before it is recorded.
    recordConversion: (c) => recordConversion(c),
    // Batch 20: the rows behind "Total paid" (src/lib/payments).
    recordPayment: (payment) => recordPayment(payment),
    recordRefund: (refund) => recordRefund(refund),
    // Review R4 (R4-14): a charged-back further payment no longer counts as paying again.
    recordDispute: (input) => recordDispute(input),
    invoicePaymentIntent: async (invoiceId) => {
      const list = await stripe.invoicePayments.list({ invoice: invoiceId, status: 'paid', limit: 5 });
      for (const p of list.data) {
        const pi = p.payment?.payment_intent;
        if (pi) return typeof pi === 'string' ? pi : pi.id;
      }
      return null;
    },
    // Batch 20: the £10 starter pack (src/lib/starter-pack/grant-server.ts).
    settleStarterPack: (paymentIntentId) => settleStarterPack(paymentIntentId),
    grantStarterPack: (input) => grantStarterPack(input),
    clawbackStarterPack: (input) => clawbackStarterPack(input),
    // Batch 31a: the Stayful Academy (src/lib/academy).
    academy: liveAcademyWebhookDeps(),
    // Batch 69: ad report cards and block payments.
    adReports: liveAdReportWebhookDeps(),
    // Academy Batch 17: a card saved for deal charges (src/lib/deal-charges/card-server.ts).
    dealCharges: { finish: (session) => finishDealCardSetup(session), ...liveDealChargeWebhook() },
    recordSubscriptionEvent: async (input) => {
      // The price is resolved HERE rather than in the handler, so the handler
      // stays pure and testable and only this file needs the plan table.
      const plan = input.planCode ? await getPlan(input.planCode) : null;
      // Batch 20: every plan change (started, paused, cancellation booked, ended, past due...) moves the Monday row.
      await queueFunnelSync(input.userId, input.kind === 'past_due' ? 'payment_failed' : 'plan');
      return recordSubscriptionEvent(admin, {
        ...input,
        mrrPence: input.mrrPence ?? (plan ? monthlyPence({ pricePence: plan.pricePence, interval: plan.interval }) : null),
      });
    },
  };
}
