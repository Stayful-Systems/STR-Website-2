/**
 * Batch 22, Phase 2d: the browser's way to the academy's Stayful AI (`turn` and `eligible`), pure of Next and the database.
 *
 * The member is the session's, mapped through their academy_links row (`findLink`). Nothing in the browser's body names
 * the academy account: a body `academyUserId` is never read. The forwarded body is built from a closed field set and
 * signed with ACADEMY_INTELLIGENCE_SECRET (`x-stayful-signature: t=..,v1=..` over `${t}.${body}`). The academy's stream is
 * passed back unchanged. Logs carry a code at most, never a message, a card or a body.
 */
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signatureHeader } from '../crm/signature.ts';
import { MIN_SECRET_LENGTH } from '../academy-link/member.ts';
import { listenCode, parseListenForm } from './listen.ts';

export const ACADEMY_AI_PATH = { turn: '/api/internal/stayful-ai/turn', eligible: '/api/internal/stayful-ai/eligible', listen: '/api/internal/stayful-ai/listen' } as const;
export const SITE = 'intelligence';
export const ELIGIBLE_TTL_MS = 10 * 60 * 1000;
export const MAX_MESSAGE_CHARS = 2000;
/** A card or undo token from the academy: a signed JSON payload of about 350 characters (the academy accepts up to 4000). */
const MAX_TOKEN_CHARS = 2000;
const MAX_PATH_CHARS = 200;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface PageRef { path: string; leadId?: string; dealId?: string }
export interface TurnInput { page: PageRef; message?: string; confirm?: { token: string }; undo?: { token: string } }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length >= 1 && v.length <= max ? v : null);

/** Closed field set; exactly one of message / confirm / undo. Any other key (an `academyUserId` included) is dropped. */
export function parseTurnInput(json: unknown): TurnInput | null {
  if (!isObj(json) || !isObj(json.page)) return null;
  const path = str(json.page.path, MAX_PATH_CHARS);
  if (!path || !path.startsWith('/') || path.startsWith('//')) return null;
  const page: PageRef = { path };
  for (const k of ['leadId', 'dealId'] as const) {
    const v = json.page[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string' || !ID.test(v)) return null;
    page[k] = v;
  }
  const message = json.message === undefined ? null : str(typeof json.message === 'string' ? json.message.trim() : json.message, MAX_MESSAGE_CHARS);
  const confirm = isObj(json.confirm) ? str(json.confirm.token, MAX_TOKEN_CHARS) : null;
  const undo = isObj(json.undo) ? str(json.undo.token, MAX_TOKEN_CHARS) : null;
  if ((json.message !== undefined && !message) || (json.confirm !== undefined && !confirm) || (json.undo !== undefined && !undo)) return null;
  if ([message, confirm, undo].filter(Boolean).length !== 1) return null;
  return { page, ...(message ? { message } : {}), ...(confirm ? { confirm: { token: confirm } } : {}), ...(undo ? { undo: { token: undo } } : {}) };
}

export interface ProxyDeps {
  /** The signed-in member's profile id, or null. */
  profileId: string | null;
  /** academy_links.academy_user_id for that profile (the confirmed link), or null. */
  findLink: (profileId: string) => Promise<string | null>;
  switchOn: () => Promise<boolean>;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  nowSeconds?: number;
  signal?: AbortSignal;
  /** Eligibility cache (profile id → answer); defaults to a module one. */
  cache?: Map<string, { at: number; eligible: boolean; voice?: boolean }>;
  nowMs?: number;
}

const json = (body: unknown, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function callAcademy(path: string, body: string, d: ProxyDeps): Promise<Response | null> {
  const env = d.env ?? process.env;
  const secret = env.ACADEMY_INTELLIGENCE_SECRET;
  const base = env.ACADEMY_API_URL?.trim().replace(/\/+$/, '');
  if (!secret || secret.length < MIN_SECRET_LENGTH || !base) return null;
  const t = d.nowSeconds ?? Math.floor(Date.now() / 1000);
  try {
    return await (d.fetchImpl ?? fetch)(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [TIMESTAMP_HEADER]: String(t), [SIGNATURE_HEADER]: signatureHeader(secret, body, t) },
      body,
      cache: 'no-store',
      signal: d.signal,
    });
  } catch (err) {
    console.warn('[stayful-ai] academy call failed:', err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

/** The common gate: switch, session, link. Returns the academy id or the answer to send. */
async function gate(d: ProxyDeps): Promise<{ academyUserId: string } | Response> {
  if (!(await d.switchOn())) return json({ ok: false, code: 'switched_off' }, 404);
  if (!d.profileId) return json({ ok: false, code: 'signed_out' }, 401);
  const academyUserId = await d.findLink(d.profileId);
  if (!academyUserId) return json({ ok: false, code: 'not_linked' }, 200);
  return { academyUserId };
}

export async function proxyTurn(input: unknown, d: ProxyDeps): Promise<Response> {
  const parsed = parseTurnInput(input);
  if (!parsed) return json({ ok: false, code: 'bad_request' }, 400);
  const g = await gate(d);
  if (g instanceof Response) return g;
  const res = await callAcademy(ACADEMY_AI_PATH.turn, JSON.stringify({ academyUserId: g.academyUserId, site: SITE, ...parsed }), d);
  if (!res || !res.ok || !res.body) return json({ ok: false, code: 'unavailable' }, 502);
  return new Response(res.body, { status: 200, headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}

/** True only when the switch is on, the member is linked and the academy says eligible. Anything else is false. Cached 10 minutes. */
export async function eligibleFor(d: ProxyDeps): Promise<boolean> {
  if (!d.profileId || !(await d.switchOn())) return false;
  const cache = d.cache ?? defaultCache;
  const now = d.nowMs ?? Date.now();
  const hit = cache.get(d.profileId);
  if (hit && now - hit.at < ELIGIBLE_TTL_MS) return hit.eligible;
  const academyUserId = await d.findLink(d.profileId);
  if (!academyUserId) return false;
  const res = await callAcademy(ACADEMY_AI_PATH.eligible, JSON.stringify({ academyUserId, site: SITE }), d);
  if (!res || !res.ok) return false; // not cached: a hiccup must not lock a member out for 10 minutes
  let eligible = false;
  let voice = false;
  try {
    const a = (await res.json()) as unknown;
    eligible = isObj(a) && a.eligible === true;
    voice = eligible && isObj(a) && a.voice === true;
  } catch {
    return false;
  }
  cache.set(d.profileId, { at: now, eligible, voice });
  return eligible;
}

const defaultCache = new Map<string, { at: number; eligible: boolean; voice?: boolean }>();

/** 2e: show the microphone only for an eligible member whose academy answer said `voice` (the owner's voice-input switch). Same 10 minute cache. */
export async function voiceFor(d: ProxyDeps): Promise<boolean> {
  if (!(await eligibleFor(d)) || !d.profileId) return false;
  return (d.cache ?? defaultCache).get(d.profileId)?.voice === true;
}

/**
 * 2e: a spoken question as text. Same order as `proxyTurn` (switch, session, link), but the recording (at most 2 MB and 60
 * seconds, checked in `parseListenForm` BEFORE anything is forwarded) goes to the academy as base64 in the signed JSON, and only
 * `{text}` or a code comes back. The academy id is the link row's, never the form's. Nothing here stores or logs audio or text.
 */
export async function proxyListen(form: FormData | null, d: ProxyDeps): Promise<Response> {
  const parsed = form ? await parseListenForm(form) : ({ ok: false, status: 400, code: 'bad_request' } as const);
  if (!parsed.ok) return json({ ok: false, code: parsed.code }, parsed.status);
  const g = await gate(d);
  if (g instanceof Response) return g;
  const res = await callAcademy(ACADEMY_AI_PATH.listen, JSON.stringify({ academyUserId: g.academyUserId, site: SITE, ...parsed.value }), d);
  if (!res) return json({ ok: false, code: 'unavailable' }, 502);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* handled below */
  }
  if (!res.ok) return json({ ok: false, code: listenCode(isObj(body) ? body.code : null) }, res.status === 403 || res.status === 413 ? res.status : 502);
  if (!isObj(body) || typeof body.text !== 'string') return json({ ok: false, code: 'unavailable' }, 502);
  return json({ text: body.text }, 200);
}

export async function proxyEligible(d: ProxyDeps): Promise<Response> {
  if (!d.profileId) return json({ ok: false, code: 'signed_out' }, 401);
  if (!(await d.switchOn())) return json({ ok: true, eligible: false }, 200);
  if (!(await d.findLink(d.profileId))) return json({ ok: false, code: 'not_linked', eligible: false }, 200);
  return json({ ok: true, eligible: await eligibleFor(d) }, 200);
}
