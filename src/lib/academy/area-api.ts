import { verifyInbound, type VerifyInboundOptions } from '../leaddb/inbound.ts';
import { answerAreaQuery, parseAreaBody } from './area.ts';
import type { AreaCardData } from '../market/explorer.ts';
import type { ScreenOptions } from '../listing/screen.ts';

/**
 * The door of POST /api/internal/academy/area (Batch 25, Phase 1c), pure over its reads so it runs under node --test.
 * Order: signature (404 when the secret is unset or short, 401 on a bad one), switch off (empty 404), rate limit (429),
 * body (400), market data (503), answer (200). Reads only; nothing is stored; the query is never logged or echoed.
 */
export const RATE_LIMIT_PER_MINUTE = 60;

export interface AreaDeps {
  /** billing_settings.academy_agent_finder_button; false answers an empty 404. */
  enabled(): Promise<boolean>;
  /** Market Explorer's cards, or null when they could not be read in time. */
  cards(): Promise<readonly AreaCardData[] | null>;
  screenOptions(): Promise<ScreenOptions>;
  baseUrl: string;
  /** Allows a call; false is a 429. */
  allow(nowMs: number): boolean;
  nowMs?: number;
}

/** A per-instance fixed one-minute window: a guard against a loop, not a quota. */
export function makeRateLimiter(limit = RATE_LIMIT_PER_MINUTE): (nowMs: number) => boolean {
  let windowStart = 0;
  let count = 0;
  return (nowMs) => {
    if (nowMs - windowStart >= 60_000) {
      windowStart = nowMs;
      count = 0;
    }
    count += 1;
    return count <= limit;
  };
}

const fail = (status: number, code: string) => Response.json({ ok: false, code }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function handleAreaRequest(request: Request, deps: AreaDeps, opts: Pick<VerifyInboundOptions, 'env' | 'nowSeconds'> = {}): Promise<Response> {
  const verified = await verifyInbound(request, { ...opts, secretEnv: 'ACADEMY_INTELLIGENCE_SECRET' });
  if (!verified.ok) return verified.response;
  if (!(await deps.enabled().catch(() => false))) return new Response(null, { status: 404 });
  if (!deps.allow(deps.nowMs ?? Date.now())) return fail(429, 'rate_limited');
  const query = parseAreaBody(verified.json);
  if (query === null) return fail(400, 'bad_request');
  try {
    const [cards, screen] = await Promise.all([deps.cards(), deps.screenOptions()]);
    if (!cards || cards.length === 0) return fail(503, 'unavailable');
    return Response.json(answerAreaQuery(query, cards, { baseUrl: deps.baseUrl, screen }), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return fail(503, 'unavailable');
  }
}
