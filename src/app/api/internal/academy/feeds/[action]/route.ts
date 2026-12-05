import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { verifyInbound } from '@/lib/leaddb/inbound';
import { askAcademy } from '@/lib/academy-link/member';
import { linkAcademyUser } from '@/lib/academy-link/link';
import { absolutePhoto, handleFeeds, toAcademyDeal, type FeedsDeps } from '@/lib/academy-link/feeds-api';
import { feedAccess } from '@/lib/member-feeds/access';
import * as store from '@/lib/member-feeds/store';
import { createFeedWith, deleteFeedWith, editFeedWith, type FeedDeps } from '@/lib/member-feeds/actions-core';
import { summariseFilters, type FeedFilters } from '@/lib/member-feeds/filters';
import { MAX_FEEDS } from '@/lib/member-feeds/limits';
import { feedToDealFilters, isNewSince, markOpened } from '@/lib/member-feeds/view';
import { countDeals, listDeals, openedDealIds, photoUrlFor, recordShown } from '@/lib/marketplace/queries';
import { dealVisibilityFor } from '@/lib/marketplace/tier';
import { AREA_META, areaMetaForCode } from '@/lib/market/areas';
import { AVAILABLE_DEAL_TYPES, DEAL_TYPE_LABELS } from '@/lib/profile/deal-types';
import { isAdminEmail } from '@/lib/admin';
import { payerFor } from '@/lib/team';

// ─── Academy deal feeds (Batch 3, part 2) ─────────────────────────────────────────────────────
// The academy shows a member's saved feeds inside the academy. Its SERVER calls these, signed with
// ACADEMY_INTELLIGENCE_SECRET (the same secret and scheme as our member check to the academy):
//
//   POST /api/internal/academy/feeds/list     { academy_user_id }
//   POST /api/internal/academy/feeds/deals    { academy_user_id, feed_id, page? }
//   POST /api/internal/academy/feeds/save     { academy_user_id, feed_id?, name, filters }
//   POST /api/internal/academy/feeds/delete   { academy_user_id, feed_id }
//
// 404 when the secret is unset, 401 on a bad signature, 400 on a bad body. A member we will not serve
// (unproved email, admin account, paused, not a member) is 200 { ok: false, code }. Rules and shapes:
// src/lib/academy-link/feeds-api.ts. Never logs an id, an email or a body.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const BEDS = ['any', '1', '2', '3', '4+'];

async function isAdminProfile(profileId: string): Promise<boolean> {
  const { data } = await createAdminClient().from('profiles').select('email').eq('id', profileId).maybeSingle();
  return isAdminEmail((data as { email?: string | null } | null)?.email ?? null);
}

async function visibilityFor(profileId: string) {
  return dealVisibilityFor(profileId, await isAdminProfile(profileId));
}

function feedDeps(): FeedDeps {
  return {
    access: feedAccess,
    getFeed: (p, id) => store.getFeed(p, id),
    create: (p, n, f) => store.createFeed(p, n, f),
    update: (p, id, n, f) => store.updateFeed(p, id, n, f),
    remove: (p, id) => store.deleteFeed(p, id),
    revalidate: () => revalidatePath('/deals/feeds'),
  };
}

function deps(origin: string): FeedsDeps {
  const admin = createAdminClient();
  const fd = feedDeps();
  return {
    findLink: async (academyUserId) => {
      const { data } = await admin.from('academy_links').select('profile_id').eq('academy_user_id', academyUserId).maybeSingle();
      return (data as { profile_id: string } | null)?.profile_id ?? null;
    },
    ask: (academyUserId) => askAcademy(academyUserId),
    link: (input) => linkAcademyUser(admin, input),
    access: feedAccess,
    listFeeds: (p) => store.listFeeds(p),
    getFeed: (p, id) => store.getFeed(p, id),
    summarise: summariseFilters,
    countFor: async (p, f: FeedFilters) => countDeals(feedToDealFilters(f, {}), await visibilityFor(p), { userId: p }),
    options: () => ({
      deal_types: AVAILABLE_DEAL_TYPES.map((t) => ({ value: t, label: DEAL_TYPE_LABELS[t] })),
      areas: AREA_META.map((a) => ({ code: a.code, name: a.name })),
      beds: BEDS,
    }),
    maxFeeds: MAX_FEEDS,
    dealsFor: async (p, feed, page) => {
      const previous = await markOpened(p, feed.id);
      const filters = feedToDealFilters(feed.filters, { page: String(page) });
      const result = await listDeals(filters, await visibilityFor(p), { userId: p });
      const ids = result.cards.map((c) => c.id);
      const opened = await openedDealIds((await payerFor(p)).payerId, ids);
      const now = new Date();
      after(() => recordShown(ids));
      return {
        deals: result.cards.map((c) =>
          toAcademyDeal(c, {
            areaName: c.postcode_area ? areaMetaForCode(c.postcode_area).name : null,
            isNew: isNewSince(c.first_seen_at, previous),
            opened: opened.has(c.id),
            photoUrl: absolutePhoto(photoUrlFor(c, now), origin),
          }),
        ),
        total: result.total,
        page: result.page,
        pages: result.pages,
      };
    },
    create: (p, name, raw) => createFeedWith(fd, p, name, raw),
    edit: (p, id, name, raw) => editFeedWith(fd, p, id, name, raw),
    remove: (p, id) => deleteFeedWith(fd, p, id),
  };
}

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const verified = await verifyInbound(request, { secretEnv: 'ACADEMY_INTELLIGENCE_SECRET' });
  if (!verified.ok) return verified.response;
  if (!hasServiceRole()) return Response.json({ ok: false, code: 'unavailable' }, { status: 503 });
  const { action } = await params;
  try {
    const result = await handleFeeds(action, verified.json, deps(new URL(request.url).origin));
    return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[academy-feeds] failed:', err instanceof Error ? err.name : 'unknown');
    return Response.json({ ok: false, code: 'unavailable' }, { status: 500 });
  }
}
