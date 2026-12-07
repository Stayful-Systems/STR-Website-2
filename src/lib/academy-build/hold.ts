/**
 * Academy Batch 5, Phase S2: the hold on a done-for-you website build. Pure: no
 * network, no database, so `node --test` runs it.
 *
 * A build is a "Batch 5 build" when an academy_builds row exists for the owner;
 * with no row nothing here applies and the old behaviour is untouched. Steps 1
 * to 4 always save. Writing the copy and approving (going live) need the build
 * to be UNLOCKED:
 *
 *   academy_links.website_build = 'unlocked'              the academy unlocked it, or
 *   the academy says lead buyer / free (website_build 'locked', or the tier)
 *   AND the member has a paid plan on SI (isPaid).
 *
 * Anything unknown (the academy cannot be reached and nothing is cached) reads
 * as held: it fails closed.
 */
import type { MemberTier, WebsiteBuild } from '../academy-link/member.ts';

export type BuildHold = { batch5: false } | { batch5: true; state: 'open' | 'held' | 'locked' };

export const NOT_BATCH5: BuildHold = { batch5: false };

export interface HoldFacts {
  /** An academy_builds row exists for this owner. */
  hasBuildRow: boolean;
  websiteBuild: WebsiteBuild | null;
  /** From a fresh academy answer only; the cache does not hold it. */
  tier?: MemberTier | null;
  /** isPaid(profile): a paying SI plan. */
  paid: boolean;
}

const isLeadBuyerOrFree = (f: Pick<HoldFacts, 'websiteBuild' | 'tier'>): boolean => f.websiteBuild === 'locked' || f.tier === 'lead_buyer' || f.tier === 'free';

/** Whether the build may write copy and go live. */
export function buildUnlocked(f: Pick<HoldFacts, 'websiteBuild' | 'tier' | 'paid'>): boolean {
  if (f.websiteBuild === 'unlocked') return true;
  return f.paid && isLeadBuyerOrFree(f);
}

export function decideHold(f: HoldFacts): BuildHold {
  if (!f.hasBuildRow) return NOT_BATCH5;
  if (buildUnlocked(f)) return { batch5: true, state: 'open' };
  return { batch5: true, state: isLeadBuyerOrFree(f) ? 'locked' : 'held' };
}

/** True when nothing holds the build: not a Batch 5 build, or an unlocked one. */
export function mayProceed(h: BuildHold): boolean {
  return !h.batch5 || h.state === 'open';
}

export const HELD_MESSAGE = 'Your site is ready to build: unlock it now.';
export const LOCKED_MESSAGE = 'Your website needs a paid plan before it can be built. Choose a plan to carry on.';

/** The refusal in words, or null when the build may go ahead. */
export function holdMessage(h: BuildHold): string | null {
  if (mayProceed(h)) return null;
  return h.batch5 && h.state === 'locked' ? LOCKED_MESSAGE : HELD_MESSAGE;
}

/**
 * The plan gate (website_plan_gate_on) is a fact passed in, not edited for
 * everyone: a Batch 5 build counts as meeting it, because the hold above is
 * what stops an unpaid or locked member from going live. Anyone else is judged
 * by their own plan, exactly as before.
 */
export function planGatePaid(h: BuildHold, paid: boolean): boolean {
  return paid || h.batch5;
}
