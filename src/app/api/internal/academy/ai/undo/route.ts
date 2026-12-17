import { hasServiceRole } from '@/lib/supabase/admin';
import { serveAi } from '@/lib/stayful-ai-link/serve';
import { liveAiDeps } from '@/lib/stayful-ai-link/server';

// Batch 22, Phase 2a: the academy's Stayful AI `undo`, signed with ACADEMY_INTELLIGENCE_SECRET.
// 404 when the secret is unset, 401 on a bad signature, 400 on a bad body. Codes only; never logs a lead or an address.
// Contract: docs/build/batch-22-CONTRACT.md in the academy repo. Rules: src/lib/stayful-ai-link/core.ts.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  return serveAi('undo', request, liveAiDeps, { ready: hasServiceRole });
}
