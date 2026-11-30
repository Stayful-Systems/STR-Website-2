/**
 * The next block charge, called (fire and forget) when a consumed report says a
 * recharge is due. Block uniqueness is the database's job (ad_report_block_open).
 * Phase 3 replaces the body.
 */
export async function chargeNextBlock(_ownerId: string): Promise<void> {
  // Phase 3 replaces the body.
}
