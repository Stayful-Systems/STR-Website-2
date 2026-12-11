/**
 * Academy Batch 5, Phase S3: where a done-for-you website build has got to, as ONE code the academy shows. Pure: no
 * network, no database, so `node --test` runs it. The academy reads it through the signed endpoint
 * POST /api/internal/academy/build-status; codes only, never an address, name or lead.
 *
 * Order (first match wins): problem, not_started, then for a site that is live the ads stages (the details and the
 * hold no longer matter once it is live), else details_needed, waiting_unlock, building.
 */
import type { MemberDomainView } from '../domains/member-view.ts';

export const BUILD_STAGES = ['not_started', 'details_needed', 'waiting_unlock', 'building', 'site_live', 'ads_making', 'ads_ready', 'ads_live', 'problem'] as const;
export type BuildStage = (typeof BUILD_STAGES)[number];

export type PackStatusFact = 'draft' | 'generating' | 'checks_failed' | 'preview' | 'approved' | 'failed';

export interface StageFacts {
  /** academy_builds.problem_code. */
  problemCode: string | null;
  /** An academy_links row for this academy user. */
  hasLink: boolean;
  /** An academy_builds row for the owner. */
  hasBuildRow: boolean;
  /** The owner's website (site mode), or null when none was made yet. */
  site: { status: string; missing: readonly string[] } | null;
  /** The build is held or locked (decideHold state is not 'open'). */
  held: boolean;
  /** The ad pack's status, or null when there is none. */
  packStatus: PackStatusFact | null;
  /** academy_builds.ads_marked_live_at. */
  adsMarkedLiveAt: string | null;
}

export function buildStage(f: StageFacts): BuildStage {
  if (f.problemCode) return 'problem';
  if (!f.hasLink || !f.hasBuildRow) return 'not_started';
  if (f.site?.status === 'live') {
    if (f.packStatus === 'generating' || f.packStatus === 'preview' || f.packStatus === 'checks_failed') return 'ads_making';
    if (f.packStatus === 'approved') return f.adsMarkedLiveAt ? 'ads_live' : 'ads_ready';
    return 'site_live';
  }
  if (!f.site || f.site.missing.length > 0) return 'details_needed';
  if (f.held) return 'waiting_unlock';
  return 'building';
}

/**
 * Academy Batch 5 Phase 3 (contract 12): where the member's web address has got to, as one code.
 *   none        nothing to show (site not live yet, a released address, or nothing to offer)
 *   choose      the site is live and Stayful can buy them an address (a registrar is set up)
 *   dns_needed  they connected a domain they already own: they still have to add the DNS records
 *   setting_up  an address is being bought or connected
 *   live        the address works
 *   waiting     waiting for Stayful
 * These are the member-view kinds, so the academy and the setup page always agree.
 */
export const DOMAIN_CODES = ['none', 'choose', 'dns_needed', 'setting_up', 'live', 'waiting'] as const;
export type DomainCode = (typeof DOMAIN_CODES)[number];

export function domainCode(view: MemberDomainView | null | undefined): DomainCode {
  return view ? view.kind : 'none';
}

/** What the endpoint answers: codes and one address of the member's own site, nothing else. */
export type BuildStatusAnswer = { stage: BuildStage; domain: DomainCode; site_url?: string; ads_marked_live_at?: string; paid_plan: boolean };

export function statusAnswer(
  stage: BuildStage,
  o: { siteUrl: string | null; adsMarkedLiveAt: string | null; paid: boolean; domain?: MemberDomainView | null },
): BuildStatusAnswer {
  // Once the member's own address is live, that is the site's address (https://<domain>/), nothing else.
  const siteUrl = o.domain?.kind === 'live' ? o.domain.address : o.siteUrl;
  return {
    stage,
    domain: domainCode(o.domain),
    ...(siteUrl && (stage === 'site_live' || stage === 'ads_making' || stage === 'ads_ready' || stage === 'ads_live') ? { site_url: siteUrl } : {}),
    ...(o.adsMarkedLiveAt ? { ads_marked_live_at: o.adsMarkedLiveAt } : {}),
    paid_plan: o.paid,
  };
}
