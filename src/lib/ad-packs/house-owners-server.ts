import 'server-only';

import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { AD_PACK_KEYS, parseAdPackSettings } from './settings.ts';

/** Batch 68: the house account owner ids (billing_settings.ad_packs_house_owner_ids). A failed read is the empty list. */
export async function readHouseOwnerIds(): Promise<string[]> {
  if (!hasServiceRole()) return [];
  const { data } = await createAdminClient().from('billing_settings').select('key, value').eq('key', AD_PACK_KEYS.houseOwnerIds);
  return parseAdPackSettings((data ?? []) as { key: string; value: unknown }[]).houseOwnerIds;
}

/** Admin only (the runner checks the admin before it calls this). Replaces the list. */
export async function writeHouseOwnerIds(ids: string[]): Promise<boolean> {
  if (!hasServiceRole()) return false;
  const { error } = await createAdminClient().from('billing_settings').upsert({ key: AD_PACK_KEYS.houseOwnerIds, value: ids, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) console.error('[ad-packs] house owners write failed:', error.code ?? 'error');
  return !error;
}
