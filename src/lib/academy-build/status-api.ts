import type { BuildStatusAnswer } from './stage.ts';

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
