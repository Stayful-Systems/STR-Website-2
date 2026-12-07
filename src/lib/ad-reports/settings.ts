/**
 * Batch 69: the ad report billing_settings rows, one parser (parseAdReportSettings).
 * Seeded in supabase/schema.sql's Batch 69 block; a missing or malformed value
 * falls back to its default, which is the seed (settings.test.ts pins the two).
 *
 *   ad_report_price_pence    price of one report, pence
 *   ad_report_block_size     reports in a prepaid block
 *   ad_report_recharge_at    reports used in a block before the next one is charged
 *   ad_report_daily_cap      ad reports a member may start per UK day
 *   ad_report_grace_hours    hours after a declined payment before contact-only
 *
 * Pure: no network, no database, no server-only. The reader is settings-server.ts.
 */

export interface AdReportSettings {
  pricePence: number;
  blockSize: number;
  rechargeAt: number;
  dailyCap: number;
  graceHours: number;
}

export const AD_REPORT_SETTING_KEYS = {
  pricePence: 'ad_report_price_pence',
  blockSize: 'ad_report_block_size',
  rechargeAt: 'ad_report_recharge_at',
  dailyCap: 'ad_report_daily_cap',
  graceHours: 'ad_report_grace_hours',
} as const satisfies Record<keyof AdReportSettings, string>;

export const DEFAULT_AD_REPORT_SETTINGS: AdReportSettings = {
  pricePence: 350,
  blockSize: 10,
  rechargeAt: 8,
  dailyCap: 20,
  graceHours: 24,
};

export type AdReportSettingRow = { key: string; value: unknown };

function wholeIn(raw: unknown, min: number, max: number, fallback: number): number {
  if (raw === null || raw === undefined || typeof raw === 'boolean' || (typeof raw === 'string' && raw.trim() === '')) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

/** The five settings from billing_settings rows (any other key is ignored). */
export function parseAdReportSettings(rows: readonly AdReportSettingRow[] | null | undefined): AdReportSettings {
  const kv = new Map<string, unknown>();
  for (const r of rows ?? []) if (r && typeof r.key === 'string') kv.set(r.key, r.value);
  const d = DEFAULT_AD_REPORT_SETTINGS;
  const k = AD_REPORT_SETTING_KEYS;
  const blockSize = wholeIn(kv.get(k.blockSize), 1, 1000, d.blockSize);
  return {
    pricePence: wholeIn(kv.get(k.pricePence), 1, 100000, d.pricePence),
    blockSize,
    rechargeAt: wholeIn(kv.get(k.rechargeAt), 0, blockSize, Math.min(d.rechargeAt, blockSize)),
    dailyCap: wholeIn(kv.get(k.dailyCap), 1, 10000, d.dailyCap),
    graceHours: wholeIn(kv.get(k.graceHours), 1, 720, d.graceHours),
  };
}
