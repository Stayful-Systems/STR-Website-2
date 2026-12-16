/**
 * Batch 22, Phase 2d: reads the academy's NDJSON turn stream in the browser. Pure. Unknown event types and malformed
 * lines are skipped, never thrown on. A destination is a same-site path or the academy's /login or /stayful-ai/go page (`destinationFor`).
 */
export interface AiCard { id: string; kind: string; title: string; lines: string[]; price?: string; token: string }
export type AiEvent =
  | { type: 'text'; delta: string }
  | { type: 'card'; card: AiCard }
  | { type: 'undo'; label: string; token: string }
  | { type: 'navigate'; url: string; label: string }
  | { type: 'guide'; job: string; site: string; steps: { selector: string; say: string }[] }
  | { type: 'error'; code: string }
  | { type: 'done' };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const s = (v: unknown) => (typeof v === 'string' ? v : null);

export function parseEvent(line: string): AiEvent | null {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObj(v)) return null;
  switch (v.type) {
    case 'text':
      return s(v.delta) !== null ? { type: 'text', delta: v.delta as string } : null;
    case 'card': {
      const c = v.card;
      if (!isObj(c) || !s(c.id) || !s(c.token) || !s(c.title)) return null;
      const lines = Array.isArray(c.lines) ? c.lines.filter((l): l is string => typeof l === 'string') : [];
      return { type: 'card', card: { id: c.id as string, kind: s(c.kind) ?? 'action', title: c.title as string, lines, ...(s(c.price) ? { price: c.price as string } : {}), token: c.token as string } };
    }
    case 'undo':
      return s(v.token) && s(v.label) ? { type: 'undo', label: v.label as string, token: v.token as string } : null;
    case 'navigate':
      return s(v.url) ? { type: 'navigate', url: v.url as string, label: s(v.label) ?? 'Open' } : null;
    case 'guide':
      return { type: 'guide', job: s(v.job) ?? '', site: s(v.site) ?? '', steps: Array.isArray(v.steps) ? v.steps.filter(isObj).map((x) => ({ selector: s(x.selector) ?? '', say: s(x.say) ?? '' })) : [] };
    case 'error':
      return { type: 'error', code: s(v.code) ?? 'unknown' };
    case 'done':
      return { type: 'done' };
    default:
      return null;
  }
}

/** Splits a growing buffer into whole-line events; the unfinished tail is returned to be joined with the next chunk. */
export function takeEvents(buffer: string): { events: AiEvent[]; rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  const events: AiEvent[] = [];
  for (const p of parts) {
    if (!p.trim()) continue;
    const e = parseEvent(p);
    if (e) events.push(e);
  }
  return { events, rest };
}

/** A destination from the stream, kept only if it is a path on this site (the academy builds it from its registry; this is the second lock). */
export function safeDestination(url: string): string | null {
  if (!url.startsWith('/') || url.startsWith('//') || url.includes('\\') || /[\u0000-\u001f]/.test(url)) return null;
  return url;
}

/**
 * Where a navigate event may take the member: a same-site path (followed with the router), or exactly the academy's own
 * /login or /stayful-ai/go page (the academy's way across to its own pages and the lead database), query kept, followed as a
 * plain link. Anything else, including another origin or another academy path, is refused (null).
 */
export function destinationFor(url: string, academyOrigin: string | null): { href: string; external: boolean } | null {
  const local = safeDestination(url);
  if (local) return { href: local, external: false };
  if (!academyOrigin || /[\u0000-\u001f\\]/.test(url)) return null;
  let target: URL;
  let base: URL;
  try {
    target = new URL(url);
    base = new URL(academyOrigin);
  } catch {
    return null;
  }
  // https only (the contract), whatever ACADEMY_URL says; plain http is allowed for a local academy on localhost alone.
  if (target.protocol !== 'https:' && !(target.protocol === 'http:' && (target.hostname === 'localhost' || target.hostname === '127.0.0.1'))) return null;
  if (target.origin !== base.origin || target.username || target.password) return null;
  if (target.pathname !== '/login' && target.pathname !== '/stayful-ai/go') return null;
  return { href: target.origin + target.pathname + target.search, external: true };
}

/** Minimal shape of a form field, so the unsaved-fields check runs without a DOM in tests. */
export interface FieldLike { type?: string; value?: string; defaultValue?: string; checked?: boolean; defaultChecked?: boolean; disabled?: boolean }

/** True when any field the member has changed since the page loaded is still unsaved. */
export function hasUnsavedFields(fields: Iterable<FieldLike>): boolean {
  for (const f of fields) {
    if (f.disabled || f.type === 'hidden' || f.type === 'password') continue;
    if (f.type === 'checkbox' || f.type === 'radio') {
      if (f.checked !== f.defaultChecked) return true;
    } else if ((f.value ?? '') !== (f.defaultValue ?? '')) return true;
  }
  return false;
}
