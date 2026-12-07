import type { MemberStatus } from "../academy-link/member.ts";
import { validateFeedName } from "./limits.ts";
import { sanitiseFilters, type FeedFilters } from "./filters.ts";
import type { Feed, StoreResult } from "./store.ts";

/**
 * The rules behind the feed actions (Batch 3, I3), with the access check and
 * the store passed in so they can be tested. The 'use server' file
 * (src/app/deals/feeds/actions.ts) only gets the signed-in user and calls this.
 * Always returns {ok} or {code}: never a thrown error.
 */

export type ActionCode = "not_member" | "bad_name" | "feed_limit" | "not_found" | "failed";
export type ActionResult = { ok: true; id?: string } | { code: ActionCode };

export interface FeedDeps {
  access: (profileId: string) => Promise<MemberStatus>;
  getFeed: (profileId: string, feedId: string) => Promise<Feed | null>;
  create: (profileId: string, name: string, filters: FeedFilters) => Promise<StoreResult<string>>;
  update: (profileId: string, feedId: string, name: string, filters: FeedFilters) => Promise<StoreResult>;
  remove: (profileId: string, feedId: string) => Promise<StoreResult>;
  revalidate: () => void;
}

type Raw = Record<string, string | string[] | undefined>;

async function guard<T extends ActionResult>(deps: FeedDeps, profileId: string, run: () => Promise<T>): Promise<T | { code: ActionCode }> {
  try {
    if ((await deps.access(profileId)) !== "active") return { code: "not_member" };
    return await run();
  } catch (err) {
    console.error("[feeds] action failed:", err instanceof Error ? err.message : "unknown");
    return { code: "failed" };
  }
}

function done(deps: FeedDeps, r: StoreResult, id?: string): ActionResult {
  if (!r.ok) return { code: r.code };
  deps.revalidate();
  return id ? { ok: true, id } : { ok: true };
}

export function createFeedWith(deps: FeedDeps, profileId: string, name: string, raw: Raw): Promise<ActionResult> {
  return guard(deps, profileId, async () => {
    const n = validateFeedName(name);
    if (!n) return { code: "bad_name" as const };
    const r = await deps.create(profileId, n, sanitiseFilters(raw));
    return done(deps, r, r.ok ? r.value : undefined);
  });
}

export function renameFeedWith(deps: FeedDeps, profileId: string, feedId: string, name: string): Promise<ActionResult> {
  return guard(deps, profileId, async () => {
    const n = validateFeedName(name);
    if (!n) return { code: "bad_name" as const };
    const feed = await deps.getFeed(profileId, feedId);
    if (!feed) return { code: "not_found" as const };
    return done(deps, await deps.update(profileId, feedId, n, feed.filters));
  });
}

export function updateFeedFiltersWith(deps: FeedDeps, profileId: string, feedId: string, raw: Raw): Promise<ActionResult> {
  return guard(deps, profileId, async () => {
    const feed = await deps.getFeed(profileId, feedId);
    if (!feed) return { code: "not_found" as const };
    return done(deps, await deps.update(profileId, feedId, feed.name, sanitiseFilters(raw)));
  });
}

/** Rename and change the filters in one step (the academy's edit form sends both). */
export function editFeedWith(deps: FeedDeps, profileId: string, feedId: string, name: string, raw: Raw): Promise<ActionResult> {
  return guard(deps, profileId, async () => {
    const n = validateFeedName(name);
    if (!n) return { code: "bad_name" as const };
    const feed = await deps.getFeed(profileId, feedId);
    if (!feed) return { code: "not_found" as const };
    return done(deps, await deps.update(profileId, feedId, n, sanitiseFilters(raw)));
  });
}

export function deleteFeedWith(deps: FeedDeps, profileId: string, feedId: string): Promise<ActionResult> {
  return guard(deps, profileId, async () => done(deps, await deps.remove(profileId, feedId)));
}
