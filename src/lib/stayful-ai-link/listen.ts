/**
 * Batch 22, Phase 2e: the browser's recording, checked and turned into the academy's `listen` body. Pure.
 * The academy user id is NOT here: the proxy adds the one from the member's own link row, and a field of that name in the
 * browser's form is never read. The audio is held in memory for the one call and never stored or logged.
 */
export const LISTEN_MAX_BYTES = 2_000_000;
export const LISTEN_MAX_SECONDS = 60;
const MIME = /^audio\/(webm|mp4|x-m4a|ogg|wav|mpeg)$/;

export interface ListenForm { mime: string; base64: string; seconds?: number }
export type ListenParse = { ok: true; value: ListenForm } | { ok: false; status: 400 | 413; code: 'bad_request' | 'too_big' | 'too_long' };

export async function parseListenForm(form: FormData): Promise<ListenParse> {
  const file = form.get('audio');
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, status: 400, code: 'bad_request' };
  if (file.size > LISTEN_MAX_BYTES) return { ok: false, status: 413, code: 'too_big' };
  const mime = (file.type.split(';')[0] ?? '').trim().toLowerCase();
  if (!MIME.test(mime)) return { ok: false, status: 400, code: 'bad_request' };
  const raw = form.get('seconds');
  let seconds: number | undefined;
  if (raw !== null && raw !== '') {
    seconds = Number(raw);
    if (!Number.isFinite(seconds) || seconds <= 0) return { ok: false, status: 400, code: 'bad_request' };
    if (seconds > LISTEN_MAX_SECONDS) return { ok: false, status: 413, code: 'too_long' };
  }
  const base64 = Buffer.from(await file.arrayBuffer()).toString('base64');
  return { ok: true, value: { mime, base64, ...(seconds === undefined ? {} : { seconds }) } };
}

/** The academy's codes passed on as they are; anything else is "unavailable". Never the academy's text. */
const PASS = new Set(['voice_off', 'voice_unavailable', 'not_heard', 'too_big', 'too_long', 'not_member', 'switched_off', 'admins_only', 'bad_request']);
export function listenCode(code: unknown): string {
  return typeof code === 'string' && PASS.has(code) ? code : 'unavailable';
}
