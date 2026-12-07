import { filtersToSearch, parseDealFilters, type DealFilters } from "../marketplace/grid.ts";
import { areaMetaForCode } from "../market/areas.ts";
import { AVAILABLE_DEAL_TYPES, DEAL_TYPE_LABELS } from "../profile/deal-types.ts";

/**
 * A feed's saved filters: only the eight filter keys, never sort, page or view.
 * Built by running the same parser /deals uses on the submitted values, so
 * junk falls back to the default rather than being stored.
 */
export type FeedFilters = Pick<DealFilters, "kind" | "types" | "areas" | "beds" | "minPrice" | "maxPrice" | "minProfit" | "minUplift">;

type Raw = Record<string, string | string[] | undefined>;

export function pickFeedFilters(f: DealFilters): FeedFilters {
  return { kind: f.kind, types: f.types, areas: f.areas, beds: f.beds, minPrice: f.minPrice, maxPrice: f.maxPrice, minProfit: f.minProfit, minUplift: f.minUplift };
}

/** From submitted form values (the /deals URL names: type, areas, beds, minPrice...). Unknown keys are dropped. */
export function sanitiseFilters(raw: Raw): FeedFilters {
  return pickFeedFilters(parseDealFilters(raw));
}

/** From the stored jsonb (our own shape, but read defensively: it is re-parsed, so a bad row cannot break a page). */
export function readStoredFilters(stored: unknown): FeedFilters {
  const o = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const s = (v: unknown): string | undefined => (typeof v === "string" || typeof v === "number" ? String(v) : undefined);
  const list = (v: unknown): string | undefined => (Array.isArray(v) ? v.filter((x) => typeof x === "string").join(",") : undefined);
  return sanitiseFilters({
    kind: s(o.kind),
    type: list(o.types),
    areas: list(o.areas),
    beds: s(o.beds),
    minPrice: s(o.minPrice),
    maxPrice: s(o.maxPrice),
    minProfit: s(o.minProfit),
    minUplift: s(o.minUplift),
  });
}

/** The query string /deals understands ("?type=r2r&areas=M&beds=2"), or "" for no filters. Reuses the grid's own builder. */
export function filtersToSearchParams(f: FeedFilters): string {
  return filtersToSearch(f);
}

const gbp = (n: number) => `£${n.toLocaleString("en-GB")}`;

/** One plain line: "Rent-to-rent · Manchester · 2 beds · £5,000+ a year profit". */
export function summariseFilters(f: FeedFilters): string {
  const parts: string[] = [];
  const narrowed = f.types.length > 0 && f.types.length < AVAILABLE_DEAL_TYPES.length;
  if (narrowed) parts.push(f.types.map((t) => DEAL_TYPE_LABELS[t]).join(" or "));
  else if (f.kind !== "both") parts.push(f.kind === "rent" ? "Rent-to-rent" : "Buy-to-let");
  else parts.push("All deal types");
  if (f.areas.length > 0) parts.push(f.areas.map((a) => areaMetaForCode(a).name).join(", "));
  if (f.beds !== "any") parts.push(f.beds === "1" ? "1 bed" : `${f.beds} beds`);
  if (f.minPrice !== null && f.maxPrice !== null) parts.push(`${gbp(f.minPrice)} to ${gbp(f.maxPrice)}`);
  else if (f.minPrice !== null) parts.push(`from ${gbp(f.minPrice)}`);
  else if (f.maxPrice !== null) parts.push(`up to ${gbp(f.maxPrice)}`);
  if (f.minProfit !== null) parts.push(`${gbp(f.minProfit)}+ a year profit`);
  if (f.minUplift !== null) parts.push(`${f.minUplift}%+ value gain`);
  return parts.join(" · ");
}
