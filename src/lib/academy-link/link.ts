import type { SupabaseClient } from "@supabase/supabase-js";
import type { AcademyStripe, MemberStatus, MemberTier } from "./member.ts";
import { stripeColumns } from "./stripe-columns.ts";
import { isAdminEmail } from "../admin.ts";

/**
 * Linking an academy account to one Intelligence profile (Batch 3).
 * planLink is pure; linkAcademyUser does the database work with the admin
 * client passed in. claimHandover makes a token id single-use.
 * Never log an email or a token.
 */

export type LinkPlan =
  | { kind: "use_link"; profileId: string }
  | { kind: "link_existing"; profileId: string }
  | { kind: "create"; email: string }
  | { kind: "nothing" }
  /** Active member whose email the academy has not proven: nothing is created or linked. */
  | { kind: "needs_proof" }
  /** The matching profile is an Intelligence admin or has an unconfirmed email: never auto-linked. */
  | { kind: "refused" };

/** Active full members, and (Batch 10) free members and lead buyers, may be linked or created. */
export function canLink(status: MemberStatus, tier: MemberTier | undefined): boolean {
  return status === "active" || tier === "free" || tier === "lead_buyer";
}

export interface PlanInput {
  existingLinkProfileId: string | null;
  status: MemberStatus;
  /** Missing reads as "none". Never stored: academy_links.member_status keeps the status. */
  tier?: MemberTier;
  email: string | null;
  /** True only when the member signed in to the academy with an emailed code. */
  emailProved: boolean;
  /** The profile that already holds this email (case-insensitive), if any. */
  profileIdForEmail: string | null;
  /** The profile holding this email is an Intelligence admin. */
  profileIsAdmin?: boolean;
  /**
   * The matched profile's auth user has a confirmed email equal to the academy email.
   * Sign-up creates the profile BEFORE confirmation, so an unconfirmed match may be
   * a pre-registration by someone who does not own the address: never link to it.
   */
  profileEmailConfirmed?: boolean;
}

export function planLink(i: PlanInput): LinkPlan {
  // An existing link always wins: an email change on the academy side must not matter.
  if (i.existingLinkProfileId) return { kind: "use_link", profileId: i.existingLinkProfileId };
  if (!canLink(i.status, i.tier)) return { kind: "nothing" };
  // Owner rule: no link row yet, so the email must be PROVEN before it can match or create anything.
  if (!i.emailProved || !i.email) return { kind: "needs_proof" };
  if (i.profileIdForEmail && i.profileIsAdmin) return { kind: "refused" };
  // Unconfirmed (or mismatched) Intelligence account: refuse, and leave it untouched.
  if (i.profileIdForEmail && !i.profileEmailConfirmed) return { kind: "refused" };
  if (i.profileIdForEmail) return { kind: "link_existing", profileId: i.profileIdForEmail };
  return { kind: "create", email: i.email };
}

const emailKey = (v: string) => v.trim().toLowerCase();

/** Exact, case-insensitive ILIKE pattern: \\, % and _ escaped so the address matches only itself. */
export function ilikeExact(v: string): string {
  return v.trim().replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Claims a token id once. false = already used (or the claim could not be made). */
export async function claimHandover(admin: Pick<SupabaseClient, "from">, jti: string): Promise<boolean> {
  const { error } = await admin.from("academy_handover_claims").insert({ jti });
  return !error;
}

export type LinkResult =
  | { ok: true; profileId: string; email: string }
  | { ok: false; reason: "not_member" | "needs_proof" | "refused" | "failed" };

export async function linkAcademyUser(
  admin: SupabaseClient,
  input: { academyUserId: string; status: MemberStatus; tier?: MemberTier; stripe?: AcademyStripe | null; email: string | null; firstName: string | null; emailProved: boolean },
): Promise<LinkResult> {
  const { data: linkRow } = await admin.from("academy_links").select("profile_id").eq("academy_user_id", input.academyUserId).maybeSingle();
  const existingLinkProfileId = (linkRow as { profile_id: string } | null)?.profile_id ?? null;

  let profileIdForEmail: string | null = null;
  let profileIsAdmin = false;
  let profileEmailConfirmed = false;
  if (!existingLinkProfileId && canLink(input.status, input.tier) && input.emailProved && input.email) {
    // ILIKE so a stored mixed-case address still matches; wildcards are escaped.
    const { data } = await admin.from("profiles").select("id, email").ilike("email", ilikeExact(input.email)).limit(1);
    const hit = (data ?? [])[0] as { id: string; email?: string | null } | undefined;
    profileIdForEmail = hit?.id ?? null;
    profileIsAdmin = isAdminEmail(hit?.email ?? input.email);
    if (profileIdForEmail) {
      // profiles.id is the auth user id. The auth user must have confirmed this very address.
      const { data: au } = await admin.auth.admin.getUserById(profileIdForEmail);
      const u = au?.user;
      profileEmailConfirmed = !!u?.email_confirmed_at && !!u.email && emailKey(u.email) === emailKey(input.email);
    }
  }

  const plan = planLink({ existingLinkProfileId, status: input.status, tier: input.tier, email: input.email, emailProved: input.emailProved, profileIdForEmail, profileIsAdmin, profileEmailConfirmed });
  if (plan.kind === "nothing") return { ok: false, reason: "not_member" };
  if (plan.kind === "needs_proof" || plan.kind === "refused") return { ok: false, reason: plan.kind };

  let profileId: string;
  if (plan.kind === "create") {
    const email = emailKey(plan.email);
    const { data, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name: input.firstName ?? undefined, source: "academy" },
    });
    if (error || !data.user) {
      // A race (another tab made the account) or an auth user without a profile: look once more.
      const { data: again } = await admin.from("profiles").select("id").ilike("email", ilikeExact(email)).limit(1);
      const id = ((again ?? [])[0] as { id: string } | undefined)?.id;
      if (!id) return { ok: false, reason: "failed" };
      profileId = id;
    } else {
      profileId = data.user.id;
      // The trigger creates the profile; it may lag a moment.
      let ok = false;
      for (let n = 0; n < 3 && !ok; n += 1) {
        const { data: prof } = await admin.from("profiles").select("id").eq("id", profileId).maybeSingle();
        if (prof) ok = true;
        else await new Promise((r) => setTimeout(r, 400));
      }
      if (!ok) {
        const { error: insErr } = await admin.from("profiles").insert({ id: profileId, email, full_name: input.firstName });
        if (insErr && insErr.code !== "23505") return { ok: false, reason: "failed" };
      }
    }
  } else {
    profileId = plan.profileId;
  }

  const now = new Date().toISOString();
  if (plan.kind === "use_link") {
    await admin.from("academy_links").update({ member_status: input.status, ...stripeColumns(input.status, input.stripe), checked_at: now }).eq("academy_user_id", input.academyUserId);
  } else {
    const { error } = await admin.from("academy_links").insert({ academy_user_id: input.academyUserId, profile_id: profileId, member_status: input.status, ...stripeColumns(input.status, input.stripe), checked_at: now });
    if (error) {
      // Two tabs racing (same academy user): re-read and use whatever won.
      const { data: won } = await admin.from("academy_links").select("profile_id").eq("academy_user_id", input.academyUserId).maybeSingle();
      const wonId = (won as { profile_id: string } | null)?.profile_id;
      // No row for this academy user but a unique clash: the profile is already linked to a different academy user.
      if (!wonId) return { ok: false, reason: error.code === "23505" ? "refused" : "failed" };
      profileId = wonId;
      await admin.from("academy_links").update({ member_status: input.status, ...stripeColumns(input.status, input.stripe), checked_at: now }).eq("academy_user_id", input.academyUserId);
    }
  }

  // The sign-in link is generated for the auth user's own email, not profiles.email.
  const { data: authData } = await admin.auth.admin.getUserById(profileId);
  const email = authData?.user?.email;
  if (!email) return { ok: false, reason: "failed" };
  return { ok: true, profileId, email };
}
