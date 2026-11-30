/**
 * Batch 70: argument builders for the two Reports functions and the row to view mapping.
 * Pure: no I/O, no server-only, so it can be unit tested without Supabase.
 */
import { PAGE_SIZE, ZIP_CAP, escapeLike, type ReportSort } from './params.ts';
import { adLabel, costLabel, costSortPence, type CostFacts } from './labels.ts';

export type ReportsDbRow = {
  lead_id: string;
  created_at: string;
  title: string | null;
  postcode: string | null;
  funnel_id: string | null;
  website_id: string | null;
  available: boolean | null;
  poor_data: boolean | null;
  funnel_pence: number | string | null;
  website_pence: number | string | null;
  website_status: string | null;
  website_refunded: boolean | null;
  website_billing_mode: string | null;
  calc_billable: boolean | null;
  source: string | null;
  sort_pence?: number | string | null;
  total?: number | string | null;
};

export type AdLink = { match: string | null; code: string | null; angle: string | null };

/** The only shape the screen sees. */
export type ReportRow = {
  id: string;
  createdAt: string;
  title: string;
  available: boolean;
  ad: string;
  cost: string;
  costPence: number;
};

export function pageArgs(ownerId: string, q: { q: string; sort: ReportSort; page: number }) {
  return {
    p_owner: ownerId,
    p_q: escapeLike(q.q),
    p_sort: q.sort,
    p_offset: PAGE_SIZE * (Math.max(1, q.page) - 1),
    p_limit: PAGE_SIZE,
  };
}

export function resolveArgs(ownerId: string, req: { ids: string[]; months: string[]; q: string }) {
  return {
    p_owner: ownerId,
    p_ids: req.ids,
    p_months: req.months,
    p_q: escapeLike(req.q),
    p_limit: ZIP_CAP,
  };
}

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function costFacts(r: ReportsDbRow): CostFacts {
  const source = r.source === 'funnel' || r.source === 'website' || r.source === 'calculator' ? r.source : 'other';
  return {
    source,
    funnelPence: num(r.funnel_pence),
    websitePence: num(r.website_pence),
    websiteStatus: r.website_status === 'charged' || r.website_status === 'unpaid' ? r.website_status : null,
    websiteRefunded: Boolean(r.website_refunded),
    websiteBillingMode: r.website_billing_mode === 'free' || r.website_billing_mode === 'charged' ? r.website_billing_mode : null,
    calcBillable: r.calc_billable ?? null,
    available: Boolean(r.available),
    poorData: Boolean(r.poor_data),
  };
}

export function toReportRow(r: ReportsDbRow, link?: AdLink | null): ReportRow {
  const facts = costFacts(r);
  return {
    id: r.lead_id,
    createdAt: r.created_at,
    title: r.title?.trim() || 'Property',
    available: facts.available,
    ad: adLabel(link ?? null),
    cost: costLabel(facts),
    costPence: costSortPence(facts),
  };
}
