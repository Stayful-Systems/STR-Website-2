import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isAdminEmail } from '@/lib/admin';
import { parseAnalysisInput } from '@/lib/analysis/input';
import { payerFor } from '@/lib/team';
import { payForAnalysisLive } from '@/lib/deal-charges/pay-server';

/**
 * Academy Batch 17: the analyser's one-tap payment (used only while deal_charge_enabled is on; off answers
 * { status: 'off' } and /api/analyse runs on credit as before). Body: the same JSON /api/analyse takes.
 * A property the member already analysed inside analysis_reuse_days answers { status: 'unlocked', reused: true,
 * reportId } and charges nothing. After { status: 'unlocked' } the screen calls /api/analyse, which runs it once as
 * house spend. Other statuses: needs_card, cap, declined, pending (see src/lib/deal-charges/pay-core.ts).
 */
export const maxDuration = 60;

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'You need to sign in to run an analysis.', status: 'signed_out' }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const parsed = parseAnalysisInput(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  try {
    // The payer is the account owner for a team member (the same account the confirm line shows and /api/analyse gates on).
    const payer = await payerFor(user.id);
    if (payer.suspended) return Response.json({ status: 'declined', failure: 'seat_paused', message: 'Your seat on this account is paused.' });
    return Response.json(await payForAnalysisLive(payer.payerId, isAdminEmail(user.email), parsed.input.property, user.id));
  } catch (err) {
    console.error('[api/analyse/pay] failed:', (err as { code?: string })?.code ?? 'error');
    return Response.json({ status: 'pending' }, { status: 500 });
  }
}
