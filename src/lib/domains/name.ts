/**
 * Batch 33: turning a company name into the .co.uk names we offer.
 *
 *   "Harbour Management Ltd"  ->  harbourmanagement.co.uk   (not ...managementmanagement)
 *
 * slugFromCompany strips Ltd, Limited, LLP, PLC and "&", drops punctuation and a
 * trailing "management"; candidates() builds the primary name and then the
 * alternatives in this order: -management, <town>management, lettings,
 * -lettings, <town>lettings. validCoUk is the one test of what may be bought:
 * a single plain label (1-63 characters, letters, digits and inner hyphens, no
 * xn--) under .co.uk, and not a brand we must never register.
 *
 * Pure: no network, no database, no server-only.
 */

/** One DNS label under .co.uk: 1-63 characters, no leading or trailing hyphen. The schema's check is the same pattern. */
export const CO_UK_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.co\.uk$/;

/**
 * Academy Batch 5 Phase 3: a name a member already owns may end .co.uk, .uk or .com (same label rule). Never bought,
 * renewed or charged by us. The schema's own-row check is the same pattern.
 */
export const OWN_DOMAIN_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.(co\.uk|uk|com)$/;

/** Second-level names under .uk that are public suffixes, not registrable names ("co.uk", "org.uk", "ac.uk"). */
const UK_SUFFIX_LABELS = new Set(['co', 'org', 'me', 'ltd', 'plc', 'net', 'sch', 'ac', 'gov', 'nhs', 'police', 'mod']);

/** A plain <label>.co.uk, <label>.uk or <label>.com, and never a public suffix such as "co.uk" itself. */
export function isOwnDomainName(name: unknown): name is string {
  if (typeof name !== 'string' || !OWN_DOMAIN_NAME.test(name)) return false;
  return !(name.endsWith('.uk') && !name.endsWith('.co.uk') && UK_SUFFIX_LABELS.has(name.slice(0, -'.uk'.length)));
}

/** Brands we never register. airbnb, vrbo and stayful are blocked anywhere in the name; booking only at the start (it is also an ordinary word). */
export const BRAND_ANYWHERE = ['airbnb', 'vrbo', 'stayful', 'expedia', 'tripadvisor', 'rightmove', 'zoopla', 'onthemarket'] as const;
export const BRAND_PREFIX = ['booking'] as const;

/** Words dropped from a company name: its legal form. */
const LEGAL_WORDS = new Set(['ltd', 'limited', 'llp', 'plc']);
/** What we add ourselves, so a company that already ends in it does not get it twice. */
const TRAILING = ['management', 'lettings'] as const;

/** The longest company stem kept: with "management" (10) and a town (12) the label stays within 63. */
const STEM_MAX = 40;
const TOWN_MAX = 12;

function ascii(v: string): string {
  return v.normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** The company's own distinctive part as one run of letters and digits: "Harbour Management Ltd" -> "harbour". Empty when nothing is left. */
export function slugFromCompany(company: unknown): string {
  if (typeof company !== 'string') return '';
  // Apostrophes vanish (O'Neil -> oneil); every other symbol, "&" included, is a word break.
  const words = ascii(company.toLowerCase())
    .replace(/['‘’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !LEGAL_WORDS.has(w));
  let joined = words.join('');
  // A trailing "management" or "lettings" is ours to add, not theirs to repeat ("Oak Lettings Ltd" -> oak, so we offer
  // oakmanagement and oaklettings, not oaklettingsmanagement). "Management Ltd" alone leaves nothing to build on.
  for (let again = true; again; ) {
    again = false;
    for (const tail of TRAILING) {
      if (joined.endsWith(tail)) {
        joined = joined.slice(0, -tail.length);
        again = true;
      }
    }
  }
  joined = joined.slice(0, STEM_MAX);
  return joined;
}

/** A town as one run of letters and digits, short enough to fit. */
export function townPart(town: unknown): string {
  if (typeof town !== 'string') return '';
  return ascii(town.toLowerCase()).replace(/[^a-z0-9]+/g, '').slice(0, TOWN_MAX);
}

/** Is this name one we may buy: a plain .co.uk label, no punycode, no brand. */
export function validCoUk(name: unknown): name is string {
  if (typeof name !== 'string') return false;
  if (!CO_UK_NAME.test(name)) return false;
  const label = name.slice(0, -'.co.uk'.length);
  // xn-- (punycode) and any other label with hyphens in its 3rd and 4th place are reserved.
  if (label.startsWith('xn--') || label.slice(2, 4) === '--') return false;
  if (BRAND_ANYWHERE.some((b) => label.includes(b))) return false;
  if (BRAND_PREFIX.some((b) => label.startsWith(b))) return false;
  return true;
}

/**
 * The names to offer, best first, at most 6, all valid, no repeats. The first
 * is the primary (<company>management.co.uk); the rest are alternatives for
 * when it is taken or the member prefers another. `towns` are the member's
 * areas: only the first usable one is used. An empty company gives nothing.
 */
export function candidates(company: unknown, towns: readonly unknown[] = []): string[] {
  const base = slugFromCompany(company);
  if (!base) return [];
  const town = towns.map(townPart).find((t) => t.length > 0) ?? '';
  const labels = [
    `${base}management`,
    `${base}-management`,
    town ? `${base}${town}management` : '',
    `${base}lettings`,
    `${base}-lettings`,
    town ? `${base}${town}lettings` : '',
  ];
  const out: string[] = [];
  for (const label of labels) {
    if (!label) continue;
    const name = `${label}.co.uk`;
    if (validCoUk(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

/** "harbourmanagement.co.uk" for display and for the one place a name is compared. */
export function normaliseDomain(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase().replace(/\.$/, '') : '';
}

/** Names that are ours and so are never connected as a member's own domain. */
const OURS = new Set(['stayful.co.uk', 'stayful.com', 'stayful.uk']);

/**
 * "https://www.Harbour.com/" -> "harbour.com": lower-case, no scheme, no path, no port, no `www.`. Pure text work; the
 * result is only a candidate: pass it to validOwnDomain.
 */
export function normaliseOwnDomain(v: unknown): string {
  if (typeof v !== 'string') return '';
  let h = v.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  h = h.split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/\.$/, '');
  if (h.startsWith('www.')) h = h.slice(4);
  return h;
}

/** May this name be connected as a member's own domain: one plain label under .co.uk, .uk or .com, no punycode, not ours. */
export function validOwnDomain(name: unknown, appHost = ''): name is string {
  if (!isOwnDomainName(name)) return false;
  const label = name.slice(0, name.indexOf('.'));
  if (label.startsWith('xn--') || label.slice(2, 4) === '--') return false;
  if (OURS.has(name) || (appHost && name === appHost.replace(/^www\./, ''))) return false;
  return true;
}
