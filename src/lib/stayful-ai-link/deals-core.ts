/**
 * Batch 22, Phase 4c: the pure rules for the deal reads and the saved-search act (market_explorer, deal_search,
 * my_feeds, save_feed). No network, no database, no server-only; the live wiring is deals-server.ts.
 *
 * Never logs a deal address or a figure: a log line here carries a code at most (there are none).
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AREA_META } from '../market/areas.ts';
import { parseDealFilters, type AreaDealView, type DealFilters } from '../marketplace/grid.ts';
import { validateFeedName } from '../member-feeds/limits.ts';
import { sanitiseFilters, summariseFilters, type FeedFilters } from '../member-feeds/filters.ts';
import type { Feed, StoreResult } from '../member-feeds/store.ts';
import type { ActAnswer, ReadAnswer, UndoAnswer } from './core.ts';

export const DEAL_SEARCH_MAX = 10;
export const FEED_UNDO_HOURS = 24;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── Arguments ──────────────────────────────────────────────────────────────────

const text = z.string().trim().min(1).max(80);
export const marketExplorerArgs = z
  .object({ area: text.optional(), postcode: text.optional() })
  .passthrough()
  .refine((a) => Boolean(a.area ?? a.postcode))
  .transform((a) => ({ area: (a.area ?? a.postcode) as string }));

export const dealSearchArgs = z
  .object({
    kind: z.enum(['rent', 'sale', 'all']).nullish(),
    area: text.nullish(),
    beds: z.union([z.number().int().min(1).max(10), z.string().trim().regex(/^(1|2|3|4\+?)$/)]).nullish(),
    maxPrice: z.number().min(0).max(50_000_000).nullish(),
  })
  .passthrough()
  .transform((a) => ({ kind: a.kind ?? 'all', area: a.area ?? null, beds: a.beds ?? null, maxPrice: a.maxPrice ?? null }));

export const saveFeedArgs = z
  .object({ name: z.string().min(1).max(120), filters: z.record(z.string(), z.unknown()).default({}) })
  .passthrough()
  .transform((a) => ({ name: a.name, filters: a.filters }));

// ── Areas ──────────────────────────────────────────────────────────────────────

/** A postcode ("M1 1AA"), a postcode area ("M"), a slug or a name ("Manchester") to the postcode area code, or null. */
export function resolveAreaCode(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const upper = s.toUpperCase();
  const known = new Set(AREA_META.map((a) => a.code));
  const pc = /^([A-Z]{1,2})\d[A-Z\d]?(\s*\d[A-Z]{2})?$/.exec(upper);
  if (pc && known.has(pc[1])) return pc[1];
  if (known.has(upper)) return upper;
  const lower = s.toLowerCase();
  const byName = AREA_META.find((a) => a.slug === lower || a.name.toLowerCase() === lower);
  return byName?.code ?? null;
}

// ── market_explorer: figures from the snapshot Market Explorer itself shows ──────

export interface AreaCardLike {
  code: string;
  name: string;
  slug: string;
  headline: { grossRevenue?: number | null; adr?: number | null; occupancy?: number | null; totalSamples?: number | null };
  score: { score: number; gradeLabel?: string } | null;
  confidence?: unknown;
  yieldOnCost?: unknown;
  managedByStayful?: boolean;
  verdict?: { winner?: unknown; annualAdvantage?: number; breakEvenOccupancyPct?: number } | null;
  licensing?: unknown;
}

export interface MarketExplorerData {
  code: string;
  name: string;
  path: string;
  headline: AreaCardLike['headline'];
  score: number | null;
  scoreLabel: string | null;
  confidence: unknown;
  yieldOnCost: unknown;
  verdict: { winner: unknown; annualAdvantage: number | null; breakEvenOccupancyPct: number | null } | null;
  licensing: unknown;
}

/** Only fields Market Explorer already shows to every member; nothing typed in, nothing about a deal. */
export function marketExplorerData(card: AreaCardLike): MarketExplorerData {
  return {
    code: card.code,
    name: card.name,
    path: `/markets/${card.slug}`,
    headline: card.headline,
    score: card.score?.score ?? null,
    scoreLabel: card.score?.gradeLabel ?? null,
    confidence: card.confidence ?? null,
    yieldOnCost: card.yieldOnCost ?? null,
    verdict: card.verdict ? { winner: card.verdict.winner ?? null, annualAdvantage: card.verdict.annualAdvantage ?? null, breakEvenOccupancyPct: card.verdict.breakEvenOccupancyPct ?? null } : null,
    licensing: card.licensing ?? null,
  };
}

export async function readMarketExplorer(args: { area: string }, cards: () => Promise<AreaCardLike[]>): Promise<ReadAnswer> {
  const code = resolveAreaCode(args.area);
  if (!code) return { ok: false, code: 'unknown_area' };
  const card = (await cards()).find((c) => c.code === code);
  if (!card) return { ok: false, code: 'no_data' };
  return { ok: true, data: marketExplorerData(card) };
}

// ── deal_search: the grid's own query, headline fields only ──────────────────────

/** The grid's filters for a search: the same parser /deals uses, sorted by profit, first page. */
export function dealSearchFilters(a: { kind: 'rent' | 'sale' | 'all'; area: string | null; beds: string | number | null; maxPrice: number | null }): DealFilters | null {
  const code = a.area ? resolveAreaCode(a.area) : null;
  if (a.area && !code) return null;
  const type = a.kind === 'rent' ? 'r2r' : a.kind === 'sale' ? 'buy_str,brrr,btl' : 'all';
  const beds = a.beds === null ? undefined : String(a.beds).replace(/^(\d+)\+$/, '$1');
  const bedsParam = beds === undefined ? undefined : Number(beds) >= 4 ? '4+' : beds;
  return { ...parseDealFilters({ type, areas: code ?? undefined, beds: bedsParam, maxPrice: a.maxPrice === null ? undefined : String(a.maxPrice) }), sort: 'profit', view: 'all', page: 1 };
}

export interface DealRow {
  id: string;
  label: string;
  where: string;
  type: string;
  price: string | null;
  figure: string;
  figureNote: string;
  freshness: string;
  /** The deal's page here: where the member opens it (and pays) to see the address. */
  path: string;
}

/** A closed field set, so an address, a photo link or a listing link can never ride along. */
export function dealRow(v: Pick<AreaDealView, 'id' | 'label' | 'where' | 'type' | 'price' | 'figureBig' | 'figureSmall' | 'freshness'>): DealRow {
  return { id: v.id, label: v.label, where: v.where, type: v.type, price: v.price, figure: v.figureBig, figureNote: v.figureSmall, freshness: v.freshness, path: `/deals/${v.id}` };
}

export interface SearchDeps {
  /** listDeals under the member's own visibility: dupe hiding, early access and passes all apply there. */
  list(filters: DealFilters): Promise<{ cards: unknown[]; total: number }>;
  view(card: unknown): Pick<AreaDealView, 'id' | 'label' | 'where' | 'type' | 'price' | 'figureBig' | 'figureSmall' | 'freshness'>;
}

export async function readDealSearch(args: z.output<typeof dealSearchArgs>, deps: SearchDeps): Promise<ReadAnswer> {
  const filters = dealSearchFilters(args);
  if (!filters) return { ok: false, code: 'unknown_area' };
  const page = await deps.list(filters);
  const deals = page.cards.slice(0, DEAL_SEARCH_MAX).map((c) => dealRow(deps.view(c)));
  return { ok: true, data: { total: page.total, deals, searchLink: `/deals${searchFor(filters)}` } };
}

function searchFor(f: DealFilters): string {
  const p = new URLSearchParams();
  if (f.types.length > 0) p.set('type', f.types.join(','));
  if (f.areas.length > 0) p.set('areas', f.areas.join(','));
  if (f.beds !== 'any') p.set('beds', f.beds);
  if (f.maxPrice) p.set('maxPrice', String(f.maxPrice));
  const s = p.toString();
  return s ? `?${s}` : '';
}

// ── my_feeds and save_feed ──────────────────────────────────────────────────────

export interface FeedsDeps {
  /** The academy's own word (cached by member-feeds/access.ts): feeds are for full members ('active') only. */
  access(owner: string): Promise<string>;
  list(owner: string): Promise<Feed[]>;
  create(owner: string, name: string, filters: FeedFilters): Promise<StoreResult<string>>;
  get(owner: string, feedId: string): Promise<Feed | null>;
  remove(owner: string, feedId: string): Promise<StoreResult>;
  now(): Date;
  /** Hours an AI-saved feed can be undone: the same `si_action_undo_hours` setting as Keep, Pass and stage moves. */
  undoHours?(): Promise<number>;
}

export function feedView(f: Feed): { id: string; name: string; summary: string; path: string } {
  return { id: f.id, name: f.name, summary: summariseFilters(f.filters), path: `/deals/feeds/${f.id}` };
}

export async function readMyFeeds(owner: string, deps: FeedsDeps): Promise<ReadAnswer> {
  if ((await deps.access(owner)) !== 'active') return { ok: false, code: 'not_member' };
  return { ok: true, data: { feeds: (await deps.list(owner)).slice(0, 3).map(feedView) } };
}

/** Same name, same filters: a short hash the undo token carries, so "unchanged" needs no table. */
export function feedFingerprint(name: string, filters: FeedFilters): string {
  return createHash('sha256').update(JSON.stringify([name, filters])).digest('hex').slice(0, 12);
}

export const FEED_TOKEN = /^feed:([0-9a-f-]{36}):([0-9a-f]{12})$/i;

/** Filters are re-parsed by the grid's own parser, so junk falls back to the default rather than being stored. */
function rawFilters(f: Record<string, unknown>): Record<string, string | string[] | undefined> {
  const out: Record<string, string | string[] | undefined> = {};
  for (const [k, v] of Object.entries(f)) {
    if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === 'string' || typeof x === 'number').map(String).join(',');
  }
  // The stored shape says `types`; the grid's URL says `type`.
  if (out.types !== undefined && out.type === undefined) out.type = out.types;
  return out;
}

export async function actSaveFeed(owner: string, args: z.output<typeof saveFeedArgs>, deps: FeedsDeps): Promise<ActAnswer> {
  if ((await deps.access(owner)) !== 'active') return { ok: false, code: 'not_member', summary: '' };
  const name = validateFeedName(args.name);
  if (!name) return { ok: false, code: 'bad_args', summary: '' };
  const filters = sanitiseFilters(rawFilters(args.filters));
  const made = await deps.create(owner, name, filters);
  if (!made.ok) return { ok: false, code: made.code === 'feed_limit' ? 'feed_limit' : 'failed', summary: made.code === 'feed_limit' ? 'You already have 3 saved searches. Delete one in My deal feeds first.' : '' };
  return { ok: true, code: 'done', summary: `Saved "${name}": ${summariseFilters(filters)}.`, undoToken: `feed:${made.value}:${feedFingerprint(name, filters)}` };
}

/** Delete the feed only inside the undo window (si_action_undo_hours, default 24) and only while its name and filters are as saved. */
export async function undoSaveFeed(owner: string, token: string, deps: FeedsDeps): Promise<UndoAnswer> {
  const m = FEED_TOKEN.exec(token);
  if (!m || !UUID.test(m[1])) return { ok: false, code: 'not_undoable' };
  const feed = await deps.get(owner, m[1]);
  if (!feed) return { ok: false, code: 'already_undone' };
  const hours = deps.undoHours ? await deps.undoHours().catch(() => FEED_UNDO_HOURS) : FEED_UNDO_HOURS;
  if (deps.now().getTime() - Date.parse(feed.createdAt) > hours * 3_600_000) return { ok: false, code: 'too_late' };
  if (feedFingerprint(feed.name, feed.filters) !== m[2]) return { ok: false, code: 'changed_since' };
  const r = await deps.remove(owner, feed.id);
  return r.ok ? { ok: true, code: 'undone' } : { ok: false, code: r.code === 'not_found' ? 'already_undone' : 'unavailable' };
}
