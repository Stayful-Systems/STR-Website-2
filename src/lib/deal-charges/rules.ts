/** Academy Batch 17: pure price and cap rules for deal charges. */
import type { DealChargeSettings } from './settings.ts';

export interface ChargePrice {
  netPence: number;
  vatPence: number;
  totalPence: number;
}

/** Net, VAT (round half up of net * pct / 100, only when VAT is on) and total, in pence. */
export function chargePrice(settings: Pick<DealChargeSettings, 'netPence' | 'vatOn' | 'vatPct'>): ChargePrice {
  const netPence = settings.netPence;
  const vatPence = settings.vatOn ? Math.floor((netPence * settings.vatPct) / 100 + 0.5) : 0;
  return { netPence, vatPence, totalPence: netPence + vatPence };
}

/** 350 -> "£3.50". */
export function formatPounds(pence: number): string {
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(Math.round(pence));
  return `${sign}£${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** A per-member override wins over the default; both are whole numbers of 0 or more. */
export function effectiveCap(defaultCap: number, override: number | null | undefined): number {
  if (typeof override === 'number' && Number.isInteger(override) && override >= 0) return override;
  return defaultCap;
}

/** The Stripe idempotency key: one per charge and attempt. */
export function idempotencyKey(chargeId: string, attempt: number): string {
  return `dealcharge:${chargeId}:${attempt}`;
}
