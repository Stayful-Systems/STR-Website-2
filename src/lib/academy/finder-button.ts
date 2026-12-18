import type { MemberTier } from '../academy-link/member.ts';

/**
 * Batch 25, Phase 2: the "Find letting agents here" button on Market Explorer. Pure rules; the server loader is
 * finder-button-server.ts. Shown only when the switch is on AND the signed-in person is an active academy member on
 * the full tier. Everyone else sees Market Explorer unchanged.
 */

/** The academy origin with no trailing slash, or null when ACADEMY_URL is unset or not a web address. */
export function academyOrigin(raw: string | undefined | null): string | null {
  const v = raw?.trim().replace(/\/+$/, '');
  return v && /^https?:\/\//i.test(v) ? v : null;
}

/** The origin the button links to, or null when the button must stay hidden. */
export function finderOrigin(i: { switchOn: boolean; tier: MemberTier; academyUrl: string | undefined | null }): string | null {
  if (!i.switchOn || i.tier !== 'full') return null;
  return academyOrigin(i.academyUrl);
}

/** `${ACADEMY_URL}/letting-agents?area=<AREA OR DISTRICT CODE>`; the academy picks the route on arrival. */
export function finderHref(origin: string, code: string): string {
  return `${origin}/letting-agents?area=${encodeURIComponent(code.trim().toUpperCase())}`;
}
