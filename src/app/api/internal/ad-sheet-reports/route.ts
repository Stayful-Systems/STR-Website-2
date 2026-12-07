import { authoriseInternal, internalSecretsConfigured } from '@/lib/internal-auth';
import { hasServiceRole } from '@/lib/supabase/admin';
import { adSheetsEnabled } from '@/lib/ad-sheets/quiet-server';
import { runReportCheckLive } from '@/lib/ad-sheets/report-check-server';

/**
 * Daily (2 Dec 2026): the Facebook lead-form leads of lead database customers. For each lead the hourly sheet import saved as
 * waiting, older than ad_sheet_report_wait_hours: if the landlord used the calculator, nothing more; if not, the income report
 * is run from the form's answers and the lead goes to the lead database with it (src/lib/ad-sheets/report-check*.ts).
 *
 * Does nothing while billing_settings ad_sheets_enabled is off. Same auth as every other internal route; 404 when no secret
 * is configured. `?dry=1` lists each row's decision and runs, writes and sends nothing. Counts and codes only in the reply.
 */

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!internalSecretsConfigured()) return new Response('Not found', { status: 404 });
  if (!authoriseInternal(request)) return new Response('Unauthorised', { status: 401 });
  if (!hasServiceRole()) return Response.json({ error: 'service role not configured' }, { status: 503 });
  const dry = new URL(request.url).searchParams.get('dry') === '1';
  const started = Date.now();
  if (!(await adSheetsEnabled())) return Response.json({ code: 'disabled', dry, ms: Date.now() - started });
  const summary = await runReportCheckLive({ dry });
  return Response.json({ code: 'ok', ...summary, ms: Date.now() - started });
}

