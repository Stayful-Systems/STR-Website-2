/**
 * Academy Batch 17, Phase 3: adding or updating the card a deal charge uses. Pure: Stripe and the database come in
 * as deps. An academy member's card goes on the ACADEMY customer as academy_links.deal_pm_id only; the academy
 * customer's invoice default and subscriptions are never touched. Nothing is saved until the webhook sees a
 * completed session, so an abandoned setup saves nothing.
 */

export const DEAL_CARD_KIND = 'deal_charge_card';
export type CardTarget = 'academy' | 'intelligence';

/** A same-site path only: starts with a single '/', no scheme, no backslash, no control characters. */
export function safeReturnPath(p: string): string | null {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /[\u0000-\u001f]/.test(p)) return null;
  return p;
}

export interface StartCardDeps {
  /** The payer decision's card target and, for 'academy', the academy customer. */
  decide(userId: string): Promise<{ target: CardTarget; academyCustomerId: string | null }>;
  /** The Intelligence profile's Stripe customer (created when missing). */
  intelligenceCustomer(userId: string): Promise<string | null>;
  createSession(p: { customer: string; userId: string; metadata: Record<string, string>; successUrl: string; cancelUrl: string }): Promise<string | null>;
  returnUrl(path: string, params: Record<string, string>): string;
}

export type StartCardResult = { ok: true; url: string; target: CardTarget } | { ok: false; error: 'bad_path' | 'no_customer' | 'stripe_error' };

export async function startDealCardSetupCore(userId: string, returnPath: string, deps: StartCardDeps): Promise<StartCardResult> {
  const path = safeReturnPath(returnPath);
  if (!path) return { ok: false, error: 'bad_path' };
  try {
    const d = await deps.decide(userId);
    const target: CardTarget = d.target === 'academy' && d.academyCustomerId ? 'academy' : 'intelligence';
    const customer = target === 'academy' ? d.academyCustomerId : await deps.intelligenceCustomer(userId);
    if (!customer) return { ok: false, error: 'no_customer' };
    const url = await deps.createSession({
      customer,
      userId,
      metadata: { kind: DEAL_CARD_KIND, user_id: userId, target },
      successUrl: deps.returnUrl(path, { card: 'saved' }),
      cancelUrl: deps.returnUrl(path, { card: 'cancelled' }),
    });
    return url ? { ok: true, url, target } : { ok: false, error: 'stripe_error' };
  } catch {
    return { ok: false, error: 'stripe_error' };
  }
}

export interface FinishCardDeps {
  /** The payment method a setup intent saved, or null. */
  setupPaymentMethod(setupIntentId: string): Promise<string | null>;
  /** academy_links.deal_pm_id for this profile. The only write for the academy target. */
  saveAcademyDealPm(userId: string, paymentMethodId: string): Promise<void>;
  /** The Intelligence path (savePaymentMethod). */
  saveIntelligenceCard(userId: string, customerId: string | null, paymentMethodId: string): Promise<void>;
}

export interface CompletedSetupSession {
  mode?: string | null;
  metadata?: Record<string, string> | null;
  customer?: string | { id: string } | null;
  setup_intent?: string | { id: string } | null;
}

export type FinishCardResult = { handled: boolean; note: string };

export async function finishDealCardSetupCore(session: CompletedSetupSession, deps: FinishCardDeps): Promise<FinishCardResult> {
  const m = session.metadata ?? {};
  if (m.kind !== DEAL_CARD_KIND) return { handled: false, note: 'not a deal charge card' };
  const userId = m.user_id;
  const target = m.target;
  if (!userId || (target !== 'academy' && target !== 'intelligence')) return { handled: false, note: 'deal charge card without user or target' };
  const siId = typeof session.setup_intent === 'string' ? session.setup_intent : (session.setup_intent?.id ?? null);
  if (!siId) return { handled: false, note: 'no setup intent' };
  const pm = await deps.setupPaymentMethod(siId);
  if (!pm) return { handled: false, note: 'no payment method on the setup' };
  if (target === 'academy') {
    await deps.saveAcademyDealPm(userId, pm);
    return { handled: true, note: 'deal charge card saved (academy)' };
  }
  const customerId = typeof session.customer === 'string' ? session.customer : (session.customer?.id ?? null);
  await deps.saveIntelligenceCard(userId, customerId, pm);
  return { handled: true, note: 'deal charge card saved (intelligence)' };
}
