/**
 * Batch 69: is a pack code on a funnel lead one of THIS member's ads? The same
 * semantics as matchLeadToAd (src/lib/ad-packs/attribution.ts): a code that
 * matches one of the owner's pack ads gives that normalised code; another
 * operator's code is foreign and counts as no code; an unparsable code, or an
 * operator-matching code with no pack ad row, gives null. Pure.
 */
import { normaliseCode, parseCode } from '../ad-packs/codes.ts';

export function adCodeForOwner(
  raw: unknown,
  _ownerId: string,
  ownerPackAdCodes: readonly string[],
  ownOperatorCode: string | null | undefined,
): string | null {
  const code = normaliseCode(raw);
  const parsed = code ? parseCode(code) : null;
  if (!code || !parsed) return null;
  const own = new Set<string>();
  for (const c of ownerPackAdCodes) {
    const n = normaliseCode(c);
    if (n) own.add(n);
  }
  if (own.has(code)) return code;
  // Foreign (another operator), or ours with no pack ad row: no code either way.
  void ownOperatorCode;
  return null;
}
