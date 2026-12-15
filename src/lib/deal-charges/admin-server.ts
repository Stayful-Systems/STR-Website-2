import 'server-only';

import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { readDealChargeSettings } from './settings-server';
import type { DealChargeSettings } from './settings';
import {
  ALL_STATUSES, isMonthKey, monthTotals, nextMonthKey, previousMonthKey, ukMonthKey, ukMonthStartIso,
  type AdminChargeInput, type DealChargeStatus, type MonthTotals,
} from './admin';

export const LIST_LIMIT = 200;
const TOTALS_LIMIT = 5000;
const COLS = 'id, user_id, kind, deal_id, status, net_pence, vat_pence, total_pence, payment_intent_id, failure_code, created_at, charged_at, refunded_at, refund_reason';

type Raw = {
  id: string; user_id: string; kind: 'deal' | 'analyser'; deal_id: string | null; status: DealChargeStatus; net_pence: number | null; vat_pence: number | null;
  total_pence: number | null; payment_intent_id: string | null; failure_code: string | null; created_at: string; charged_at: string | null; refunded_at: string | null; refund_reason: string | null;
};
const toInput = (r: Raw): AdminChargeInput => ({
  id: r.id, userId: r.user_id, kind: r.kind, dealId: r.deal_id, status: r.status, netPence: r.net_pence, vatPence: r.vat_pence, totalPence: r.total_pence,
  paymentIntentId: r.payment_intent_id, failureCode: r.failure_code, createdAt: r.created_at, chargedAt: r.charged_at, refundedAt: r.refunded_at, refundReason: r.refund_reason,
});

export interface AdminChargeRow extends AdminChargeInput { member: string; email: string | null }

export interface DealChargesAdmin {
  available: boolean;
  readError: string | null;
  thisMonth: MonthTotals;
  lastMonth: MonthTotals;
  month: string | 'all';
  status: DealChargeStatus | 'all';
  months: string[];
  rows: AdminChargeRow[];
  truncated: boolean;
  settings: DealChargeSettings;
}

/** What /admin/deal-charges shows. Service role only, read only. Logs carry a table name or a code, never a member. */
export async function loadDealChargesAdmin(opts: { month?: string | null; status?: string | null }, now: Date = new Date()): Promise<DealChargesAdmin> {
  const current = ukMonthKey(now);
  const last = previousMonthKey(current);
  const month: string = opts.month === 'all' ? 'all' : isMonthKey(opts.month) ? opts.month : current;
  const status: DealChargeStatus | 'all' = (ALL_STATUSES as readonly string[]).includes(opts.status ?? '') ? (opts.status as DealChargeStatus) : 'all';
  const settings = await readDealChargeSettings();
  const base = { month: month as string | 'all', status, months: [current, last, previousMonthKey(last)], settings };
  const empty = (readError: string | null, available: boolean): DealChargesAdmin => ({
    ...base, available, readError, thisMonth: monthTotals([], current), lastMonth: monthTotals([], last), rows: [], truncated: false,
  });
  if (!hasServiceRole()) return empty(null, false);
  const admin = createAdminClient();

  const since = ukMonthStartIso(last);
  const totalsRead = await admin.from('deal_charges').select(COLS).gte('created_at', since).in('status', ['succeeded', 'fulfilled', 'fulfil_failed', 'disputed', 'refunded']).limit(TOTALS_LIMIT);
  if (totalsRead.error) {
    console.error('[deal-charges] admin totals read failed:', totalsRead.error.code ?? 'error');
    return empty('The charges could not be read just now.', true);
  }
  const forTotals = ((totalsRead.data ?? []) as unknown as Raw[]).map(toInput);

  let q = admin.from('deal_charges').select(COLS).order('created_at', { ascending: false }).limit(LIST_LIMIT + 1);
  if (month !== 'all') q = q.gte('created_at', ukMonthStartIso(month)).lt('created_at', ukMonthStartIso(nextMonthKey(month)));
  if (status !== 'all') q = q.eq('status', status);
  const list = await q;
  if (list.error) {
    console.error('[deal-charges] admin list read failed:', list.error.code ?? 'error');
    return { ...empty('The list could not be read just now.', true), thisMonth: monthTotals(forTotals, current), lastMonth: monthTotals(forTotals, last) };
  }
  const all = (list.data ?? []) as unknown as Raw[];
  const truncated = all.length > LIST_LIMIT;
  const items = all.slice(0, LIST_LIMIT).map(toInput);

  const ids = [...new Set(items.map((r) => r.userId))];
  const names = new Map<string, { name: string; email: string | null }>();
  let readError: string | null = null;
  for (let i = 0; i < ids.length; i += 150) {
    const p = await admin.from('profiles').select('id, email, full_name').in('id', ids.slice(i, i + 150));
    if (p.error) {
      console.error('[deal-charges] admin profiles read failed:', p.error.code ?? 'error');
      readError = 'Some member names could not be read just now.';
      continue;
    }
    for (const r of (p.data ?? []) as { id: string; email: string | null; full_name: string | null }[]) names.set(r.id, { name: r.full_name?.trim() || r.email || 'Member', email: r.email });
  }
  const rows = items.map((r) => ({ ...r, member: names.get(r.userId)?.name ?? 'Member', email: names.get(r.userId)?.email ?? null }));
  return { ...base, available: true, readError, thisMonth: monthTotals(forTotals, current), lastMonth: monthTotals(forTotals, last), rows, truncated };
}

/** The default cap, and the members with their own. */
export async function loadCaps(): Promise<{ id: string; member: string; cap: number }[]> {
  if (!hasServiceRole()) return [];
  const admin = createAdminClient();
  const caps = await admin.from('deal_charge_caps').select('user_id, cap').order('updated_at', { ascending: false }).limit(50);
  if (caps.error || !caps.data?.length) return [];
  const p = await admin.from('profiles').select('id, email, full_name').in('id', caps.data.map((c) => c.user_id as string));
  const names = new Map(((p.data ?? []) as { id: string; email: string | null; full_name: string | null }[]).map((r) => [r.id, r.full_name?.trim() || r.email || 'Member']));
  return caps.data.map((c) => ({ id: c.user_id as string, member: names.get(c.user_id as string) ?? 'Member', cap: Number(c.cap) }));
}
