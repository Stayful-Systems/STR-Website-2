import { chargeNextBlock as charge } from './stripe-server.ts';

/**
 * The next block charge, called (fire and forget) when a consumed report says a
 * recharge is due. Block uniqueness is the database's job (ad_report_block_open);
 * the charge itself is stripe-server.ts and never throws.
 */
export async function chargeNextBlock(ownerId: string): Promise<void> {
  await charge(ownerId);
}
