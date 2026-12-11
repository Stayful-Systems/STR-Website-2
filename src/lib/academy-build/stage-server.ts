import 'server-only';

import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { ACCESS_COLUMNS, isPaid, type AccessProfile } from '@/lib/access';
import { ownSite } from '@/lib/websites/store-server';
import { siteAbsoluteUrl } from '@/lib/websites/urls';
import { missingForCopy } from '@/app/leads/setup/website/steps';
import { createLiveStore } from '@/lib/ad-packs/store-server';
import { createLiveStore as createDomainStore } from '@/lib/domains/store-server';
import { registrarConfigured } from '@/lib/domains/registrar';
import { memberDomainView } from '@/lib/domains/member-view';
import { resolveBuildHold } from './hold-server';
import type { BuildStatusAnswer, PackStatusFact } from './stage';
import { buildStatusWith } from './stage-run';

/** academy_builds.ads_marked_live_at for an owner, or null (no row, not marked, or unreadable). */
export async function adsMarkedLiveAt(ownerId: string): Promise<string | null> {
  if (!hasServiceRole()) return null;
  const { data } = await createAdminClient().from('academy_builds').select('ads_marked_live_at').eq('owner_id', ownerId).maybeSingle();
  return (data as { ads_marked_live_at: string | null } | null)?.ads_marked_live_at ?? null;
}

/**
 * The status answer for one academy member. A link or build read that fails is an error to the caller (so the academy
 * shows "unavailable"), never a guess. Never logs. The decisions live in stage-run.ts; this wires the real reads.
 */
export async function buildStatusFor(academyUserId: string): Promise<BuildStatusAnswer> {
  const admin = createAdminClient();
  return buildStatusWith(academyUserId, {
    linkProfileId: async (id) => {
      const { data: link, error } = await admin.from('academy_links').select('profile_id').eq('academy_user_id', id).maybeSingle();
      if (error) throw new Error('link_read');
      return link ? String((link as { profile_id: unknown }).profile_id) : null;
    },
    build: async (ownerId) => {
      const { data, error } = await admin.from('academy_builds').select('problem_code, ads_marked_live_at').eq('owner_id', ownerId).maybeSingle();
      if (error) throw new Error('build_read');
      if (!data) return null;
      const b = data as { problem_code: string | null; ads_marked_live_at: string | null };
      return { problemCode: b.problem_code, adsMarkedLiveAt: b.ads_marked_live_at };
    },
    paid: async (ownerId) => {
      const { data: profile } = await admin.from('profiles').select(ACCESS_COLUMNS).eq('id', ownerId).maybeSingle();
      return profile ? isPaid(profile as unknown as AccessProfile) : false;
    },
    site: async (ownerId) => {
      const site = await ownSite(ownerId);
      return site && site.mode === 'site' ? { status: site.status, missing: missingForCopy(site.settings), url: siteAbsoluteUrl(site, '') } : null;
    },
    held: async (ownerId) => {
      const hold = await resolveBuildHold(ownerId);
      return hold.batch5 && hold.state !== 'open';
    },
    domain: async (ownerId) => {
      const site = await ownSite(ownerId);
      if (!site || site.mode !== 'site') return { kind: 'none' };
      const store = createDomainStore();
      const [row, released] = await Promise.all([store.domainForSite(site.id), store.releasedBefore(site.id)]);
      return memberDomainView({ siteStatus: site.status, row: row ? { status: row.status, name: row.name, source: row.source } : null, releasedBefore: released, buyingOn: registrarConfigured() });
    },
    packStatus: async (ownerId) => ((await createLiveStore().getPack(ownerId))?.status ?? null) as PackStatusFact | null,
  });
}
