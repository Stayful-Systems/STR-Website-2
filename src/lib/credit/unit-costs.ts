import { adminClient, hasServiceRole } from './db.ts';
import { UNIT_COST_SEED, seedTable, unitKey, type UnitCost, type UnitCostTable, DEFAULT_MARKUP, DEFAULT_FUNNEL_MARKUP } from './costs.ts';
import { DEFAULT_SPEND_RATES, type SpendRates } from './pricing.ts';
import { parseLadder, DEFAULT_DEAL_OPEN_LADDER, type DealOpenLadder } from '../marketplace/ladder.ts';
import { DEFAULT_DEAL_PRICING, effectivePricingDate, parseDateSetting, parseDays, parsePence, parsePlanCredit, parseRangePct, type DealPricing } from './deal-pricing.ts';
import { parseR2rBar, R2R_QUALIFIED_PROFIT } from '../listing/screen.ts';
import { DEAL_CHECKS_KEY, DEFAULT_DEAL_CHECKS, DEFAULT_LOW_ENTRY, LOW_ENTRY_KEY, parseDealChecks, parseLowEntry, type DealChecksSettings, type LowEntrySettings } from '../deal-quality/config.ts';
import { DEFAULT_LIFECYCLE, parseLifecycle, type LifecycleSettings } from '../lifecycle/settings.ts';
import { DEFAULT_INTELLIGENCE, parseIntelligence, type IntelligenceSettings } from '../intelligence/settings.ts';
import { DEFAULT_VOICE, parseVoice, type VoiceSettings } from '../voice/settings.ts';
import { DEFAULT_STANDOUT, parseStandout, type StandoutSettings } from '../standout/settings.ts';
import { BRIEFING_CEILING_PENCE } from '../briefing/decide.ts';

/**
 * Live unit costs and billing settings, read from Supabase with a short
 * in-memory cache so the meter never adds a round trip per provider call.
 * Without a service role (local dev, tests) the code seed is used.
 */

const CACHE_MS = 60_000;

let tableCache: { at: number; table: UnitCostTable } | null = null;
let settingsCache: { at: number; settings: BillingSettings } | null = null;

export interface BillingSettings {
  welcomeGrantPence: number;
  lowBalanceRatio: number;
  baseMarkup: number;
  /**
   * Multiplier for white-label funnel leads, which are high volume and
   * repeat, so they are priced below the x5 the analyser charges. Lives
   * here rather than on the unit_costs rows so changing it cannot reprice
   * the members-only analyser by accident.
   */
  funnelMarkup: number;
  spendRates: SpendRates;
  topupPresetsPence: number[];
  referralPence: number;
  /** What opening a marketplace deal sheet costs, by annual profit band. */
  dealOpenLadder: DealOpenLadder;
  /**
   * How long a marketplace deal is held back from accounts that have never
   * paid (src/lib/marketplace/visibility.ts). 0 switches the window off.
   */
  freeDealDelayHours: number;
  /**
   * Batch 10's fixed prices and dates (src/lib/credit/deal-pricing.ts): the
   * full analysis, the PMI add-on, daily deals, analysis reuse, 1:1 plan
   * credit and the date it starts, and the profit range widths.
   */
  dealPricing: DealPricing;
  /** Batch 12: the one-off credit for a complete profile (src/lib/profile/credit.ts), in pence. */
  profileCompletePence: number;
  /** Batch 12: the share (%) of the non-mandatory questions that need a real answer, not "Not sure", before that credit is paid. */
  profileCreditMinRealPct: number;
  /** Batch 16: the rent-to-rent bar, £ a year of profit after rent (src/lib/listing/screen.ts parseR2rBar). */
  r2rQualifiedProfit: number;
  /**
   * Batch 16: the most PropertyData long-let lookups the market snapshot may
   * make for its areas in a UTC day, failed attempts included
   * (src/lib/market/area-longlet.ts). 0 stops them.
   */
  areaRentDailyAttempts: number;
  /** Batch 16, Part F: the low-entry stream's bar and the nationwide search's limits (src/lib/deal-quality/config.ts). */
  lowEntry: LowEntrySettings;
  /** Batch 16, Part B: the daily checks' limits (billing_settings.deal_checks); a re-screen reads validDays from here. */
  dealChecks: DealChecksSettings;
  /** Batch 20: the starter pack, the £5 low-credit decision and the inactivity rules (src/lib/lifecycle/settings.ts). */
  lifecycle: LifecycleSettings;
  /** Batch 22: the reveal, accuracy levels, member searches, welcome and first-time prices, call prices (src/lib/intelligence/settings.ts). */
  intelligence: IntelligenceSettings;
  /** Batch 23: calls from Stayful Intelligence — hours, limits, the low-credit trigger, retention (src/lib/voice/settings.ts). */
  voice: VoiceSettings;
  /** Batch 25: standout deals, deal calls and the slower-spender nudge (src/lib/standout/settings.ts). */
  standout: StandoutSettings;
  /**
   * Batch 23b: the kill switch for AI-written morning briefings
   * (billing_settings.briefings_enabled). Off: template openers for
   * everyone, nothing charged. Missing or unreadable reads as off.
   */
  briefingsEnabled: boolean;
  /** Batch 25: the "Find letting agents here" button on Market Explorer (billing_settings.academy_agent_finder_button). Off when missing. */
  agentFinderButton: boolean;
  /** R3: the most a briefing may be charged, base pence (billing_settings.briefing_ceiling_pence); 3p when absent. */
  briefingCeilingPence: number;
}

/** R3: one source for the briefing ceiling default; decide.ts owns the figure. */
export const DEFAULT_BRIEFING_CEILING_PENCE = BRIEFING_CEILING_PENCE;

export const DEFAULT_AREA_RENT_DAILY_ATTEMPTS = 40;

export const DEFAULT_PROFILE_COMPLETE_PENCE = 500;
export const DEFAULT_PROFILE_CREDIT_MIN_REAL_PCT = 75;

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  welcomeGrantPence: 2000,
  lowBalanceRatio: 0.8,
  baseMarkup: DEFAULT_MARKUP,
  funnelMarkup: DEFAULT_FUNNEL_MARKUP,
  spendRates: DEFAULT_SPEND_RATES,
  topupPresetsPence: [1000, 2500, 5000],
  referralPence: 1000,
  dealOpenLadder: DEFAULT_DEAL_OPEN_LADDER,
  freeDealDelayHours: 48,
  dealPricing: DEFAULT_DEAL_PRICING,
  profileCompletePence: DEFAULT_PROFILE_COMPLETE_PENCE,
  profileCreditMinRealPct: DEFAULT_PROFILE_CREDIT_MIN_REAL_PCT,
  r2rQualifiedProfit: R2R_QUALIFIED_PROFIT,
  areaRentDailyAttempts: DEFAULT_AREA_RENT_DAILY_ATTEMPTS,
  lowEntry: DEFAULT_LOW_ENTRY,
  dealChecks: DEFAULT_DEAL_CHECKS,
  lifecycle: DEFAULT_LIFECYCLE,
  intelligence: DEFAULT_INTELLIGENCE,
  voice: DEFAULT_VOICE,
  standout: DEFAULT_STANDOUT,
  briefingsEnabled: false,
  agentFinderButton: false,
  briefingCeilingPence: DEFAULT_BRIEFING_CEILING_PENCE,
};

/** Whole attempts from 0 to 1,000; anything else is the default. */
function parseAttempts(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number.NaN;
  return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : DEFAULT_AREA_RENT_DAILY_ATTEMPTS;
}

export function invalidateCreditCaches(): void {
  tableCache = null;
  settingsCache = null;
}

export async function getUnitCostTable(): Promise<UnitCostTable> {
  if (tableCache && Date.now() - tableCache.at < CACHE_MS) return tableCache.table;
  if (!hasServiceRole()) return seedTable();
  try {
    const { data, error } = await (await adminClient()).from('unit_costs').select('provider, unit, label, unit_cost_pence, markup, notes');
    if (error) throw new Error(error.message);
    const table: UnitCostTable = seedTable();
    for (const r of data ?? []) {
      const row: UnitCost = { provider: String(r.provider), unit: String(r.unit), label: String(r.label), unitCostPence: Number(r.unit_cost_pence) || 0, markup: Number(r.markup) || DEFAULT_MARKUP, notes: (r.notes as string | null) ?? null };
      table.set(unitKey(row.provider, row.unit), row);
    }
    tableCache = { at: Date.now(), table };
    return table;
  } catch (err) {
    console.error('[credit] unit_costs read failed, using seed:', err);
    return seedTable();
  }
}

/** R3: a briefing ceiling from 0.1p to 100p; anything else is the 3p default. */
export function parseBriefingCeiling(raw: unknown): number {
  const n = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
  return Number.isFinite(n) && n >= 0.1 && n <= 100 ? n : DEFAULT_BRIEFING_CEILING_PENCE;
}

/** An on/off setting: true or 'true' is on; anything else, missing included, is off. */
export function parseSwitch(raw: unknown): boolean {
  return raw === true || raw === 'true';
}

export async function getBillingSettings(): Promise<BillingSettings> {
  if (settingsCache && Date.now() - settingsCache.at < CACHE_MS) return settingsCache.settings;
  if (!hasServiceRole()) return DEFAULT_BILLING_SETTINGS;
  try {
    const { data, error } = await (await adminClient()).from('billing_settings').select('key, value');
    if (error) throw new Error(error.message);
    const kv = new Map<string, unknown>((data ?? []).map((r) => [String(r.key), r.value]));
    const num = (k: string, d: number) => {
      const v = Number(kv.get(k));
      return Number.isFinite(v) ? v : d;
    };
    const rates = (kv.get('spend_rates') ?? {}) as Partial<Record<keyof SpendRates, number>>;
    const presets = kv.get('topup_presets_pence');
    const settings: BillingSettings = {
      welcomeGrantPence: num('welcome_grant_pence', 2000),
      lowBalanceRatio: num('low_balance_ratio', 0.8),
      baseMarkup: num('base_markup', DEFAULT_MARKUP),
      funnelMarkup: num('funnel_markup', DEFAULT_FUNNEL_MARKUP),
      spendRates: {
        plan: Number(rates.plan) || 1,
        welcome: Number(rates.welcome) || 1,
        topup: Number(rates.topup) || 1.3,
        adjustment: Number(rates.adjustment) || 1.3,
      },
      topupPresetsPence: Array.isArray(presets) && presets.length ? presets.map(Number).filter((n) => Number.isFinite(n) && n > 0) : [1000, 2500, 5000],
      referralPence: num('referral_pence', 1000),
      dealOpenLadder: parseLadder(kv.get('deal_open_ladder')),
      freeDealDelayHours: Math.max(0, num('free_deal_delay_hours', 48)),
      dealPricing: {
        fullAnalysisPence: parsePence(kv.get('full_analysis_pence'), DEFAULT_DEAL_PRICING.fullAnalysisPence),
        pmiAddonPence: parsePence(kv.get('pmi_addon_pence'), DEFAULT_DEAL_PRICING.pmiAddonPence),
        todays5DailyPence: parsePence(kv.get('todays_5_daily_pence'), DEFAULT_DEAL_PRICING.todays5DailyPence),
        analysisReuseDays: parseDays(kv.get('analysis_reuse_days'), DEFAULT_DEAL_PRICING.analysisReuseDays),
        planCreditPence: parsePlanCredit(kv.get('plan_credit_pence')),
        // The saved date applies only once the members' notice has announced it.
        newPricingFrom: effectivePricingDate(parseDateSetting(kv.get('new_pricing_from')), parseDateSetting(kv.get('pricing_notice_date'))),
        newPricingPlanned: parseDateSetting(kv.get('new_pricing_from')),
        pricingNoticeFor: parseDateSetting(kv.get('pricing_notice_date')),
        profitRangePct: parseRangePct(kv.get('profit_range_pct')),
      },
      profileCompletePence: Math.max(0, Math.round(num('profile_complete_pence', DEFAULT_PROFILE_COMPLETE_PENCE))),
      profileCreditMinRealPct: Math.min(100, Math.max(0, num('profile_credit_min_real_pct', DEFAULT_PROFILE_CREDIT_MIN_REAL_PCT))),
      r2rQualifiedProfit: parseR2rBar(kv.get('r2r_qualified_profit')),
      areaRentDailyAttempts: parseAttempts(kv.get('area_rent_daily_attempts')),
      lowEntry: parseLowEntry(kv.get(LOW_ENTRY_KEY)),
      dealChecks: parseDealChecks(kv.get(DEAL_CHECKS_KEY)),
      lifecycle: parseLifecycle((key) => kv.get(key)),
      intelligence: parseIntelligence((key) => kv.get(key)),
      voice: parseVoice((key) => kv.get(key)),
      standout: parseStandout((key) => kv.get(key)),
      briefingsEnabled: parseSwitch(kv.get('briefings_enabled')),
      agentFinderButton: parseSwitch(kv.get('academy_agent_finder_button')),
      briefingCeilingPence: parseBriefingCeiling(kv.get('briefing_ceiling_pence')),
    };
    settingsCache = { at: Date.now(), settings };
    return settings;
  } catch (err) {
    console.error('[credit] billing_settings read failed, using defaults:', err);
    return DEFAULT_BILLING_SETTINGS;
  }
}

/** Inserts any seed rows missing from unit_costs. Never overwrites an edit. */
export async function syncUnitCosts(): Promise<number> {
  if (!hasServiceRole()) return 0;
  const admin = await adminClient();
  const { data } = await admin.from('unit_costs').select('provider, unit');
  const have = new Set((data ?? []).map((r) => unitKey(String(r.provider), String(r.unit))));
  const missing = UNIT_COST_SEED.filter((s) => !have.has(unitKey(s.provider, s.unit)));
  if (missing.length === 0) return 0;
  const { error } = await admin.from('unit_costs').upsert(
    missing.map((s) => ({ provider: s.provider, unit: s.unit, label: s.label, unit_cost_pence: s.unitCostPence, markup: s.markup ?? DEFAULT_MARKUP, notes: s.notes ?? null, updated_by: 'seed' })),
    { onConflict: 'provider,unit', ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
  invalidateCreditCaches();
  return missing.length;
}

export async function updateUnitCost(provider: string, unit: string, patch: { unitCostPence?: number; markup?: number; notes?: string | null }, updatedBy: string): Promise<void> {
  const admin = await adminClient();
  const row: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: updatedBy };
  if (patch.unitCostPence !== undefined) row.unit_cost_pence = patch.unitCostPence;
  if (patch.markup !== undefined) row.markup = patch.markup;
  if (patch.notes !== undefined) row.notes = patch.notes;
  const { error } = await admin.from('unit_costs').update(row).eq('provider', provider).eq('unit', unit);
  if (error) throw new Error(error.message);
  invalidateCreditCaches();
}

export async function updateBillingSetting(key: string, value: unknown): Promise<void> {
  const admin = await adminClient();
  const { error } = await admin.from('billing_settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
  invalidateCreditCaches();
}
