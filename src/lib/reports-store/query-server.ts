import 'server-only';

import { createAdminClient } from '../supabase/admin';
import type { AnalysisResult } from '../types';
import type { ReportSort } from './params.ts';
import { listReportsWith, resolveZipLeadsWith, type ReportsDb } from './query-core.ts';

/**
 * Batch 70: reads for the Reports tab. ownerId is always the first parameter and the only
 * owner filter; it comes from the signed-in session, never from the request. Errors carry a
 * code only, never an address.
 */

export function listReports(ownerId: string, query: { q: string; sort: ReportSort; page: number }) {
  return listReportsWith(createAdminClient() as unknown as ReportsDb, ownerId, query);
}

export function resolveZipLeads(ownerId: string, req: { ids: string[]; months: string[]; q: string }) {
  return resolveZipLeadsWith(createAdminClient() as unknown as ReportsDb, ownerId, req);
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
