import 'server-only';

/**
 * Reads the deal charge billing_settings rows. Any failure reads as the defaults, which are OFF, so a database
 * that has not had the "Academy Batch 17" block run behaves exactly as before (credit).
 */
import { createAdminClient } from '../supabase/admin';
import { hasServiceRole } from '../credit/db';
import { DEAL_CHARGE_SETTING_KEYS, DEFAULT_DEAL_CHARGE_SETTINGS, parseDealChargeSettings, type DealChargeSettings } from './settings';

export async function readDealChargeSettings(): Promise<DealChargeSettings> {
  if (!hasServiceRole()) return DEFAULT_DEAL_CHARGE_SETTINGS;
  try {
    const { data, error } = await createAdminClient().from('billing_settings').select('key, value').in('key', Object.values(DEAL_CHARGE_SETTING_KEYS));
    if (error) {
      console.warn('[deal-charges] settings unreadable, using the defaults:', error.code ?? 'error');
      return DEFAULT_DEAL_CHARGE_SETTINGS;
    }
    return parseDealChargeSettings((data ?? []) as { key: string; value: unknown }[]);
  } catch (err) {
    console.warn('[deal-charges] settings unreadable, using the defaults:', (err as Error)?.message ?? err);
    return DEFAULT_DEAL_CHARGE_SETTINGS;
  }
}
