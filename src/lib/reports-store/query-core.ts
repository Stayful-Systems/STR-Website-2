import { PAGE_SIZE, ZIP_CAP, type ReportSort } from './params.ts';
import { pageArgs, resolveArgs, toReportRow, type AdLink, type ReportRow, type ReportsDbRow } from './query.ts';

/** The few db calls the Reports reads use, so the logic can be tested with a fake. Errors carry a code only. */
type Res = { data: unknown; error: unknown };
export interface ReportsQuery extends PromiseLike<Res> {
  select(columns: string): ReportsQuery;
  in(column: string, values: string[]): ReportsQuery;
  eq(column: string, value: string): ReportsQuery;
}
export interface ReportsDb {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<Res>;
  from(table: string): ReportsQuery;
}

export async function listReportsWith(
  db: ReportsDb,
  ownerId: string,
  query: { q: string; sort: ReportSort; page: number },
): Promise<{ rows: ReportRow[]; total: number; pageCount: number }> {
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

export async function resolveZipLeadsWith(
  db: ReportsDb,
  ownerId: string,
  req: { ids: string[]; months: string[]; q: string },
): Promise<{ leads: { id: string; createdAt: string; title: string }[]; overCap: boolean }> {
  const { data, error } = await db.rpc('reports_resolve', resolveArgs(ownerId, req));
  if (error) throw new Error('reports_resolve_failed');
  const rows = (data ?? []) as { lead_id: string; created_at: string; title: string | null }[];
  return {
    leads: rows.slice(0, ZIP_CAP).map((r) => ({ id: r.lead_id, createdAt: r.created_at, title: r.title ?? '' })),
    overCap: rows.length > ZIP_CAP,
  };
}

