import 'server-only';

import type { User } from '@supabase/supabase-js';
import { createAdminClient, hasServiceRole } from '@/lib/supabase/admin';
import { askAcademy } from '@/lib/academy-link/member';
import { ownerIdOrNull } from '@/lib/leads/scope';
import { runInvite } from '@/lib/websites/invite-run';
import { freeSlug } from '@/lib/websites/slug';
import { inviteWebsite, ownSite, type WebsiteRow } from '@/lib/websites/store-server';
import { planEnsure, planSlugReset, provisionalCandidates, type ProblemCode } from './ensure';

/**
 * Academy Batch 5, Phase S2: the server runner for /academy/website. Reads the
 * facts, asks the pure planEnsure what to write, writes it, and hands back the
 * site (or a problem code). Never logs an email, name or address: a code at
 * most.
 *
 * An existing signup_path is never overwritten (the update is guarded by
 * `is null`), a calculator site is never converted, and one site per owner.
 */

export type EnsureResult =
  | { ok: true; site: WebsiteRow }
  | { ok: false; problem: ProblemCode }
  | { ok: false; problem: 'not_linked' | 'unavailable' };

export async function runEnsure(user: Pick<User, 'id'>): Promise<EnsureResult> {
  if (!hasServiceRole()) return { ok: false, problem: 'unavailable' };
  const admin = createAdminClient();

  const { data: link } = await admin.from('academy_links').select('academy_user_id').eq('profile_id', user.id).maybeSingle();
  if (!link) return { ok: false, problem: 'not_linked' };
  const academyUserId = String((link as { academy_user_id: unknown }).academy_user_id);

  const ownerId = await ownerIdOrNull(user);
  const isOwner = ownerId === user.id;
  const subject = ownerId ?? user.id;
  const [{ data: profile }, site] = await Promise.all([admin.from('profiles').select('email, signup_path').eq('id', subject).maybeSingle(), ownerId ? ownSite(ownerId) : Promise.resolve(null)]);
  if (!profile) return { ok: false, problem: 'unavailable' };
  const p = profile as { email: string | null; signup_path: string | null };

  const plan = planEnsure({ signupPath: p.signup_path, isOwner, site: site ? { mode: site.mode, status: site.status, slug: site.slug } : null });
  if (!isOwner) return { ok: false, problem: 'not_owner' };

  // Never overwrite: only a profile with no path is set.
  if (plan.setSignupPath) await admin.from('profiles').update({ signup_path: 'management' }).eq('id', user.id).is('signup_path', null);

  let result: WebsiteRow | null = site;
  let problem: ProblemCode | null = plan.problemCode;

  if (plan.createSite) {
    result = await createSiteFor(user.id, p.email ?? '', academyUserId);
    if (!result) problem = 'invite_failed';
  }

  if (plan.upsertBuild) {
    // Only these three columns: an existing row keeps its ads_marked_live_* and alert stamps.
    const { error } = await admin.from('academy_builds').upsert({ owner_id: user.id, academy_user_id: academyUserId, problem_code: problem }, { onConflict: 'owner_id' });
    if (error) console.error('[academy-build] build row failed:', error.code ?? 'error');
  }

  // Counts as a visit for the switch-off rule (profiles.last_seen_at), at most once an hour like the app shell.
  await stampSeen(user.id);

  if (problem) return { ok: false, problem };
  return result ? { ok: true, site: result } : { ok: false, problem: 'invite_failed' };
}

async function createSiteFor(ownerId: string, email: string, academyUserId: string): Promise<WebsiteRow | null> {
  const admin = createAdminClient();
  const answer = await askAcademy(academyUserId);
  const firstName = answer.ok ? answer.firstName : null;
  for (const slug of provisionalCandidates(firstName)) {
    const { data: taken } = await admin.from('websites').select('id').eq('slug', slug).maybeSingle();
    const facts = {
      email,
      slug,
      // A Batch 5 build meets the plan gate; the hold (hold.ts) decides who may write copy and go live.
      member: { id: ownerId, isManagement: true, paid: true },
      isOwner: true,
      hasSite: false,
      slugTaken: Boolean(taken),
      planGateOn: false,
    };
    const run = await runInvite(facts, () => inviteWebsite({ memberId: ownerId, invitedBy: null, slug, planGateMet: true }));
    if (!run.ran) {
      if (!run.checklist.items.some((i) => i.key === 'slug_free' && i.state === 'fail')) return null;
      continue;
    }
    if (run.result.ok) return run.result.site;
    if (run.result.reason === 'slug_taken') continue;
    if (run.result.reason === 'already_has_site') return ownSite(ownerId);
    return null;
  }
  return null;
}

async function stampSeen(userId: string): Promise<void> {
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  try {
    await createAdminClient().from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', userId).or(`last_seen_at.is.null,last_seen_at.lt.${hourAgo}`);
  } catch {
    // A missed stamp changes nothing else.
  }
}

/**
 * Step 1 saved for a Batch 5 build: while the site is not live, the slug follows the company name
 * (-2, -3 ... when taken). Returns the new slug, or null when nothing changed. Never throws.
 */
export async function resetSlugFromCompany(site: Pick<WebsiteRow, 'userId' | 'status' | 'slug'>, companyName: string, batch5: boolean): Promise<string | null> {
  try {
    const base = planSlugReset({ batch5, status: site.status, currentSlug: site.slug, companyName });
    if (!base) return null;
    const admin = createAdminClient();
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data } = await admin.from('websites').select('slug').like('slug', `${base.slice(0, 37)}%`).limit(200);
      const taken = new Set((data ?? []).map((r) => String((r as { slug: unknown }).slug)));
      taken.delete(site.slug);
      const next = freeSlug(base, taken);
      if (!next || next === site.slug) return null;
      const { data: done, error } = await admin.from('websites').update({ slug: next }).eq('user_id', site.userId).in('status', ['invited', 'setup', 'preview']).select('slug');
      if (!error && (done?.length ?? 0) > 0) return next;
      if ((error as { code?: string } | null)?.code !== '23505') return null;
    }
    return null;
  } catch {
    return null;
  }
}
