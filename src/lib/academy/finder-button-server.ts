import 'server-only';
import { getBillingSettings } from '../credit/unit-costs';
import { academyTierFor } from '../member-feeds/access';
import { finderOrigin } from './finder-button';

/**
 * The academy origin for the "Find letting agents here" button, or null (hidden). The switch is read first, so with it
 * off nobody costs an academy call. The tier comes from the academy_links cache (10 minutes), never a call per render.
 * Any failure hides the button.
 */
export async function agentFinderOriginFor(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    if (!(await getBillingSettings()).agentFinderButton) return null;
    return finderOrigin({ switchOn: true, tier: await academyTierFor(userId), academyUrl: process.env.ACADEMY_URL });
  } catch {
    return null;
  }
}
