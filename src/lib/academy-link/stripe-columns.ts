import type { AcademyStripe, MemberStatus } from "./member.ts";

/**
 * Batch 17 (contract 13): the academy Stripe ids cached on academy_links beside member_status. Only an
 * ACTIVE membership with a stripe block keeps them; anything else writes null for both, so an ended
 * membership stops pointing at the academy customer. Never touches deal_pm_id or profiles.stripe_customer_id.
 */
export function stripeColumns(status: MemberStatus, stripe: AcademyStripe | null | undefined): { stripe_account: string | null; stripe_customer_id: string | null } {
  if (status !== "active" || !stripe) return { stripe_account: null, stripe_customer_id: null };
  return { stripe_account: stripe.account, stripe_customer_id: stripe.customerId };
}
