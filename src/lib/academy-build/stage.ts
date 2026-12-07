/**
 * Academy Batch 5, Phase S3: where a done-for-you website build has got to, as ONE code the academy shows. Pure: no
 * network, no database, so `node --test` runs it. The academy reads it through the signed endpoint
 * POST /api/internal/academy/build-status; codes only, never an address, name or lead.
 *
 * Order (first match wins): problem, not_started, then for a site that is live the ads stages (the details and the
 * hold no longer matter once it is live), else details_needed, waiting_unlock, building.
 */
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

/** What the endpoint answers: codes and one address of the member's own site, nothing else. */
export type BuildStatusAnswer = { stage: BuildStage; site_url?: string; ads_marked_live_at?: string; paid_plan: boolean };

export function statusAnswer(stage: BuildStage, o: { siteUrl: string | null; adsMarkedLiveAt: string | null; paid: boolean }): BuildStatusAnswer {
  return {
    stage,
    ...(o.siteUrl && (stage === 'site_live' || stage === 'ads_making' || stage === 'ads_ready' || stage === 'ads_live') ? { site_url: o.siteUrl } : {}),
    ...(o.adsMarkedLiveAt ? { ads_marked_live_at: o.adsMarkedLiveAt } : {}),
    paid_plan: o.paid,
  };
}
