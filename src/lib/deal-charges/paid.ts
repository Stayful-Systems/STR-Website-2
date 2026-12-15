/**
 * Academy Batch 17, Phase 5: "paid by a card charge" is house spend for the credit code.
 * A use paid by `paidByCharge` (a deal_charges id) skips every credit step exactly as an admin's does.
 * With no charge id this is the caller's own admin flag, so the credit path is unchanged.
 */
export function houseSpend(adminUser: boolean, paidByCharge?: string | null): boolean {
  return adminUser || Boolean(paidByCharge);
}
