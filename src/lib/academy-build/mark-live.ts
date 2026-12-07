/**
 * Academy Batch 5, Phase S3: "My ads are live". The owner of a done-for-you website build says their Facebook ads are
 * running; that stamps academy_builds.ads_marked_live_at (and _by) ONCE. Pure over injected deps so it runs under
 * `node --test`. Owner only (the session gives the account owner's id or nothing), idempotent (a second tap changes
 * nothing and logs nothing), only for an account with an academy_builds row, and only once the website is live and the latest ad pack is approved
 * (`not_ready` otherwise, nothing written; an already stamped build stays a no-op). Never throws.
 */
export type MarkLiveSession = { ok: true; ownerId: string; userId: string } | { ok: false };

export interface MarkLiveDeps {
  session(): Promise<MarkLiveSession>;
  /** The build row's stamp: null = no row, otherwise the stored time (or null when not marked). */
  read(ownerId: string): Promise<{ markedAt: string | null } | null>;
  /** Whether the owner's website is live and the owner's latest ad pack is approved. A failed read says false. */
  ready(ownerId: string): Promise<{ siteLive: boolean; packApproved: boolean }>;
  /** Stamps only while still null; true when this call did it. */
  stamp(ownerId: string, byUserId: string, atIso: string): Promise<boolean>;
  record(ownerId: string): Promise<void>;
  now(): Date;
}

export type MarkLiveResult = { ok: true; markedAt: string; already: boolean } | { ok: false; error: string; code?: 'not_ready' };

export const MARK_LIVE_MESSAGES = {
  signed_out: 'Please sign in again to carry on.',
  not_owner: 'Only the person who owns the account can do this.',
  not_found: 'This is only for websites we built for you.',
  not_ready: 'Mark your ads live once your website is live and your ads are approved.',
  failed: 'That did not save. Please try again.',
} as const;

export async function markAdsLiveWith(deps: MarkLiveDeps): Promise<MarkLiveResult> {
  try {
    const s = await deps.session();
    if (!s.ok) return { ok: false, error: MARK_LIVE_MESSAGES.not_owner };
    const row = await deps.read(s.ownerId);
    if (!row) return { ok: false, error: MARK_LIVE_MESSAGES.not_found };
    if (row.markedAt) return { ok: true, markedAt: row.markedAt, already: true };
    const r = await deps.ready(s.ownerId);
    if (!r.siteLive || !r.packApproved) return { ok: false, error: MARK_LIVE_MESSAGES.not_ready, code: 'not_ready' };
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
