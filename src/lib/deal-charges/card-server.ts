import 'server-only';

import { createAdminClient } from '../supabase/admin';
import { getStripe } from '../stripe/client';
import { returnUrl } from '../stripe/checkout';
import { ensureStripeCustomer, loadBillingProfile, savePaymentMethod } from '../stripe/customer';
import { decidePayerFor } from './payer-server';
import { finishDealCardSetupCore, startDealCardSetupCore, type CompletedSetupSession, type FinishCardDeps, type StartCardDeps } from './card-core';

function startDeps(): StartCardDeps {
  return {
    decide: async (userId) => {
      const { decision, academyCustomerId } = await decidePayerFor(userId);
      const target = decision.kind === 'academy' ? 'academy' : decision.kind === 'needs_card' ? decision.target : 'intelligence';
      return { target, academyCustomerId };
    },
    intelligenceCustomer: async (userId) => {
      const profile = await loadBillingProfile(userId);
      return profile ? ensureStripeCustomer(profile, profile.email) : null;
    },
    createSession: async (p) => {
      const session = await getStripe().checkout.sessions.create({
        mode: 'setup',
        currency: 'gbp',
        customer: p.customer,
        payment_method_types: ['card'],
        client_reference_id: p.userId,
        metadata: p.metadata,
        setup_intent_data: { metadata: p.metadata },
        success_url: p.successUrl,
        cancel_url: p.cancelUrl,
      });
      return session.url ?? null;
    },
    returnUrl,
  };
}

export const startDealCardSetup = (userId: string, returnPath: string) => startDealCardSetupCore(userId, returnPath, startDeps());

function finishDeps(): FinishCardDeps {
  return {
    setupPaymentMethod: async (setupIntentId) => {
      const si = await getStripe().setupIntents.retrieve(setupIntentId);
      const pm = si.payment_method;
      return typeof pm === 'string' ? pm : (pm?.id ?? null);
    },
    saveAcademyDealPm: async (userId, pm) => {
      const { error } = await createAdminClient().from('academy_links').update({ deal_pm_id: pm }).eq('profile_id', userId);
      if (error) throw new Error('deal_pm_id not saved');
    },
    saveIntelligenceCard: (userId, customerId, pm) => savePaymentMethod(userId, customerId, pm),
  };
}

/** For the Stripe webhook (checkout.session.completed with metadata.kind 'deal_charge_card'). */
export const finishDealCardSetup = (session: CompletedSetupSession) => finishDealCardSetupCore(session, finishDeps());
