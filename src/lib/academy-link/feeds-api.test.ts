import { test } from "node:test";
import assert from "node:assert/strict";
import { ACADEMY_DEAL_KEYS, absolutePhoto, filtersToRaw, handleFeeds, resolveMember, toAcademyDeal, type FeedsDeps } from "./feeds-api.ts";
import { sanitiseFilters } from "../member-feeds/filters.ts";
import { PRIVATE_DEAL_COLUMNS } from "../marketplace/grid.ts";
import type { MemberStatus } from "./member.ts";

const ACADEMY = "aaaaaaaa-1111-4111-8111-111111111111";
const FEED = "bbbbbbbb-2222-4222-8222-222222222222";

function deps(over: Partial<FeedsDeps> = {}, status: MemberStatus = "active") {
  const calls: string[] = [];
  const feed = { id: FEED, name: "Leeds", filters: sanitiseFilters({ beds: "2", areas: "LS" }), createdAt: "" };
  const d: FeedsDeps = {
    findLink: async () => (calls.push("findLink"), "p1"),
    ask: async () => (calls.push("ask"), { ok: true, status: "active", email: "a@x.co", firstName: "A", emailProved: true }),
    link: async () => (calls.push("link"), { ok: true, profileId: "p2", email: "a@x.co" }),
    access: async (p) => (calls.push(`access:${p}`), status),
    listFeeds: async () => [feed],
    getFeed: async (_p, id) => (id === FEED ? feed : null),
    summarise: () => "Leeds · 2 beds",
    countFor: async () => 7,
    options: () => ({ deal_types: [{ value: "r2r", label: "Rent-to-rent" }], areas: [{ code: "LS", name: "Leeds" }], beds: ["any", "1"] }),
    maxFeeds: 3,
    dealsFor: async () => ({ deals: [], total: 0, page: 1, pages: 0 }),
    create: async () => (calls.push("create"), { ok: true, id: FEED }),
    edit: async () => (calls.push("edit"), { ok: true }),
    remove: async () => (calls.push("remove"), { ok: true }),
    ...over,
  };
  return { d, calls };
}

test("resolveMember: an existing link is used and the academy is not asked", async () => {
  const { d, calls } = deps();
  assert.deepEqual(await resolveMember(ACADEMY, d), { ok: true, profileId: "p1" });
  assert.deepEqual(calls, ["findLink", "access:p1"]);
});

test("resolveMember: no link yet links on the first call (same rules as the handover)", async () => {
  const { d, calls } = deps({ findLink: async () => null });
  assert.deepEqual(await resolveMember(ACADEMY, d), { ok: true, profileId: "p2" });
  assert.deepEqual(calls, ["ask", "link", "access:p2"]);
});

test("resolveMember: unproved email, admin/refused, not a member and academy down each give their code and no access check", async () => {
  const cases = [
    [{ ok: false, reason: "needs_proof" }, "prove_email"],
    [{ ok: false, reason: "refused" }, "contact_us"],
    [{ ok: false, reason: "not_member" }, "not_member"],
    [{ ok: false, reason: "failed" }, "unavailable"],
  ] as const;
  for (const [result, code] of cases) {
    const { d, calls } = deps({ findLink: async () => null, link: async () => result });
    assert.deepEqual(await resolveMember(ACADEMY, d), { ok: false, code });
    assert.ok(!calls.some((c) => c.startsWith("access")));
  }
  const down = deps({ findLink: async () => null, ask: async () => ({ ok: false, reason: "timeout" }) });
  assert.deepEqual(await resolveMember(ACADEMY, down.d), { ok: false, code: "unavailable" });
  assert.ok(!down.calls.includes("link"));
});

test("resolveMember: paused and none are refused even with a link", async () => {
  assert.deepEqual(await resolveMember(ACADEMY, deps({}, "paused").d), { ok: false, code: "paused" });
  assert.deepEqual(await resolveMember(ACADEMY, deps({}, "none").d), { ok: false, code: "not_member" });
});

test("list: feeds with summary, count and form values, plus the options and the limit", async () => {
  const r = await handleFeeds("list", { academy_user_id: ACADEMY }, deps().d);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.max_feeds, 3);
  const feeds = r.body.feeds as { id: string; summary: string; match_count: number; filters: { beds: string; areas: string[] } }[];
  assert.equal(feeds[0].id, FEED);
  assert.equal(feeds[0].match_count, 7);
  assert.equal(feeds[0].filters.beds, "2");
  assert.deepEqual(feeds[0].filters.areas, ["LS"]);
  assert.ok((r.body.options as { areas: unknown[] }).areas.length > 0);
});

test("list: a refused member gets a 200 with a code, and nothing about feeds", async () => {
  const r = await handleFeeds("list", { academy_user_id: ACADEMY }, deps({}, "paused").d);
  assert.deepEqual(r, { status: 200, body: { ok: false, code: "paused" } });
});

test("deals: own feed returns the page; another member's feed is not_found", async () => {
  const r = await handleFeeds("deals", { academy_user_id: ACADEMY, feed_id: FEED, page: 2 }, deps({ dealsFor: async (_p, _f, page) => ({ deals: [], total: 30, page, pages: 2 }) }).d);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.page, 2);
  assert.deepEqual(r.body.feed, { id: FEED, name: "Leeds", summary: "Leeds · 2 beds" });
  const other = await handleFeeds("deals", { academy_user_id: ACADEMY, feed_id: "cccccccc-3333-4333-8333-333333333333" }, deps().d);
  assert.deepEqual(other.body, { ok: false, code: "not_found" });
});

test("save: no feed_id creates, a feed_id edits; the limit and bad names pass through as codes", async () => {
  const filters = { type: ["r2r"], areas: ["LS"], beds: "2", minProfit: 5000 };
  const a = deps();
  assert.deepEqual((await handleFeeds("save", { academy_user_id: ACADEMY, name: "Leeds", filters }, a.d)).body, { ok: true, id: FEED });
  assert.ok(a.calls.includes("create") && !a.calls.includes("edit"));
  const b = deps();
  assert.deepEqual((await handleFeeds("save", { academy_user_id: ACADEMY, feed_id: FEED, name: "Leeds", filters }, b.d)).body, { ok: true });
  assert.ok(b.calls.includes("edit") && !b.calls.includes("create"));
  const full = deps({ create: async () => ({ code: "feed_limit" }) });
  assert.deepEqual((await handleFeeds("save", { academy_user_id: ACADEMY, name: "Fourth", filters: {} }, full.d)).body, { ok: false, code: "feed_limit" });
  const failed = deps({ create: async () => ({ code: "failed" }) });
  assert.deepEqual((await handleFeeds("save", { academy_user_id: ACADEMY, name: "X", filters: {} }, failed.d)).body, { ok: false, code: "unavailable" });
});

test("delete removes; a refused member never reaches remove", async () => {
  const a = deps();
  assert.deepEqual((await handleFeeds("delete", { academy_user_id: ACADEMY, feed_id: FEED }, a.d)).body, { ok: true });
  assert.ok(a.calls.includes("remove"));
  const b = deps({}, "none");
  assert.deepEqual((await handleFeeds("delete", { academy_user_id: ACADEMY, feed_id: FEED }, b.d)).body, { ok: false, code: "not_member" });
  assert.ok(!b.calls.includes("remove"));
});

test("bad bodies are 400 and unknown actions 404, before anything is looked up", async () => {
  const { d, calls } = deps();
  assert.equal((await handleFeeds("list", { academy_user_id: "nope" }, d)).status, 400);
  assert.equal((await handleFeeds("list", { academy_user_id: ACADEMY, extra: 1 }, d)).status, 400);
  assert.equal((await handleFeeds("deals", { academy_user_id: ACADEMY }, d)).status, 400);
  assert.equal((await handleFeeds("admin", { academy_user_id: ACADEMY }, d)).status, 404);
  assert.deepEqual(calls, []);
});

test("toAcademyDeal: only the allowlisted keys, never a private column, even when the card carries one", () => {
  const card = {
    id: "d1", kind: "rent", town: "Leeds", outcode: "LS6", postcode_area: "LS", bedrooms: 2, raw_type: "flat",
    price_amount: 1200, price_period: "month", annual_profit: 9000, uplift_pct: null, listed_date: "2026-12-01",
    canonical_url: "https://listing.test/1", address: "1 Secret St", postcode: "LS6 1AA", photo: "raw/photo.jpg", photos: ["a"],
  } as never;
  const out = toAcademyDeal(card, { areaName: "Leeds", isNew: true, opened: false, photoUrl: "https://intel.test/api/deals/photo?id=d1" });
  assert.deepEqual(Object.keys(out).sort(), [...ACADEMY_DEAL_KEYS].sort());
  for (const k of PRIVATE_DEAL_COLUMNS) assert.ok(!(k in out), k);
  assert.ok(!JSON.stringify(out).includes("Secret"));
  assert.equal(out.annual_profit, 9000);
});

test("absolutePhoto and filtersToRaw", () => {
  assert.equal(absolutePhoto("/api/deals/photo?id=1", "https://intel.test"), "https://intel.test/api/deals/photo?id=1");
  assert.equal(absolutePhoto(null, "https://intel.test"), null);
  assert.deepEqual(filtersToRaw({ type: ["r2r"], minPrice: 0, maxPrice: null, minProfit: "5000" }), { type: ["r2r"], areas: undefined, beds: undefined, minPrice: "0", maxPrice: undefined, minProfit: "5000", minUplift: undefined });
});
