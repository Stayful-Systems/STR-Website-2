import { test } from "node:test";
import assert from "node:assert/strict";
import { openAndLog, openSucceeded, redirectUrlOf } from "./unlock-log.ts";

const redirect = (url: string) => Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` });
const ID = "11111111-1111-1111-1111-111111111111";

test("openSucceeded: only a non-failure landing counts", () => {
  assert.equal(openSucceeded(`/deals/${ID}?msg=opened`), true);
  assert.equal(openSucceeded(`/deals/${ID}`), true);
  assert.equal(openSucceeded("/my-deals?msg=stage_failed"), true);
  assert.equal(openSucceeded(`/deals/${ID}?msg=insufficient_credit&need=5&have=0`), false);
  assert.equal(openSucceeded(`/deals/${ID}?msg=failed`), false);
  assert.equal(openSucceeded("/deals?msg=missing"), false);
  assert.equal(openSucceeded("/login?redirect=/deals"), false);
  assert.equal(openSucceeded(null), false);
  assert.equal(redirectUrlOf(new Error("boom")), null);
});

async function run(open: () => Promise<void>, log: () => Promise<void>) {
  let logged = 0;
  let out: unknown = "returned";
  try { await openAndLog(open, async () => { logged++; await log(); }); } catch (e) { out = e; }
  return { logged, out };
}

test("success: logs once and rethrows the original redirect", async () => {
  const err = redirect(`/deals/${ID}?msg=opened`);
  const r = await run(async () => { throw err; }, async () => {});
  assert.equal(r.logged, 1);
  assert.equal(r.out, err);
});

test("already open (plain landing) also logs once", async () => {
  const r = await run(async () => { throw redirect(`/deals/${ID}`); }, async () => {});
  assert.equal(r.logged, 1);
});

test("insufficient credit / failure: no log, original redirect", async () => {
  for (const u of [`/deals/${ID}?msg=insufficient_credit&need=1&have=0`, `/deals/${ID}?msg=failed`]) {
    const err = redirect(u);
    const r = await run(async () => { throw err; }, async () => {});
    assert.equal(r.logged, 0);
    assert.equal(r.out, err);
  }
});

test("a non-redirect error is rethrown and nothing is logged", async () => {
  const err = new Error("db down");
  const r = await run(async () => { throw err; }, async () => {});
  assert.equal(r.logged, 0);
  assert.equal(r.out, err);
});

test("log throws: the original result is unchanged", async () => {
  const err = redirect(`/deals/${ID}?msg=opened`);
  const r = await run(async () => { throw err; }, async () => { throw new Error("insert failed"); });
  assert.equal(r.logged, 1);
  assert.equal(r.out, err);
});

test("insertUnlockEvent: a duplicate (23505) is silent and the result is unchanged; other errors throw", async () => {
  const { insertUnlockEvent } = await import("./unlock-log.ts");
  const mk = (error: { code?: string; message: string } | null) => ({ from: () => ({ insert: async () => ({ error }) }) });
  const row = { profileId: "p", feedId: "f", dealId: ID };
  assert.equal(await insertUnlockEvent(mk(null), row), undefined);
  assert.equal(await insertUnlockEvent(mk({ code: "23505", message: "duplicate key" }), row), undefined);
  await assert.rejects(() => insertUnlockEvent(mk({ code: "42501", message: "denied" }), row), /denied/);
  // end to end: a second success for the same feed+deal rethrows the same redirect and does not throw from the log
  const err = redirect(`/deals/${ID}?msg=opened`);
  const r = await run(async () => { throw err; }, async () => insertUnlockEvent(mk({ code: "23505", message: "dup" }), row));
  assert.equal(r.out, err);
});
