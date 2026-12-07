import type { SupabaseClient } from "@supabase/supabase-js";
import { readStoredFilters, type FeedFilters } from "./filters.ts";

/**
 * Saved feeds (Batch 3, I3). Server only: every call goes through the admin
 * client AFTER the caller has checked the signed-in user and feedAccess.
 * Writes go through the SQL functions (create / update / delete_member_feed),
 * which enforce the 3-feed limit and ownership.
 */

export interface Feed {
  id: string;
  name: string;
  filters: FeedFilters;
  createdAt: string;
}

export type StoreCode = "feed_limit" | "not_found" | "failed";
export type StoreResult<T = void> = ({ ok: true } & (T extends void ? object : { value: T })) | { ok: false; code: StoreCode };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function mapStoreError(error: { message?: string } | null | undefined): StoreCode {
  const m = error?.message ?? "";
  if (m.includes("feed_limit")) return "feed_limit";
  if (m.includes("not_found")) return "not_found";
  return "failed";
}

async function defaultDb(): Promise<SupabaseClient> {
  const { createAdminClient } = await import("../supabase/admin.ts");
  return createAdminClient();
}

function toFeed(r: { id: string; name: string; filters: unknown; created_at: string }): Feed {
  return { id: r.id, name: r.name, filters: readStoredFilters(r.filters), createdAt: r.created_at };
}

const COLS = "id, name, filters, created_at";

export async function listFeeds(profileId: string, db?: SupabaseClient): Promise<Feed[]> {
  const c = db ?? (await defaultDb());
  const { data, error } = await c.from("member_feeds").select(COLS).eq("profile_id", profileId).order("created_at", { ascending: true });
  if (error || !data) return [];
  return (data as Parameters<typeof toFeed>[0][]).map(toFeed);
}

/** Owner only: another member's feed, or a bad id, is null. */
export async function getFeed(profileId: string, feedId: string, db?: SupabaseClient): Promise<Feed | null> {
  if (!UUID.test(feedId)) return null;
  const c = db ?? (await defaultDb());
  const { data, error } = await c.from("member_feeds").select(COLS).eq("id", feedId).eq("profile_id", profileId).maybeSingle();
  if (error || !data) return null;
  return toFeed(data as Parameters<typeof toFeed>[0]);
}

export async function createFeed(profileId: string, name: string, filters: FeedFilters, db?: SupabaseClient): Promise<StoreResult<string>> {
  const c = db ?? (await defaultDb());
  const { data, error } = await c.rpc("create_member_feed", { p_profile: profileId, p_name: name, p_filters: filters });
  if (error) return { ok: false, code: mapStoreError(error) };
  return { ok: true, value: String(data) };
}

export async function updateFeed(profileId: string, feedId: string, name: string, filters: FeedFilters, db?: SupabaseClient): Promise<StoreResult> {
  if (!UUID.test(feedId)) return { ok: false, code: "not_found" };
  const c = db ?? (await defaultDb());
  const { error } = await c.rpc("update_member_feed", { p_profile: profileId, p_feed: feedId, p_name: name, p_filters: filters });
  return error ? { ok: false, code: mapStoreError(error) } : { ok: true };
}

export async function deleteFeed(profileId: string, feedId: string, db?: SupabaseClient): Promise<StoreResult> {
  if (!UUID.test(feedId)) return { ok: false, code: "not_found" };
  const c = db ?? (await defaultDb());
  const { error } = await c.rpc("delete_member_feed", { p_profile: profileId, p_feed: feedId });
  return error ? { ok: false, code: mapStoreError(error) } : { ok: true };
}
