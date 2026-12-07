import 'server-only';

import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { ownSite } from '@/lib/websites/store-server';
import { siteAbsoluteUrl } from '@/lib/websites/urls';
import { graceForSite } from '@/lib/websites/grace-server';
import { missingForCopy } from '@/app/leads/setup/website/steps';
import { createLiveStore } from '@/lib/ad-packs/store-server';
import { resolveBuildHold } from './hold-server';
import { buildStage, type PackStatusFact } from './stage.ts';
import { buildAdminRows, targetDaysOf, type AdminBuildInput, type AdminBuildRow } from './admin.ts';

/** Academy builds read at once (newest first). Past this the page says so. */
export const ADMIN_BUILD_LIMIT = 200;

export type AcademyBuildsAdmin = { available: boolean; readError: string | null; rows: AdminBuildRow[]; targetDays: number; truncated: boolean };

/**
 * What /admin/academy-builds shows. Service role only; read only. Logs carry a table name or a code, never a name,
 * an address or a lead.
 */
export async function loadAcademyBuildsAdmin(now: Date = new Date()): Promise<AcademyBuildsAdmin> {
  if (!hasServiceRole()) return { available: false, readError: null, rows: [], targetDays: targetDaysOf(undefined), truncated: false };
  const admin = createAdminClient();
  const [builds, settings] = await Promise.all([
    admin.from('academy_builds').select('owner_id, created_at, problem_code').order('created_at', { ascending: false }).limit(ADMIN_BUILD_LIMIT + 1),
    admin.from('billing_settings').select('value').eq('key', 'academy_build_target_days').maybeSingle(),
  ]);
  if (builds.error) {
    console.error('[academy-build] admin builds read failed:', builds.error.code ?? 'error');
    return { available: true, readError: 'The builds could not be read just now.', rows: [], targetDays: targetDaysOf(undefined), truncated: false };
  }
  const targetDays = targetDaysOf((settings.data as { value?: unknown } | null)?.value);
  const all = (builds.data ?? []) as { owner_id: string; created_at: string; problem_code: string | null }[];
  const truncated = all.length > ADMIN_BUILD_LIMIT;
  const list = all.slice(0, ADMIN_BUILD_LIMIT);
  const ids = list.map((b) => b.owner_id);
  if (ids.length === 0) return { available: true, readError: null, rows: [], targetDays, truncated: false };

  const [profiles, links] = await Promise.all([
    admin.from('profiles').select('id, email, full_name').in('id', ids),
    admin.from('academy_links').select('profile_id, website_build').in('profile_id', ids),
  ]);
  let readError: string | null = null;
  for (const [name, res] of [['profiles', profiles], ['academy_links', links]] as const) {
    if (res.error) {
      console.error(`[academy-build] admin ${name} read failed:`, res.error.code ?? 'error');
      readError = 'Some details could not be read just now.';
    }
  }
  const who = new Map(((profiles.data ?? []) as { id: string; email: string | null; full_name: string | null }[]).map((p) => [p.id, p]));
  const wb = new Map(((links.data ?? []) as { profile_id: string; website_build: string | null }[]).map((l) => [l.profile_id, l.website_build]));
  const store = createLiveStore();

  const inputs = await Promise.all(
    list.map(async (b): Promise<AdminBuildInput> => {
      const [site, hold, pack] = await Promise.all([
        ownSite(b.owner_id).catch(() => null),
        resolveBuildHold(b.owner_id).catch(() => ({ batch5: true as const, state: 'held' as const })),
        store.getPack(b.owner_id).catch(() => null),
      ]);
      const site1 = site && site.mode === 'site' ? site : null;
      const siteLive = site1?.status === 'live';
      const stage = buildStage({
        problemCode: b.problem_code,
        hasLink: true,
        hasBuildRow: true,
        site: site1 ? { status: site1.status, missing: missingForCopy(site1.settings) } : null,
        held: hold.batch5 && hold.state !== 'open',
        packStatus: (pack?.status ?? null) as PackStatusFact | null,
        adsMarkedLiveAt: null,
      });
      // The ads-live stage needs the mark; read it with the row (one cheap select below only for approved packs).
      let finalStage = stage;
      if (stage === 'ads_ready') {
        const { data } = await admin.from('academy_builds').select('ads_marked_live_at').eq('owner_id', b.owner_id).maybeSingle();
        if ((data as { ads_marked_live_at: string | null } | null)?.ads_marked_live_at) finalStage = 'ads_live';
      }
      let warning = false;
      if (site1) {
        const g = await graceForSite(site1.id).catch(() => null);
        warning = Boolean(g && (g.pendingSwitchOff !== null || g.switchedOff));
      }
      const p = who.get(b.owner_id);
      return {
        ownerId: b.owner_id,
        name: p?.full_name ?? null,
        email: p?.email ?? null,
        createdAt: b.created_at,
        stage: finalStage,
        siteUrl: site1 && siteLive ? siteAbsoluteUrl(site1, '') : null,
        siteLive,
        websiteBuild: wb.get(b.owner_id) ?? null,
        packStatus: pack?.status ?? null,
        problemCode: b.problem_code,
        switchOffWarning: warning,
      };
    }),
  );
  return { available: true, readError, rows: buildAdminRows(inputs, targetDays, now), targetDays, truncated };
}
