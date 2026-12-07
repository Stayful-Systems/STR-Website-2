import { parseDealFilters, type DealFilters } from "../marketplace/grid.ts";
import type { FeedFilters } from "./filters.ts";

/** "New": first seen after the member's previous visit. A first visit (no previous open) marks nothing. */
export function isNewSince(firstSeenAt: string | null | undefined, previousOpenedAt: string | null | undefined): boolean {
  if (!previousOpenedAt || !firstSeenAt) return false;
  const seen = Date.parse(firstSeenAt);
  const prev = Date.parse(previousOpenedAt);
  return Number.isFinite(seen) && Number.isFinite(prev) && seen > prev;
}

type Raw = Record<string, string | string[] | undefined>;

/**
 * The feed's saved filters as the DealFilters /deals would run: sort is "profit"
 * unless the URL gives one ("best" needs the tailoring, so it also means profit), page comes from the URL (clamped by parseDealFilters),
 * view is always "all". Any saved sort or page is ignored (FeedFilters has none).
 */
export function feedToDealFilters(saved: FeedFilters, raw: Raw): DealFilters {
  const url = parseDealFilters({ sort: raw.sort, page: raw.page });
  return { ...saved, sort: url.sort === "best" ? "profit" : url.sort, view: "all", page: url.page };
}

/** Record that a feed was opened; returns the previous visit the "New" badge compares against (null on error or a first visit). */
export async function markOpened(profileId: string, feedId: string, db?: import("@supabase/supabase-js").SupabaseClient): Promise<string | null> {
  try {
    const c = db ?? (await import("../supabase/admin.ts")).createAdminClient();
    const { data, error } = await c.rpc("mark_member_feed_opened", { p_profile: profileId, p_feed: feedId });
    if (error || typeof data !== "string") return null;
    return data;
  } catch {
    return null;
  }
}
