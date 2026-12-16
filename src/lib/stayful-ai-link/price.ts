/**
 * Batch 22, Phase 2d: the price the academy's "run report" card shows before the member taps. Pure: the live
 * reads (deal charge settings, the credit quote) are in server.ts, and the amounts come from them, never typed here.
 * Contract: no price, no card. A null price makes the academy refuse the card, which is the safe side.
 */
import { chargePrice, formatPounds } from '../deal-charges/rules.ts';
import type { DealChargeSettings } from '../deal-charges/settings.ts';
import { formatPence } from '../credit/deal-pricing.ts';

export interface ReportPrice {
  /** Display text the member sees before tapping. */
  reportPrice: string;
  /** Total pence on the card (VAT included), or null when the report is paid from credit. */
  reportPricePence: number | null;
}

/** Card per use (deal_charge_enabled on, not an admin): "£3.50", or "£3.50 + VAT (£4.20)" while VAT is on. */
export function cardReportPrice(settings: Pick<DealChargeSettings, 'netPence' | 'vatOn' | 'vatPct'>): ReportPrice {
  const p = chargePrice(settings);
  const text = settings.vatOn ? `${formatPounds(p.netPence)} + VAT (${formatPounds(p.totalPence)})` : formatPounds(p.netPence);
  return { reportPrice: text, reportPricePence: p.totalPence };
}

/** Credit: what the Full analysis takes from the member's credit now (0 reads as free, for an admin or a saved report). */
export function creditReportPrice(facePence: number): ReportPrice {
  return { reportPrice: facePence <= 0 ? 'Free' : `${formatPence(facePence)} of credit`, reportPricePence: null };
}

/** True when the price at act time is not the one the academy showed. Absent expectation: never a mismatch. */
export function priceChanged(expectedPricePence: number | undefined, live: ReportPrice | null): boolean {
  if (expectedPricePence === undefined) return false;
  return !live || live.reportPricePence !== expectedPricePence;
}
