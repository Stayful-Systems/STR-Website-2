import 'server-only';

import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { AD_REPORT_SETTING_KEYS, DEFAULT_AD_REPORT_SETTINGS, parseAdReportSettings, type AdReportSettings } from './settings.ts';

/** The ad report settings from billing_settings; the defaults when the database cannot be read. */
export async function readAdReportSettings(): Promise<AdReportSettings> {
  if (!hasServiceRole()) return DEFAULT_AD_REPORT_SETTINGS;
  try {
    const { data, error } = await createAdminClient()
      .from('billing_settings')
      .select('key, value')
      .in('key', Object.values(AD_REPORT_SETTING_KEYS));
    if (error) return DEFAULT_AD_REPORT_SETTINGS;
    return parseAdReportSettings(data as { key: string; value: unknown }[]);
  } catch {
    return DEFAULT_AD_REPORT_SETTINGS;
  }
}
