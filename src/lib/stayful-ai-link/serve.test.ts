import test from "node:test";
import assert from "node:assert/strict";
import { serveAi } from "./serve.ts";
import type { AiDeps } from "./core.ts";
import { signatureHeader, SIGNATURE_HEADER } from "../crm/signature.ts";

const SECRET = "s".repeat(40);
const ACADEMY = "aaaaaaaa-1111-4111-8111-111111111111";
const NOW = 1_800_000_000;

let touched = 0;
const deps = (): AiDeps => {
  touched += 1;
  return {
    findOwner: async () => null,
    read: async () => ({ ok: true }),
    act: async () => ({ ok: true, code: "done", summary: "" }),
    undo: async () => ({ ok: true, code: "undone" }),
    reportPrice: async () => null,
    claim: async () => ({ kind: "new" }),
    finish: async () => undefined,
  };
};

function req(body: string, header: string | null): Request {
  return new Request("https://example.test/api/internal/academy/ai/read", { method: "POST", body, headers: header ? { [SIGNATURE_HEADER]: header } : {} });
}

test("secret unset or short: 404 with no body, for all three kinds", async () => {
  for (const kind of ["read", "act", "undo"] as const) {
    const res = await serveAi(kind, req("{}", signatureHeader(SECRET, "{}", NOW)), deps, { env: {}, nowSeconds: NOW });
    assert.equal(res.status, 404);
    const short = await serveAi(kind, req("{}", null), deps, { env: { ACADEMY_INTELLIGENCE_SECRET: "short" }, nowSeconds: NOW });
    assert.equal(short.status, 404);
  }
  assert.equal(touched, 0);
});

test("unsigned, wrongly signed and stale requests: 401 and nothing is touched", async () => {
  const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET };
  const body = JSON.stringify({ academyUserId: ACADEMY, read: "profile" });
  assert.equal((await serveAi("read", req(body, null), deps, { env, nowSeconds: NOW })).status, 401);
  assert.equal((await serveAi("read", req(body, signatureHeader("x".repeat(40), body, NOW)), deps, { env, nowSeconds: NOW })).status, 401);
  assert.equal((await serveAi("read", req(body, signatureHeader(SECRET, body, NOW - 1000)), deps, { env, nowSeconds: NOW })).status, 401);
  assert.equal(touched, 0);
});

test("a correctly signed request is served (and the secret is the academy's, not the lead database's)", async () => {
  const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET, SI_LEAD_PUSH_SECRET: "q".repeat(40) };
  const body = JSON.stringify({ academyUserId: ACADEMY, read: "profile" });
  const ok = await serveAi("read", req(body, signatureHeader(SECRET, body, NOW)), deps, { env, nowSeconds: NOW });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: false, code: "not_linked" });
  assert.equal((await serveAi("read", req(body, signatureHeader("q".repeat(40), body, NOW)), deps, { env, nowSeconds: NOW })).status, 401);
  const noRole = await serveAi("read", req(body, signatureHeader(SECRET, body, NOW)), deps, { env, nowSeconds: NOW, ready: () => false });
  assert.equal(noRole.status, 503);
});

test("a signed but malformed body is a 400", async () => {
  const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET };
  const body = JSON.stringify({ nope: true });
  const res = await serveAi("act", req(body, signatureHeader(SECRET, body, NOW)), deps, { env, nowSeconds: NOW });
  assert.equal(res.status, 400);
});

test("source: every log line in this folder carries an error name or a code, never a message or a body", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dir = new URL(".", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts"))) {
    for (const line of readFileSync(new URL(f, dir), "utf8").split("\n").filter((l) => /console\.(log|warn|error|info)\(/.test(l))) {
      assert.match(line, /err instanceof Error \? err\.name : 'unknown'/, `${f}: ${line.trim()}`);
    }
  }
});
