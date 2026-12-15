import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshAcademyLinks, type RefreshDeps } from "./refresh.ts";
import { stripeColumns } from "./stripe-columns.ts";
import type { AcademyAnswer } from "./member.ts";

const ok = (status: "active" | "paused" | "none", stripe: { account: string | null; customerId: string | null } | null): AcademyAnswer => ({ ok: true, status, stripe, email: null, firstName: null, emailProved: false });

test("stripeColumns keeps ids only for an active membership with a stripe block", () => {
  assert.deepEqual(stripeColumns("active", { account: "acct_1", customerId: "cus_1" }), { stripe_account: "acct_1", stripe_customer_id: "cus_1" });
  assert.deepEqual(stripeColumns("none", { account: "acct_1", customerId: "cus_1" }), { stripe_account: null, stripe_customer_id: null });
  assert.deepEqual(stripeColumns("paused", { account: "acct_1", customerId: "cus_1" }), { stripe_account: null, stripe_customer_id: null });
  assert.deepEqual(stripeColumns("active", null), { stripe_account: null, stripe_customer_id: null });
  assert.deepEqual(stripeColumns("active", undefined), { stripe_account: null, stripe_customer_id: null });
});

function deps(answers: Record<string, AcademyAnswer>, writes: [string, Record<string, unknown>][]): RefreshDeps {
  return {
    listLinks: async () => Object.keys(answers).map((academyUserId) => ({ academyUserId })),
    ask: async (id) => answers[id],
    write: async (id, cols) => { writes.push([id, cols]); return id !== "w"; },
    now: () => "T",
  };
}

test("dry run counts links and writes and asks nothing", async () => {
  const writes: [string, Record<string, unknown>][] = [];
  const r = await refreshAcademyLinks(deps({ a: ok("active", null), b: ok("none", null) }, writes), { dry: true });
  assert.equal(r.links, 2);
  assert.equal(r.asked, 0);
  assert.equal(writes.length, 0);
});

test("live run writes stripe ids for active, nulls for ended, counts failures, never touches deal_pm_id", async () => {
  const writes: [string, Record<string, unknown>][] = [];
  const r = await refreshAcademyLinks(
    deps({ a: ok("active", { account: "acct_1", customerId: "cus_1" }), b: ok("none", { account: "acct_1", customerId: "cus_2" }), c: { ok: false, reason: "timeout" }, w: ok("active", null) }, writes),
    { dry: false },
  );
  assert.deepEqual({ asked: r.asked, updated: r.updated, withStripe: r.withStripe, failed: r.failed }, { asked: 4, updated: 2, withStripe: 1, failed: 2 });
  assert.deepEqual(r.failures, { timeout: 1, write_failed: 1 });
  assert.deepEqual(writes[0], ["a", { member_status: "active", stripe_account: "acct_1", stripe_customer_id: "cus_1", checked_at: "T" }]);
  assert.deepEqual(writes[1], ["b", { member_status: "none", stripe_account: null, stripe_customer_id: null, checked_at: "T" }]);
  assert.ok(writes.every(([, c]) => !("deal_pm_id" in c)));
});
