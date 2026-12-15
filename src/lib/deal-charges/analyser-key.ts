/**
 * Academy Batch 17, Phase 5: the key an analyser charge is made for. It is the member's own typed property
 * (address, postcode, bedrooms) normalised, the same three fields /api/analyse already compares for its ten-minute
 * duplicate check, so "the same property" means the same thing in both places. Pure.
 */
export function analyserPropertyKey(p: { address: string; postcode: string; bedrooms: number }): string {
  const address = p.address
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const postcode = p.postcode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ['v1', address, postcode, String(p.bedrooms)].join('|');
}
