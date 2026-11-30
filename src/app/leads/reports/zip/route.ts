import { createSupabaseServerClient } from '@/lib/supabase/server';
import { hasServiceRole } from '@/lib/supabase/admin';
import { leadScopeOrPaused } from '@/lib/leads/scope';
import { touchLeads } from '@/lib/leads/activity';
import { logActivity } from '@/lib/activity/log';
import { parseBrand } from '@/lib/funnels/brand';
import { renderReportPdf, pdfBrandForFunnel } from '@/lib/pdf/render';
import { parseZipRequest, ZIP_CAP } from '@/lib/reports-store/params';
import { resolveZipLeads, loadReportForPdf } from '@/lib/reports-store/query-server';
import { reportZipEntries, makePdfRenderer, entriesStream, ZIP_DEADLINE_MS } from '@/lib/reports-store/zip';
import { zipEntries } from '@/lib/ad-packs/download';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Batch 70: the ticked reports (and whole months) as one zip of PDFs, for the account owner or a team member.
 * Rendered from the stored analysis exactly as the single PDF route does: nothing is re-run, nothing is charged.
 * Ids that are not the owner's are never returned by the lookup. Logs carry counts only.
 */
const text = (body: string, status: number) => new Response(body, { status, headers: { 'Cache-Control': 'no-store' } });

function londonDay(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export async function GET(request: Request): Promise<Response> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return text('Not authorised', 401);
  if (!hasServiceRole()) return text('Not available', 503);
  const scope = await leadScopeOrPaused(user);
  if (scope === 'paused') return text('Your team access is paused', 403);

  const req = parseZipRequest(new URL(request.url).searchParams);
  if (req.ids.length === 0 && req.months.length === 0) return text('Pick at least one report.', 400);

  let resolved: Awaited<ReturnType<typeof resolveZipLeads>>;
  try {
    resolved = await resolveZipLeads(scope.ownerId, req);
  } catch {
    console.error('[reports] zip lookup failed');
    return text('Not available', 503);
  }
  const { leads, overCap } = resolved;
  if (overCap) return text(`That's more than ${ZIP_CAP} reports. Download one month at a time.`, 413);
  if (leads.length === 0) return text('No reports to download', 404);

  const render = makePdfRenderer({
    load: (id) => loadReportForPdf(scope.ownerId, id),
    brandFor: (raw) => pdfBrandForFunnel(parseBrand(raw)),
    renderPdf: renderReportPdf,
  });
  const included: string[] = [];
  const entries = reportZipEntries(leads, {
    render,
    deadlineAt: Date.now() + ZIP_DEADLINE_MS,
    onIncluded: (id) => included.push(id),
  });
  const body = entriesStream(zipEntries(entries), async (completed) => {
    if (!completed) console.error('[reports] zip stream ended early', { count: included.length });
    if (included.length === 0) return;
    try {
      await touchLeads(scope.ownerId, included);
    } catch {
      // never throws
    }
    try {
      logActivity(user.id, 'reports_zip_downloaded', { extras: { count: included.length } });
    } catch {
      // never throws
    }
  });

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="reports-${londonDay()}.zip"`,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
