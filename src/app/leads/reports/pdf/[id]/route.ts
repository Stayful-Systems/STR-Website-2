import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { leadScopeOrPaused } from '@/lib/leads/scope';
import { logActivity } from '@/lib/activity/log';

export const runtime = 'nodejs';

/**
 * Batch 70: one report's PDF from the Reports tab. It checks the lead is the owner's, records the download (the lead id
 * only, no address), then hands over to the existing PDF route, which renders and touches the lead as before.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404 });

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response('Not authorised', { status: 401 });
  if (!hasServiceRole()) return new Response('Not available', { status: 503 });
  const scope = await leadScopeOrPaused(user);
  if (scope === 'paused') return new Response('Your team access is paused', { status: 403 });

  const { data } = await createAdminClient()
    .from('leads')
    .select('id')
    .eq('user_id', scope.ownerId)
    .eq('id', id)
    .maybeSingle();
  if (!data) return new Response('Not found', { status: 404 });

  try {
    logActivity(user.id, 'report_pdf_downloaded', { extras: { lead_id: id } });
  } catch {
    // never throws
  }
  return NextResponse.redirect(new URL(`/leads/${id}/pdf`, request.url), 303);
}
