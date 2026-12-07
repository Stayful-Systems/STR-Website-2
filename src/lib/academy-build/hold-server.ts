import 'server-only';

import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { ACCESS_COLUMNS, isPaid, type AccessProfile } from '@/lib/access';
import { askAcademy, type MemberTier, type WebsiteBuild } from '@/lib/academy-link/member';
import { websiteBuildWith } from '@/lib/member-feeds/access';
import { decideHold, NOT_BATCH5, type BuildHold } from './hold';

/**
 * Academy Batch 5, Phase S2: reads the facts for the hold (hold.ts). A Batch 5
 * build is an academy_builds row for the owner; no row means NOT_BATCH5 and
 * every website flow behaves exactly as before.
 *
 * `fresh: true` asks the academy again (askAcademy) and writes the answer to
 * the academy_links cache, so a member who has just been unlocked is not held
 * for the rest of the 10 minute cache. If the academy cannot be reached the
 * cached value is used. A read that fails reads as held (fails closed).
 */
export async function resolveBuildHold(ownerId: string, opts: { fresh?: boolean } = {}): Promise<BuildHold> {
  if (!hasServiceRole()) return NOT_BATCH5;
  const admin = createAdminClient();
  const { data: build, error } = await admin.from('academy_builds').select('owner_id').eq('owner_id', ownerId).maybeSingle();
  if (error) return { batch5: true, state: 'held' };
  if (!build) return NOT_BATCH5;

  const { data: profile } = await admin.from('profiles').select(ACCESS_COLUMNS).eq('id', ownerId).maybeSingle();
  const paid = profile ? isPaid(profile as unknown as AccessProfile) : false;

  let websiteBuild: WebsiteBuild | null = null;
  let tier: MemberTier | null = null;
  if (opts.fresh) {
    const { data: link } = await admin.from('academy_links').select('academy_user_id, website_build').eq('profile_id', ownerId).maybeSingle();
    if (link) {
      const answer = await askAcademy(String((link as { academy_user_id: unknown }).academy_user_id));
      if (answer.ok) {
        websiteBuild = answer.websiteBuild ?? null;
        tier = answer.tier ?? null;
        await admin.from('academy_links').update({ member_status: answer.status, website_build: websiteBuild, checked_at: new Date().toISOString() }).eq('profile_id', ownerId);
      } else {
        websiteBuild = ((link as { website_build: string | null }).website_build ?? null) as WebsiteBuild | null;
      }
    }
  } else {
    websiteBuild = await websiteBuildWith(ownerId, { db: admin });
  }
  return decideHold({ hasBuildRow: true, websiteBuild, tier, paid });
}

/** The hold for an action: the cached answer first, and only when that holds the build, the academy asked afresh. */
export async function holdForAction(ownerId: string): Promise<BuildHold> {
  const cached = await resolveBuildHold(ownerId);
  if (!cached.batch5 || cached.state === 'open') return cached;
  return resolveBuildHold(ownerId, { fresh: true });
}

/** Whether this owner has a Batch 5 build (an academy_builds row). One cheap read; false when it cannot be read. */
export async function isBatch5Build(ownerId: string): Promise<boolean> {
  if (!hasServiceRole()) return false;
  const { data, error } = await createAdminClient().from('academy_builds').select('owner_id').eq('owner_id', ownerId).maybeSingle();
  return !error && Boolean(data);
}
