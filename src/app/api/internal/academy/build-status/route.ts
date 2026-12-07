import { hasServiceRole } from '@/lib/supabase/admin';
import { buildStatusFor } from '@/lib/academy-build/stage-server';
import { handleBuildStatusRequest } from '@/lib/academy-build/status-api';

// Academy Batch 5: the academy's "Your Website & Ads" page asks where a member's done-for-you build has got to.
//   POST /api/internal/academy/build-status   { academy_user_id }
// Signed with ACADEMY_INTELLIGENCE_SECRET (verifyInbound): 404 when the secret is unset or short, 401 on a bad signature,
// 400 on a bad body. Answers { stage, site_url?, ads_marked_live_at?, paid_plan }: codes only. Never logs an id or a body.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(request: Request) {
  return handleBuildStatusRequest(request, { statusFor: buildStatusFor, serviceRole: hasServiceRole });
}
