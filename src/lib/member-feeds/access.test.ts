import { test } from "node:test";
import assert from "node:assert/strict";
import { decideAccess, feedAccessWith, websiteBuildWith } from "./access.ts";
import type { AcademyAnswer } from "../academy-link/member.ts";

const now = new Date("2026-12-03T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const MIN = 60_000;
const H = 3_600_000;
const ok = (status: "active" | "paused" | "none"): Extract<AcademyAnswer, { ok: true }> => ({ ok: true, status, email: null, firstName: null, emailProved: false });
const fail: AcademyAnswer = { ok: false, reason: "timeout" };

test("no row: none, nothing to write", () => {
  assert.deepEqual(decideAccess({ row: null, now, answer: ok("active") }), { status: "none", websiteBuild: null, tier: "none", write: false });
});

test("fresh cache (5 min) is used and the answer is ignored", () => {
  const row = { member_status: "active", checked_at: ago(5 * MIN) };
  assert.deepEqual(decideAccess({ row, now, answer: ok("none") }), { status: "active", websiteBuild: null, tier: "none", write: false });
});

test("stale cache plus a good answer: the answer wins and is written", () => {
  const row = { member_status: "active", checked_at: ago(11 * MIN) };
  assert.deepEqual(decideAccess({ row, now, answer: ok("paused") }), { status: "paused", websiteBuild: null, tier: "none", write: true });
});

test("stale plus failure inside 24 hours keeps the stored status", () => {
  const row = { member_status: "active", checked_at: ago(23 * H) };
  assert.deepEqual(decideAccess({ row, now, answer: fail }), { status: "active", websiteBuild: null, tier: "none", write: false });
});

test("stale plus failure after 24 hours is none", () => {
  const row = { member_status: "active", checked_at: ago(25 * H) };
  assert.deepEqual(decideAccess({ row, now, answer: fail }), { status: "none", websiteBuild: null, tier: "none", write: false });
  assert.equal(decideAccess({ row: { member_status: "active", checked_at: null }, now, answer: fail }).status, "none");
});

function fakeDb(row: unknown) {
  const updates: unknown[] = [];
  const db = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      update: (v: unknown) => ({ eq: async () => { updates.push(v); return { error: null }; } }),
    }),
  };
  return { db: db as never, updates };
}

test("feedAccessWith asks the academy only when stale, and writes the answer", async () => {
  let asked = 0;
  const ask = async () => { asked++; return ok("paused"); };
  const fresh = fakeDb({ academy_user_id: "a", member_status: "active", checked_at: ago(MIN) });
  assert.equal(await feedAccessWith("p", { db: fresh.db, ask, now }), "active");
  assert.equal(asked, 0);
  const stale = fakeDb({ academy_user_id: "a", member_status: "active", checked_at: ago(30 * MIN) });
  assert.equal(await feedAccessWith("p", { db: stale.db, ask, now }), "paused");
  assert.equal(asked, 1);
  assert.equal(stale.updates.length, 1);
  assert.equal(await feedAccessWith("p", { db: fakeDb(null).db, ask, now }), "none");
});

test("website_build is cached beside member_status: fresh and grace keep it, a good answer replaces it", () => {
  const fresh = { member_status: "active", website_build: "held", checked_at: ago(5 * MIN) };
  assert.equal(decideAccess({ row: fresh, now, answer: { ...ok("active"), websiteBuild: "unlocked" } }).websiteBuild, "held");
  const grace = { member_status: "active", website_build: "locked", checked_at: ago(23 * H) };
  assert.equal(decideAccess({ row: grace, now, answer: fail }).websiteBuild, "locked");
  const stale = { member_status: "active", website_build: "held", checked_at: ago(30 * MIN) };
  assert.deepEqual(decideAccess({ row: stale, now, answer: { ...ok("active"), websiteBuild: "unlocked" } }), { status: "active", websiteBuild: "unlocked", tier: "none", write: true });
  assert.equal(decideAccess({ row: stale, now, answer: ok("active") }).websiteBuild, null);
  assert.equal(decideAccess({ row: { ...stale, checked_at: ago(25 * H) }, now, answer: fail }).websiteBuild, null);
  assert.equal(decideAccess({ row: { ...fresh, website_build: "junk" }, now }).websiteBuild, null);
});

test("the cache write includes website_build, and websiteBuildWith reads it", async () => {
  const stale = fakeDb({ academy_user_id: "a", member_status: "active", website_build: "held", checked_at: ago(30 * MIN) });
  const ask = async () => ({ ...ok("active"), websiteBuild: "unlocked" as const });
  assert.equal(await websiteBuildWith("p", { db: stale.db, ask, now }), "unlocked");
  assert.equal((stale.updates[0] as { website_build: string }).website_build, "unlocked");
  assert.equal(await websiteBuildWith("p", { db: fakeDb(null).db, ask, now }), null);
});
