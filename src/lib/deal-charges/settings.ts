/**
 * Academy Batch 17: the five billing_settings rows for card-per-deal charges.
 * Seeded in supabase/schema.sql's "Academy Batch 17" block (jsonb values); a missing or malformed value falls
 * back to its default, which is the seed (a test reads schema.sql and pins the two together).
 * Pure: no network, no database. The reader is in settings-server.ts.
 */
import { parseSwitch } from '../credit/unit-costs.ts';

export interface DealChargeSettings {
  enabled: boolean;
  netPence: number;
  vatOn: boolean;
  vatPct: number;
  dailyCap: number;
}

export const DEAL_CHARGE_SETTING_KEYS = {
  enabled: 'deal_charge_enabled',
  netPence: 'deal_charge_net_pence',
  vatOn: 'deal_charge_vat_on',
  vatPct: 'deal_charge_vat_pct',
  dailyCap: 'deal_charge_daily_cap',
} as const satisfies Record<keyof DealChargeSettings, string>;

export const DEFAULT_DEAL_CHARGE_SETTINGS: DealChargeSettings = {
  enabled: false,
  netPence: 350,
  vatOn: false,
  vatPct: 20,
  dailyCap: 10,
};

export type DealChargeSettingRow = { key: string; value: unknown };

function numberIn(raw: unknown, min: number, max: number, fallback: number, integer: boolean): number {
  if (raw === null || raw === undefined || typeof raw === 'boolean' || (typeof raw === 'string' && raw.trim() === '')) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) return fallback;
  return n;
}

/** The settings from billing_settings rows (any other key is ignored). */
export function parseDealChargeSettings(rows: readonly DealChargeSettingRow[] | null | undefined): DealChargeSettings {
  const kv = new Map<string, unknown>();
  for (const r of rows ?? []) if (r && typeof r.key === 'string') kv.set(r.key, r.value);
  const d = DEFAULT_DEAL_CHARGE_SETTINGS;
  const k = DEAL_CHARGE_SETTING_KEYS;
  return {
    enabled: parseSwitch(kv.get(k.enabled)),
    netPence: numberIn(kv.get(k.netPence), 50, 100000, d.netPence, true),
    vatOn: parseSwitch(kv.get(k.vatOn)),
    vatPct: numberIn(kv.get(k.vatPct), 0, 100, d.vatPct, false),
    dailyCap: numberIn(kv.get(k.dailyCap), 0, 1000, d.dailyCap, true),
  };
}
