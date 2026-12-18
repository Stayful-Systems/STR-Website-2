/**
 * Batch 25, Phase 1c: the academy's area read (POST /api/internal/academy/area).
 *
 * A letting-agent finder in the academy asks "what does Market Explorer say about NG7 / Nottingham?" and gets one
 * block back: where it is, what is in it, and the figures. The figures are NOT recomputed here: they are read off the
 * cards Market Explorer itself builds (`buildExplorerData` in market/explorer.ts: headline, per-bedroom stats, the
 * area rent that feeds its verdict, licensing, the verdict), so the academy can never disagree with the explorer.
 * Only two things are computed here, both through existing functions: the rent-to-rent screen (`screenRentToRent`)
 * and haversine distances (`haversineMiles`).
 *
 * Contract (binding): the academy repo's docs/build/batch-25-CONTRACT.md, section A.
 *
 * Pure: no network, no database, no server-only. Nothing is stored and nothing is logged.
 */
import { AREA_META, areaMetaForCode } from '../market/areas.ts';
import { areaCentroid } from '../market/area-centroids.ts';
import { districtLocalities, listedDistricts } from '../market/district-localities.ts';
import { haversineMiles } from '../market/geo.ts';
import { CONFIRMED_MIN_SAMPLES } from '../market/confidence.ts';
import type { AreaCardData, BedroomStat, DistrictCardData } from '../market/explorer.ts';
import { grossRevenueFor, screenRentToRent, type Band, type ScreenOptions } from '../listing/screen.ts';

export type AreaKind = 'area' | 'district';

export interface AreaCandidate {
  kind: AreaKind;
  code: string;
  label: string;
}

export interface AreaBedrooms {
  bedrooms: number;
  sample_count: number;
  avg_gross_revenue: number | null;
  avg_occupancy: number | null;
}

export interface AreaR2r {
  bedrooms: number;
  gross_revenue: number;
  rent_pcm: number;
  profit: number;
  verdict: Band;
}

export interface AreaBlock {
  kind: AreaKind;
  code: string;
  parent_area: string;
  label: string;
  centroid: { lat: number; lng: number } | null;
  localities: string[];
  neighbours: { code: string; label: string; miles: number }[];
  area_url: string;
  figures: {
    sample_count: number;
    by_bedrooms: AreaBedrooms[];
    rent_pcm: number | null;
    rent_scope: 'area' | 'district' | null;
    licensing_note: string | null;
    r2r: AreaR2r | null;
    weak: { management: boolean; r2r: boolean };
    thin: boolean;
  };
}

export type AreaAnswer =
  | { status: 'ok'; area: AreaBlock }
  | { status: 'ambiguous'; candidates: AreaCandidate[] }
  | { status: 'not_found' };

export const MAX_CANDIDATES = 8;
export const MAX_NEIGHBOURS = 6;
export const MAX_LOCALITIES = 12;
export const MIN_QUERY = 2;
export const MAX_QUERY = 80;

// ── Resolving the query ──

type Resolution = { kind: 'one'; kindOf: AreaKind; code: string } | { kind: 'many'; candidates: AreaCandidate[] } | { kind: 'none' };

const AREA_CODES = new Set(AREA_META.map((a) => a.code));
const OUTCODE_RE = /^([A-Z]{1,2}\d[A-Z\d]?)(?:\s*\d[A-Z]{0,2})?$/;

/** "NG7" → "NG". */
export function areaOfOutcode(outcode: string): string | null {
  const m = /^([A-Z]{1,2})\d/.exec(outcode);
  return m ? m[1] : null;
}

let LOCALITY_INDEX: Map<string, string[]> | null = null;
function localityIndex(): Map<string, string[]> {
  if (LOCALITY_INDEX) return LOCALITY_INDEX;
  const idx = new Map<string, string[]>();
  for (const d of listedDistricts()) {
    for (const loc of districtLocalities(d)) {
      const key = loc.toLowerCase();
      const list = idx.get(key);
      if (list) list.push(d);
      else idx.set(key, [d]);
    }
  }
  LOCALITY_INDEX = idx;
  return idx;
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

function candidateFor(kind: AreaKind, code: string): AreaCandidate {
  const area = areaMetaForCode(kind === 'area' ? code : (areaOfOutcode(code) ?? code));
  return { kind, code, label: `${code}, ${area.name}` };
}

/**
 * A query to a code or a short list. A town is matched to a postcode area by its name and to districts by their
 * locality names (district-localities.ts); one match is the answer, several are returned for the member to choose.
 */
export function resolveQuery(raw: string, extraDistricts: readonly string[] = []): Resolution {
  const q = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!q) return { kind: 'none' };
  const knownDistricts = new Set<string>([...listedDistricts(), ...extraDistricts]);

  // A bare area code ("NG").
  if (/^[A-Z]{1,2}$/.test(q) && AREA_CODES.has(q)) return { kind: 'one', kindOf: 'area', code: q };

  // A district or a postcode ("NG7", "NG7 2RD", "ng72rd").
  const pm = OUTCODE_RE.exec(q);
  if (pm) {
    let outcode = pm[1];
    if (!knownDistricts.has(outcode) && outcode.length >= 4 && knownDistricts.has(outcode.slice(0, -1))) outcode = outcode.slice(0, -1);
    if (knownDistricts.has(outcode)) return { kind: 'one', kindOf: 'district', code: outcode };
    // A real outward code we hold no district record for: answer with its postcode area.
    const area = areaOfOutcode(outcode);
    if (area && AREA_CODES.has(area)) return { kind: 'one', kindOf: 'area', code: area };
    return { kind: 'none' };
  }

  // A town or locality.
  const lower = q.toLowerCase();
  const exact: AreaCandidate[] = [];
  for (const a of AREA_META) if (a.name.toLowerCase() === lower) exact.push(candidateFor('area', a.code));
  for (const d of [...(localityIndex().get(lower) ?? [])].sort(naturalCompare)) exact.push(candidateFor('district', d));
  let found = exact;
  if (found.length === 0 && lower.length >= 3) {
    const partial: AreaCandidate[] = [];
    for (const a of AREA_META) if (a.name.toLowerCase().startsWith(lower)) partial.push(candidateFor('area', a.code));
    const seen = new Set<string>();
    for (const [loc, ds] of localityIndex()) {
      if (!loc.startsWith(lower)) continue;
      for (const d of [...ds].sort(naturalCompare)) {
        if (!seen.has(d)) {
          seen.add(d);
          partial.push(candidateFor('district', d));
        }
      }
    }
    found = partial;
  }
  const unique = [...new Map(found.map((c) => [`${c.kind}:${c.code}`, c])).values()];
  if (unique.length === 0) return { kind: 'none' };
  if (unique.length === 1) return { kind: 'one', kindOf: unique[0].kind, code: unique[0].code };
  return { kind: 'many', candidates: unique.slice(0, MAX_CANDIDATES) };
}

// ── The block ──

function localitiesFor(kind: AreaKind, code: string): string[] {
  if (kind === 'district') return districtLocalities(code).slice(0, MAX_LOCALITIES);
  // An area's places: the lead locality of each of its districts, in district order.
  const leads = listedDistricts()
    .filter((d) => areaOfOutcode(d) === code)
    .sort(naturalCompare)
    .map((d) => districtLocalities(d)[0])
    .filter((l): l is string => Boolean(l));
  return [...new Set(leads)].slice(0, MAX_LOCALITIES);
}

/**
 * The nearest other postcode areas. Districts have no coordinates of their own in Intelligence, so a district's
 * neighbours are the other districts of its postcode area, by code, with miles 0 (the contract requires the field; 0 means "not measured").
 */
function neighboursFor(kind: AreaKind, code: string, from: { lat: number; lng: number } | null, areaCode: string, areaName: string): AreaBlock['neighbours'] {
  if (kind === 'district') {
    return listedDistricts()
      .filter((d) => d !== code && areaOfOutcode(d) === areaCode)
      .sort(naturalCompare)
      .slice(0, MAX_NEIGHBOURS)
      .map((d) => ({ code: d, label: `${d}, ${areaName}`, miles: 0 }));
  }
  if (!from) return [];
  const out: AreaBlock['neighbours'] = [];
  for (const a of AREA_META) {
    if (a.code === code) continue;
    const c = areaCentroid(a.code);
    if (!c) continue;
    out.push({ code: a.code, label: `${a.code}, ${a.name}`, miles: Math.round(haversineMiles(from, c) * 10) / 10 });
  }
  return out.sort((x, y) => x.miles - y.miles || naturalCompare(x.code, y.code)).slice(0, MAX_NEIGHBOURS);
}

/** The bedroom size with the most reports that has a revenue figure: the size the rent-to-rent screen is run for. */
export function screenedBedrooms(stats: readonly BedroomStat[]): BedroomStat | null {
  let best: BedroomStat | null = null;
  for (const s of stats) {
    if (s.grossRevenue === null || s.grossRevenue <= 0) continue;
    if (!best || s.samples > best.samples) best = s;
  }
  return best;
}

/** The long-let rent Market Explorer uses for an area: the one its verdict was built on, else the region key stats. */
export function areaRentPcm(card: AreaCardData | null): number | null {
  if (!card) return null;
  const rent = card.verdict?.longLetMonthlyRent ?? card.keyStats?.avgRentPcm ?? null;
  return rent !== null && rent > 0 ? rent : null;
}

export interface BlockOptions {
  /** Origin for `area_url`, no trailing slash. */
  baseUrl: string;
  /** billing_settings.r2r_qualified_profit, passed through to the screen. */
  screen?: ScreenOptions;
}

export function buildAreaBlock(kind: AreaKind, code: string, cards: readonly AreaCardData[], opts: BlockOptions): AreaBlock {
  const areaCode = kind === 'area' ? code : (areaOfOutcode(code) ?? code);
  const meta = areaMetaForCode(areaCode);
  const parent = cards.find((c) => c.code === areaCode) ?? null;
  const level: AreaCardData | DistrictCardData | null = kind === 'area' ? parent : (parent?.districts.find((d) => d.code === code) ?? null);

  const stats = level?.byBedrooms ?? [];
  const sampleCount = level?.headline.totalSamples ?? 0;
  const rent = areaRentPcm(parent);

  const pick = screenedBedrooms(stats);
  let r2r: AreaR2r | null = null;
  if (pick && rent !== null) {
    const s = screenRentToRent(
      {
        bedrooms: pick.bedrooms,
        grossRevenue: grossRevenueFor(pick.grossRevenue, true),
        // The area's average asking rent across all sizes, not this size's: said so by rent_scope on the wire.
        marketRent: { value: rent, source: 'estimated', confidence: 'low' },
      },
      opts.screen,
    );
    if (s.band !== 'insufficient-data' && s.annualProfit !== null) {
      r2r = { bedrooms: pick.bedrooms, gross_revenue: pick.grossRevenue as number, rent_pcm: rent, profit: s.annualProfit, verdict: s.band };
    }
  }

  // Weak: management when Market Explorer's own verdict says a long let beats a short let here, or there is no figure.
  const noRevenue = pick === null;
  const weakManagement = noRevenue || parent?.verdict?.winner === 'long-let';
  const weakR2r = r2r === null || r2r.verdict === 'unqualified';

  const centroid = areaCentroid(areaCode);
  const slug = meta.slug;
  return {
    kind,
    code,
    parent_area: areaCode,
    label: `${code}, ${meta.name}`,
    centroid,
    localities: localitiesFor(kind, code),
    neighbours: neighboursFor(kind, code, centroid, areaCode, meta.name),
    area_url: `${opts.baseUrl.replace(/\/+$/, '')}/markets/${slug}${kind === 'district' ? `?district=${encodeURIComponent(code)}` : ''}`,
    figures: {
      sample_count: sampleCount,
      by_bedrooms: stats.map((s) => ({ bedrooms: s.bedrooms, sample_count: s.samples, avg_gross_revenue: s.grossRevenue, avg_occupancy: s.occupancy })),
      rent_pcm: rent,
      // Every rent here is the postcode area's, a district's included (Market Explorer holds no district rent).
      rent_scope: rent === null ? null : 'area',
      licensing_note: parent ? parent.licensing.headline : null,
      r2r,
      weak: { management: weakManagement, r2r: weakR2r },
      thin: sampleCount < CONFIRMED_MIN_SAMPLES,
    },
  };
}

/** The whole answer for a query, over the cards Market Explorer built. */
export function answerAreaQuery(query: string, cards: readonly AreaCardData[], opts: BlockOptions): AreaAnswer {
  const extra = cards.flatMap((c) => c.districts.map((d) => d.code));
  const r = resolveQuery(query, extra);
  if (r.kind === 'none') return { status: 'not_found' };
  if (r.kind === 'many') return { status: 'ambiguous', candidates: r.candidates };
  return { status: 'ok', area: buildAreaBlock(r.kindOf, r.code, cards, opts) };
}

/** A well-formed query: a string of 2 to 80 characters once trimmed. */
export function parseAreaBody(body: unknown): string | null {
  const q = body && typeof body === 'object' ? (body as { query?: unknown }).query : undefined;
  if (typeof q !== 'string') return null;
  const t = q.trim();
  return t.length >= MIN_QUERY && t.length <= MAX_QUERY ? t : null;
}
