import 'server-only';

import { createAdminClient } from '../supabase/admin';
import type { AnalysisResult } from '../types';
import { PAGE_SIZE, ZIP_CAP, type ReportSort } from './params.ts';
import { pageArgs, resolveArgs, toReportRow, type AdLink, type ReportRow, type ReportsDbRow } from './query.ts';

/**
 * Batch 70: reads for the Reports tab. ownerId is always the first parameter and the only
 * owner filter; it comes from the signed-in session, never from the request. Errors carry a
 * code only, never an address.
 */

export async function listReports(
  ownerId: string,
  query: { q: string; sort: ReportSort; page: number },
): Promise<{ rows: ReportRow[]; total: number; pageCount: number }> {
  const db = createAdminClient();
  const { data, error } = await db.rpc('reports_page', pageArgs(ownerId, query));
  if (error) throw new Error('reports_list_failed');
  const dbRows = (data ?? []) as ReportsDbRow[];
  const total = dbRows.length ? Number(dbRows[0].total ?? dbRows.length) : 0;
  const ids = dbRows.map((r) => r.lead_id);

  const links = new Map<string, AdLink>();
  if (ids.length) {
    const { data: ll, error: e1 } = await db
      .from('ad_pack_lead_links')
      .select('lead_id, match, pack_ad_id')
      .in('lead_id', ids)
      .eq('owner_id', ownerId);
    if (e1) throw new Error('reports_list_failed');
    const linkRows = (ll ?? []) as { lead_id: string; match: string | null; pack_ad_id: string | null }[];
    const adIds = [...new Set(linkRows.map((l) => l.pack_ad_id).filter((x): x is string => !!x))];
    const ads = new Map<string, { code: string; angle: string }>();
    if (adIds.length) {
      const { data: aa, error: e2 } = await db.from('ad_pack_ads').select('id, code, angle').in('id', adIds);
      if (e2) throw new Error('reports_list_failed');
      for (const a of (aa ?? []) as { id: string; code: string; angle: string }[]) ads.set(a.id, a);
    }
    for (const l of linkRows) {
      const ad = l.pack_ad_id ? ads.get(l.pack_ad_id) : undefined;
      links.set(l.lead_id, { match: l.match, code: ad?.code ?? null, angle: ad?.angle ?? null });
    }
  }

  return {
    rows: dbRows.map((r) => toReportRow(r, links.get(r.lead_id))),
    total,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export async function resolveZipLeads(
  ownerId: string,
  req: { ids: string[]; months: string[]; q: string },
): Promise<{ leads: { id: string; createdAt: string; title: string }[]; overCap: boolean }> {
  const { data, error } = await createAdminClient().rpc('reports_resolve', resolveArgs(ownerId, req));
  if (error) throw new Error('reports_resolve_failed');
  const rows = (data ?? []) as { lead_id: string; created_at: string; title: string | null }[];
  return {
    leads: rows.slice(0, ZIP_CAP).map((r) => ({ id: r.lead_id, createdAt: r.created_at, title: r.title ?? '' })),
    overCap: rows.length > ZIP_CAP,
  };
}

export async function loadReportForPdf(
  ownerId: string,
  leadId: string,
): Promise<{ result: AnalysisResult; email: string | null; funnelBrand: unknown } | null> {
  const { data } = await createAdminClient()
    .from('leads')
    .select('result, email, funnels ( brand )')
    .eq('user_id', ownerId)
    .eq('id', leadId)
    .maybeSingle();
  const row = data as unknown as {
    result: AnalysisResult | null;
    email: string | null;
    funnels: { brand: unknown } | { brand: unknown }[] | null;
  } | null;
  if (!row?.result?.property || !row.result.financials) return null;
  const funnel = Array.isArray(row.funnels) ? row.funnels[0] ?? null : row.funnels;
  return { result: row.result, email: row.email, funnelBrand: funnel?.brand ?? null };
}
