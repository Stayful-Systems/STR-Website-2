/**
 * Batch 69: the pure rules of ad reports. Price and VAT, the account states,
 * the decline alert schedule, the countdown and the report-left line. No
 * network, no database, no server-only.
 */
import type { AdReportSettings } from './settings.ts';

export type AdAccountState = 'active' | 'payment_failed' | 'contact_only' | 'plan_ended' | 'off';
export const AD_ACCOUNT_STATES: readonly AdAccountState[] = ['active', 'payment_failed', 'contact_only', 'plan_ended', 'off'];

/** Stripe Tax is on only when STRIPE_TAX is exactly 'true' (Stayful is not VAT registered today). */
export function stripeTaxOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.STRIPE_TAX === 'true';
}

export const VAT_RATE_PERCENT = 20;

export interface BlockPrice {
  pricePence: number;
  vatPence: number;
  amountPence: number;
}

/** One block: size x price, plus 20% (rounded) only when Stripe Tax is on. */
export function blockPrice(s: Pick<AdReportSettings, 'blockSize' | 'pricePence'>, stripeTax: boolean): BlockPrice {
  const pricePence = s.blockSize * s.pricePence;
  const vatPence = stripeTax ? Math.round((pricePence * VAT_RATE_PERCENT) / 100) : 0;
  return { pricePence, vatPence, amountPence: pricePence + vatPence };
}

function pounds(pence: number): string {
  const p = Math.round(pence);
  return p % 100 === 0 ? `£${p / 100}` : `£${(p / 100).toFixed(2)}`;
}

/** "£35", or "£35 + VAT" when the block carries VAT. */
export function priceLine(p: Pick<BlockPrice, 'pricePence' | 'vatPence'>): string {
  return p.vatPence > 0 ? `${pounds(p.pricePence)} + VAT` : pounds(p.pricePence);
}

/**
 * Whether an ad report may start for this account state (the SQL reserve
 * function agrees: active, payment_failed and plan_ended run while slots are
 * left; contact_only and off hold the lead).
 */
export function isAdRunnable(state: AdAccountState | null | undefined): boolean {
  return state === 'active' || state === 'payment_failed' || state === 'plan_ended';
}

export function leftLine(left: number, size: number): string {
  return `${Math.max(0, Math.floor(left))} of ${size} reports left`;
}

// ── The decline alert schedule ───────────────────────────────────────────

export type AlertKind = 'declined' | 'twelve_hours' | 'two_hours' | 'switched';
const HOUR = 3_600_000;
/** Later kinds come after earlier ones, in this order. */
export const ALERT_ORDER: readonly AlertKind[] = ['declined', 'twelve_hours', 'two_hours', 'switched'];

export function switchAt(failedAt: Date, graceHours: number): Date {
  return new Date(failedAt.getTime() + graceHours * HOUR);
}

function alertTime(kind: AlertKind, failedAt: Date, graceHours: number): number {
  const sw = switchAt(failedAt, graceHours).getTime();
  const t = kind === 'declined' ? failedAt.getTime() : kind === 'twelve_hours' ? sw - 12 * HOUR : kind === 'two_hours' ? sw - 2 * HOUR : sw;
  return Math.max(t, failedAt.getTime());
}

/**
 * The alerts to send now. A kind is due once its time has passed and it is not
 * in `sent`. 'declined' is always sent if unsent; of the later three only the
 * latest overdue kind goes (no point sending 12 hours after 2 hours), and none
 * is sent when a later one was already sent.
 */
export function alertsDue(failedAt: Date, now: Date, graceHours: number, sent: ReadonlySet<string>): AlertKind[] {
  const out: AlertKind[] = [];
  if (now.getTime() >= alertTime('declined', failedAt, graceHours) && !sent.has('declined')) out.push('declined');
  const later = ALERT_ORDER.slice(1);
  const overdue = later.filter((k) => now.getTime() >= alertTime(k, failedAt, graceHours));
  const latest = overdue[overdue.length - 1];
  if (latest) {
    const sentLater = later.some((k) => sent.has(k) && later.indexOf(k) >= later.indexOf(latest));
    if (!sentLater) out.push(latest);
  }
  return out;
}

/** True once a payment_failed account has passed its grace window. */
export function shouldSwitchToContactOnly(state: AdAccountState, failedAt: Date | null, now: Date, graceHours: number): boolean {
  if (state !== 'payment_failed' || !failedAt) return false;
  return now.getTime() >= switchAt(failedAt, graceHours).getTime();
}

/** "Reports stop in 11 hours" / "in 40 minutes"; "Reports have stopped" once past. */
export function countdownText(at: Date, now: Date): string {
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return 'Reports have stopped';
  const hours = Math.floor(ms / HOUR);
  if (hours >= 1) return `Reports stop in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  return `Reports stop in ${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
}
