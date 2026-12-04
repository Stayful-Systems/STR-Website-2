import { test } from "node:test";
import assert from "node:assert/strict";
import { createFeed, deleteFeed, getFeed, listFeeds, mapStoreError, updateFeed } from "./store.ts";
import { sanitiseFilters } from "./filters.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const f = sanitiseFilters({});

function rpcClient(error: { message: string } | null, data: unknown = ID) {
  const calls: { fn: string; args: unknown }[] = [];
  return { calls, db: { rpc: async (fn: string, args: unknown) => { calls.push({ fn, args }); return { data, error }; } } as never };
}

test("errors map to codes", () => {
  assert.equal(mapStoreError({ message: "feed_limit" }), "feed_limit");
  assert.equal(mapStoreError({ message: "not_found" }), "not_found");
  assert.equal(mapStoreError({ message: "boom" }), "failed");
  assert.equal(mapStoreError(null), "failed");
});

test("create: ok returns the id; feed_limit becomes a code", async () => {
  const good = rpcClient(null);
  assert.deepEqual(await createFeed("p", "A", f, good.db), { ok: true, value: ID });
  assert.equal(good.calls[0].fn, "create_member_feed");
  assert.deepEqual(await createFeed("p", "A", f, rpcClient({ message: "feed_limit" }).db), { ok: false, code: "feed_limit" });
});

test("update and delete: not_found becomes a code, and a bad id never reaches the database", async () => {
  assert.deepEqual(await updateFeed("p", ID, "A", f, rpcClient({ message: "not_found" }).db), { ok: false, code: "not_found" });
  assert.deepEqual(await deleteFeed("p", ID, rpcClient({ message: "not_found" }).db), { ok: false, code: "not_found" });
  assert.deepEqual(await deleteFeed("p", ID, rpcClient(null).db), { ok: true });
  const none = rpcClient(null);
  assert.deepEqual(await deleteFeed("p", "nope", none.db), { ok: false, code: "not_found" });
  assert.equal(none.calls.length, 0);
});

function readClient(rows: { id: string; name: string; filters: unknown; created_at: string }[]) {
  const seen: [string, string][] = [];
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.eq = (k: string, v: string) => { seen.push([k, v]); return q; };
  q.order = async () => ({ data: rows, error: null });
  q.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
  return { seen, db: { from: () => q } as never };
}

test("list and get read only the owner's rows", async () => {
  const row = { id: ID, name: "A", filters: { beds: "2", sort: "price" }, created_at: "2026-12-01" };
  const c = readClient([row]);
  const feeds = await listFeeds("owner", c.db);
  assert.equal(feeds[0].filters.beds, "2");
  assert.deepEqual(c.seen[0], ["profile_id", "owner"]);
  const g = readClient([row]);
  assert.equal((await getFeed("owner", ID, g.db))?.name, "A");
  assert.deepEqual(g.seen, [["id", ID], ["profile_id", "owner"]]);
  assert.equal(await getFeed("owner", "not-a-uuid", g.db), null);
  assert.equal(await getFeed("owner", ID, readClient([]).db), null);
});
