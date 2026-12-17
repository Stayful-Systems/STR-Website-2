import type { SupabaseClient } from "@supabase/supabase-js";
import { askAcademy, type AcademyAnswer, type MemberStatus, type MemberTier, type WebsiteBuild } from "../academy-link/member.ts";

/**
 * Does this profile get its saved feeds (Batch 3, I3)? Server only (it reads
 * academy_links with the admin client; nothing here is sent to a browser).
 * The academy's answer is cached on academy_links for 10 minutes. If the
 * academy cannot be reached, the last answer is kept for up to 24 hours,
 * then the member counts as "none". Feeds are hidden, never deleted.
 */

export const CACHE_MINUTES = 10;
export const FALLBACK_HOURS = 24;

export interface LinkRow {
  member_status: string;
  checked_at: string | null;
  website_build?: string | null;
  /** Batch 25: the academy tier, cached beside member_status. */
  tier?: string | null;
}

export interface AccessDecision {
  status: MemberStatus;
  /** Batch 5: cached beside status, same TTL and grace. null when unknown. */
  websiteBuild: WebsiteBuild | null;
  /** Batch 25: cached beside status, same TTL and grace; "none" when unknown. */
  tier: MemberTier;
  /** True when the academy answered and the row should be updated. */
  write: boolean;
}

function asStatus(s: string): MemberStatus {
  return s === "active" || s === "paused" ? s : "none";
}

function asTier(s: string | null | undefined): MemberTier {
  return s === "full" || s === "free" || s === "lead_buyer" ? s : "none";
}

function asBuild(s: string | null | undefined): WebsiteBuild | null {
  return s === "unlocked" || s === "held" || s === "locked" ? s : null;
}

function ageMs(row: LinkRow, now: Date): number | null {
  if (!row.checked_at) return null;
  const t = Date.parse(row.checked_at);
  return Number.isFinite(t) ? now.getTime() - t : null;
}

/** True when the stored answer is under 10 minutes old (so the academy need not be asked). */
export function isFresh(row: LinkRow | null, now: Date): boolean {
  if (!row) return false;
  const age = ageMs(row, now);
  return age !== null && age < CACHE_MINUTES * 60_000;
}

/** Pure: the whole decision. `answer` is only read when the stored answer is stale. */
export function decideAccess(i: { row: LinkRow | null; now: Date; answer?: AcademyAnswer | null }): AccessDecision {
  const { row, now, answer } = i;
  if (!row) return { status: "none", websiteBuild: null, tier: "none", write: false };
  const stored = asBuild(row.website_build);
  if (isFresh(row, now)) return { status: asStatus(row.member_status), websiteBuild: stored, tier: asTier(row.tier), write: false };
  if (answer && answer.ok) return { status: answer.status, websiteBuild: answer.websiteBuild ?? null, tier: answer.tier ?? "none", write: true };
  const age = ageMs(row, now);
  if (age !== null && age < FALLBACK_HOURS * 3_600_000) return { status: asStatus(row.member_status), websiteBuild: stored, tier: asTier(row.tier), write: false };
  return { status: "none", websiteBuild: null, tier: "none", write: false };
}

export interface AccessDeps {
  db: SupabaseClient;
  ask?: (academyUserId: string) => Promise<AcademyAnswer>;
  now?: Date;
}

/** Looks the link up, asks the academy only when the cache is stale, and writes the answer back. */
async function resolveAccess(profileId: string, deps: AccessDeps): Promise<AccessDecision> {
  const now = deps.now ?? new Date();
  const { data, error } = await deps.db
    .from("academy_links")
    .select("academy_user_id, member_status, website_build, tier, checked_at")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error || !data) return { status: "none", websiteBuild: null, tier: "none", write: false };
  const row = data as LinkRow & { academy_user_id: string };
  let answer: AcademyAnswer | null = null;
  if (!isFresh(row, now)) answer = await (deps.ask ?? askAcademy)(row.academy_user_id);
  const d = decideAccess({ row, now, answer });
  if (d.write) {
    // A failed cache write only means we ask again next time.
    await deps.db.from("academy_links").update({ member_status: d.status, website_build: d.websiteBuild, tier: d.tier, checked_at: now.toISOString() }).eq("profile_id", profileId);
  }
  return d;
}

export async function feedAccessWith(profileId: string, deps: AccessDeps): Promise<MemberStatus> {
  return (await resolveAccess(profileId, deps)).status;
}

/** Batch 5: the cached (or freshly asked) website_build for this profile; null when unlinked or unknown. */
export async function websiteBuildWith(profileId: string, deps: AccessDeps): Promise<WebsiteBuild | null> {
  return (await resolveAccess(profileId, deps)).websiteBuild;
}

/** Batch 25: the cached (or freshly asked) academy tier; "none" when unlinked, paused or unknown. Only an active member counts. */
export async function academyTierWith(profileId: string, deps: AccessDeps): Promise<MemberTier> {
  const d = await resolveAccess(profileId, deps);
  return d.status === "active" ? d.tier : "none";
}

export async function academyTierFor(profileId: string): Promise<MemberTier> {
  const { createAdminClient } = await import("../supabase/admin.ts");
  return academyTierWith(profileId, { db: createAdminClient() });
}

export async function feedAccess(profileId: string): Promise<MemberStatus> {
  const { createAdminClient } = await import("../supabase/admin.ts");
  return feedAccessWith(profileId, { db: createAdminClient() });
}

export async function websiteBuildFor(profileId: string): Promise<WebsiteBuild | null> {
  const { createAdminClient } = await import("../supabase/admin.ts");
  return websiteBuildWith(profileId, { db: createAdminClient() });
}
