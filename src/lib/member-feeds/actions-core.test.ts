import { test } from "node:test";
import assert from "node:assert/strict";
import { createFeedWith, deleteFeedWith, editFeedWith, renameFeedWith, updateFeedFiltersWith, type FeedDeps } from "./actions-core.ts";
import { sanitiseFilters } from "./filters.ts";
import type { MemberStatus } from "../academy-link/member.ts";

const ID = "11111111-1111-4111-8111-111111111111";

function deps(status: MemberStatus, over: Partial<FeedDeps> = {}) {
  const calls: string[] = [];
  const d: FeedDeps = {
    access: async () => status,
    getFeed: async () => ({ id: ID, name: "A", filters: sanitiseFilters({ beds: "2" }), createdAt: "" }),
    create: async () => { calls.push("create"); return { ok: true, value: ID }; },
    update: async () => { calls.push("update"); return { ok: true }; },
    remove: async () => { calls.push("remove"); return { ok: true }; },
    revalidate: () => { calls.push("revalidate"); },
    ...over,
  };
  return { d, calls };
}

test("a member can create, and the page is revalidated", async () => {
  const { d, calls } = deps("active");
  assert.deepEqual(await createFeedWith(d, "p", " My feed ", { beds: "2" }), { ok: true, id: ID });
  assert.deepEqual(calls, ["create", "revalidate"]);
});

test("non-members (paused or none) are refused by every action and nothing is written", async () => {
  for (const s of ["paused", "none"] as const) {
    const { d, calls } = deps(s);
    assert.deepEqual(await createFeedWith(d, "p", "A", {}), { code: "not_member" });
    assert.deepEqual(await renameFeedWith(d, "p", ID, "B"), { code: "not_member" });
    assert.deepEqual(await updateFeedFiltersWith(d, "p", ID, {}), { code: "not_member" });
    assert.deepEqual(await deleteFeedWith(d, "p", ID), { code: "not_member" });
    assert.deepEqual(calls, []);
  }
});

test("a 4th feed is refused with feed_limit and nothing is revalidated", async () => {
  const { d, calls } = deps("active", { create: async () => ({ ok: false, code: "feed_limit" }) });
  assert.deepEqual(await createFeedWith(d, "p", "Fourth", {}), { code: "feed_limit" });
  assert.deepEqual(calls, []);
});

test("a bad name is refused before the store is called", async () => {
  const { d, calls } = deps("active");
  assert.deepEqual(await createFeedWith(d, "p", "   ", {}), { code: "bad_name" });
  assert.deepEqual(await renameFeedWith(d, "p", ID, "x".repeat(61)), { code: "bad_name" });
  assert.deepEqual(calls, []);
});

test("rename and edit keep the other half, and another member's feed is not_found", async () => {
  let seen: unknown[] = [];
  const { d } = deps("active", { update: async (...a) => { seen = a; return { ok: true }; } });
  await renameFeedWith(d, "p", ID, "New");
  assert.equal((seen[3] as { beds: string }).beds, "2");
  await updateFeedFiltersWith(d, "p", ID, { beds: "3" });
  assert.equal(seen[2], "A");
  const other = deps("active", { getFeed: async () => null });
  assert.deepEqual(await renameFeedWith(other.d, "p", ID, "x"), { code: "not_found" });
  assert.deepEqual(await updateFeedFiltersWith(other.d, "p", ID, {}), { code: "not_found" });
});

test("a thrown error becomes a code, never an exception", async () => {
  const { d } = deps("active", { remove: async () => { throw new Error("db down"); } });
  assert.deepEqual(await deleteFeedWith(d, "p", ID), { code: "failed" });
});

test("edit renames and replaces the filters in one write; bad name, other member and non-member are refused", async () => {
  let seen: unknown[] = [];
  const { d, calls } = deps("active", { update: async (...a) => { seen = a; calls.push("update"); return { ok: true }; } });
  assert.deepEqual(await editFeedWith(d, "p", ID, " Leeds ", { beds: "3" }), { ok: true });
  assert.equal(seen[2], "Leeds");
  assert.equal((seen[3] as { beds: string }).beds, "3");
  assert.deepEqual(calls, ["update", "revalidate"]);
  assert.deepEqual(await editFeedWith(d, "p", ID, "", {}), { code: "bad_name" });
  assert.deepEqual(await editFeedWith(deps("active", { getFeed: async () => null }).d, "p", ID, "A", {}), { code: "not_found" });
  const paused = deps("paused");
  assert.deepEqual(await editFeedWith(paused.d, "p", ID, "A", {}), { code: "not_member" });
  assert.deepEqual(paused.calls, []);
});
