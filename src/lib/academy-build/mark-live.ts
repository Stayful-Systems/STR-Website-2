/**
 * Academy Batch 5, Phase S3: "My ads are live". The owner of a done-for-you website build says their Facebook ads are
 * running; that stamps academy_builds.ads_marked_live_at (and _by) ONCE. Pure over injected deps so it runs under
 * `node --test`. Owner only (the session gives the account owner's id or nothing), idempotent (a second tap changes
 * nothing and logs nothing), and only for an account with an academy_builds row. Never throws.
 */
export type MarkLiveSession = { ok: true; ownerId: string; userId: string } | { ok: false };

export interface MarkLiveDeps {
  session(): Promise<MarkLiveSession>;
  /** The build row's stamp: null = no row, otherwise the stored time (or null when not marked). */
  read(ownerId: string): Promise<{ markedAt: string | null } | null>;
  /** Stamps only while still null; true when this call did it. */
  stamp(ownerId: string, byUserId: string, atIso: string): Promise<boolean>;
  record(ownerId: string): Promise<void>;
  now(): Date;
}

export type MarkLiveResult = { ok: true; markedAt: string; already: boolean } | { ok: false; error: string };

export const MARK_LIVE_MESSAGES = {
  signed_out: 'Please sign in again to carry on.',
  not_owner: 'Only the person who owns the account can do this.',
  not_found: 'This is only for websites we built for you.',
  failed: 'That did not save. Please try again.',
} as const;

export async function markAdsLiveWith(deps: MarkLiveDeps): Promise<MarkLiveResult> {
  try {
    const s = await deps.session();
    if (!s.ok) return { ok: false, error: MARK_LIVE_MESSAGES.not_owner };
    const row = await deps.read(s.ownerId);
    if (!row) return { ok: false, error: MARK_LIVE_MESSAGES.not_found };
    if (row.markedAt) return { ok: true, markedAt: row.markedAt, already: true };
    const at = deps.now().toISOString();
    const did = await deps.stamp(s.ownerId, s.userId, at);
    if (did) {
      await deps.record(s.ownerId).catch(() => {});
      return { ok: true, markedAt: at, already: false };
    }
    // Lost a race with another tap: the stored time wins.
    const again = await deps.read(s.ownerId);
    return again?.markedAt ? { ok: true, markedAt: again.markedAt, already: true } : { ok: false, error: MARK_LIVE_MESSAGES.failed };
  } catch {
    return { ok: false, error: MARK_LIVE_MESSAGES.failed };
  }
}
