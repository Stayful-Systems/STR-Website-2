import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifySignature } from "../crm/signature.ts";
import { eligibleFor, parseTurnInput, proxyEligible, proxyTurn, type ProxyDeps } from "./proxy.ts";
import { STAYFUL_AI_SWITCH_KEY, stayfulAiOn } from "./settings.ts";

const SECRET = "s".repeat(40);
const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET, ACADEMY_API_URL: "https://academy.test" };
const NOW = 1_800_000_000;
const PROFILE = "11111111-1111-1111-1111-111111111111";
const REAL = "academy-real-user";
const page = { path: "/deals/abc123" };

interface Call { url: string; headers: Record<string, string>; body: string }
function harness(over: Partial<ProxyDeps> & { reply?: () => Response } = {}) {
  const calls: Call[] = [];
  const deps: ProxyDeps = {
    profileId: PROFILE,
    findLink: async () => REAL,
    switchOn: async () => true,
    env,
    nowSeconds: NOW,
    cache: new Map(),
    fetchImpl: (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
      return over.reply ? over.reply() : new Response('{"type":"text","delta":"hi"}\n{"type":"done"}\n', { status: 200 });
    }) as unknown as typeof fetch,
    ...over,
  };
  return { deps, calls };
}

test("a forged academyUserId in the body is ignored: only the link row's id is sent", async () => {
  const { deps, calls } = harness();
  const res = await proxyTurn({ academyUserId: "someone-else", page, message: "hello", app: "x" }, deps);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.academyUserId, REAL);
  assert.equal(sent.site, "intelligence");
  assert.equal(sent.app, undefined);
  assert.equal(calls[0].body.includes("someone-else"), false);
  assert.equal(calls[0].url, "https://academy.test/api/internal/stayful-ai/turn");
});

test("the forward is signed (t=,v1= over `${t}.${body}`) and the stream comes back unchanged", async () => {
  const { deps, calls } = harness();
  const res = await proxyTurn({ page, message: "hello" }, deps);
  const header = calls[0].headers["x-stayful-signature"];
  assert.match(header, /^t=\d+,v1=[0-9a-f]{64}$/);
  assert.equal(verifySignature({ secret: SECRET, body: calls[0].body, header, nowSeconds: NOW }).ok, true);
  assert.equal(await res.text(), '{"type":"text","delta":"hi"}\n{"type":"done"}\n');
  assert.match(res.headers.get("content-type") ?? "", /ndjson/);
});

test("an unlinked member gets not_linked and the academy is never called", async () => {
  const { deps, calls } = harness({ findLink: async () => null });
  const res = await proxyTurn({ page, message: "hello" }, deps);
  assert.deepEqual(await res.json(), { ok: false, code: "not_linked" });
  assert.equal(calls.length, 0);
  assert.equal(await eligibleFor(deps), false);
  assert.equal(calls.length, 0);
});

test("switch off: no academy call, not eligible (so the header stays HeaderEyeChat)", async () => {
  const { deps, calls } = harness({ switchOn: async () => false });
  assert.equal((await proxyTurn({ page, message: "hello" }, deps)).status, 404);
  assert.equal(await eligibleFor(deps), false);
  assert.deepEqual(await (await proxyEligible(deps)).json(), { ok: true, eligible: false });
  assert.equal(calls.length, 0);
  const src = readFileSync(new URL("../../components/intelligence/HeaderEyeLink.tsx", import.meta.url), "utf8");
  assert.match(src, /if \(aiPanel\) return <StayfulAiPanel/);
  assert.match(src, /if \(chat\) return <HeaderEyeChat/);
});

test("signed out is 401 with no academy call; a bad body is 400", async () => {
  const { deps, calls } = harness({ profileId: null });
  assert.equal((await proxyTurn({ page, message: "hi" }, deps)).status, 401);
  assert.equal((await proxyTurn({ nope: 1 }, harness().deps)).status, 400);
  assert.equal(calls.length, 0);
});

test("an academy failure is a plain 502 unavailable, with no body leaked", async () => {
  const { deps } = harness({ reply: () => new Response("secret detail", { status: 500 }) });
  const res = await proxyTurn({ page, message: "hi" }, deps);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { ok: false, code: "unavailable" });
});

test("eligibility is cached 10 minutes, and a failure is not cached", async () => {
  const cache = new Map();
  const a = harness({ cache, nowMs: 1000, reply: () => Response.json({ eligible: true, voice: false, screenshots: false }) });
  assert.equal(await eligibleFor(a.deps), true);
  assert.equal(await eligibleFor({ ...a.deps, nowMs: 1000 + 9 * 60_000 }), true);
  assert.equal(a.calls.length, 1);
  assert.equal(await eligibleFor({ ...a.deps, nowMs: 1000 + 11 * 60_000 }), true);
  assert.equal(a.calls.length, 2);
  const b = harness({ reply: () => new Response("x", { status: 500 }) });
  assert.equal(await eligibleFor(b.deps), false);
  assert.equal(b.deps.cache?.size, 0);
  const c = harness({ reply: () => Response.json({ eligible: "yes" }) });
  assert.equal(await eligibleFor(c.deps), false);
});

test("no secret: nothing is sent", async () => {
  const { deps, calls } = harness({ env: {} });
  assert.equal((await proxyTurn({ page, message: "hi" }, deps)).status, 502);
  assert.equal(calls.length, 0);
});

test("parseTurnInput: exactly one of message / confirm / undo, a same-site path, closed fields", () => {
  assert.ok(parseTurnInput({ page, confirm: { token: "t" } })?.confirm);
  assert.equal(parseTurnInput({ page, message: "a", confirm: { token: "t" } }), null);
  assert.equal(parseTurnInput({ page }), null);
  assert.equal(parseTurnInput({ page: { path: "//evil.test" }, message: "a" }), null);
  assert.equal(parseTurnInput({ page: { path: "/x", dealId: "a b" }, message: "a" }), null);
  assert.equal(parseTurnInput({ page, message: "x".repeat(2001) }), null);
  assert.equal("academyUserId" in (parseTurnInput({ academyUserId: "z", page, message: "a" }) ?? {}), false);
});

test("the switch reads OFF unless a true row exists, and the schema seeds it OFF", () => {
  assert.equal(stayfulAiOn([]), false);
  assert.equal(stayfulAiOn(null), false);
  assert.equal(stayfulAiOn([{ key: STAYFUL_AI_SWITCH_KEY, value: "garbage" }]), false);
  assert.equal(stayfulAiOn([{ key: STAYFUL_AI_SWITCH_KEY, value: true }]), true);
  const schema = readFileSync(new URL("../../../supabase/schema.sql", import.meta.url), "utf8");
  assert.match(schema, /\('stayful_ai_on_intelligence', 'false'::jsonb\)/);
});

test("routes: maxDuration 60 and the id comes from the session, not the body", () => {
  const turn = readFileSync(new URL("../../app/api/stayful-ai/turn/route.ts", import.meta.url), "utf8");
  assert.match(turn, /maxDuration = 60/);
  assert.equal(/academyUserId/.test(turn), false);
  assert.match(readFileSync(new URL("../../app/api/stayful-ai/eligible/route.ts", import.meta.url), "utf8"), /maxDuration = 60/);
});

test("parseTurnInput: a confirm token the length the academy really signs (review finding, Batch 22)", () => {
  // The academy's card token: base64url of {userId, app, action, argsHash, idempotencyKey, exp}, a dot, a 43-character signature.
  const payload = { userId: "11111111-2222-4333-8444-555555555555", app: "intelligence", action: "run_report", argsHash: "a".repeat(64), idempotencyKey: "66666666-7777-4888-9999-000000000000", exp: 1797420000 };
  const token = `${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${"s".repeat(43)}`;
  assert.ok(token.length > 300);
  assert.equal(parseTurnInput({ page, confirm: { token } })?.confirm?.token, token);
  assert.equal(parseTurnInput({ page, undo: { token } })?.undo?.token, token);
  assert.equal(parseTurnInput({ page, confirm: { token: "x".repeat(2001) } }), null);
});
