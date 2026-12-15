/**
 * Academy Batch 17, Phase 8: the pure logic behind /admin/deal-charges and the Deal charges panel on /admin/billing.
 * No network, no database. Reads are in admin-server.ts; the actions are in src/app/admin/deal-charges/actions.ts.
 */
import { z } from 'zod';

export type DealChargeStatus = 'pending' | 'requires_action' | 'failed' | 'succeeded' | 'fulfilled' | 'fulfil_failed' | 'refunded' | 'disputed';

export interface AdminChargeInput {
  id: string;
  userId: string;
  kind: 'deal' | 'analyser';
  dealId: string | null;
  status: DealChargeStatus;
  netPence: number | null;
  vatPence: number | null;
  totalPence: number | null;
  paymentIntentId: string | null;
  failureCode: string | null;
  createdAt: string;
  chargedAt: string | null;
  refundedAt: string | null;
  refundReason: string | null;
}

/** Statuses that mean money was taken (a refunded one was taken, then given back). */
export const CHARGED_STATUSES: readonly DealChargeStatus[] = ['succeeded', 'fulfilled', 'fulfil_failed', 'disputed', 'refunded'];
/** Statuses an admin may refund. */
export const REFUNDABLE_STATUSES: readonly DealChargeStatus[] = ['succeeded', 'fulfilled', 'fulfil_failed'];
export const ALL_STATUSES: readonly DealChargeStatus[] = ['pending', 'requires_action', 'failed', 'succeeded', 'fulfilled', 'fulfil_failed', 'refunded', 'disputed'];

const LABELS: Record<DealChargeStatus, string> = {
  pending: 'Waiting for the card',
  requires_action: "Waiting for the member's bank check",
  failed: 'Card declined, nothing charged',
  succeeded: 'Paid, not yet unlocked',
  fulfilled: 'Paid and unlocked',
  fulfil_failed: 'Paid, unlock failed (needs a look)',
  refunded: 'Refunded',
  disputed: 'Disputed with the bank',
};

export function statusLabel(status: string): string {
  return LABELS[status as DealChargeStatus] ?? 'Unknown';
}

export function failureLabel(code: string | null | undefined): string | null {
  if (!code) return null;
  switch (code) {
    case 'authentication_required':
    case 'requires_action':
      return "The bank wanted the member to confirm it, and they didn't.";
    case 'expired_card':
      return 'The card has expired.';
    case 'insufficient_funds':
      return 'Not enough money on the card.';
    case 'card_declined':
    case 'generic_decline':
      return 'The bank declined the card.';
    case 'lost_card':
    case 'stolen_card':
      return 'The card was reported lost or stolen.';
    case 'incorrect_cvc':
      return 'The security code was wrong.';
    default:
      return 'The payment failed.';
  }
}

export function canRefund(row: Pick<AdminChargeInput, 'status' | 'paymentIntentId' | 'totalPence'>): boolean {
  return REFUNDABLE_STATUSES.includes(row.status) && Boolean(row.paymentIntentId) && (row.totalPence ?? 0) > 0;
}

export const stripePaymentUrl = (pi: string): string => `https://dashboard.stripe.com/payments/${encodeURIComponent(pi)}`;

export function gbp(pence: number | null | undefined): string {
  const p = Math.round(pence ?? 0);
  return `${p < 0 ? '-' : ''}£${(Math.abs(p) / 100).toFixed(2)}`;
}

/** "£3.50 + £0.70 VAT" (the VAT part only when there is some). */
export function amountLine(row: Pick<AdminChargeInput, 'netPence' | 'vatPence' | 'totalPence'>): string {
  const net = row.netPence ?? row.totalPence ?? 0;
  const vat = row.vatPence ?? 0;
  return vat > 0 ? `${gbp(net)} + ${gbp(vat)} VAT` : gbp(net);
}

/** The UK month ("YYYY-MM") an instant falls in. */
export function ukMonthKey(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit' }).formatToParts(d);
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}`;
}

export function previousMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function nextMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export const isMonthKey = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Midnight at the start of a UK month, as an ISO instant. */
export function ukMonthStartIso(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, 1));
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hour12: false }).format(utc));
  return (hour === 1 ? new Date(utc.getTime() - 3_600_000) : utc).toISOString();
}

export interface MonthTotals {
  month: string;
  count: number;
  grossPence: number;
  refundedPence: number;
  netPence: number;
  vatPence: number;
}

/** Totals for one UK month, by when the card was charged (falling back to when the row was made). Refunded rows count in gross and refunded, not in net or VAT. */
export function monthTotals(rows: readonly AdminChargeInput[], month: string): MonthTotals {
  const t: MonthTotals = { month, count: 0, grossPence: 0, refundedPence: 0, netPence: 0, vatPence: 0 };
  for (const r of rows) {
    if (!CHARGED_STATUSES.includes(r.status)) continue;
    if (ukMonthKey(r.chargedAt ?? r.createdAt) !== month) continue;
    const total = r.totalPence ?? 0;
    t.count += 1;
    t.grossPence += total;
    if (r.status === 'refunded') t.refundedPence += total;
    else {
      t.netPence += r.netPence ?? 0;
      t.vatPence += r.vatPence ?? 0;
    }
  }
  return t;
}

// ── Forms ──

/** The Deal charges panel on /admin/billing. Pounds in, pence out. */
export const dealChargeSettingsSchema = z.object({
  enabled: z.boolean(),
  netPence: z.number().int().min(50, 'The price must be at least 50p.').max(100000, 'The price must be £1,000 or less.'),
  vatOn: z.boolean(),
  vatPct: z.number().min(0, 'VAT is 0 to 100%.').max(100, 'VAT is 0 to 100%.'),
  dailyCap: z.number().int().min(0, 'The daily limit is 0 to 1000.').max(1000, 'The daily limit is 0 to 1000.'),
});
export type DealChargeSettingsForm = z.infer<typeof dealChargeSettingsSchema>;

export function parseSettingsForm(fd: { get(k: string): FormDataEntryValue | null }): { ok: true; value: DealChargeSettingsForm } | { ok: false; message: string } {
  const text = (k: string) => String(fd.get(k) ?? '').trim();
  const pounds = Number(text('net_pounds'));
  const out = dealChargeSettingsSchema.safeParse({
    enabled: fd.get('enabled') === 'on',
    netPence: text('net_pounds') === '' || !Number.isFinite(pounds) ? Number.NaN : Math.round(pounds * 100),
    vatOn: fd.get('vat_on') === 'on',
    vatPct: text('vat_pct') === '' ? Number.NaN : Number(text('vat_pct')),
    dailyCap: text('daily_cap') === '' ? Number.NaN : Number(text('daily_cap')),
  });
  if (!out.success) {
    const issue = out.error.issues[0];
    return { ok: false, message: issue.code === 'invalid_type' ? 'Check the numbers.' : issue.message };
  }
  return { ok: true, value: out.data };
}

export const capFormSchema = z.object({
  who: z.string().trim().min(1, 'Enter the member’s email or id.').max(200),
  cap: z.number().int().min(0, 'The limit is 0 to 1000.').max(1000, 'The limit is 0 to 1000.'),
});

export const refundIdSchema = z.string().uuid();
export const refundKey = (id: string): string => `dealcharge-admin-refund:${id}`;

export const isUuid = (v: string): boolean => z.string().uuid().safeParse(v).success;
