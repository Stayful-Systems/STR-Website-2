import { z } from "zod";
import type { AcademyAnswer, MemberStatus } from "./member.ts";
import type { LinkResult } from "./link.ts";
import type { ActionResult } from "../member-feeds/actions-core.ts";
import type { Feed } from "../member-feeds/store.ts";
import type { FeedFilters } from "../member-feeds/filters.ts";
import type { DealCard } from "../marketplace/grid.ts";

/**
 * The academy shows a member's saved feeds INSIDE the academy (Batch 3, part 2):
 * its server calls these signed endpoints (POST /api/internal/academy/feeds/<action>)
 * and the browser never talks to us. Contract: the academy repo's
 * docs/build/batch-3b-CONTRACT.md.
 *
 * Every body carries academy_user_id. resolveMember finds the linked profile,
 * or links one the same way the handover does (proved email only, never an
 * Intelligence admin, an existing link wins), then requires an active
 * membership. Business refusals are 200 { ok: false, code } so the academy can
 * show a sentence; only transport problems are 4xx/5xx.
 *
 * What a deal carries is a fixed allowlist (toAcademyDeal): never the listing
 * URL, address, postcode or the raw photo paths. Pure: every database and
 * network call is injected, so node:test drives it.
 */

export const FEEDS_ACTIONS = ["list", "deals", "save", "delete"] as const;
export type FeedsAction = (typeof FEEDS_ACTIONS)[number];

export type RefusalCode = "prove_email" | "contact_us" | "not_member" | "paused" | "unavailable";

export type Resolved = { ok: true; profileId: string } | { ok: false; code: RefusalCode };

export interface ResolveDeps {
  findLink: (academyUserId: string) => Promise<string | null>;
  ask: (academyUserId: string) => Promise<AcademyAnswer>;
  link: (input: { academyUserId: string; status: MemberStatus; email: string | null; firstName: string | null; emailProved: boolean }) => Promise<LinkResult>;
  access: (profileId: string) => Promise<MemberStatus>;
}

export async function resolveMember(academyUserId: string, deps: ResolveDeps): Promise<Resolved> {
  let profileId = await deps.findLink(academyUserId);
  if (!profileId) {
    const answer = await deps.ask(academyUserId);
    if (!answer.ok) return { ok: false, code: "unavailable" };
    const linked = await deps.link({ academyUserId, status: answer.status, email: answer.email, firstName: answer.firstName, emailProved: answer.emailProved });
    if (!linked.ok) {
      if (linked.reason === "needs_proof") return { ok: false, code: "prove_email" };
      if (linked.reason === "refused") return { ok: false, code: "contact_us" };
      if (linked.reason === "not_member") return { ok: false, code: "not_member" };
      return { ok: false, code: "unavailable" };
    }
    profileId = linked.profileId;
  }
  const status = await deps.access(profileId);
  if (status === "active") return { ok: true, profileId };
  return { ok: false, code: status === "paused" ? "paused" : "not_member" };
}

// ── Bodies ──

const uuid = z.string().uuid();
const money = z.union([z.number(), z.string()]).nullish();

export const filtersBody = z
  .object({
    type: z.array(z.string().max(20)).max(10).optional(),
    areas: z.array(z.string().max(4)).max(200).optional(),
    beds: z.string().max(4).optional(),
    minPrice: money,
    maxPrice: money,
    minProfit: money,
    minUplift: money,
  })
  .strict();

export const bodies = {
  list: z.object({ academy_user_id: uuid }).strict(),
  deals: z.object({ academy_user_id: uuid, feed_id: uuid, page: z.number().int().min(1).max(500).optional() }).strict(),
  save: z.object({ academy_user_id: uuid, feed_id: uuid.optional(), name: z.string().max(200), filters: filtersBody }).strict(),
  delete: z.object({ academy_user_id: uuid, feed_id: uuid }).strict(),
} as const;

/** The form values as the strings parseDealFilters reads (the same names the Intelligence feed form posts). */
export function filtersToRaw(f: z.infer<typeof filtersBody>): Record<string, string | string[] | undefined> {
  const s = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? undefined : String(v));
  return { type: f.type, areas: f.areas, beds: f.beds, minPrice: s(f.minPrice), maxPrice: s(f.maxPrice), minProfit: s(f.minProfit), minUplift: s(f.minUplift) };
}

/** The stored filters back as form values, so the academy can prefill its edit form. */
export function filtersForForm(f: FeedFilters) {
  return { type: f.types, areas: f.areas, beds: f.beds, minPrice: f.minPrice, maxPrice: f.maxPrice, minProfit: f.minProfit, minUplift: f.minUplift };
}

// ── What a deal carries to the academy ──

export interface AcademyDeal {
  id: string;
  kind: string;
  town: string | null;
  area_name: string | null;
  outcode: string | null;
  bedrooms: number | null;
  property_type: string | null;
  price_amount: number | null;
  price_period: string | null;
  annual_profit: number | null;
  uplift_pct: number | null;
  listed_date: string | null;
  is_new: boolean;
  opened: boolean;
  photo_url: string | null;
}

export const ACADEMY_DEAL_KEYS: readonly (keyof AcademyDeal)[] = [
  "id", "kind", "town", "area_name", "outcode", "bedrooms", "property_type", "price_amount", "price_period",
  "annual_profit", "uplift_pct", "listed_date", "is_new", "opened", "photo_url",
];

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

/** Allowlist only: a new column on the card can never leak through here. */
export function toAcademyDeal(
  card: Pick<DealCard, "id" | "kind" | "town" | "outcode" | "postcode_area" | "bedrooms" | "raw_type" | "price_amount" | "price_period" | "annual_profit" | "uplift_pct" | "listed_date">,
  x: { areaName: string | null; isNew: boolean; opened: boolean; photoUrl: string | null },
): AcademyDeal {
  return {
    id: card.id,
    kind: card.kind,
    town: card.town ?? null,
    area_name: x.areaName,
    outcode: card.outcode ?? null,
    bedrooms: num(card.bedrooms),
    property_type: card.raw_type ?? null,
    price_amount: num(card.price_amount),
    price_period: card.price_period ?? null,
    annual_profit: num(card.annual_profit),
    uplift_pct: num(card.uplift_pct),
    listed_date: card.listed_date ?? null,
    is_new: x.isNew,
    opened: x.opened,
    photo_url: x.photoUrl,
  };
}

/** A relative photo route made absolute against our own origin (the academy loads it from us). */
export function absolutePhoto(path: string | null, origin: string): string | null {
  if (!path) return null;
  try {
    return new URL(path, origin).toString();
  } catch {
    return null;
  }
}

// ── The handlers ──

export interface FeedSummary {
  id: string;
  name: string;
  summary: string;
  match_count: number | null;
  filters: ReturnType<typeof filtersForForm>;
}

export interface FeedsDeps extends ResolveDeps {
  listFeeds: (profileId: string) => Promise<Feed[]>;
  getFeed: (profileId: string, feedId: string) => Promise<Feed | null>;
  summarise: (f: FeedFilters) => string;
  countFor: (profileId: string, f: FeedFilters) => Promise<number | null>;
  options: () => { deal_types: { value: string; label: string }[]; areas: { code: string; name: string }[]; beds: string[] };
  maxFeeds: number;
  dealsFor: (profileId: string, feed: Feed, page: number) => Promise<{ deals: AcademyDeal[]; total: number; page: number; pages: number }>;
  create: (profileId: string, name: string, raw: Record<string, string | string[] | undefined>) => Promise<ActionResult>;
  edit: (profileId: string, feedId: string, name: string, raw: Record<string, string | string[] | undefined>) => Promise<ActionResult>;
  remove: (profileId: string, feedId: string) => Promise<ActionResult>;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

const ok = (body: Record<string, unknown>): HandlerResult => ({ status: 200, body: { ok: true, ...body } });
const no = (code: string, status = 200): HandlerResult => ({ status, body: { ok: false, code } });

function fromAction(r: ActionResult): HandlerResult {
  if ("code" in r) return no(r.code === "failed" ? "unavailable" : r.code);
  return ok(r.id ? { id: r.id } : {});
}

export async function handleFeeds(action: string, json: unknown, deps: FeedsDeps): Promise<HandlerResult> {
  if (!(FEEDS_ACTIONS as readonly string[]).includes(action)) return no("not_found", 404);
  const parsed = bodies[action as FeedsAction].safeParse(json);
  if (!parsed.success) return no("bad_request", 400);
  const body = parsed.data as { academy_user_id: string; feed_id?: string; page?: number; name?: string; filters?: z.infer<typeof filtersBody> };

  const who = await resolveMember(body.academy_user_id, deps);
  if (!who.ok) return no(who.code);
  const profileId = who.profileId;

  if (action === "list") {
    const feeds = await deps.listFeeds(profileId);
    const counts = await Promise.all(feeds.map((f) => deps.countFor(profileId, f.filters).catch(() => null)));
    const out: FeedSummary[] = feeds.map((f, i) => ({ id: f.id, name: f.name, summary: deps.summarise(f.filters), match_count: counts[i], filters: filtersForForm(f.filters) }));
    return ok({ feeds: out, max_feeds: deps.maxFeeds, options: deps.options() });
  }

  if (action === "deals") {
    const feed = await deps.getFeed(profileId, body.feed_id!);
    if (!feed) return no("not_found");
    const page = await deps.dealsFor(profileId, feed, body.page ?? 1);
    return ok({ feed: { id: feed.id, name: feed.name, summary: deps.summarise(feed.filters) }, ...page });
  }

  if (action === "save") {
    const raw = filtersToRaw(body.filters!);
    return fromAction(body.feed_id ? await deps.edit(profileId, body.feed_id, body.name!, raw) : await deps.create(profileId, body.name!, raw));
  }

  return fromAction(await deps.remove(profileId, body.feed_id!));
}
