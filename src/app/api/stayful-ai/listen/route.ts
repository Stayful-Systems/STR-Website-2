import { isSameOrigin } from '@/lib/tracking/request';
import { proxyListen } from '@/lib/stayful-ai-link/proxy';
import { liveProxyDeps } from '@/lib/stayful-ai-link/proxy-server';
import { LISTEN_MAX_BYTES } from '@/lib/stayful-ai-link/listen';

// Batch 22, Phase 2e: a spoken question as text, forwarded signed to the academy. The member is the session's, the academy id comes
// only from their academy_links row. At most 2 MB and 60 seconds, checked before anything is forwarded. Audio is never stored or logged.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!type.startsWith('multipart/form-data') || !isSameOrigin(request.headers)) return Response.json({ ok: false, code: 'bad_request' }, { status: 400 });
  if (Number(request.headers.get('content-length') ?? 0) > LISTEN_MAX_BYTES + 64_000) return Response.json({ ok: false, code: 'too_big' }, { status: 413 });
  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    /* proxyListen answers bad_request */
  }
  return proxyListen(form, await liveProxyDeps(request.signal));
}
