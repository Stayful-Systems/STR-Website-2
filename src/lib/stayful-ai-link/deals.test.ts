import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { signatureHeader, SIGNATURE_HEADER } from "../crm/signature.ts";
import { serveAi } from "./serve.ts";
import { handleAct, handleRead, handleUndo, type ActAnswer, type AiDeps, type Claim } from "./core.ts";
import {
  actSaveFeed,
  dealRow,
  dealSearchFilters,
  feedFingerprint,
  readDealSearch,
  readMarketExplorer,
  readMyFeeds,
  resolveAreaCode,
  undoSaveFeed,
  dealSearchArgs,
  saveFeedArgs,
  type FeedsDeps,
} from "./deals-core.ts";
import type { Feed } from "../member-feeds/store.ts";

const ACADEMY = "aaaaaaaa-1111-4111-8111-111111111111";
const OWNER = "bbbbbbbb-2222-4222-8222-222222222222";
const SECRET = "s".repeat(40);
const NOW = 1_800_000_000;

// ── a fake feed store with the database's own 3-feed limit ──
function feedsWorld(status = "active", start: Date = new Date("2026-12-01T10:00:00Z")) {
  const feeds: Feed[] = [];
  let clock = start;
  let seq = 0;
  const deps: FeedsDeps = {
    access: async () => status,
    list: async () => [...feeds],
    create: async (_o, name, filters) => {
      if (feeds.length >= 3) return { ok: false, code: "feed_limit" };
      seq += 1;
      const id = `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
      feeds.push({ id, name, filters, createdAt: clock.toISOString() });
      return { ok: true, value: id };
    },
    get: async (_o, id) => feeds.find((f) => f.id === id) ?? null,
    remove: async (_o, id) => {
      const i = feeds.findIndex((f) => f.id === id);
      if (i < 0) return { ok: false, code: "not_found" };
      feeds.splice(i, 1);
      return { ok: true };
    },
    now: () => clock,
  };
  return { feeds, deps, setClock: (d: Date) => (clock = d) };
}

function aiDeps(over: Partial<AiDeps> = {}): AiDeps {
  return {
    findOwner: async (id) => (id === ACADEMY ? OWNER : null),
    read: async () => ({ ok: true, data: {} }),
    act: async () => ({ ok: true, code: "done", summary: "" }),
    undo: async () => ({ ok: true, code: "undone" }),
    reportPrice: async () => null,
    claim: async () => ({ kind: "new" }),
    finish: async () => undefined,
    ...over,
  };
}

test("each new read refuses an unsigned call and an unlinked user", async () => {
  const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET };
  for (const [read, args] of [["market_explorer", { area: "M" }], ["deal_search", {}], ["my_feeds", {}]] as const) {
    const body = JSON.stringify({ academyUserId: ACADEMY, read, args });
    const unsigned = await serveAi("read", new Request("https://x.test/r", { method: "POST", body }), () => aiDeps(), { env, nowSeconds: NOW });
    assert.equal(unsigned.status, 401, read);
    let reached = 0;
    const signed = await serveAi("read", new Request("https://x.test/r", { method: "POST", body, headers: { [SIGNATURE_HEADER]: signatureHeader(SECRET, body, NOW) } }), () => aiDeps({ findOwner: async () => null, read: async () => { reached += 1; return { ok: true }; } }), { env, nowSeconds: NOW });
    assert.deepEqual(await signed.json(), { ok: false, code: "not_linked" }, read);
    assert.equal(reached, 0, read);
    // A linked user gets through to the read, so the refusal above is not a broken setup.
    const linked = await handleRead({ academyUserId: ACADEMY, read, args }, aiDeps({ read: async () => { reached += 1; return { ok: true, data: {} }; } }));
    assert.equal(linked.body.ok, true);
  }
});

test("save_feed unsigned or unlinked is refused and creates nothing; linked works", async () => {
  const w = feedsWorld();
  const deps = aiDeps({ act: async (o, _a, args) => actSaveFeed(o, saveFeedArgs.parse(args), w.deps) });
  const body = { academyUserId: "nobody", action: "save_feed", args: { name: "x", filters: {} }, idempotencyKey: "k1" };
  assert.deepEqual((await handleAct(body, deps)).body, { ok: false, code: "not_linked", summary: "" });
  assert.equal(w.feeds.length, 0);
  const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET };
  const unsigned = await serveAi("act", new Request("https://x.test/a", { method: "POST", body: JSON.stringify(body) }), () => deps, { env, nowSeconds: NOW });
  assert.equal(unsigned.status, 401);
  assert.equal(w.feeds.length, 0);
  const ok = await handleAct({ ...body, academyUserId: ACADEMY }, deps);
  assert.equal(ok.body.code, "done");
  assert.equal(w.feeds.length, 1);
});

test("save_feed: same key twice is one feed; a 4th feed and a non-full member are refused", async () => {
  const w = feedsWorld();
  const acts = new Map<string, ActAnswer | "running">();
  const deps = aiDeps({
    act: async (o, _a, args) => actSaveFeed(o, saveFeedArgs.parse(args), w.deps),
    claim: async (_o, key): Promise<Claim> => {
      const hit = acts.get(key);
      if (!hit) { acts.set(key, "running"); return { kind: "new" }; }
      return hit === "running" ? { kind: "running" } : { kind: "done", result: hit };
    },
    finish: async (_o, key, r) => { acts.set(key, r); },
  });
  const call = (key: string, name: string) => handleAct({ academyUserId: ACADEMY, action: "save_feed", args: { name, filters: { areas: ["M"] } }, idempotencyKey: key }, deps);
  const a = await call("same", "Manchester");
  const b = await call("same", "Manchester");
  assert.equal(w.feeds.length, 1);
  assert.deepEqual(a.body, b.body);
  await call("k2", "Two");
  await call("k3", "Three");
  assert.equal(w.feeds.length, 3);
  const fourth = await call("k4", "Four");
  assert.equal(fourth.body.code, "feed_limit");
  assert.equal(w.feeds.length, 3);

  for (const status of ["paused", "none"]) {
    const n = feedsWorld(status);
    const r = await actSaveFeed(OWNER, { name: "x", filters: {} }, n.deps);
    assert.equal(r.code, "not_member");
    assert.equal(n.feeds.length, 0);
    assert.deepEqual(await readMyFeeds(OWNER, n.deps), { ok: false, code: "not_member" });
  }
});

test("save_feed stores only the grid's own filter shape; junk falls back to default", async () => {
  const w = feedsWorld();
  await actSaveFeed(OWNER, saveFeedArgs.parse({ name: " Rentals ", filters: { kind: "rent", areas: ["M", "ZZZ"], beds: "9", evil: "<script>", maxPrice: 200000 } }), w.deps);
  const f = w.feeds[0];
  assert.equal(f.name, "Rentals");
  assert.deepEqual(f.filters.areas, ["M"]);
  assert.equal(f.filters.beds, "any");
  assert.equal(f.filters.maxPrice, 200000);
  assert.equal(Object.keys(f.filters).includes("evil"), false);
  assert.equal((await actSaveFeed(OWNER, { name: "   ", filters: {} }, w.deps)).code, "bad_args");
});

test("undo save_feed: deletes within 24h when unchanged; else the right code", async () => {
  const w = feedsWorld();
  const saved = await actSaveFeed(OWNER, { name: "A", filters: { areas: ["M"] } }, w.deps);
  const token = saved.undoToken!;
  // The academy's undo call goes through handleUndo.
  const r = await handleUndo({ academyUserId: ACADEMY, undoToken: token }, aiDeps({ undo: (o, t) => undoSaveFeed(o, t, w.deps) }));
  assert.deepEqual(r.body, { ok: true, code: "undone" });
  assert.equal(w.feeds.length, 0);
  assert.equal((await undoSaveFeed(OWNER, token, w.deps)).code, "already_undone");

  const c = await actSaveFeed(OWNER, { name: "B", filters: {} }, w.deps);
  w.feeds[0].name = "Renamed";
  assert.equal((await undoSaveFeed(OWNER, c.undoToken!, w.deps)).code, "changed_since");
  assert.equal(w.feeds.length, 1);
  w.feeds[0].name = "B";
  w.setClock(new Date("2026-12-02T10:00:01Z"));
  assert.equal((await undoSaveFeed(OWNER, c.undoToken!, w.deps)).code, "too_late");
  assert.equal(w.feeds.length, 1);
  assert.equal((await undoSaveFeed(OWNER, "feed:nonsense", w.deps)).code, "not_undoable");
  assert.equal(feedFingerprint("a", w.feeds[0].filters).length, 12);
});

test("undo save_feed follows the si_action_undo_hours setting, not a fixed 24", async () => {
  const w = feedsWorld();
  const start = w.deps.now();
  const saved = await actSaveFeed(OWNER, { name: "A", filters: {} }, w.deps);
  const deps2 = { ...w.deps, undoHours: async () => 48 };
  w.setClock(new Date(start.getTime() + 30 * 3_600_000));
  assert.equal((await undoSaveFeed(OWNER, saved.undoToken!, deps2)).code, "undone");
  const again = await actSaveFeed(OWNER, { name: "B", filters: {} }, w.deps);
  const deps3 = { ...w.deps, undoHours: async () => 2 };
  w.setClock(new Date(w.deps.now().getTime() + 3 * 3_600_000));
  assert.equal((await undoSaveFeed(OWNER, again.undoToken!, deps3)).code, "too_late");
});

test("my_feeds returns at most 3, with a path and no filters object", async () => {
  const w = feedsWorld();
  for (const n of ["a", "b", "c"]) await actSaveFeed(OWNER, { name: n, filters: {} }, w.deps);
  const out = await readMyFeeds(OWNER, w.deps);
  const feeds = (out.data as { feeds: { id: string; path: string }[] }).feeds;
  assert.equal(feeds.length, 3);
  assert.match(feeds[0].path, /^\/deals\/feeds\/[0-9a-f-]{36}$/);
});

test("area resolution: postcode, area code, slug and name; unknown is null", () => {
  assert.equal(resolveAreaCode("M1 1AA"), "M");
  assert.equal(resolveAreaCode("yo24"), "YO");
  assert.equal(resolveAreaCode("Manchester"), "M");
  assert.equal(resolveAreaCode("edinburgh"), "EH");
  assert.equal(resolveAreaCode("Atlantis"), null);
});

test("market_explorer: unknown area and no data are codes; known area returns the snapshot's figures", async () => {
  assert.deepEqual(await readMarketExplorer({ area: "Atlantis" }, async () => []), { ok: false, code: "unknown_area" });
  assert.deepEqual(await readMarketExplorer({ area: "M" }, async () => []), { ok: false, code: "no_data" });
  const card = { code: "M", name: "Manchester", slug: "manchester", headline: { occupancy: 71, adr: 120, grossRevenue: 30000 }, score: { score: 80, gradeLabel: "Strong" } };
  const out = await readMarketExplorer({ area: "M1 2AB" }, async () => [card]);
  const d = out.data as { path: string; headline: { occupancy: number }; score: number };
  assert.equal(d.path, "/markets/manchester");
  assert.equal(d.headline.occupancy, 71);
  assert.equal(d.score, 80);
});

test("deal_search: limits to 10, passes the grid filters, and returns no address, link or photo even if a card carries one", async () => {
  const cards = Array.from({ length: 14 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, address: "1 Secret Street", postcode: "M1 1AA", canonical_url: "https://x/y", photo: "p.jpg", n: i }));
  let seen: unknown = null;
  const out = await readDealSearch(dealSearchArgs.parse({ kind: "rent", area: "Manchester", beds: 2, maxPrice: 900 }), {
    list: async (f) => { seen = f; return { cards, total: 14 }; },
    // A view that (wrongly) leaks private fields is still cut down to the closed row.
    view: (c) => ({ id: (c as { id: string }).id, label: "Rent-to-rent", where: "Ancoats · M4", type: "2 bed flat", price: "£900 pcm", figureBig: "£8k–£10k", figureSmall: "based on 6", freshness: "Seen today", ...(c as object) }),
  });
  const data = out.data as { deals: Record<string, unknown>[]; total: number };
  assert.equal(data.deals.length, 10);
  assert.equal(data.total, 14);
  for (const d of data.deals) {
    assert.deepEqual(Object.keys(d).sort(), ["figure", "figureNote", "freshness", "id", "label", "path", "price", "type", "where"]);
    assert.match(String(d.path), /^\/deals\/[0-9a-f-]{36}$/);
  }
  assert.doesNotMatch(JSON.stringify(out), /Secret Street|M1 1AA|canonical|photo/);
  const f = seen as { types: string[]; areas: string[]; beds: string; maxPrice: number; sort: string; view: string; page: number };
  assert.deepEqual(f.types, ["r2r"]);
  assert.deepEqual(f.areas, ["M"]);
  assert.equal(f.beds, "2");
  assert.equal(f.maxPrice, 900);
  assert.equal(f.page, 1);
  assert.equal(f.view, "all");
  assert.equal((await readDealSearch(dealSearchArgs.parse({ area: "Atlantis" }), { list: async () => ({ cards: [], total: 0 }), view: () => dealRow as never })).code, "unknown_area");
  assert.equal(dealSearchFilters({ kind: "sale", area: null, beds: "4+", maxPrice: null })!.beds, "4+");
});

test("source: deal_search reads through listDeals (dupe hiding and visibility live there) and the row is closed", () => {
  const server = readFileSync(new URL("./deals-server.ts", import.meta.url), "utf8");
  assert.match(server, /listDeals\(f, visibility/);
  assert.match(server, /dealVisibilityFor\(owner/);
  assert.doesNotMatch(server, /from\('marketplace_deals'\)/);
  const q = readFileSync(new URL("../marketplace/queries.ts", import.meta.url), "utf8");
  assert.match(q, /dedupeHide && !dupeColumnMissing\) q = q\.is\('dupe_of', null\)/);
  const core = readFileSync(new URL("./deals-core.ts", import.meta.url), "utf8");
  assert.doesNotMatch(core, /canonical_url|\baddress:|photos?:/);
});
