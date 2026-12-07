import 'server-only';

import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { ACCESS_COLUMNS, isPaid, type AccessProfile } from '@/lib/access';
import { ownSite } from '@/lib/websites/store-server';
import { siteAbsoluteUrl } from '@/lib/websites/urls';
import { missingForCopy } from '@/app/leads/setup/website/steps';
import { createLiveStore } from '@/lib/ad-packs/store-server';
import { resolveBuildHold } from './hold-server';
import { buildStage, statusAnswer, type BuildStatusAnswer, type PackStatusFact } from './stage';

/** academy_builds.ads_marked_live_at for an owner, or null (no row, not marked, or unreadable). */
export async function adsMarkedLiveAt(ownerId: string): Promise<string | null> {
  if (!hasServiceRole()) return null;
  const { data } = await createAdminClient().from('academy_builds').select('ads_marked_live_at').eq('owner_id', ownerId).maybeSingle();
  return (data as { ads_marked_live_at: string | null } | null)?.ads_marked_live_at ?? null;
}

/**
 * The status answer for one academy member. A link or build read that fails is an error to the caller (so the academy
 * shows "unavailable"), never a guess. Never logs.
 */
export async function buildStatusFor(academyUserId: string): Promise<BuildStatusAnswer> {
  const admin = createAdminClient();
  const { data: link, error } = await admin.from('academy_links').select('profile_id').eq('academy_user_id', academyUserId).maybeSingle();
  if (error) throw new Error('link_read');
  if (!link) return statusAnswer('not_started', { siteUrl: null, adsMarkedLiveAt: null, paid: false });
  const ownerId = String((link as { profile_id: unknown }).profile_id);

  const [{ data: build, error: buildError }, { data: profile }] = await Promise.all([
    admin.from('academy_builds').select('problem_code, ads_marked_live_at').eq('owner_id', ownerId).maybeSingle(),
    admin.from('profiles').select(ACCESS_COLUMNS).eq('id', ownerId).maybeSingle(),
  ]);
  if (buildError) throw new Error('build_read');
  const paid = profile ? isPaid(profile as unknown as AccessProfile) : false;
  if (!build) return statusAnswer('not_started', { siteUrl: null, adsMarkedLiveAt: null, paid });
  const b = build as { problem_code: string | null; ads_marked_live_at: string | null };

  const [site, hold, pack] = await Promise.all([ownSite(ownerId), resolveBuildHold(ownerId), createLiveStore().getPack(ownerId)]);
  const site1 = site && site.mode === 'site' ? site : null;
  const stage = buildStage({
    problemCode: b.problem_code,
    hasLink: true,
    hasBuildRow: true,
    site: site1 ? { status: site1.status, missing: missingForCopy(site1.settings) } : null,
    held: hold.batch5 && hold.state !== 'open',
    packStatus: (pack?.status ?? null) as PackStatusFact | null,
    adsMarkedLiveAt: b.ads_marked_live_at,
  });
  return statusAnswer(stage, { siteUrl: site1 && site1.status === 'live' ? siteAbsoluteUrl(site1, '') : null, adsMarkedLiveAt: b.ads_marked_live_at, paid });
}
