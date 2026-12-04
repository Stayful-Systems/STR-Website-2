import { test } from "node:test";
import assert from "node:assert/strict";
import { filtersToSearchParams, readStoredFilters, sanitiseFilters, summariseFilters } from "./filters.ts";
import { parseDealFilters } from "../marketplace/grid.ts";

test("sanitising keeps only the eight filter keys and drops sort, page, view and unknown keys", () => {
  const f = sanitiseFilters({ type: ["r2r"], areas: ["M"], beds: "2", minProfit: "5000", sort: "price", page: "9", view: "kept", evil: "x" });
  assert.deepEqual(Object.keys(f).sort(), ["areas", "beds", "kind", "maxPrice", "minPrice", "minProfit", "minUplift", "types"]);
  assert.equal(f.beds, "2");
  assert.equal(f.minProfit, 5000);
  assert.deepEqual(f.areas, ["M"]);
});

test("junk falls back to the default rather than being stored", () => {
  const f = sanitiseFilters({ beds: "99", minPrice: "abc", areas: "ZZZZ", type: "nonsense" });
  assert.equal(f.beds, "any");
  assert.equal(f.minPrice, null);
  assert.deepEqual(f.areas, []);
  assert.deepEqual(f.types, []);
});

test("the search params round-trip through the /deals parser", () => {
  const f = sanitiseFilters({ type: ["r2r"], areas: ["M", "B"], beds: "3", minPrice: "100000", maxPrice: "250000" });
  const q = filtersToSearchParams(f);
  const back = parseDealFilters(Object.fromEntries(new URLSearchParams(q)));
  assert.deepEqual(readStoredFilters(f), f);
  assert.equal(back.beds, "3");
  assert.deepEqual(back.areas, ["M", "B"]);
  assert.equal(back.maxPrice, 250000);
  assert.equal(q.includes("sort"), false);
  assert.equal(filtersToSearchParams(sanitiseFilters({})), "");
});

test("a bad stored row cannot break reading", () => {
  assert.deepEqual(readStoredFilters(null), sanitiseFilters({}));
  assert.deepEqual(readStoredFilters([1, 2]), sanitiseFilters({}));
});

test("summariseFilters is one plain line", () => {
  const f = sanitiseFilters({ type: ["r2r"], areas: ["M"], beds: "2", minProfit: "5000" });
  assert.equal(summariseFilters(f), "Rent-to-rent · Manchester · 2 beds · £5,000+ a year profit");
  assert.equal(summariseFilters(sanitiseFilters({})), "All deal types");
  assert.equal(summariseFilters(sanitiseFilters({ minPrice: "100000", beds: "1", minUplift: "20" })), "All deal types · 1 bed · from £100,000 · 20%+ value gain");
});

test("summariseFilters uses no inside words", () => {
  const text = [
    summariseFilters(sanitiseFilters({ type: ["buy_str", "r2r"], areas: ["M", "B"], beds: "4+", minPrice: "1", maxPrice: "9", minProfit: "1", minUplift: "1" })),
    summariseFilters(sanitiseFilters({})),
  ].join(" ");
  assert.doesNotMatch(text, /\b(?:filters?|params?|uplift|json|null|undefined|kind|query)\b/i);
});
