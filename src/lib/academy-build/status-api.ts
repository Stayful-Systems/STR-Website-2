import type { BuildStatusAnswer } from './stage.ts';
import { verifyInbound, type VerifyInboundOptions } from '../leaddb/inbound.ts';

/** The body handling of the build-status endpoint, pure over one injected read. Codes only; never logs. */
export interface StatusDeps {
  statusFor(academyUserId: string): Promise<BuildStatusAnswer>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleBuildStatus(body: unknown, deps: StatusDeps): Promise<{ status: number; body: unknown }> {
  const id = body && typeof body === 'object' ? (body as { academy_user_id?: unknown }).academy_user_id : undefined;
  if (typeof id !== 'string' || !UUID_RE.test(id)) return { status: 400, body: { ok: false, code: 'bad_request' } };
  try {
    return { status: 200, body: await deps.statusFor(id) };
  } catch {
    return { status: 500, body: { ok: false, code: 'unavailable' } };
  }
}

/**
 * The whole door, pure over its reads: signature first (404 unset secret, 401 bad signature), then service-role check
 * (503), then the body (400) and the answer. The route is a thin wrapper that passes the real reads.
 */
export async function handleBuildStatusRequest(
  request: Request,
  deps: StatusDeps & { serviceRole(): boolean },
  opts: Pick<VerifyInboundOptions, 'env' | 'nowSeconds'> = {},
): Promise<Response> {
  const verified = await verifyInbound(request, { ...opts, secretEnv: 'ACADEMY_INTELLIGENCE_SECRET' });
  if (!verified.ok) return verified.response;
  if (!deps.serviceRole()) return Response.json({ ok: false, code: 'unavailable' }, { status: 503 });
  const result = await handleBuildStatus(verified.json, deps);
  return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
}
