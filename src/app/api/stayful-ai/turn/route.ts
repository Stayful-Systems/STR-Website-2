import { isSameOriginJson } from '@/lib/tracking/request';
import { proxyTurn } from '@/lib/stayful-ai-link/proxy';
import { liveProxyDeps } from '@/lib/stayful-ai-link/proxy-server';

// Batch 22, Phase 2d: the panel's turn, forwarded signed to the academy. The member is the session's, the academy id
// comes only from their academy_links row (a body id is ignored). The academy's stream is passed back unchanged.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!isSameOriginJson(request)) return Response.json({ ok: false, code: 'bad_request' }, { status: 400 });
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    /* proxyTurn answers bad_request */
  }
  return proxyTurn(body, await liveProxyDeps(request.signal));
}
