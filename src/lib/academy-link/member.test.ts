import { test } from "node:test";
import assert from "node:assert/strict";
import { askAcademy } from "./member.ts";

const SECRET = "s".repeat(40);
const T = 1_800_000_000;
const KAT = "27535a454d8a2554b0f3ddb5c4a297778e6574afa15147770e505fc9153165b0";
const base = { secret: SECRET, baseUrl: "https://academy.test", nowSeconds: T };
const answer = { status: "active", email: "a@b.co", first_name: "Ann", email_proved: true };

function fake(status: number, body: unknown, capture?: { init?: RequestInit; url?: string }): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    if (capture) { capture.url = url; capture.init = init; }
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

test("signs exactly as the contract (known-answer vector) and parses a good answer", async () => {
  const cap: { init?: RequestInit; url?: string } = {};
  const r = await askAcademy("u1", { ...base, fetchImpl: fake(200, answer, cap) });
  assert.deepEqual(r, { ok: true, status: "active", tier: "none", websiteBuild: null, stripe: null, email: "a@b.co", firstName: "Ann", emailProved: true });
  assert.equal(cap.url, "https://academy.test/api/internal/intelligence/member");
  assert.equal(cap.init?.body, '{"academy_user_id":"u1"}');
  const h = cap.init?.headers as Record<string, string>;
  assert.equal(h["x-stayful-timestamp"], String(T));
  assert.equal(h["x-stayful-signature"], `t=${T},v1=${KAT}`);
});

test("a hanging academy gives timeout", async () => {
  const hang = ((_u: string, init: RequestInit) =>
    new Promise((_res, rej) => init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("x"), { name: "AbortError" }))))) as unknown as typeof fetch;
  assert.deepEqual(await askAcademy("u1", { ...base, timeoutMs: 20, fetchImpl: hang }), { ok: false, reason: "timeout" });
});

test("401 is bad_signature", async () => {
  assert.deepEqual(await askAcademy("u1", { ...base, fetchImpl: fake(401, { code: "bad_signature" }) }), { ok: false, reason: "bad_signature" });
});

test("5xx is server_error", async () => {
  assert.deepEqual(await askAcademy("u1", { ...base, fetchImpl: fake(503, {}) }), { ok: false, reason: "server_error" });
});

test("malformed JSON or a wrong shape is bad_answer", async () => {
  assert.deepEqual(await askAcademy("u1", { ...base, fetchImpl: fake(200, "not json") }), { ok: false, reason: "bad_answer" });
  assert.deepEqual(await askAcademy("u1", { ...base, fetchImpl: fake(200, { status: "vip", email: null, first_name: null, email_proved: false }) }), { ok: false, reason: "bad_answer" });
});

test("a short secret or missing address is not_configured and nothing is sent", async () => {
  let called = false;
  const f = (async () => { called = true; return new Response("{}"); }) as unknown as typeof fetch;
  assert.deepEqual(await askAcademy("u1", { ...base, secret: "short", fetchImpl: f }), { ok: false, reason: "not_configured" });
  assert.deepEqual(await askAcademy("u1", { ...base, baseUrl: null, fetchImpl: f }), { ok: false, reason: "not_configured" });
  assert.equal(called, false);
});

test("an answer missing email_proved is a bad_answer", async () => {
  assert.deepEqual(await askAcademy("u1", { ...base, fetchImpl: fake(200, { status: "active", email: "a@b.co", first_name: "Ann" }) }), { ok: false, reason: "bad_answer" });
});

test("tier: full, free and lead_buyer pass through; missing or unknown reads as none", async () => {
  for (const tier of ["full", "free", "lead_buyer"] as const) {
    const r = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, tier }) });
    assert.deepEqual(r, { ok: true, status: "active", tier, websiteBuild: null, stripe: null, email: "a@b.co", firstName: "Ann", emailProved: true });
  }
  const none = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, status: "none" }) });
  assert.deepEqual(none, { ok: true, status: "none", tier: "none", websiteBuild: null, stripe: null, email: "a@b.co", firstName: "Ann", emailProved: true });
  const unknown = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, tier: "platinum" }) });
  assert.deepEqual(unknown, { ok: true, status: "active", tier: "none", websiteBuild: null, stripe: null, email: "a@b.co", firstName: "Ann", emailProved: true });
});

test("strict is kept: an unknown extra key still fails the answer (control: tier alone is fine)", async () => {
  assert.deepEqual(await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, tier: "free", extra: 1 }) }), { ok: false, reason: "bad_answer" });
  assert.equal((await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, tier: "free" }) })).ok, true);
});

test("website_build: each value parses; absent or junk is null", async () => {
  for (const v of ["unlocked", "held", "locked"] as const) {
    const r = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, website_build: v }) });
    assert.equal(r.ok && r.websiteBuild, v);
  }
  for (const v of [undefined, null, "open", 5, ""]) {
    const r = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, website_build: v }) });
    assert.ok(r.ok);
    assert.equal(r.ok && r.websiteBuild, null);
  }
});

test("a stripe block is parsed; malformed stripe is ignored and the answer still parses", async () => {
  const good = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, stripe: { account: "acct_1ABC", customer_id: "cus_9Z" } }) });
  assert.deepEqual(good.ok && good.stripe, { account: "acct_1ABC", customerId: "cus_9Z" });
  const nullCust = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, stripe: { account: "acct_1ABC", customer_id: null } }) });
  assert.deepEqual(nullCust.ok && nullCust.stripe, { account: "acct_1ABC", customerId: null });
  for (const bad of [{ account: "pk_x", customer_id: "cus_1" }, { account: "acct_1", customer_id: "card_1" }, { account: "acct_1", customer_id: null, extra: 1 }, "x", 5]) {
    const r = await askAcademy("u1", { ...base, fetchImpl: fake(200, { ...answer, stripe: bad }) });
    assert.equal(r.ok, true);
    assert.equal(r.ok && r.stripe, null);
  }
});
