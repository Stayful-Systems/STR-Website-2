import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifySignature } from "../crm/signature.ts";
import { eligibleFor, proxyListen, voiceFor, type ProxyDeps } from "./proxy.ts";

const SECRET = "s".repeat(40);
const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET, ACADEMY_API_URL: "https://academy.test" };
const NOW = 1_800_000_000;
const PROFILE = "11111111-1111-1111-1111-111111111111";
const REAL = "academy-real-user";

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
      return over.reply ? over.reply() : new Response(JSON.stringify({ text: "show my picks" }), { status: 200 });
    }) as unknown as typeof fetch,
    ...over,
  };
  return { deps, calls };
}
function form(o: { bytes?: number; seconds?: string; type?: string; extra?: Record<string, string> } = {}) {
  const f = new FormData();
  f.append("audio", new Blob([new Uint8Array(o.bytes ?? 4000)], { type: o.type ?? "audio/webm" }), "q");
  if (o.seconds !== "") f.append("seconds", o.seconds ?? "3");
  for (const [k, v] of Object.entries(o.extra ?? {})) f.append(k, v);
  return f;
}

test("allowed: signed forward with the link's academy id, base64 audio, and only {text} back", async () => {
  const { deps, calls } = harness();
  const res = await proxyListen(form(), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { text: "show my picks" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://academy.test/api/internal/stayful-ai/listen");
  const header = calls[0].headers["x-stayful-signature"];
  assert.equal(verifySignature({ secret: SECRET, body: calls[0].body, header, nowSeconds: NOW }).ok, true);
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.academyUserId, REAL);
  assert.equal(sent.site, "intelligence");
  assert.equal(sent.mime, "audio/webm");
  assert.equal(sent.seconds, 3);
  assert.equal(typeof sent.base64, "string");
});

test("a forged academyUserId or site in the form is ignored", async () => {
  const { deps, calls } = harness();
  await proxyListen(form({ extra: { academyUserId: "someone-else", site: "leads" } }), deps);
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.academyUserId, REAL);
  assert.equal(sent.site, "intelligence");
  assert.equal(calls[0].body.includes("someone-else"), false);
});

test("refused without calling the academy: signed out, switch off, not linked", async () => {
  for (const [over, status, code] of [
    [{ profileId: null }, 401, "signed_out"],
    [{ switchOn: async () => false }, 404, "switched_off"],
    [{ findLink: async () => null }, 200, "not_linked"],
  ] as const) {
    const { deps, calls } = harness(over as Partial<ProxyDeps>);
    const res = await proxyListen(form(), deps);
    assert.equal(res.status, status);
    assert.equal((await res.json()).code, code);
    assert.equal(calls.length, 0);
  }
});

test("over 2 MB, over 60 seconds, a wrong type and no audio are refused before anything is forwarded; the limit itself passes", async () => {
  const { deps, calls } = harness();
  assert.equal((await proxyListen(form({ bytes: 2_000_001 }), deps)).status, 413);
  assert.equal((await proxyListen(form({ seconds: "61" }), deps)).status, 413);
  assert.equal((await proxyListen(form({ type: "text/plain" }), deps)).status, 400);
  assert.equal((await proxyListen(new FormData(), deps)).status, 400);
  assert.equal((await proxyListen(null, deps)).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await proxyListen(form({ bytes: 2_000_000, seconds: "60" }), deps)).status, 200);
});

test("the academy's refusal comes back as a code only, never its text", async () => {
  const { deps } = harness({ reply: () => new Response(JSON.stringify({ ok: false, code: "voice_off", detail: "secret words" }), { status: 403 }) });
  const res = await proxyListen(form(), deps);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { ok: false, code: "voice_off" });
  const other = harness({ reply: () => new Response("boom", { status: 500 }) });
  assert.equal((await (await proxyListen(form(), other.deps)).json()).code, "unavailable");
});

test("voice is shown only for an eligible member whose academy answer said voice", async () => {
  const yes = harness({ reply: () => new Response(JSON.stringify({ eligible: true, voice: true }), { status: 200 }) });
  assert.equal(await voiceFor(yes.deps), true);
  const off = harness({ reply: () => new Response(JSON.stringify({ eligible: true, voice: false }), { status: 200 }) });
  assert.equal(await voiceFor(off.deps), false);
  assert.equal(await eligibleFor(off.deps), true);
  const notEligible = harness({ reply: () => new Response(JSON.stringify({ eligible: false, voice: true }), { status: 200 }) });
  assert.equal(await voiceFor(notEligible.deps), false);
});

test("audio is not persisted: the listen path has no storage, table write or log of it", () => {
  for (const f of ["src/app/api/stayful-ai/listen/route.ts", "src/lib/stayful-ai-link/listen.ts"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /\.storage|\.insert\(|\.upsert\(|\.update\(|console\./);
  }
  const proxy = readFileSync("src/lib/stayful-ai-link/proxy.ts", "utf8");
  const listenFn = proxy.slice(proxy.indexOf("export async function proxyListen"));
  assert.doesNotMatch(listenFn, /console\./);
});

test("the panel's microphone shows only with voiceInput and puts words in the box without sending", () => {
  const panel = readFileSync("src/components/intelligence/chat/StayfulAiPanel.tsx", "utf8");
  assert.match(panel, /voiceInput = false/);
  assert.match(panel, /listen\.supported &&/);
  const heard = panel.slice(panel.indexOf("onHeard:"), panel.indexOf("onMessage: setMicNote"));
  assert.match(heard, /setText\(/);
  assert.doesNotMatch(heard, /ask\(|turn\(|tap\(/);
});

test("no Permissions-Policy blocks the microphone in this app", () => {
  const next = readFileSync("next.config.ts", "utf8");
  assert.doesNotMatch(next, /microphone\s*=\s*\(\s*\)/);
});
