/**
 * Academy Batch 5, Phase S4: what /admin/academy-builds shows. Pure: no network, no database, so `node --test` runs it.
 * One row per academy_builds row; sorted most overdue against the target days first. The admin may see the member's name
 * and email here, never a lead, an address or any of the site's copy.
 */
import { BUILD_STAGES, type BuildStage } from './stage.ts';

export const DEFAULT_TARGET_DAYS = 7;
const DAY_MS = 86_400_000;

export interface AdminBuildInput {
  ownerId: string;
  name: string | null;
  email: string | null;
  /** When the unlock reached us is not stored, so this is academy_builds.created_at. */
  createdAt: string;
  stage: BuildStage;
  siteUrl: string | null;
  siteLive: boolean;
  /** academy_links.website_build as last cached, or null. */
  websiteBuild: string | null;
  /** The ad pack's status, or null when there is none. */
  packStatus: string | null;
  problemCode: string | null;
  /** The site has a grace or switch-off warning pending (or is already switched off). */
  switchOffWarning: boolean;
}

export interface AdminBuildRow {
  ownerId: string;
  member: string;
  email: string | null;
  stage: BuildStage;
  stageLabel: string;
  daysSince: number;
  /** Days past the target; 0 when on time or finished. */
  overdueDays: number;
  siteUrl: string | null;
  packLabel: string;
  problem: string | null;
  unlockSwitchedOff: boolean;
  switchOffWarning: boolean;
}

export const STAGE_LABELS: Record<BuildStage, string> = {
  not_started: 'Not started',
  details_needed: 'Waiting for the member’s details',
  waiting_unlock: 'Waiting for the academy to unlock it',
  building: 'Site being built, waiting for the member to approve',
  site_live: 'Site is live, ads not made yet',
  ads_making: 'Ads being made or checked',
  ads_ready: 'Ads ready, member to upload them',
  ads_live: 'Done: member says the ads are live',
  problem: 'Problem',
};

export const PROBLEM_LABELS: Record<string, string> = {
  has_calculator: 'The member already has a calculator page, so no website was made.',
  not_owner: 'A team member, not the account owner, opened it.',
  invite_failed: 'The website could not be started.',
};

export const PACK_LABELS: Record<string, string> = {
  draft: 'Not made yet',
  generating: 'Being made',
  checks_failed: 'Failed its checks',
  preview: 'Ready for the member to review',
  approved: 'Approved',
  failed: 'Failed',
};

export function stageLabel(stage: string): string {
  return (STAGE_LABELS as Record<string, string>)[stage] ?? 'Unknown';
}

export function problemText(code: string | null): string | null {
  if (!code) return null;
  return PROBLEM_LABELS[code] ?? 'Something went wrong. See the build’s problem code in the database.';
}

export function packLabel(status: string | null): string {
  if (!status) return 'No ads yet';
  return PACK_LABELS[status] ?? 'Unknown';
}

export function daysSince(iso: string, now: Date): number {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((now.getTime() - t) / DAY_MS));
}

export function targetDaysOf(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : DEFAULT_TARGET_DAYS;
}

/** The unlock was switched off after the site went live: live, but the academy no longer says 'unlocked'. */
export function unlockSwitchedOff(i: Pick<AdminBuildInput, 'siteLive' | 'websiteBuild'>): boolean {
  return i.siteLive && i.websiteBuild !== 'unlocked';
}

export function buildAdminRows(inputs: readonly AdminBuildInput[], targetDays: number, now: Date): AdminBuildRow[] {
  const rows = inputs.map((i): AdminBuildRow => {
    const days = daysSince(i.createdAt, now);
    const finished = i.stage === 'ads_live';
    return {
      ownerId: i.ownerId,
      member: i.name?.trim() || i.email || 'Unnamed member',
      email: i.email,
      stage: i.stage,
      stageLabel: stageLabel(i.stage),
      daysSince: days,
      overdueDays: finished ? 0 : Math.max(0, days - targetDays),
      siteUrl: i.siteLive ? i.siteUrl : null,
      packLabel: packLabel(i.packStatus),
      problem: problemText(i.problemCode),
      unlockSwitchedOff: unlockSwitchedOff(i),
      switchOffWarning: i.switchOffWarning,
    };
  });
  return rows.sort((a, b) => b.overdueDays - a.overdueDays || Number(b.stage === 'problem') - Number(a.stage === 'problem') || b.daysSince - a.daysSince || a.ownerId.localeCompare(b.ownerId));
}

export { BUILD_STAGES };
