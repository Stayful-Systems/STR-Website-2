import { test } from "node:test";
import assert from "node:assert/strict";
import { LANDING, runHandover, safeLanding, type HandoverDeps } from "./handover-flow.ts";

const TOKEN = "secret.jwt.token";
const ctx = { token: TOKEN, hasServiceRole: true, academyUrl: "https://academy.test/", origin: "https://intel.test" };

function make(over: Partial<HandoverDeps> = {}) {
  const calls: string[] = [];
  const deps: HandoverDeps = {
    verify: async () => (calls.push("verify"), { ok: true, sub: "u1", jti: "j1" }),
    claim: async () => (calls.push("claim"), true),
    askAcademy: async () => (calls.push("ask"), { ok: true, status: "active", email: "a@x.co", firstName: "A", emailProved: true }),
    link: async () => (calls.push("link"), { ok: true, profileId: "p1", email: "a@x.co" }),
    signOut: async (o) => void calls.push(`signOut:${o.scope}`),
    signIn: async () => (calls.push("signIn"), true),
    ...over,
  };
  return { deps, calls };
}

test("valid flow: claim before ask, signOut local then signIn, lands on /deals/feeds", async () => {
  const { deps, calls } = make();
  const url = await runHandover(deps, ctx);
  assert.deepEqual(calls, ["verify", "claim", "ask", "link", "signOut:local", "signIn"]);
  assert.equal(url, "https://intel.test/deals/feeds");
  assert.ok(!url.includes(TOKEN));
});

test("failed claim: nothing after it runs, never signs in", async () => {
  const { deps, calls } = make({ claim: async () => (calls.push("claim"), false) });
  const url = await runHandover(deps, ctx);
  assert.deepEqual(calls, ["verify", "claim"]);
  assert.equal(url, "https://academy.test/home?intelligence=expired");
});

test("invalid or expired token: expired redirect, no claim attempt", async () => {
  const { deps, calls } = make({ verify: async () => (calls.push("verify"), { ok: false }) });
  assert.equal(await runHandover(deps, ctx), "https://academy.test/home?intelligence=expired");
  assert.deepEqual(calls, ["verify"]);
});

test("askAcademy failure: expired redirect, no signIn", async () => {
  const { deps, calls } = make({ askAcademy: async () => (calls.push("ask"), { ok: false, reason: "timeout" }) });
  assert.equal(await runHandover(deps, ctx), "https://academy.test/home?intelligence=expired");
  assert.ok(!calls.includes("signIn") && !calls.includes("signOut:local"));
});

test("ACADEMY_URL unset: failures go to /login", async () => {
  const { deps } = make({ verify: async () => ({ ok: false }) });
  assert.equal(await runHandover(deps, { ...ctx, academyUrl: undefined }), "https://intel.test/login");
});

test("not a member goes to /login; sign-in failure and thrown errors go back, token never in the URL", async () => {
  const nm = make({ link: async () => ({ ok: false, reason: "not_member" }) });
  assert.equal(await runHandover(nm.deps, ctx), "https://intel.test/login");
  const si = make({ signIn: async () => false });
  assert.equal(await runHandover(si.deps, ctx), "https://academy.test/home?intelligence=expired");
  const th = make({ askAcademy: async () => { throw new Error(TOKEN); } });
  const url = await runHandover(th.deps, ctx);
  assert.equal(url, "https://academy.test/home?intelligence=expired");
  assert.ok(!url.includes(TOKEN));
});

test("no token or no service role: back, nothing called", async () => {
  const { deps, calls } = make();
  assert.equal(await runHandover(deps, { ...ctx, token: null }), "https://academy.test/home?intelligence=expired");
  assert.equal(await runHandover(deps, { ...ctx, hasServiceRole: false }), "https://academy.test/home?intelligence=expired");
  assert.deepEqual(calls, []);
});

test("needs_proof: prove_email redirect, token spent, no signIn", async () => {
  const { deps, calls } = make({ link: async () => (calls.push("link"), { ok: false, reason: "needs_proof" }) });
  assert.equal(await runHandover(deps, ctx), "https://academy.test/home?intelligence=prove_email");
  assert.deepEqual(calls, ["verify", "claim", "ask", "link"]);
  assert.equal(await runHandover(deps, { ...ctx, academyUrl: undefined }), "https://intel.test/login");
});

test("refused: contact_us redirect, no signIn", async () => {
  const { deps, calls } = make({ link: async () => (calls.push("link"), { ok: false, reason: "refused" }) });
  assert.equal(await runHandover(deps, ctx), "https://academy.test/home?intelligence=contact_us");
  assert.ok(!calls.includes("signIn"));
});

test("signs in with the email the link step returned (the auth user's), not the academy's", async () => {
  let used = "";
  const { deps } = make({
    link: async () => ({ ok: true, profileId: "p1", email: "auth@x.co" }),
    signIn: async (e) => { used = e; return true; },
  });
  await runHandover(deps, ctx);
  assert.equal(used, "auth@x.co");
});

test("reports exactly one outcome code per handover, never the token", async () => {
  const cases: [Partial<HandoverDeps>, string][] = [
    [{}, "ok"],
    [{ verify: async () => ({ ok: false }) }, "bad_token"],
    [{ claim: async () => false }, "claim_failed"],
    [{ askAcademy: async () => ({ ok: false, reason: "bad_signature" }) }, "ask_bad_signature"],
    [{ link: async () => ({ ok: false, reason: "refused" }) }, "link_refused"],
    [{ link: async () => ({ ok: false, reason: "needs_proof" }) }, "link_needs_proof"],
    [{ signIn: async () => false }, "signin_failed"],
    [{ askAcademy: async () => { throw new Error(TOKEN); } }, "error"],
  ];
  for (const [over, want] of cases) {
    const codes: string[] = [];
    const { deps } = make({ ...over, onOutcome: (c) => void codes.push(c) });
    await runHandover(deps, ctx);
    assert.deepEqual(codes, [want]);
    assert.ok(!codes.join(" ").includes(TOKEN));
  }
  const codes: string[] = [];
  const { deps } = make({ onOutcome: (c) => void codes.push(c) });
  await runHandover(deps, { ...ctx, token: null });
  assert.deepEqual(codes, ["not_configured"]);
});

test("a throwing reporter never changes where the member goes", async () => {
  const { deps } = make({ onOutcome: () => { throw new Error("log down"); } });
  assert.equal(await runHandover(deps, ctx), "https://intel.test/deals/feeds");
});

const DEAL = "11111111-2222-4333-8444-555555555555";

test("next: an allowed deal or feed path is where a signed-in member lands", async () => {
  assert.equal(await runHandover(make().deps, { ...ctx, next: `/deals/${DEAL}` }), `https://intel.test/deals/${DEAL}`);
  assert.equal(await runHandover(make().deps, { ...ctx, next: `/deals/feeds/${DEAL}` }), `https://intel.test/deals/feeds/${DEAL}`);
});

test("next: /markets and /deals are allowed, near misses are not", () => {
  assert.equal(safeLanding("/markets"), "/markets");
  assert.equal(safeLanding("/deals"), "/deals");
  assert.equal(safeLanding("/academy/website"), "/academy/website");
  assert.equal(safeLanding("/upgrade"), "/upgrade");
  assert.equal(safeLanding("/academy/domain"), "/academy/domain");
  assert.equal(safeLanding("/academy/domain/x"), LANDING);
  assert.equal(safeLanding("/academy/domain?x=1"), LANDING);
  assert.equal(safeLanding("/academy/website/x"), LANDING);
  assert.equal(safeLanding("/upgrade/x"), LANDING);
  for (const bad of ["/markets/X", "/marketsx", "//evil.com", "/deals?x=1", "/deals/", "https://evil.com"]) {
    assert.equal(safeLanding(bad), LANDING, bad);
  }
});

test("next: letting-agent landings are allowed, near misses are not", () => {
  for (const ok of ["/deals?type=r2r&areas=NG", "/deals?type=r2r&areas=G", "/markets/nottingham", "/markets/outer-hebrides", "/markets/nottingham?district=NG7", "/markets/london?district=SW11", "/markets/london?district=EC1A", "/estimate"]) {
    assert.equal(safeLanding(ok), ok, ok);
  }
  for (const bad of [
    "/estimate?x=1", "/estimate/", "/deals?type=r2r&areas=ng", "/deals?type=r2r&areas=NGX", "/deals?type=r2r&areas=NG&x=1", "/deals?type=r2r&areas=", "/deals?areas=NG&type=r2r",
    "/deals?type=r2r&areas=N1", "//evil.com", "//evil.com/markets/nottingham", "https://evil.com/markets/nottingham",
    "/markets/../admin", "/markets/Nottingham", "/markets/nottingham/", "/markets/nottingham?x=1", "/markets/nottingham?district=ng7",
    "/markets/nottingham?district=NG7&x=1", "/markets/nottingham?district=NGG7", "/markets/nottingham?district=N", "/markets/-x", "/markets/a--b",
  ]) {
    assert.equal(safeLanding(bad), LANDING, bad);
  }
});

test("next: anything else lands on the feeds page, never another site", () => {
  for (const bad of [null, undefined, "", "/", "https://evil.test/deals/" + DEAL, "//evil.test", `/deals/${DEAL}/../../admin`, `/deals/${DEAL}?x=1`, "/admin", `/deals/not-a-uuid`, `/\\evil.test`]) {
    assert.equal(safeLanding(bad), LANDING, String(bad));
  }
  assert.equal(safeLanding(`/deals/${DEAL}`), `/deals/${DEAL}`);
});

test("next is ignored when the handover fails: still goes back to the academy", async () => {
  const { deps } = make({ verify: async () => ({ ok: false }) });
  const url = await runHandover(deps, { ...ctx, next: `/deals/${DEAL}` });
  assert.equal(url, "https://academy.test/home?intelligence=expired");
});
