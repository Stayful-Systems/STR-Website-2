/**
 * Academy Batch 5, Phase S2: what happens when an academy member arrives at
 * /academy/website. Pure decisions only; the server runner is ensure-server.ts.
 *
 *   planEnsure     what to write: the signup path (never overwritten), the
 *                  website row (never for a calculator site, which is never
 *                  converted), the academy_builds row and its problem code.
 *   provisionalSlug  academy first name + 4 digits, until the company is known.
 *   planSlugReset  while not live, step 1 re-sets the slug from the company name.
 *   landingFor     where the page sends the member next.
 */
import { freeSlug, makeSlug, slugProblem } from '../websites/slug.ts';

export type ProblemCode = 'has_calculator' | 'not_owner' | 'invite_failed';

export interface EnsureFacts {
  /** profiles.signup_path as stored (null or empty: none). */
  signupPath: string | null;
  /** ownerIdOrNull(user) === user.id. A team member never gets a build. */
  isOwner: boolean;
  /** The member's websites row, if any. */
  site: { mode: string; status: string; slug: string } | null;
}

export interface EnsurePlan {
  /** Set signup_path to 'management'. Only when there is none. */
  setSignupPath: boolean;
  /** Create the website (status invited). Never when one exists. */
  createSite: boolean;
  problemCode: ProblemCode | null;
  /** academy_builds is always upserted for an owner (a team member gets none). */
  upsertBuild: boolean;
}

export function planEnsure(f: EnsureFacts): EnsurePlan {
  if (!f.isOwner) return { setSignupPath: false, createSite: false, problemCode: 'not_owner', upsertBuild: false };
  const setSignupPath = !f.signupPath || f.signupPath.trim() === '';
  if (f.site && f.site.mode === 'calculator') return { setSignupPath, createSite: false, problemCode: 'has_calculator', upsertBuild: true };
  return { setSignupPath, createSite: f.site === null, problemCode: null, upsertBuild: true };
}

/** Academy first name, tidied for an address (letters and numbers only, at most 20). */
function firstWord(name: string | null | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return makeSlug(first).slice(0, 20).replace(/-+$/g, '');
}

/** The slug a new build starts with: first name + '-' + 4 digits ("site" when there is no name). */
export function provisionalSlug(firstName: string | null | undefined, random: () => number = Math.random): string {
  const digits = String(Math.floor(random() * 10_000)).padStart(4, '0');
  return `${firstWord(firstName) || 'site'}-${digits}`;
}

/** Candidate provisional slugs for retries on a clash: each try draws four new digits. */
export function provisionalCandidates(firstName: string | null | undefined, tries = 8, random: () => number = Math.random): string[] {
  const out: string[] = [];
  for (let i = 0; i < tries; i++) {
    const s = provisionalSlug(firstName, random);
    if (slugProblem(s) === null && !out.includes(s)) out.push(s);
  }
  return out;
}

export interface SlugResetFacts {
  /** A Batch 5 build (an academy_builds row exists). */
  batch5: boolean;
  status: string;
  currentSlug: string;
  companyName: string;
}

/**
 * The base slug to re-set to, or null to leave the slug alone: not a Batch 5
 * build, a site that is live (or paused), no usable company name, or a slug that
 * already is the company's (or the company's with a -2, -3 ... added).
 * The caller finds a free one with `freeSlug(base, taken)`.
 */
export function planSlugReset(f: SlugResetFacts): string | null {
  if (!f.batch5) return null;
  if (f.status === 'live' || f.status === 'paused') return null;
  const base = makeSlug(f.companyName);
  if (!base || slugProblem(base) !== null) return null;
  // Already the company's address, or the company's with a -2, -3 ... added: leave it.
  if (f.currentSlug === base || f.currentSlug.replace(/-\d{1,2}$/, '') === base) return null;
  return base;
}

/** The free slug for a reset: the company's own, then -2, -3 ..., skipping what is taken (and the member's own current slug is free to keep). */
export function resolveResetSlug(base: string, taken: ReadonlySet<string>): string | null {
  return freeSlug(base, taken);
}

export type Landing = { kind: 'redirect'; to: string } | { kind: 'problem'; code: ProblemCode };

export interface LandingFacts {
  problemCode: ProblemCode | null;
  siteStatus: string | null;
  /** missingForCopy(settings).length > 0 */
  detailsMissing: boolean;
}

/** Where the member goes after the build is set up. */
export function landingFor(f: LandingFacts): Landing {
  if (f.problemCode) return { kind: 'problem', code: f.problemCode };
  if (!f.siteStatus) return { kind: 'problem', code: 'invite_failed' };
  if (f.siteStatus === 'live') return { kind: 'redirect', to: '/leads/ads' };
  if (f.siteStatus === 'preview') return { kind: 'redirect', to: '/leads/setup/website/5' };
  if (f.siteStatus === 'paused') return { kind: 'redirect', to: '/leads/setup/website/1' };
  return { kind: 'redirect', to: f.detailsMissing ? '/leads/setup/website/1' : '/leads/setup/website/5' };
}

/** Plain English for the notice page: no jargon, no codes. */
export const PROBLEM_TEXT: Record<ProblemCode, { title: string; body: string }> = {
  has_calculator: {
    title: 'You already have a calculator page',
    body: 'Your account already has a branded calculator page, so we have not set up a separate website. Your calculator and ads are in Leads.',
  },
  not_owner: {
    title: 'Please ask the account owner',
    body: 'Only the person who owns the account can set up the website. Ask them to open it from the academy.',
  },
  invite_failed: {
    title: 'We could not start your website',
    body: 'Something went wrong on our side and nothing has been changed. Please try again in a minute, or get in touch and we will sort it.',
  },
};
