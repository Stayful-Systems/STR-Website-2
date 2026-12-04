import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { feedToDealFilters, isNewSince, markOpened } from "./view.ts";
import { sanitiseFilters } from "./filters.ts";
import { MAX_PAGE } from "../marketplace/grid.ts";

test("isNewSince: first visit marks nothing; later visits mark only deals first seen after the previous open", () => {
  assert.equal(isNewSince("2026-12-02T10:00:00Z", null), false);
  assert.equal(isNewSince("2026-12-02T10:00:00Z", "2026-12-01T10:00:00Z"), true);
  assert.equal(isNewSince("2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z"), false);
  assert.equal(isNewSince("2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z"), false);
  assert.equal(isNewSince("junk", "2026-12-01T10:00:00Z"), false);
  assert.equal(isNewSince(undefined, "2026-12-01T10:00:00Z"), false);
});

const saved = sanitiseFilters({ type: "r2r", areas: "M", beds: "2", minProfit: "5000" });

test("feed filters: saved filters kept, sort defaults to profit, view is all, page 1", () => {
  const f = feedToDealFilters(saved, {});
  assert.equal(f.sort, "profit");
  assert.equal(f.view, "all");
  assert.equal(f.page, 1);
  assert.deepEqual(f.areas, ["M"]);
  assert.equal(f.minProfit, 5000);
  assert.equal(f.beds, "2");
});

test("feed filters: URL sort and clamped page apply; filters in the URL and bad values do not", () => {
  assert.equal(feedToDealFilters(saved, { sort: "newest", page: "3" }).sort, "newest");
  assert.equal(feedToDealFilters(saved, { sort: "newest", page: "3" }).page, 3);
  assert.equal(feedToDealFilters(saved, { sort: "best" }).sort, "profit");
  assert.equal(feedToDealFilters(saved, { sort: "junk" }).sort, "profit");
  assert.equal(feedToDealFilters(saved, { page: "999999" }).page, MAX_PAGE);
  assert.equal(feedToDealFilters(saved, { page: "-4" }).page, 1);
  const f = feedToDealFilters(saved, { areas: "EH", minProfit: "1", view: "passed" });
  assert.deepEqual(f.areas, ["M"]);
  assert.equal(f.minProfit, 5000);
  assert.equal(f.view, "all");
});

test("markOpened returns the previous visit, and null on a first visit or an error", async () => {
  const db = (res: unknown) => ({ rpc: async () => res }) as never;
  assert.equal(await markOpened("p", "f", db({ data: "2026-12-01T10:00:00Z", error: null })), "2026-12-01T10:00:00Z");
  assert.equal(await markOpened("p", "f", db({ data: null, error: null })), null);
  assert.equal(await markOpened("p", "f", db({ data: null, error: { message: "not_found" } })), null);
});

test("no leak: the feed page reads cards only through listDeals / cardViewsFor / photoUrlFor", () => {
  const page = readFileSync(new URL("../../app/deals/feeds/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /listDeals\(/);
  assert.match(page, /cardViewsFor\(/);
  assert.match(page, /photoUrlFor\(card, now\)/);
  assert.match(page, /openedDealIds\(/);
  assert.doesNotMatch(page, /PRIVATE_DEAL_COLUMNS|PUBLIC_DEAL_COLUMNS|CARD_COLUMNS/);
  assert.doesNotMatch(page, /from\(["']marketplace_deals["']\)|canonical_url|createAdminClient|\.select\(["'`]\*/);
  assert.equal([...page.matchAll(/photoUrl=\{([^}]*)\}/g)].every((m) => m[1] === "photoUrlFor(card, now)"), true);
  assert.doesNotMatch(page, /<img/);
});
