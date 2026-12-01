import { authoriseInternal, internalSecretsConfigured } from '@/lib/internal-auth';
import { hasServiceRole } from '@/lib/supabase/admin';
import { liveCronDeps } from '@/lib/ad-reports/alerts-server';
import { runAdReportsCron } from '@/lib/ad-reports/cron';

/**
 * The ad reports cron (Batch 69, vercel.json "13,43 * * * *"): the decline
 * alerts and the switch to contact-only, plan-ended accounts, stuck block
 * charges, and the held reports drain. The rules are src/lib/ad-reports/cron.ts.
 *
 * Same auth as the other internal routes. `?dry=1` writes nothing and sends
 * nothing: it lists what is due per owner.
 *
 *   curl -H "x-internal-secret: $INTERNAL_API_SECRET" "https://<host>/api/internal/ad-reports?dry=1"
 */

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!internalSecretsConfigured()) return new Response('Not found', { status: 404 });
  if (!authoriseInternal(request)) return new Response('Unauthorised', { status: 401 });
  if (!hasServiceRole()) return Response.json({ error: 'service role not configured' }, { status: 503 });

  const dry = new URL(request.url).searchParams.get('dry') === '1';
  try {
    const result = await runAdReportsCron({ dry, now: new Date() }, liveCronDeps());
    return Response.json(result);
  } catch {
    console.error('[ad-reports] cron failed');
    return Response.json({ error: 'cron failed' }, { status: 500 });
  }
}
