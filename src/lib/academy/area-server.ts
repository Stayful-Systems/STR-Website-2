import 'server-only';
import { adminClient, hasServiceRole } from '../credit/db';
import { getAreaCardsWithin } from '../market/cached';
import { parseR2rBar } from '../listing/screen';
import type { AreaDeps } from './area-api';

/** The academy area read's real reads (Batch 25, Phase 1c). Market Explorer's own hourly-cached cards; two billing_settings keys. */
const CARDS_WAIT_MS = 20_000;
export const FINDER_SWITCH_KEY = 'academy_agent_finder_button';

async function settings(): Promise<{ enabled: boolean; r2rBar: unknown }> {
  if (!hasServiceRole()) return { enabled: false, r2rBar: undefined };
  const { data, error } = await (await adminClient()).from('billing_settings').select('key, value').in('key', [FINDER_SWITCH_KEY, 'r2r_qualified_profit']);
  if (error) throw new Error(error.message);
  const kv = new Map((data ?? []).map((r) => [String(r.key), r.value as unknown]));
  const sw = kv.get(FINDER_SWITCH_KEY);
  return { enabled: sw === true || sw === 'true', r2rBar: kv.get('r2r_qualified_profit') };
}

export function areaDeps(allow: (nowMs: number) => boolean): AreaDeps {
  return {
    enabled: async () => (await settings()).enabled,
    cards: () => getAreaCardsWithin(CARDS_WAIT_MS),
    screenOptions: async () => ({ r2rQualifiedProfit: parseR2rBar((await settings()).r2rBar) }),
    baseUrl: process.env.NEXT_PUBLIC_SITE_URL ?? 'https://intelligence.stayful.co.uk',
    allow,
  };
}
