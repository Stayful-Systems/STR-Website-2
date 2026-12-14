/**
 * Batch 24: every {placeholder} and {#condition} a knowledge answer may use,
 * and how each is resolved when the answer is shown.
 *
 * Global values are read from the raw settings rows (billing_settings,
 * billing_plans, unit_costs) with no defaults: a row that is missing or not
 * a valid value resolves to null, and an approved answer that uses it is
 * marked stale and hidden until Zac approves it again. That is what a
 * renamed or removed setting looks like here. Each value is worked out the
 * way the product charges it (the same formatter, the same ladder, the same
 * call-minute row), so an answer can never quote a price the site doesn't
 * charge.
 *
 * Member values come from the member's own state (the Stayful Intelligence
 * view works them out once, in view-server.ts). They are never available on
 * a call: a caller is identified by caller ID alone, which can be faked
 * (persona rule phone_no_figures), so an entry allowed on calls may only use
 * global placeholders.
 *
 * Pure: no network, no database, no server-only.
 */
import { formatPence } from '../credit/deal-pricing.ts';
import { BALANCE_BANDS_PENCE, PRODUCT_FACTS, TEAM_EMAIL } from './config.ts';
import { SEAT_PERIOD_DAYS, SEAT_PRICE_PENCE } from '../team/rules.ts';
import { ACADEMY_FACTS } from '../academy/rules.ts';
import { parseWarningDays } from '../websites/grace-settings.ts';
import { WINDOW_END_HOUR, WINDOW_START_HOUR } from '../sms/uk-time.ts';
import { callFloorPence } from '../standout/notify.ts';
import { QUICK_MAX_WORDS, speakCharsFor, speakPricePence } from '../chat/voice-rules.ts';
import { deepQuote } from '../sourcing-demand/member-search-quote.ts';
import { ACTION_SETTING_BOUNDS, ACTION_SETTING_KEYS, type ActionSettings } from '../si-actions/settings.ts';
import { estimateAction } from '../credit/estimate.ts';
import type { UnitCostTable } from '../credit/costs.ts';

/** One billing_plans row, as read. */
export interface PlanRow {
  code: string;
  pricePence: number;
  interval: string;
  active: boolean;
}

/** One unit_costs row, as read. */
export interface UnitRow {
  unitCostPence: number;
  markup: number;
}

/** Everything a global placeholder may read, taken in one go when an answer is shown. */
export interface GlobalSnapshot {
  /** billing_settings key → value, exactly as stored (a JSON null is present, not missing). */
  settings: ReadonlyMap<string, unknown>;
  plans: readonly PlanRow[];
  /** `${provider}:${unit}` → the row. */
  units: ReadonlyMap<string, UnitRow>;
  /** Calls are switched on for members (SI_CALLS_ENABLED). */
  callsLive: boolean;
}

/** A member's own values, for the view and (Batch 26) the chat. Never on a call. */
export interface MemberValues {
  balancePence: number | null;
  /** Live deals ranked for them today; null when there is no stored count. */
  checked: number | null;
  tailored: boolean;
  alertsByText: boolean;
  freeMember: boolean;
  /** Batch 20's pack is on and not bought. */
  packAvailable: boolean;
  /** The welcome price on their revealed deals and the day it ends; null outside the window. */
  welcome: { fullPence: number; until: string } | null;
  /** The first deep report's price, when they haven't had one. */
  firstDeepPence: number | null;
  /** Part F's line, when nothing (or little) matches. */
  noMatch: string | null;
  /** Batch 29: a pack-only member's bonus and fresh reports (src/lib/credit/pack-rules.ts packMemberValues); null or absent for everyone else. */
  pack?: { packOnly: boolean; bonusPence: number; bonusExpires: string | null; freshLeft: number | null } | null;
}

export type Scope = 'global' | 'member';

export interface PlaceholderDef {
  /** What it is, for the admin catalogue and the drafting model. */
  label: string;
  scope: Scope;
  /** Where the value comes from, for the admin catalogue. */
  reads: string;
  resolve: (g: GlobalSnapshot, m: MemberValues | null) => string | null;
}

export interface ConditionDef {
  label: string;
  scope: Scope;
  resolve: (g: GlobalSnapshot, m: MemberValues | null) => boolean | null;
}

// ── Reading raw values strictly ─────────────────────────────────────────────

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const raw = (g: GlobalSnapshot, key: string): unknown => (g.settings.has(key) ? g.settings.get(key) : undefined);
/** A price in pence: present, a number, above zero. */
const pence = (g: GlobalSnapshot, key: string): number | null => {
  const n = num(raw(g, key));
  return n !== null && n > 0 ? n : null;
};
/** A number inside a stored object ("btl_finance".ltvPct); null when the row or the field is missing or not a number. */
const field = (g: GlobalSnapshot, key: string, name: string): number | null => {
  const v = raw(g, key);
  return v && typeof v === 'object' && !Array.isArray(v) ? num((v as Record<string, unknown>)[name]) : null;
};
/** Whole pounds with separators: 10000 → "£10,000". */
const pounds = (n: number): string => `£${Math.round(n).toLocaleString('en-GB')}`;
/** 75 → "75", 5.5 → "5.5". */
const pctText = (n: number): string => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
/** A whole number at least `min`. */
const whole = (g: GlobalSnapshot, key: string, min: number): number | null => {
  const n = num(raw(g, key));
  return n !== null && Number.isInteger(n) && n >= min ? n : null;
};

/** A true/false setting, stored as a JSON boolean (or the string of one); anything else is null. */
const flag = (g: GlobalSnapshot, key: string): boolean | null => {
  const v = raw(g, key);
  return v === true || v === 'true' ? true : v === false || v === 'false' ? false : null;
};

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** Small counts in words ("five"), larger ones in figures ("1,284"). */
export function countWords(n: number): string {
  return Number.isInteger(n) && n >= 0 && n < WORDS.length ? WORDS[n] : Math.round(n).toLocaleString('en-GB');
}

export const money = (p: number | null): string | null => (p === null ? null : formatPence(p));

/** "£10, £25 or £50". */
export function moneyList(ps: readonly number[]): string {
  const xs = ps.map(formatPence);
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`;
}

/** 9 → "9am", 19 → "7pm", 12 → "noon". */
export function hourWords(h: number): string {
  if (h === 0 || h === 24) return 'midnight';
  if (h === 12) return 'noon';
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** [1..5] → "weekdays"; [1..6] → "Monday to Saturday"; anything else listed. */
export function dayWords(days: readonly number[]): string {
  const ds = [...new Set(days)].sort((a, b) => a - b);
  if (ds.join() === '1,2,3,4,5') return 'weekdays';
  if (ds.join() === '0,1,2,3,4,5,6') return 'every day';
  const consecutive = ds.every((d, i) => i === 0 || d === ds[i - 1] + 1);
  if (consecutive && ds.length > 2) return `${DAY[ds[0]]} to ${DAY[ds[ds.length - 1]]}`;
  const names = ds.map((d) => `${DAY[d]}s`);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The open-price ladder's cheapest and dearest bands, read strictly (any malformed band → null). */
function ladderBounds(g: GlobalSnapshot): { min: number; max: number } | null {
  const v = raw(g, 'deal_open_ladder');
  if (!Array.isArray(v) || v.length === 0) return null;
  const prices: number[] = [];
  let open = false;
  for (const band of v) {
    if (!band || typeof band !== 'object') return null;
    const p = num((band as Record<string, unknown>).pence);
    if (p === null || p <= 0) return null;
    if ((band as Record<string, unknown>).upTo === null || (band as Record<string, unknown>).upTo === undefined) open = true;
    prices.push(p);
  }
  if (!open) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

function presets(g: GlobalSnapshot): number[] | null {
  const v = raw(g, 'topup_presets_pence');
  if (!Array.isArray(v) || v.length === 0) return null;
  const ps = v.map(num);
  if (ps.some((p) => p === null || p <= 0)) return null;
  return (ps as number[]).sort((a, b) => a - b);
}

function topupRate(g: GlobalSnapshot): number | null {
  const v = raw(g, 'spend_rates');
  if (!v || typeof v !== 'object') return null;
  const r = num((v as Record<string, unknown>).topup);
  return r !== null && r > 0 ? r : null;
}

/** Batch 31a: the Pro plan's monthly price (billing_plans 'pro', active, monthly); what an Academy trial costs once its free months end. */
function proMonthlyPlan(g: GlobalSnapshot): number | null {
  const p = g.plans.find((x) => x.code === 'pro' && x.active && x.interval === 'month' && Number.isFinite(x.pricePence) && x.pricePence > 0);
  return p ? p.pricePence : null;
}

function lowestMonthlyPlan(g: GlobalSnapshot): number | null {
  const ps = g.plans.filter((p) => p.active && p.interval === 'month' && Number.isFinite(p.pricePence) && p.pricePence > 0).map((p) => p.pricePence);
  return ps.length ? Math.min(...ps) : null;
}

/** What members pay for a call minute: the si:call_minute row × its markup (the same sum the charge uses). */
function callMinutePence(g: GlobalSnapshot): number | null {
  const row = g.units.get('si:call_minute');
  if (!row || !(row.unitCostPence > 0) || !(row.markup > 0)) return null;
  return Math.round(row.unitCostPence * row.markup * 10_000) / 10_000;
}

function outboundHours(g: GlobalSnapshot): { start: number; end: number } | null {
  const start = whole(g, 'si_outbound_start_hour', 0);
  const end = whole(g, 'si_outbound_end_hour', 1);
  if (start === null || end === null || start >= end || end > 24) return null;
  return { start, end };
}

function outboundDays(g: GlobalSnapshot): number[] | null {
  const v = raw(g, 'si_outbound_weekdays');
  if (!Array.isArray(v) || v.length === 0) return null;
  const ds = v.map(num);
  if (ds.some((d) => d === null || !Number.isInteger(d) || d < 0 || d > 6)) return null;
  return ds as number[];
}

/** Batch 25: the credit a deal call needs, as the queue judges it (the setting, or a minute's calling and the texts kept back if higher). */
function dealCallFloor(g: GlobalSnapshot): number | null {
  const setting = pence(g, 'standout_call_min_balance_pence');
  const perMin = callMinutePence(g);
  const texts = whole(g, 'si_texts_per_call_max', 0);
  const text = pence(g, 'si_text_pence');
  if (setting === null || perMin === null || texts === null || text === null) return null;
  return callFloorPence(setting, perMin, texts * text);
}

/**
 * Review R4 (R4-45): one of Batch 27's action limits, read strictly: the row
 * present, a whole number inside the bounds its reader accepts (outside
 * them the product falls back to its default, so the answer is stale rather
 * than quoting a limit nobody enforces). The hourly limit never reads above
 * the daily one, as parseActionSettings clamps it.
 */
function actionLimit(g: GlobalSnapshot, field: Exclude<keyof ActionSettings, 'enabled'>): number | null {
  const b = ACTION_SETTING_BOUNDS[field];
  const n = whole(g, ACTION_SETTING_KEYS[field], b.min);
  if (n === null || n > b.max) return null;
  if (field === 'ratePerHour') {
    const day = actionLimit(g, 'ratePerDay');
    return day === null ? null : Math.min(n, day);
  }
  return n;
}

/**
 * Review R4 (R4-46): what a listing check typically costs, the quick view's
 * estimate over the unit_costs rows × their markups (the sum the listing
 * check reserves against; src/lib/credit/estimate.ts). Null while any of its
 * usual rows is missing.
 */
function listingCheckPence(g: GlobalSnapshot): number | null {
  const table: UnitCostTable = new Map();
  for (const [key, row] of g.units) {
    const [provider, unit] = key.split(':');
    table.set(key, { provider, unit, label: key, unitCostPence: row.unitCostPence, markup: row.markup, notes: null });
  }
  const e = estimateAction(table, 'quick_view');
  const usual = e.lines.filter((l) => !l.worstCaseOnly);
  if (usual.length === 0 || usual.some((l) => !g.units.has(`${l.provider}:${l.unit}`))) return null;
  return e.typicalBasePence > 0 ? e.typicalBasePence : null;
}

function balanceBand(p: number): string {
  const [low, high] = BALANCE_BANDS_PENCE;
  if (p < low) return `under ${formatPence(low)}`;
  if (p <= high) return `between ${formatPence(low)} and ${formatPence(high)}`;
  return `over ${formatPence(high)}`;
}

// ── The registry ────────────────────────────────────────────────────────────

const g_ = (label: string, reads: string, resolve: (g: GlobalSnapshot) => string | null): PlaceholderDef => ({ label, scope: 'global', reads, resolve: (g) => resolve(g) });
const m_ = (label: string, reads: string, resolve: (m: MemberValues) => string | null): PlaceholderDef => ({ label, scope: 'member', reads, resolve: (_g, m) => (m ? resolve(m) : null) });

export const PLACEHOLDERS: Readonly<Record<string, PlaceholderDef>> = {
  // Credit and plans
  welcome_credit: g_('Free credit every new account gets', 'billing_settings.welcome_grant_pence', (g) => money(pence(g, 'welcome_grant_pence'))),
  lowest_plan_cost: g_("The cheapest monthly plan's price", 'billing_plans (active, monthly)', (g) => money(lowestMonthlyPlan(g))),
  min_topup: g_('The smallest top-up', 'billing_settings.topup_presets_pence', (g) => money(presets(g)?.[0] ?? null)),
  topup_amounts: g_('Every top-up amount, listed', 'billing_settings.topup_presets_pence', (g) => {
    const ps = presets(g);
    return ps ? moneyList(ps) : null;
  }),
  topup_rate: g_("Top-up credit's spend rate against plan credit, e.g. 1.3×", 'billing_settings.spend_rates.topup', (g) => {
    const r = topupRate(g);
    return r === null ? null : `${r}×`;
  }),
  auto_topup_amount: g_('What auto top-up adds', 'billing_settings.reveal_auto_topup_amount_pence', (g) => money(pence(g, 'reveal_auto_topup_amount_pence'))),
  auto_topup_threshold: g_('The balance auto top-up tops up below', 'billing_settings.reveal_auto_topup_threshold_pence', (g) => money(pence(g, 'reveal_auto_topup_threshold_pence'))),
  pack_cost: g_("The starter pack's price", 'billing_settings.starter_pack_price_pence', (g) => money(pence(g, 'starter_pack_price_pence'))),
  pack_credit: g_('The credit the starter pack gives', 'billing_settings.starter_pack_credit_pence', (g) => money(pence(g, 'starter_pack_credit_pence'))),
  profile_credit: g_('The one-off credit for a complete profile', 'billing_settings.profile_complete_pence', (g) => money(pence(g, 'profile_complete_pence'))),
  // Batch 29: the starter pack's bonus (the credit beyond what was paid), its rules and limits.
  pack_bonus: g_('The starter pack’s bonus credit (its credit less its price)', 'billing_settings.starter_pack_credit_pence − starter_pack_price_pence', (g) => {
    const credit = pence(g, 'starter_pack_credit_pence');
    const price = pence(g, 'starter_pack_price_pence');
    return credit === null || price === null || credit <= price ? null : formatPence(credit - price);
  }),
  pack_bonus_days: g_('Days the starter pack’s bonus lasts', 'billing_settings.pack_bonus_expiry_days', (g) => {
    const d = whole(g, 'pack_bonus_expiry_days', 1);
    return d === null ? null : String(d);
  }),
  pack_fresh_reports: g_('Fresh reports a pack-only member may run, in words', 'billing_settings.pack_fresh_report_cap', (g) => {
    const n = whole(g, 'pack_fresh_report_cap', 1);
    return n === null ? null : countWords(n);
  }),
  pack_offer_at: g_('The balance at which a pack-only member is offered a plan or top-up to keep their bonus', 'billing_settings.pack_early_offer_pence', (g) => money(pence(g, 'pack_early_offer_pence'))),
  blocker_card_day: g_('The day since sign-up the Home “What’s holding you back?” card first shows (Batch 30)', 'billing_settings.home_blocker_card_day', (g) => {
    const d = whole(g, 'home_blocker_card_day', 0);
    return d === null ? null : String(d);
  }),
  pack_pause_days: g_('Days away before a pack-only member’s daily picks pause', 'billing_settings.pack_picks_pause_days', (g) => {
    const d = whole(g, 'pack_picks_pause_days', 1);
    return d === null ? null : String(d);
  }),
  // Batch 34a: plan credit rolls over; the no-spend lapse is read strictly from its billing_settings rows (seeded in schema.sql).
  plan_credit_idle_months: g_('Months with no spending before earlier months’ plan credit can lapse', 'billing_settings.plan_credit_idle_months', (g) => {
    const n = whole(g, 'plan_credit_idle_months', 1);
    return n === null ? null : String(n);
  }),
  plan_credit_final_notice_days: g_('Days from the final no-spend warning to the expiry', 'billing_settings.plan_credit_final_notice_days', (g) => {
    const n = whole(g, 'plan_credit_final_notice_days', 1);
    return n === null ? null : String(n);
  }),
  plan_credit_idle_reminder_months: g_('The months of no spending we send a reminder at, in prose, e.g. “3, 6 and 12”', 'billing_settings.plan_credit_idle_reminder_months', (g) => {
    const v = raw(g, 'plan_credit_idle_reminder_months');
    if (!Array.isArray(v) || v.length === 0) return null;
    const ns = v.map(num);
    if (ns.some((n) => n === null || !Number.isInteger(n) || n < 1)) return null;
    const xs = [...new Set(ns as number[])].sort((a, b) => a - b).map(String);
    return xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
  }),
  // Deals and reports
  open_cost_min: g_('The cheapest price to open a deal', 'billing_settings.deal_open_ladder', (g) => money(ladderBounds(g)?.min ?? null)),
  open_cost_max: g_('The dearest price to open a deal', 'billing_settings.deal_open_ladder', (g) => money(ladderBounds(g)?.max ?? null)),
  full_analysis_cost: g_("A Full analysis's price", 'billing_settings.full_analysis_pence', (g) => money(pence(g, 'full_analysis_pence'))),
  pmi_addon_cost: g_("PMI's second opinion's price, added to a Full analysis", 'billing_settings.pmi_addon_pence', (g) => money(pence(g, 'pmi_addon_pence'))),
  deep_report_cost: g_('A deep report (Full analysis + PMI)', 'billing_settings.full_analysis_pence + pmi_addon_pence', (g) => {
    const f = pence(g, 'full_analysis_pence');
    const p = pence(g, 'pmi_addon_pence');
    return f === null || p === null ? null : formatPence(f + p);
  }),
  analyses_in_welcome: g_('How many Full analyses the free credit covers, in words', 'welcome_grant_pence ÷ full_analysis_pence', (g) => {
    const w = pence(g, 'welcome_grant_pence');
    const f = pence(g, 'full_analysis_pence');
    return w === null || f === null ? null : countWords(Math.floor(w / f));
  }),
  deep_reports_in_welcome: g_('How many deep reports the free credit covers, in words', 'welcome_grant_pence ÷ (full + pmi)', (g) => {
    const w = pence(g, 'welcome_grant_pence');
    const f = pence(g, 'full_analysis_pence');
    const p = pence(g, 'pmi_addon_pence');
    return w === null || f === null || p === null ? null : countWords(Math.floor(w / (f + p)));
  }),
  analysis_reuse_days: g_('Days a saved analysis is reused free', 'billing_settings.analysis_reuse_days', (g) => {
    const d = whole(g, 'analysis_reuse_days', 1);
    return d === null ? null : String(d);
  }),
  daily_deals_cost: g_('Daily deals (Today’s 5) per day', 'billing_settings.todays_5_daily_pence', (g) => money(pence(g, 'todays_5_daily_pence'))),
  // Batch 23b's morning briefing; Review R3 made its ceiling a setting. Fractions of a penny are kept ("2.5p").
  briefing_max_cost: g_('The most a morning briefing is charged', 'billing_settings.briefing_ceiling_pence', (g) => {
    const p = pence(g, 'briefing_ceiling_pence');
    return p === null ? null : Number.isInteger(p) || p >= 10 ? money(p) : `${p}p`;
  }),
  free_delay_hours: g_('Hours a free member waits to see a new deal', 'billing_settings.free_deal_delay_hours', (g) => {
    const h = whole(g, 'free_deal_delay_hours', 1);
    return h === null ? null : String(h);
  }),
  saved_profiles_max: g_('Saved profiles a member may keep, in words', 'billing_settings.saved_profiles_max', (g) => {
    const n = whole(g, 'saved_profiles_max', 1);
    return n === null ? null : countWords(n);
  }),
  sms_monthly_cap: g_('Alert texts a month at most, in words', 'billing_settings.sms_monthly_cap', (g) => {
    const n = whole(g, 'sms_monthly_cap', 1);
    return n === null ? null : countWords(n);
  }),
  // Calls
  sms_hours_start: g_('When alert texts may start, e.g. 8am', 'code WINDOW_START_HOUR (src/lib/sms/uk-time.ts)', () => hourWords(WINDOW_START_HOUR)),
  sms_hours_end: g_('When alert texts stop, e.g. 8pm', 'code WINDOW_END_HOUR (src/lib/sms/uk-time.ts)', () => hourWords(WINDOW_END_HOUR)),
  transcript_days: g_('Days call transcripts are kept', 'billing_settings.si_transcript_retention_days', (g) => {
    const d = whole(g, 'si_transcript_retention_days', 1);
    return d === null ? null : String(d);
  }),
  call_minute_cost: g_('What an answered call costs a minute', 'unit_costs si:call_minute × markup', (g) => money(callMinutePence(g))),
  text_cost: g_('A text from Stayful Intelligence', 'billing_settings.si_text_pence', (g) => money(pence(g, 'si_text_pence'))),
  email_cost: g_('An email from Stayful Intelligence after a missed call', 'billing_settings.si_email_pence', (g) => money(pence(g, 'si_email_pence'))),
  call_hours_start: g_('When outbound calls start, e.g. 9am', 'billing_settings.si_outbound_start_hour', (g) => {
    const h = outboundHours(g);
    return h ? hourWords(h.start) : null;
  }),
  call_hours_end: g_('When outbound calls stop, e.g. 7pm', 'billing_settings.si_outbound_end_hour', (g) => {
    const h = outboundHours(g);
    return h ? hourWords(h.end) : null;
  }),
  call_days: g_('The days outbound calls happen, e.g. weekdays', 'billing_settings.si_outbound_weekdays', (g) => {
    const d = outboundDays(g);
    return d ? dayWords(d) : null;
  }),
  // Batch 26: the typed chat
  chat_quick_cost: g_('About what a quick answer costs (the price hint)', 'billing_settings.si_chat_quick_hint_pence', (g) => money(pence(g, 'si_chat_quick_hint_pence'))),
  chat_full_cost: g_('About what a full-view answer costs (the price hint)', 'billing_settings.si_chat_full_hint_pence', (g) => money(pence(g, 'si_chat_full_hint_pence'))),
  chat_quick_max: g_('The most a quick answer can cost', 'billing_settings.si_chat_quick_ceiling_pence', (g) => money(pence(g, 'si_chat_quick_ceiling_pence'))),
  chat_full_max: g_('The most a full-view answer can cost', 'billing_settings.si_chat_full_ceiling_pence', (g) => money(pence(g, 'si_chat_full_ceiling_pence'))),
  chat_markup: g_('What a question costs against the AI’s own cost, e.g. "5 times"', 'billing_settings.si_chat_markup', (g) => {
    const n = num(raw(g, 'si_chat_markup'));
    return n === null || n <= 0 ? null : `${n} times`;
  }),
  // Review R3 (R3-1): what hearing an answer costs, the elevenlabs:character row × its markup (the sum /api/speak meters) for each surface's word cap.
  chat_speak_quick_cost: g_('About what hearing a quick answer costs (AI voice, on top of the question)', 'unit_costs elevenlabs:character × markup × a quick answer’s length', (g) => money(speakPricePence(g.units.get('elevenlabs:character'), speakCharsFor(QUICK_MAX_WORDS)))),
  chat_speak_full_cost: g_('About what hearing a full-view answer costs (AI voice, on top of the question)', 'unit_costs elevenlabs:character × markup × billing_settings.si_chat_full_max_words', (g) => {
    const words = whole(g, 'si_chat_full_max_words', 1);
    return words === null ? null : money(speakPricePence(g.units.get('elevenlabs:character'), speakCharsFor(words)));
  }),
  // Batch 27: Stayful Intelligence acts for the member (src/lib/si-actions). The low-credit confirm is {low_credit_mark}.
  deep_search_max_cost: g_('The most a deep search can cost (its "up to", before a first-time discount)', 'billing_settings.deep_search_max_raw_pence × deep_search_markup', (g) => {
    const cap = pence(g, 'deep_search_max_raw_pence');
    const markup = num(raw(g, 'deep_search_markup'));
    return cap === null || markup === null || markup <= 0 ? null : money(deepQuote({ estimateRawPence: 0, maxRawPence: cap, markup, discountPct: 0 }).upToBasePence);
  }),
  si_action_cap: g_('What one instruction may spend before Stayful Intelligence asks first', 'billing_settings.si_action_instruction_cap_pence', (g) => money(pence(g, 'si_action_instruction_cap_pence'))),
  si_action_undo_hours: g_('Hours a Keep, Pass, stage move or criteria change it made can be undone', 'billing_settings.si_action_undo_hours', (g) => {
    const h = whole(g, 'si_action_undo_hours', 1);
    return h === null ? null : String(h);
  }),
  si_action_stop_seconds: g_('Seconds to tap Stop before the first paid step starts', 'billing_settings.si_action_stop_grace_seconds', (g) => {
    const n = whole(g, 'si_action_stop_grace_seconds', 1);
    return n === null ? null : String(n);
  }),
  // Review R4 (R4-45): Batch 27's other limits, each from its billing_settings row (src/lib/si-actions/settings.ts).
  si_action_rate_per_hour: g_('Instructions a member may give Stayful Intelligence in an hour', 'billing_settings.si_action_rate_per_hour', (g) => {
    const n = actionLimit(g, 'ratePerHour');
    return n === null ? null : countWords(n);
  }),
  si_action_rate_per_day: g_('Instructions a member may give Stayful Intelligence in a UK day', 'billing_settings.si_action_rate_per_day', (g) => {
    const n = actionLimit(g, 'ratePerDay');
    return n === null ? null : countWords(n);
  }),
  si_action_max_targets: g_('The most deals one instruction may touch', 'billing_settings.si_action_max_targets', (g) => {
    const n = actionLimit(g, 'maxTargets');
    return n === null ? null : countWords(n);
  }),
  si_action_confirm_minutes: g_('Minutes a confirm or countdown nobody answers waits before it lapses', 'billing_settings.si_action_confirm_minutes', (g) => {
    const n = actionLimit(g, 'confirmMinutes');
    return n === null ? null : String(n);
  }),
  // Review R4 (R4-46): "a few pence" in the service facts, as the figure it is.
  listing_check_cost: g_('About what a listing check costs (its usual provider calls × markup)', 'unit_costs (the quick view: google reverse_geocode, onthemarket listing_page, airbtics bounds) × markup', (g) => money(listingCheckPence(g))),
  // Batch 28: buy-to-let deals (src/lib/btl/config.ts; each read strictly from its billing_settings row)
  btl_report_cost: g_("The buy-to-let report's price", 'billing_settings.btl_report_pence', (g) => money(pence(g, 'btl_report_pence'))),
  btl_ltv: g_('The buy-to-let mortgage, as a share of the price, e.g. 75%', 'billing_settings.btl_finance.ltvPct', (g) => {
    const n = field(g, 'btl_finance', 'ltvPct');
    return n === null || n <= 0 || n >= 100 ? null : `${pctText(n)}%`;
  }),
  btl_rent_test: g_("The lender's rent test, in words", 'billing_settings.btl_finance (icrPct, stressAddPct, stressFloorPct)', (g) => {
    const icr = field(g, 'btl_finance', 'icrPct');
    const add = field(g, 'btl_finance', 'stressAddPct');
    const floor = field(g, 'btl_finance', 'stressFloorPct');
    if (icr === null || add === null || floor === null || icr <= 0 || add < 0 || floor <= 0) return null;
    return `at least ${pctText(icr)}% of the monthly mortgage interest worked out at the higher of the live rate plus ${pctText(add)}% or ${pctText(floor)}%`;
  }),
  btl_running_costs: g_('The running costs in every buy-to-let figure, listed', 'billing_settings.btl_costs', (g) => {
    const agent = field(g, 'btl_costs', 'agentPct');
    const repairs = field(g, 'btl_costs', 'repairsPct');
    const empty = field(g, 'btl_costs', 'emptyMonths');
    const insurance = field(g, 'btl_costs', 'insurancePcm');
    const safety = field(g, 'btl_costs', 'safetyPerYear');
    if (agent === null || repairs === null || empty === null || insurance === null || safety === null || agent < 0 || repairs < 0 || empty < 0 || insurance < 0 || safety < 0) return null;
    return `a letting agent at ${pctText(agent)}% of the rent (VAT included), repairs at ${pctText(repairs)}%, ${countWords(empty)} empty month${empty === 1 ? '' : 's'} a year, insurance at ${formatPence(insurance * 100)} a month and ${pounds(safety)} a year of safety certificates`;
  }),
  btl_epc_allowance: g_('The energy-upgrade allowance on the top of the cash in, in words', 'billing_settings.btl_epc', (g) => {
    const d = field(g, 'btl_epc', 'allowanceD');
    const eg = field(g, 'btl_epc', 'allowanceEtoG');
    const unknown = field(g, 'btl_epc', 'unknownAllowance');
    if (d === null || eg === null || unknown === null || d < 0 || eg < 0 || unknown < 0) return null;
    return `${pounds(d)} for an EPC of D, ${pounds(eg)} for E to G, and ${pounds(unknown)} while the EPC isn't checked`;
  }),
  btl_cash_bands: g_('The "How much cash can you put in?" bands, listed', 'billing_settings.btl_bands', (g) => {
    const v = raw(g, 'btl_bands');
    if (!Array.isArray(v) || v.length === 0) return null;
    const tops = v.map(num);
    if (tops.some((t, i) => t === null || t <= 0 || (i > 0 && t <= (tops[i - 1] as number)))) return null;
    const k = (n: number) => `£${Math.round(n / 1000)}k`;
    const ts = tops as number[];
    const bands = [`under ${k(ts[0])}`, ...ts.slice(1).map((t, i) => `${k(ts[i])}–${k(t)}`), `${k(ts[ts.length - 1])} or more`];
    return `${bands.slice(0, -1).join(', ')} or ${bands[bands.length - 1]}`;
  }),
  btl_standout_margin: g_('How far above the typical deal a buy-to-let standout must be, e.g. 125%', 'billing_settings.btl_standout.lowOverMedianPct', (g) => {
    const n = field(g, 'btl_standout', 'lowOverMedianPct');
    return n === null || n <= 100 ? null : `${pctText(n)}%`;
  }),
  // Batch 25: standout deals, deal calls and the slower-spender nudge
  standout_calls_per_month: g_('Deal calls a member may get in a calendar month, in words', 'billing_settings.standout_calls_per_month', (g) => {
    const n = whole(g, 'standout_calls_per_month', 0);
    return n === null ? null : countWords(n);
  }),
  standout_min_match: g_('The match a standout deal needs, e.g. 90%', 'billing_settings.standout_min_match_pct', (g) => {
    const n = whole(g, 'standout_min_match_pct', 1);
    return n === null || n > 100 ? null : `${n}%`;
  }),
  standout_call_floor: g_('The credit a deal call needs', 'billing_settings.standout_call_min_balance_pence, or a minute’s calling + texts if higher', (g) => money(dealCallFloor(g))),
  low_credit_mark: g_('The low-credit mark, e.g. £5', 'billing_settings.low_credit_pence', (g) => money(pence(g, 'low_credit_pence'))),
  nudge_days_min: g_('The auto top-up nudge: fewest days from a top-up to the low-credit mark', 'billing_settings.slower_spender_min_days', (g) => {
    const d = whole(g, 'slower_spender_min_days', 1);
    return d === null ? null : String(d);
  }),
  nudge_days_max: g_('The auto top-up nudge: most days from a top-up to the low-credit mark', 'billing_settings.slower_spender_max_days', (g) => {
    const d = whole(g, 'slower_spender_max_days', 1);
    return d === null ? null : String(d);
  }),
  // Batch 31: customer websites (each read strictly from its billing_settings row, seeded at the end of schema.sql)
  website_report_cost: g_('What one income report run from a customer website costs the member, when charging is on', 'billing_settings.website_report_pence', (g) => money(pence(g, 'website_report_pence'))),
  website_free_reports_per_site: g_('Free income reports one customer website may run in a UK day, in words (inside the limit across all websites)', 'billing_settings.website_free_reports_per_site_per_day', (g) => {
    const n = whole(g, 'website_free_reports_per_site_per_day', 1);
    return n === null ? null : countWords(n);
  }),
  // Batch 36: customer website grace (each read strictly from its billing_settings row, seeded at the end of schema.sql)
  website_abandon_days: g_('Days with no login and no website lead before a live customer website is warned, then switched off', 'billing_settings.website_abandon_days', (g) => {
    const n = whole(g, 'website_abandon_days', 1);
    return n === null ? null : String(n);
  }),
  website_warning_days: g_('The days before switch-off a customer website warning email goes, in words ("30, 14 and 3")', 'billing_settings.website_warning_days', (g) => {
    const days = parseWarningDays(raw(g, 'website_warning_days'));
    if (!days) return null;
    const xs = days.map(String);
    return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
  }),
  website_delete_after_days: g_('Days a switched-off customer website waits before its data is deleted', 'billing_settings.website_delete_after_days', (g) => {
    const n = whole(g, 'website_delete_after_days', 1);
    return n === null ? null : String(n);
  }),
  // Batch 37: customer website transfer (read strictly from its billing_settings row, seeded at the end of schema.sql)
  website_transfer_overlap_days: g_('Days our copy of a customer website keeps serving after the operator starts a transfer, before our hosting stops once the domain has moved', 'billing_settings.website_transfer_overlap_days', (g) => {
    const n = whole(g, 'website_transfer_overlap_days', 1);
    return n === null ? null : String(n);
  }),
  // Teams (src/lib/team/rules.ts: a code constant, so a change is a reviewed code change)
  team_seat_cost: g_("A team member's seat, from the owner's credit", 'code SEAT_PRICE_PENCE (src/lib/team/rules.ts)', () => formatPence(SEAT_PRICE_PENCE)),
  team_seat_days: g_('Days a seat lasts before it renews', 'code SEAT_PERIOD_DAYS (src/lib/team/rules.ts)', () => String(SEAT_PERIOD_DAYS)),
  // Fixed product facts (src/lib/knowledge/config.ts)
  report_sections: g_("The most sections a Full analysis report has (a report has the ones its deal needs: say 'up to')", 'config PRODUCT_FACTS.reportSectionsMax', () => String(PRODUCT_FACTS.reportSectionsMax)),
  forecast_months: g_("The forecast's months", 'config PRODUCT_FACTS.forecastMonths', () => String(PRODUCT_FACTS.forecastMonths)),
  management_fee: g_("Stayful Management's fee", 'config PRODUCT_FACTS.managementFeePct', () => `${PRODUCT_FACTS.managementFeePct}% + VAT`),
  ledger_properties: g_('Properties in the methodology ledger, in words', 'config PRODUCT_FACTS.ledgerProperties', () => countWords(PRODUCT_FACTS.ledgerProperties)),
  ledger_year: g_('The year the ledger covers', 'config PRODUCT_FACTS.ledgerYear', () => String(PRODUCT_FACTS.ledgerYear)),
  team_email: g_('The Stayful team’s email address', 'config TEAM_EMAIL', () => TEAM_EMAIL),
  // Batch 31a: the Stayful Academy's free Pro months (src/lib/academy/rules.ts: a code constant, so a change is a reviewed code change)
  pro_plan_cost: g_("The Pro plan's monthly price (what an Academy trial costs after its free months)", "billing_plans ('pro', monthly)", (g) => money(proMonthlyPlan(g))),
  academy_trial_months: g_('Free months of Pro the Stayful Academy gives, in words', 'code ACADEMY_FACTS.trialMonths (src/lib/academy/rules.ts)', () => countWords(ACADEMY_FACTS.trialMonths)),
  academy_reminder_days: g_('Days before the first Academy charge the reminder email goes', 'code ACADEMY_FACTS.reminderDaysBefore (src/lib/academy/rules.ts)', () => String(ACADEMY_FACTS.reminderDaysBefore)),
  // Batch 38: the landlord ad pack (each read strictly from its billing_settings row, seeded in schema.sql's Batch 38 block)
  ad_pack_free_regens: g_('Free regenerates an operator gets for their ad pack, in words (only after a brand change)', 'billing_settings.ad_pack_free_regens', (g) => {
    const n = whole(g, 'ad_pack_free_regens', 0);
    return n === null ? null : countWords(n);
  }),
  ad_pack_voice_changes: g_('Times the video voice can be changed before the operator approves their ad pack, in words', 'billing_settings.ad_pack_voice_changes', (g) => {
    const n = whole(g, 'ad_pack_voice_changes', 0);
    return n === null ? null : countWords(n);
  }),
  // Batch 35: Facebook lead forms through Google Sheets (each read strictly from its billing_settings row, seeded in schema.sql's Batch 35 block)
  ad_sheet_min_leads: g_('Leads an ad needs before it is ranked in Your ads', 'billing_settings.ad_sheet_min_leads', (g) => {
    const n = whole(g, 'ad_sheet_min_leads', 1);
    return n === null ? null : String(n);
  }),
  ad_sheet_quiet_days: g_('Days with no new lead from the lead form sheet before the one quiet email', 'billing_settings.ad_sheet_quiet_days', (g) => {
    const n = whole(g, 'ad_sheet_quiet_days', 1);
    return n === null ? null : String(n);
  }),
  ad_sheet_outcome_pct: g_('Percent of older leads that must be past New before the Outcomes are not being marked note stays away (the number only, the answer adds the percent sign)', 'billing_settings.ad_sheet_outcome_pct', (g) => {
    const n = whole(g, 'ad_sheet_outcome_pct', 1);
    return n === null || n > 100 ? null : String(n);
  }),
  ad_sheet_outcome_age_days: g_('How many days old a lead is before the Outcomes note counts it', 'billing_settings.ad_sheet_outcome_age_days', (g) => {
    const n = whole(g, 'ad_sheet_outcome_age_days', 1);
    return n === null ? null : String(n);
  }),
  ad_sheet_reminder_age_days: g_('Days a lead sits at New before the daily email reminds the operator to mark what happened', 'billing_settings.ad_sheet_reminder_age_days', (g) => {
    const n = whole(g, 'ad_sheet_reminder_age_days', 1);
    return n === null ? null : String(n);
  }),
  ad_sheet_dedupe_days: g_('Days within which the same landlord from the lead form sheet joins the lead they already have', 'billing_settings.ad_sheet_dedupe_days', (g) => {
    const n = whole(g, 'ad_sheet_dedupe_days', 1);
    return n === null ? null : String(n);
  }),
  // Batch 55 (Part A): lead database customers' branded calculator and creative rounds (each read strictly from its billing_settings row, seeded in schema.sql's Batch 55 block)
  ad_calc_reports_per_day: g_('Income reports one calculator may start in a UK day for a lead database customer', 'billing_settings.ad_calc_reports_per_day', (g) => {
    const n = whole(g, 'ad_calc_reports_per_day', 1);
    return n === null ? null : String(n);
  }),
  ad_pack_ld_round_days: g_('Days between one set of ads and the next for a lead database customer (one round per this many days)', 'billing_settings.ad_pack_ld_round_days', (g) => {
    const n = whole(g, 'ad_pack_ld_round_days', 1);
    return n === null ? null : String(n);
  }),
  ad_pack_ld_rounds_per_window: g_('How many new sets of ads a lead database customer may make in one round period', 'billing_settings.ad_pack_ld_rounds_per_window', (g) => {
    const n = whole(g, 'ad_pack_ld_rounds_per_window', 1);
    return n === null ? null : String(n);
  }),
  // Deal feed (queue Batch 1): the stale-deal credit window (billing_settings.deal_stale_credit_days, seeded in schema.sql's Deal feed block)
  deal_stale_credit_days: g_('Days after opening within which a deal that goes off the market is credited back', 'billing_settings.deal_stale_credit_days', (g) => {
    const n = whole(g, 'deal_stale_credit_days', 1);
    return n === null || n > 90 ? null : String(n);
  }),
  // Academy Batch 17: card per deal use (billing_settings.deal_charge_*, seeded in schema.sql's Academy Batch 17 block)
  deal_charge_cost: g_('What one deal use costs on a card ("£3.50", or "£3.50 + VAT" while VAT is switched on)', 'billing_settings.deal_charge_net_pence, deal_charge_vat_on', (g) => {
    const n = whole(g, 'deal_charge_net_pence', 50);
    if (n === null || n > 100000) return null;
    const vat = flag(g, 'deal_charge_vat_on');
    return vat === null ? null : vat ? `${formatPence(n)} + VAT` : formatPence(n);
  }),
  deal_charge_daily_cap: g_('The most deal uses one member can be charged for in a UK day', 'billing_settings.deal_charge_daily_cap', (g) => {
    const n = whole(g, 'deal_charge_daily_cap', 0);
    return n === null || n > 1000 ? null : String(n);
  }),
  // Academy Batch 5: the target for a done-for-you website and ads build (billing_settings.academy_build_target_days, seeded in schema.sql's Academy Batch 5 block)
  academy_build_target_days: g_('Days from unlock within which an Academy website and ads build is aimed to be done', 'billing_settings.academy_build_target_days', (g) => {
    const n = whole(g, 'academy_build_target_days', 1);
    return n === null || n > 365 ? null : String(n);
  }),
  // Batch 69: ad reports on funnels, card-billed blocks (each read strictly from its billing_settings row, seeded in schema.sql's Batch 69 block)
  ad_report_cost: g_('What one ad report costs a member, charged to their card in a block', 'billing_settings.ad_report_price_pence', (g) => {
    const n = whole(g, 'ad_report_price_pence', 1);
    return n === null ? null : formatPence(n);
  }),
  ad_report_block_size: g_('Reports in one prepaid ad report block', 'billing_settings.ad_report_block_size', (g) => {
    const n = whole(g, 'ad_report_block_size', 1);
    return n === null ? null : String(n);
  }),
  ad_report_recharge_left: g_('Reports left in a block when the next block is charged (block size less ad_report_recharge_at)', 'billing_settings.ad_report_block_size and ad_report_recharge_at', (g) => {
    const size = whole(g, 'ad_report_block_size', 1);
    const at = whole(g, 'ad_report_recharge_at', 0);
    return size === null || at === null || at > size ? null : String(size - at);
  }),
  ad_report_daily_cap: g_('Ad reports a member may start in a UK day', 'billing_settings.ad_report_daily_cap', (g) => {
    const n = whole(g, 'ad_report_daily_cap', 1);
    return n === null ? null : String(n);
  }),
  ad_report_grace_hours: g_('Hours after a declined ad report payment before landlords from ads see the contact form', 'billing_settings.ad_report_grace_hours', (g) => {
    const n = whole(g, 'ad_report_grace_hours', 1);
    return n === null ? null : String(n);
  }),

  // The member's own (view and chat only, never a call)
  balance: m_('Their exact credit balance', 'the member’s credit', (m) => money(m.balancePence)),
  credit_balance_band: m_('Their credit as a band (under £5 …)', 'the member’s credit', (m) => (m.balancePence === null ? null : balanceBand(m.balancePence))),
  checked_count: m_('Live deals ranked for them today', 'Today’s stored count', (m) => (m.checked === null ? null : m.checked.toLocaleString('en-GB'))),
  welcome_cost: m_('Their welcome price on revealed deals', 'the member’s offer', (m) => money(m.welcome?.fullPence ?? null)),
  welcome_until: m_('The day their welcome price ends', 'the member’s offer', (m) => m.welcome?.until ?? null),
  first_deep_cost: m_('Their first deep report’s price', 'the member’s offer', (m) => money(m.firstDeepPence)),
  no_match_line: m_('What would find them a match (Part F)', 'the member’s profile', (m) => m.noMatch),
  // Batch 29: a pack-only member's own.
  bonus_balance: m_('Their starter pack bonus left', 'the member’s pack bonus', (m) => (m.pack ? money(m.pack.bonusPence) : null)),
  bonus_expires: m_('The day their bonus expires, e.g. 2 December', 'the member’s pack bonus', (m) => m.pack?.bonusExpires ?? null),
  fresh_reports_left: m_('Fresh reports they have left with the pack, in words', 'the member’s pack', (m) => (m.pack && m.pack.freshLeft !== null ? countWords(m.pack.freshLeft) : null)),
};

export const CONDITIONS: Readonly<Record<string, ConditionDef>> = {
  calls_live: { label: 'Calls are switched on (SI_CALLS_ENABLED)', scope: 'global', resolve: (g) => g.callsLive },
  briefings_on: {
    label: 'AI morning briefings are switched on (billing_settings.briefings_enabled)',
    scope: 'global',
    resolve: (g) => {
      const v = raw(g, 'briefings_enabled');
      return v === true || v === 'true' ? true : v === false || v === 'false' ? false : null;
    },
  },
  // Batch 31: customer websites. Strict like briefings_on: anything but a true or false setting resolves to null (the answer goes stale).
  website_report_charge_on: { label: 'Income reports from customer websites are charged (billing_settings.website_report_charge_on)', scope: 'global', resolve: (g) => flag(g, 'website_report_charge_on') },
  website_plan_gate_on: { label: 'A plan is needed to invite a customer website and go live (billing_settings.website_plan_gate_on)', scope: 'global', resolve: (g) => flag(g, 'website_plan_gate_on') },
  // Batch 33: the yearly charge for a customer website's own web address (billing_settings.domain_charge_on, seeded false). Strict like the others.
  domain_charge_on: { label: 'The yearly charge for a customer website’s own web address is on (billing_settings.domain_charge_on)', scope: 'global', resolve: (g) => flag(g, 'domain_charge_on') },
  welcome_offer: { label: 'They have a welcome price running', scope: 'member', resolve: (_g, m) => (m ? m.welcome !== null : null) },
  first_deep_offer: { label: 'Their first deep report is discounted', scope: 'member', resolve: (_g, m) => (m ? m.firstDeepPence !== null : null) },
  alerts_by_text: { label: 'Their alerts also come by text', scope: 'member', resolve: (_g, m) => (m ? m.alertsByText : null) },
  tailored: { label: 'Their picks use their answers (tailoring)', scope: 'member', resolve: (_g, m) => (m ? m.tailored : null) },
  pack_available: { label: 'The starter pack is on and not bought', scope: 'member', resolve: (_g, m) => (m ? m.packAvailable : null) },
  pack_only: { label: 'They bought the starter pack and have paid for nothing since (Batch 29)', scope: 'member', resolve: (_g, m) => (m ? Boolean(m.pack?.packOnly) : null) },
  pack_bonus_dated: { label: 'Their starter pack bonus has an expiry date', scope: 'member', resolve: (_g, m) => (m ? Boolean(m.pack?.bonusExpires) : null) },
  pack_bonus_held: { label: 'They still hold a restricted starter pack bonus: pack-only, or on a plan trial with no payment yet (Review R4, R4-19)', scope: 'member', resolve: (_g, m) => (m ? (m.pack?.bonusPence ?? 0) > 0 : null) },
  free_delay_applies: {
    label: 'They are a free member and new deals wait for free members',
    scope: 'member',
    resolve: (g, m) => {
      if (!m) return null;
      const h = whole(g, 'free_deal_delay_hours', 0);
      return h === null ? null : m.freeMember && h > 0;
    },
  },
  no_match: { label: 'Nothing (or little) matches them today', scope: 'member', resolve: (_g, m) => (m ? m.noMatch !== null : null) },
};

export const isPlaceholder = (name: string): boolean => Object.prototype.hasOwnProperty.call(PLACEHOLDERS, name);
export const isCondition = (name: string): boolean => Object.prototype.hasOwnProperty.call(CONDITIONS, name);

/** The placeholders an entry allowed on calls may use: every global one. Fixed in code, so the call's variable list never depends on what is approved. */
export const CALL_PLACEHOLDERS: readonly string[] = Object.keys(PLACEHOLDERS).filter((n) => PLACEHOLDERS[n].scope === 'global');
