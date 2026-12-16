/**
 * Batch 22, Phase 2a: the one request path the three routes share. Pure of Next and the database, so the
 * 404 (secret unset), 401 (bad signature) and 400 (bad body) answers are tested without a server.
 */
import { verifyInbound, type VerifyInboundOptions } from '../leaddb/inbound.ts';
import { handleAct, handleRead, handleUndo, type AiDeps } from './core.ts';

export type AiKind = 'read' | 'act' | 'undo';

export interface ServeOptions extends Pick<VerifyInboundOptions, 'env' | 'nowSeconds'> {
  /** False when the service role is missing: answered as 503 `unavailable` once the signature has passed. */
  ready?: () => boolean;
}

export async function serveAi(kind: AiKind, request: Request, deps: () => AiDeps, opts: ServeOptions = {}): Promise<Response> {
  const verified = await verifyInbound(request, { secretEnv: 'ACADEMY_INTELLIGENCE_SECRET', env: opts.env, nowSeconds: opts.nowSeconds });
  if (!verified.ok) return verified.response;
  if (opts.ready && !opts.ready()) return Response.json({ ok: false, code: 'unavailable' }, { status: 503 });
  const d = deps();
  const out = kind === 'read' ? await handleRead(verified.json, d) : kind === 'act' ? await handleAct(verified.json, d) : await handleUndo(verified.json, d);
  return Response.json(out.body, { status: out.status, headers: { 'Cache-Control': 'no-store' } });
}
