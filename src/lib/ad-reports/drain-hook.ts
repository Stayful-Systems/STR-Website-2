import { drainOwner, DRAIN_BUDGET_MS, type DrainResult } from './drain.ts';

/**
 * After a block is paid on a card update (and from the cron), run the held ad
 * reports oldest first, at most five, within the budget. Never throws.
 *
 * The live wiring (funnel-server.ts) is imported when called: it reaches back
 * into the Stripe module through the consume wrapper, so a plain import would
 * make a cycle.
 */
export async function drainHeldReports(ownerId: string, opts: { budgetMs?: number } = {}): Promise<DrainResult | null> {
  try {
    const { liveDrainDeps } = await import('./funnel-server.ts');
    return await drainOwner(ownerId, liveDrainDeps(), { budgetMs: opts.budgetMs ?? DRAIN_BUDGET_MS });
  } catch {
    console.error(`[ad-reports] held drain for ${ownerId} failed`);
    return null;
  }
}
