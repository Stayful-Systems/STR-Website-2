import { redirect } from "next/navigation";
import { after } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/admin";
import { teamOf } from "@/lib/team";
import { teamCreditSnapshot } from "@/lib/team/credit";
import { ownsAnyFunnel } from "@/lib/funnels/ownership";
import type { Section } from "@/lib/nav";
import { ensureWelcomeGrant } from "@/lib/credit/welcome";
import { syncChecklist } from "@/lib/today/checklist-server";
import { AppSwitcher } from "@/components/AppSwitcher";
import { CreditProvider, type CreditSnapshot } from "@/components/credit/CreditProvider";
import { CreditBanner } from "@/components/credit/CreditBanner";
import { VisitHeartbeat } from "@/components/activity/VisitHeartbeat";
import { profileSummaryFor, requireProfileStart } from "@/lib/profile/server";
import { isManagement, managementOnly } from "@/lib/management/stamp";
import { signupPathOf } from "@/lib/management/stamp-server";
import { eyeLevelFor } from "@/lib/home/eye-server";
import { revealPending } from "@/lib/intelligence/reveal-server";
import { profilesFor } from "@/lib/profiles/server";
import { isRunning, labelsShown } from "@/lib/profiles/rules";
import type { PillProfiles } from "@/components/ProfilePill";
import { FeedbackDialog } from "@/components/feedback/FeedbackDialog";
import { MembersFooter } from "@/components/feedback/MembersFooter";
import { AnnouncementBanner } from "@/components/announcements/AnnouncementBanner";
import { unseenAnnouncementsFor } from "@/lib/feedback/announcements-server";
import { chatUi } from "@/lib/chat/turns-server";
import { stayfulAiPanelFor, stayfulAiVoiceFor } from "@/lib/stayful-ai-link/proxy-server";

/**
 * Server shell for every members-only surface: resolves the member, their
 * credit and whether they keep a Leads door once, then renders the app nav
 * (with the balance badge), the low-balance banner and the provider that
 * owns the out-of-credit modal.
 */
export async function AppShell({ active, redirectTo, children }: { active: Section; redirectTo: string; children: React.ReactNode }) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?redirect=${encodeURIComponent(redirectTo)}`);

  const admin = isAdminEmail(user.email);

  // "Last active" for the admin's high-intent list. Every members-only page
  // renders through here, so this is the one place that sees every visit;
  // written after the response, at most once an hour per member, with the
  // member's own client (the column is granted to `authenticated`).
  const now = new Date();
  const nowIso = now.toISOString();
  const hourAgoIso = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  after(async () => {
    try {
      const { data: stamped } = await supabase.from("profiles").update({ last_seen_at: nowIso }).eq("id", user.id).or(`last_seen_at.is.null,last_seen_at.lt.${hourAgoIso}`).select("id");
      // Batch 29: a pack-only member's picks paused while they were away start again (only a
      // visit after an hour or more away can end one, so only then is it asked).
      if ((stamped ?? []).length > 0) {
        const { resumePackPause } = await import("@/lib/inactivity/came-back");
        await resumePackPause(user.id, now);
      }
    } catch (err) {
      console.error("[AppShell] last_seen hook failed:", err);
    }
  });
  // First-week checklist: a step done on any page (an open, a report, a
  // share) is credited as the member moves on, not only when they next open
  // Today, which brings it up to date itself. Returns at once for anyone past
  // their first week, and never throws.
  if (active !== "today") after(() => syncChecklist(user.id));

  let credit: CreditSnapshot | null = null;
  try {
    await ensureWelcomeGrant(user.id, user.email ?? null);
  } catch (err) {
    console.error("[AppShell] welcome grant failed:", err);
  }
  // The profile quiz's gate (Batch 12): the three mandatory questions before
  // anything else. A member who has not answered them is sent to /welcome
  // with this page as the way back; team members are never gated. The same
  // read feeds the Profile pill. It throws a redirect, so it sits outside
  // the try below.
  // Batch 22f: a management company (profiles.signup_path) is not sent to the
  // quiz or the reveal until it switches deal-finding on itself, from the
  // Profile pill (src/lib/management/stamp.ts).
  const signupPath = await signupPathOf(user.id);
  const profile = isManagement(signupPath) ? await profileSummaryFor(user.id) : await requireProfileStart(user.id, redirectTo);
  // Batch 22: a new member's signup reveal, once, before anything else (a
  // closed tab brings it back until it has been seen). Fails open.
  if (profile && !profile.teamMember && profile.progress.mandatoryDone && !managementOnly({ signupPath, mandatoryDone: profile.progress.mandatoryDone }) && (await revealPending(user.id, user.created_at))) {
    redirect(`/welcome/reveal?next=${encodeURIComponent(redirectTo)}`);
  }
  // Batch 18: what's new, for this member. Started now so it runs alongside
  // the reads below; it never rejects, and shows nothing on any failure.
  const announcementsRead = unseenAnnouncementsFor(user.id, user.created_at ?? null);
  try {
    // For a team member this is the team's balance, which is what they spend.
    credit = await teamCreditSnapshot({ id: user.id, admin });
  } catch (err) {
    console.error("[AppShell] credit summary failed:", err);
  }
  // Leads stays in the nav only while the member's team owns a funnel, so
  // existing funnel customers (and the people they invited) are not cut off.
  let leads = false;
  try {
    leads = await ownsAnyFunnel((await teamOf(user.id)).ownerId);
  } catch (err) {
    console.error("[AppShell] funnel check failed:", err);
  }

  // Saved profiles (Batch 13): the pill names the active profile once there
  // are two, and opens the switcher. Nothing for a team member, whose pill is
  // not drawn, or before the Batch 13 schema has been run.
  let saved: PillProfiles | null = null;
  if (profile && !profile.teamMember) {
    try {
      const view = await profilesFor(user.id);
      if (view.readable && view.live.length > 0) {
        saved = {
          activeName: labelsShown(view.all) ? view.active?.name ?? null : null,
          items: view.live.map((p) => ({ id: p.id, name: p.name, active: p.isActive, paused: !isRunning(p) })),
          returnTo: redirectTo,
        };
      }
    } catch (err) {
      console.error("[AppShell] profiles read failed:", err);
    }
  }

  const announcements = await announcementsRead;
  // Batch 22: the header eye shows the member's match accuracy (a team member's eye is full).
  // Batch 26: with the typed chat on, the eye opens quick answers (null while it is off).
  // Batch 22 Phase 2d: Stayful AI replaces the eye's chat only for an eligible member with the switch on (false on any doubt).
  const [eyeLevel, chat, aiPanel] = await Promise.all([eyeLevelFor(profile), chatUi(), stayfulAiPanelFor(user.id)]);
  // Batch 22 Phase 2e: the microphone, only for an eligible member and only while the academy says voice input is on (cached with eligibility).
  const aiVoice = aiPanel ? await stayfulAiVoiceFor(user.id) : false;

  return (
    <CreditProvider initial={credit}>
      <AppSwitcher active={active} admin={admin} leads={leads} saved={saved} eyeLevel={eyeLevel} chat={chat} aiPanel={aiPanel} aiVoice={aiVoice} academyOrigin={aiPanel ? process.env.ACADEMY_URL?.trim().replace(/\/+$/, "") || null : null} profile={profile && !profile.teamMember ? { percent: profile.progress.percent, complete: profile.progress.complete } : null} />
      <CreditBanner />
      <AnnouncementBanner items={announcements} />
      <VisitHeartbeat />
      {children}
      {/* Batch 18: the way to tell us about a bug or an idea, on every members-only page. */}
      <MembersFooter />
      <FeedbackDialog />
    </CreditProvider>
  );
}
