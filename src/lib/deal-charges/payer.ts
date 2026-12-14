/**
 * Academy Batch 17, Phase 3: who pays for a deal charge. PURE: every fact is passed in, nothing is read here.
 *
 * The academy card is used only for an ACTIVE academy member whose Stripe account is the same account as
 * Intelligence's own. Anyone else pays from the Intelligence profile's card. profiles.stripe_customer_id is never
 * written by this module.
 */

export interface PayerCard {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface PayerLink {
  memberStatus: string | null;
  stripeAccount: string | null;
  stripeCustomerId: string | null;
  dealPmId: string | null;
  /** When the academy last answered (academy_links.checked_at). Charging never uses an answer older than the cache TTL. */
  checkedAt: string | null;
}

/** Same 10 minutes as the academy answer cache (member-feeds/access.ts). The 24 h grace does NOT apply to charging. */
export const PAYER_ACADEMY_TTL_MS = 10 * 60_000;

export function academyAnswerFresh(checkedAt: string | null | undefined, now: Date): boolean {
  if (!checkedAt) return false;
  const t = Date.parse(checkedAt);
  if (!Number.isFinite(t)) return false;
  const age = now.getTime() - t;
  return age >= 0 && age < PAYER_ACADEMY_TTL_MS;
}

export interface PayerAcademyCustomer {
  /** customer.invoice_settings.default_payment_method */
  invoiceDefaultPmId: string | null;
  /** default_payment_method of each of the customer's subscriptions (any status; filtered here). */
  subscriptions: { status: string; defaultPmId: string | null }[];
  /** Attached payment methods of type card. */
  cards: PayerCard[];
}

export interface PayerFacts {
  link: PayerLink | null;
  /** Intelligence's own Stripe account id, or null when it could not be read. */
  ownAccountId: string | null;
  /** null when the academy customer could not be read. */
  academyCustomer: PayerAcademyCustomer | null;
  profile: { stripeCustomerId: string | null; defaultPmId: string | null } | null;
  /** The profile's default card, or null when none or unreadable. */
  intelligenceCard: PayerCard | null;
  now: Date;
}

export type PayerDecision =
  | { kind: 'academy'; customerId: string; paymentMethodId: string; card: { brand: string; last4: string } }
  | { kind: 'intelligence'; customerId: string; paymentMethodId: string; card: { brand: string; last4: string } }
  | { kind: 'needs_card'; reason: 'none' | 'expired' | 'not_usable'; target: 'academy' | 'intelligence' };

/** A card is expired once its last month has passed (a card is good through the end of its expiry month). */
export function cardExpired(card: { expMonth: number; expYear: number }, now: Date): boolean {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  return card.expYear < y || (card.expYear === y && card.expMonth < m);
}

const LIVE_SUB = new Set(['active', 'trialing', 'past_due']);

const view = (c: PayerCard) => ({ brand: c.brand, last4: c.last4 });

/** The academy customer's card in the agreed order, or why there is none. */
function pickAcademyCard(c: PayerAcademyCustomer | null, dealPmId: string | null, now: Date): { card: PayerCard } | { reason: 'none' | 'expired' | 'not_usable' } {
  if (!c) return { reason: 'not_usable' };
  if (c.cards.length === 0) return { reason: 'none' };
  const usable = (id: string | null) => {
    if (!id) return null;
    const card = c.cards.find((x) => x.id === id);
    return card && !cardExpired(card, now) ? card : null;
  };
  const chosen =
    usable(dealPmId) ??
    usable(c.invoiceDefaultPmId) ??
    c.subscriptions.filter((s) => LIVE_SUB.has(s.status)).map((s) => usable(s.defaultPmId)).find((x) => x) ??
    (c.cards.length === 1 ? usable(c.cards[0].id) : null);
  if (chosen) return { card: chosen };
  return { reason: c.cards.every((x) => cardExpired(x, now)) ? 'expired' : 'not_usable' };
}

export function choosePayer(f: PayerFacts): PayerDecision {
  const l = f.link;
  const academyEligible = Boolean(
    l && l.memberStatus === 'active' && academyAnswerFresh(l.checkedAt, f.now) && l.stripeAccount && f.ownAccountId && l.stripeAccount === f.ownAccountId && l.stripeCustomerId,
  );
  if (academyEligible && l) {
    const picked = pickAcademyCard(f.academyCustomer, l.dealPmId, f.now);
    if ('card' in picked) return { kind: 'academy', customerId: l.stripeCustomerId!, paymentMethodId: picked.card.id, card: view(picked.card) };
    return { kind: 'needs_card', reason: picked.reason, target: 'academy' };
  }

  const p = f.profile;
  if (!p || !p.stripeCustomerId || !p.defaultPmId) return { kind: 'needs_card', reason: 'none', target: 'intelligence' };
  const card = f.intelligenceCard;
  if (!card || card.id !== p.defaultPmId) return { kind: 'needs_card', reason: 'not_usable', target: 'intelligence' };
  if (cardExpired(card, f.now)) return { kind: 'needs_card', reason: 'expired', target: 'intelligence' };
  return { kind: 'intelligence', customerId: p.stripeCustomerId, paymentMethodId: card.id, card: view(card) };
}
