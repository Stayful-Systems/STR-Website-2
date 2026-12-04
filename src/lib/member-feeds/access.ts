import type { SupabaseClient } from "@supabase/supabase-js";
import { askAcademy, type AcademyAnswer, type MemberStatus } from "../academy-link/member.ts";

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
}

export interface AccessDecision {
  status: MemberStatus;
  /** True when the academy answered and the row should be updated. */
  write: boolean;
}

function asStatus(s: string): MemberStatus {
  return s === "active" || s === "paused" ? s : "none";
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
  if (!row) return { status: "none", write: false };
  if (isFresh(row, now)) return { status: asStatus(row.member_status), write: false };
  if (answer && answer.ok) return { status: answer.status, write: true };
  const age = ageMs(row, now);
  if (age !== null && age < FALLBACK_HOURS * 3_600_000) return { status: asStatus(row.member_status), write: false };
  return { status: "none", write: false };
}

export interface AccessDeps {
  db: SupabaseClient;
  ask?: (academyUserId: string) => Promise<AcademyAnswer>;
  now?: Date;
}

export async function feedAccessWith(profileId: string, deps: AccessDeps): Promise<MemberStatus> {
  const now = deps.now ?? new Date();
  const { data, error } = await deps.db
    .from("academy_links")
    .select("academy_user_id, member_status, checked_at")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error || !data) return "none";
  const row = data as LinkRow & { academy_user_id: string };
  let answer: AcademyAnswer | null = null;
  if (!isFresh(row, now)) answer = await (deps.ask ?? askAcademy)(row.academy_user_id);
  const d = decideAccess({ row, now, answer });
  if (d.write) {
    // A failed cache write only means we ask again next time.
    await deps.db.from("academy_links").update({ member_status: d.status, checked_at: now.toISOString() }).eq("profile_id", profileId);
  }
  return d.status;
}

export async function feedAccess(profileId: string): Promise<MemberStatus> {
  const { createAdminClient } = await import("../supabase/admin.ts");
  return feedAccessWith(profileId, { db: createAdminClient() });
}
