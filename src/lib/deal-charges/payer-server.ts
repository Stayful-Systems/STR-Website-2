import 'server-only';

/** Gathers the facts for choosePayer. A Stripe read that fails makes that source unusable; nothing here throws. */
import type Stripe from 'stripe';
import { createAdminClient } from '../supabase/admin';
import { getStripe } from '../stripe/client';
import { loadBillingProfile } from '../stripe/customer';
import { choosePayer, type PayerAcademyCustomer, type PayerCard, type PayerDecision, type PayerFacts, type PayerLink } from './payer';

let ownAccount: string | null = null;

export async function ownStripeAccountId(): Promise<string | null> {
  if (ownAccount) return ownAccount;
  try {
    const a = await getStripe().accounts.retrieveCurrent();
    ownAccount = a.id ?? null;
  } catch {
    return null;
  }
  return ownAccount;
}

const idOf = (v: string | { id: string } | null | undefined): string | null => (typeof v === 'string' ? v : (v?.id ?? null));

function cardOf(pm: Stripe.PaymentMethod): PayerCard | null {
  return pm.card ? { id: pm.id, brand: pm.card.brand, last4: pm.card.last4, expMonth: pm.card.exp_month, expYear: pm.card.exp_year } : null;
}

async function readAcademyCustomer(customerId: string): Promise<PayerAcademyCustomer | null> {
  try {
    const stripe = getStripe();
    const [customer, pms, subs] = await Promise.all([
      stripe.customers.retrieve(customerId),
      stripe.paymentMethods.list({ customer: customerId, type: 'card', limit: 20 }),
      stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 }),
    ]);
    if ('deleted' in customer && customer.deleted) return null;
    return {
      invoiceDefaultPmId: idOf((customer as Stripe.Customer).invoice_settings?.default_payment_method),
      subscriptions: subs.data.map((s) => ({ status: s.status, defaultPmId: idOf(s.default_payment_method) })),
      cards: pms.data.map(cardOf).filter((c): c is PayerCard => c !== null),
    };
  } catch {
    return null;
  }
}

async function readLink(userId: string): Promise<PayerLink | null> {
  try {
    const { data } = await createAdminClient()
      .from('academy_links')
      .select('member_status, stripe_account, stripe_customer_id, deal_pm_id')
      .eq('profile_id', userId)
      .maybeSingle();
    if (!data) return null;
    const r = data as { member_status: string | null; stripe_account: string | null; stripe_customer_id: string | null; deal_pm_id: string | null };
    return { memberStatus: r.member_status, stripeAccount: r.stripe_account, stripeCustomerId: r.stripe_customer_id, dealPmId: r.deal_pm_id };
  } catch {
    return null;
  }
}

export async function gatherPayerFacts(userId: string, now: Date = new Date()): Promise<PayerFacts> {
  const [link, profile, ownAccountId] = await Promise.all([readLink(userId), loadBillingProfile(userId).catch(() => null), ownStripeAccountId()]);
  const academyLive = link?.memberStatus === 'active' && link.stripeAccount && link.stripeCustomerId && ownAccountId === link.stripeAccount;
  const academyCustomer = academyLive && link?.stripeCustomerId ? await readAcademyCustomer(link.stripeCustomerId) : null;

  let intelligenceCard: PayerCard | null = null;
  if (profile?.stripe_customer_id && profile.stripe_default_payment_method_id) {
    try {
      intelligenceCard = cardOf(await getStripe().paymentMethods.retrieve(profile.stripe_default_payment_method_id));
    } catch {
      intelligenceCard = null;
    }
  }
  return {
    link,
    ownAccountId,
    academyCustomer,
    profile: profile ? { stripeCustomerId: profile.stripe_customer_id, defaultPmId: profile.stripe_default_payment_method_id } : null,
    intelligenceCard,
    now,
  };
}

/** The decision plus the academy customer id (needed to start a card setup on it). */
export async function decidePayerFor(userId: string, now: Date = new Date()): Promise<{ decision: PayerDecision; academyCustomerId: string | null }> {
  const facts = await gatherPayerFacts(userId, now);
  return { decision: choosePayer(facts), academyCustomerId: facts.link?.stripeCustomerId ?? null };
}

export async function decidePayer(userId: string, now: Date = new Date()): Promise<PayerDecision> {
  return (await decidePayerFor(userId, now)).decision;
}
