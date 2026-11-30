/**
 * Phase 6 fills this: the decline alerts (email and text) for a block payment
 * that failed or was disputed. Called once per decline run (the first failure
 * only), never throws.
 */
export async function onBlockDeclined(_ownerId: string, _blockNo: number, _opts: { disputed: boolean }): Promise<void> {
  // Phase 6 fills this.
}
