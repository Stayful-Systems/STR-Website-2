import type { MemberDomainView } from '../domains/member-view.ts';
import { buildStage, statusAnswer, type BuildStatusAnswer, type PackStatusFact } from './stage.ts';

/**
 * The status answer for one academy member, pure over injected reads (stage-server.ts wires the real ones) so it runs
 * under `node --test`. A link or build read that fails throws (the academy shows "unavailable"), never a guess. Never logs.
 */
export interface StatusReads {
  /** The linked profile id for an academy user, or null when never linked. Throws on a read error. */
  linkProfileId(academyUserId: string): Promise<string | null>;
  /** The build row, or null when there is none. Throws on a read error. */
  build(ownerId: string): Promise<{ problemCode: string | null; adsMarkedLiveAt: string | null } | null>;
  /** isPaid of the owner's profile (false when no profile or unreadable). */
  paid(ownerId: string): Promise<boolean>;
  /** The owner's website in site mode (null when none or another mode). `url` is its address once live. */
  site(ownerId: string): Promise<{ status: string; missing: readonly string[]; url: string } | null>;
  /** The build is held or locked. */
  held(ownerId: string): Promise<boolean>;
  packStatus(ownerId: string): Promise<PackStatusFact | null>;
  /** The member's web address view for a LIVE site (the same pure function the setup page uses). Throws on a read error. */
  domain(ownerId: string): Promise<MemberDomainView>;
}

export async function buildStatusWith(academyUserId: string, r: StatusReads): Promise<BuildStatusAnswer> {
  const ownerId = await r.linkProfileId(academyUserId);
  if (!ownerId) return statusAnswer('not_started', { siteUrl: null, adsMarkedLiveAt: null, paid: false });
  const [b, paid] = await Promise.all([r.build(ownerId), r.paid(ownerId)]);
  if (!b) return statusAnswer('not_started', { siteUrl: null, adsMarkedLiveAt: null, paid });

  const [site, held, packStatus] = await Promise.all([r.site(ownerId), r.held(ownerId), r.packStatus(ownerId)]);
  const stage = buildStage({
    problemCode: b.problemCode,
    hasLink: true,
    hasBuildRow: true,
    site: site ? { status: site.status, missing: site.missing } : null,
    held,
    packStatus,
    adsMarkedLiveAt: b.adsMarkedLiveAt,
  });
  const live = Boolean(site && site.status === 'live');
  const domain = live ? await r.domain(ownerId) : null;
  return statusAnswer(stage, { siteUrl: site && live ? site.url : null, adsMarkedLiveAt: b.adsMarkedLiveAt, paid, domain });
}
