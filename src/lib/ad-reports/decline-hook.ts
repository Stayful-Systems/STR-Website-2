/**
 * A block payment that failed or was disputed: sends the 'declined' alert (email
 * and text; a dispute uses the dispute wording and the same key). Called once per
 * decline run (the first failure only, or a dispute once applied), never throws.
 * The admin email for a dispute is the webhook's own.
 */
export async function onBlockDeclined(ownerId: string, blockNo: number, opts: { disputed: boolean }): Promise<void> {
  try {
    // Imported when used: alerts-server reaches back into the Stripe module for the cron.
    const { sendDeclinedAlert } = await import('./alerts-server.ts');
    await sendDeclinedAlert(ownerId, blockNo, opts);
  } catch {
    console.error(`[ad-reports] decline alert for ${ownerId} failed`);
  }
}
