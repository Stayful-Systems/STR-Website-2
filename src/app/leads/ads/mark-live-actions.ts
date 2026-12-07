'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { ownerIdOrNull } from '@/lib/leads/scope';
import { recordActivity } from '@/lib/activity/log';
import { markAdsLiveWith, MARK_LIVE_MESSAGES, type MarkLiveResult } from '@/lib/academy-build/mark-live';
import { ownSite } from '@/lib/websites/store-server';
import { createLiveStore } from '@/lib/ad-packs/store-server';
import { ADS_PATH } from './view';

/** "My ads are live" (Academy Batch 5). A few lines over mark-live.ts, which holds and tests the rules. */
export async function markAdsLiveAction(): Promise<MarkLiveResult> {
  if (!hasServiceRole()) return { ok: false, error: MARK_LIVE_MESSAGES.failed };
  const admin = createAdminClient();
  const result = await markAdsLiveWith({
    session: async () => {
      const supabase = await createSupabaseServerClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return { ok: false };
      const ownerId = await ownerIdOrNull(user);
      return ownerId && ownerId === user.id ? { ok: true, ownerId, userId: user.id } : { ok: false };
    },
    read: async (ownerId) => {
      const { data, error } = await admin.from('academy_builds').select('ads_marked_live_at').eq('owner_id', ownerId).maybeSingle();
      if (error || !data) return null;
      return { markedAt: (data as { ads_marked_live_at: string | null }).ads_marked_live_at };
    },
    ready: async (ownerId) => {
      try {
        const [site, pack] = await Promise.all([ownSite(ownerId), createLiveStore().getPack(ownerId)]);
        return { siteLive: !!site && site.mode === 'site' && site.status === 'live', packApproved: pack?.status === 'approved' };
      } catch {
        return { siteLive: false, packApproved: false };
      }
    },
    stamp: async (ownerId, by, at) => {
      const { data, error } = await admin.from('academy_builds').update({ ads_marked_live_at: at, ads_marked_live_by: by }).eq('owner_id', ownerId).is('ads_marked_live_at', null).select('owner_id');
      return !error && (data ?? []).length > 0;
    },
    record: (ownerId) => recordActivity(ownerId, 'academy_ads_marked_live'),
    now: () => new Date(),
  });
  if (result.ok && !result.already) revalidatePath(ADS_PATH);
  return result;
}
