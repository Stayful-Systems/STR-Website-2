import { handleAreaRequest, makeRateLimiter } from '@/lib/academy/area-api';
import { areaDeps } from '@/lib/academy/area-server';

// Batch 25, Phase 1c: the academy's letting-agent finder asks what Market Explorer says about a town, postcode, area or
// district.   POST /api/internal/academy/area   { query }
// Signed with ACADEMY_INTELLIGENCE_SECRET (verifyInbound): 404 when the secret is unset or short, 401 on a bad signature.
// Also 404 (empty) while billing_settings.academy_agent_finder_button is off. Reads only; no Google calls; nothing stored;
// the query is never logged. Contract: the academy repo's docs/build/batch-25-CONTRACT.md, section A.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const allow = makeRateLimiter();

export async function POST(request: Request) {
  return handleAreaRequest(request, areaDeps(allow));
}
