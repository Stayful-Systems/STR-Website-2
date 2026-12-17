import test from "node:test";
import assert from "node:assert/strict";
import { handleAct, handleRead, handleUndo, undoCodeFor, type ActAnswer, type AiDeps, type Claim, type StepSnap } from "./core.ts";

const ACADEMY = "aaaaaaaa-1111-4111-8111-111111111111";
const OWNER = "bbbbbbbb-2222-4222-8222-222222222222";
const DEAL = "cccccccc-3333-4333-8333-333333333333";
const HOURS = 24;
const T0 = new Date("2026-12-01T10:00:00Z");

interface World {
  stage: string | null;
  steps: StepSnap[];
  now: Date;
  runs: number;
  charged: number;
  acts: Map<string, ActAnswer | "running">;
}

/** A small stand-in for si-actions: keep writes a step with its undo state; undo puts it back only if nothing moved since. */
function world(over: Partial<AiDeps> = {}): { w: World; deps: AiDeps } {
  const w: World = { stage: null, steps: [], now: T0, runs: 0, charged: 0, acts: new Map() };
  const deps: AiDeps = {
    findOwner: async (id) => (id === ACADEMY ? OWNER : null),
    read: async (_o, name) => ({ ok: true, data: { name } }),
    act: async (_o, action) => {
      w.runs += 1;
      if (action === "run_report") {
        w.charged += 1;
        return { ok: true, code: "running", summary: "Started the full report." };
      }
      w.stage = action === "keep" ? "watching" : "passed";
      w.steps = [{ action: action as "keep", status: "done", finished_at: w.now.toISOString(), undone_at: null, before: null }];
      return { ok: true, code: "done", summary: "Kept it.", undoToken: "tok-1" };
    },
    undo: async (_o, token) => {
      if (token !== "tok-1") return { ok: false, code: "not_undoable" };
      const before = w.steps.map((s) => ({ ...s }));
      const step = w.steps[0];
      // si-actions puts it back only while the stage is as the step left it.
      const open = step && !step.undone_at && w.stage === "watching" && w.now.getTime() - T0.getTime() <= HOURS * 3_600_000;
      if (open) {
        w.stage = null;
        step.undone_at = w.now.toISOString();
      }
      const code = undoCodeFor(before, w.steps, w.now, HOURS);
      return { ok: code === "undone", code };
    },
    reportPrice: async () => ({ reportPrice: "2 credits", reportPricePence: null }),
    claim: async (o, key): Promise<Claim> => {
      const k = `${o}:${key}`;
      const had = w.acts.get(k);
      if (had === undefined) {
        w.acts.set(k, "running");
        return { kind: "new" };
      }
      return had === "running" ? { kind: "running" } : { kind: "done", result: had };
    },
    finish: async (o, key, result) => void w.acts.set(`${o}:${key}`, result),
    ...over,
  };
  return { w, deps };
}

const actBody = (action: string, key: string, args: unknown = { dealId: DEAL }) => ({ academyUserId: ACADEMY, action, idempotencyKey: key, args });

test("unlinked: read, act and undo all answer not_linked and nothing runs", async () => {
  const { w, deps } = world();
  const who = "dddddddd-4444-4444-8444-444444444444";
  assert.deepEqual((await handleRead({ academyUserId: who, read: "profile" }, deps)).body, { ok: false, code: "not_linked" });
  const act = (await handleAct({ ...actBody("keep", "k1"), academyUserId: who }, deps)).body as ActAnswer;
  assert.equal(act.code, "not_linked");
  assert.deepEqual((await handleUndo({ academyUserId: who, undoToken: "tok-1" }, deps)).body, { ok: false, code: "not_linked" });
  assert.equal(w.runs, 0);
});

test("a linked member reads the five allowed reads; an unknown read is refused", async () => {
  const { deps } = world();
  for (const name of ["profile", "picks", "deals", "credit"]) assert.equal((await handleRead({ academyUserId: ACADEMY, read: name }, deps)).body.ok, true);
  assert.equal((await handleRead({ academyUserId: ACADEMY, read: "deal_facts", args: { dealId: DEAL } }, deps)).body.ok, true);
  assert.deepEqual((await handleRead({ academyUserId: ACADEMY, read: "delete_everything" }, deps)).body, { ok: false, code: "unknown_read" });
  assert.deepEqual((await handleRead({ academyUserId: ACADEMY, read: "deal_facts", args: { dealId: "nope" } }, deps)).body, { ok: false, code: "bad_args" });
  assert.equal((await handleRead({ read: "profile" }, deps)).status, 400);
});

test("act refuses an unknown action and a missing idempotency key, running nothing", async () => {
  const { w, deps } = world();
  assert.equal(((await handleAct(actBody("topup", "k"), deps)).body as ActAnswer).code, "unknown_action");
  assert.equal(((await handleAct(actBody("stage_move", "k", { dealId: DEAL, stage: "nope" }), deps)).body as ActAnswer).code, "bad_args");
  assert.equal((await handleAct({ academyUserId: ACADEMY, action: "keep", args: { dealId: DEAL } }, deps)).status, 400);
  assert.equal(w.runs, 0);
});

test("keep then undo puts it back; undo again is already_undone", async () => {
  const { w, deps } = world();
  const kept = (await handleAct(actBody("keep", "k1"), deps)).body as ActAnswer;
  assert.equal(kept.code, "done");
  assert.equal(kept.undoToken, "tok-1");
  assert.equal(w.stage, "watching");
  assert.deepEqual((await handleUndo({ academyUserId: ACADEMY, undoToken: "tok-1" }, deps)).body, { ok: true, code: "undone" });
  assert.equal(w.stage, null);
  assert.deepEqual((await handleUndo({ academyUserId: ACADEMY, undoToken: "tok-1" }, deps)).body, { ok: false, code: "already_undone" });
});

test("a change after keep makes undo changed_since, and leaves the later change alone", async () => {
  const { w, deps } = world();
  await handleAct(actBody("keep", "k1"), deps);
  w.stage = "viewing";
  assert.deepEqual((await handleUndo({ academyUserId: ACADEMY, undoToken: "tok-1" }, deps)).body, { ok: false, code: "changed_since" });
  assert.equal(w.stage, "viewing");
});

test("past the window undo is too_late; an unknown token is not_undoable", async () => {
  const { w, deps } = world();
  await handleAct(actBody("keep", "k1"), deps);
  w.now = new Date(T0.getTime() + 25 * 3_600_000);
  assert.deepEqual((await handleUndo({ academyUserId: ACADEMY, undoToken: "tok-1" }, deps)).body, { ok: false, code: "too_late" });
  assert.deepEqual((await handleUndo({ academyUserId: ACADEMY, undoToken: "other" }, deps)).body, { ok: false, code: "not_undoable" });
});

test("undoCodeFor: a charged step alone is not_undoable", () => {
  const s: StepSnap[] = [{ action: "full_analysis", status: "done", finished_at: T0.toISOString(), undone_at: null, before: null }];
  assert.equal(undoCodeFor(s, s, T0, HOURS), "not_undoable");
  assert.equal(undoCodeFor([], [], T0, HOURS), "not_undoable");
});

test("the same idempotency key twice runs once and returns the first answer", async () => {
  const { w, deps } = world();
  const first = (await handleAct(actBody("keep", "same"), deps)).body;
  const again = (await handleAct(actBody("keep", "same"), deps)).body;
  assert.deepEqual(again, first);
  assert.equal(w.runs, 1);
  await handleAct(actBody("keep", "other"), deps);
  assert.equal(w.runs, 2);
});

test("a report sent twice with one key is charged once; a key still running answers in_progress", async () => {
  const { w, deps } = world();
  const a = (await handleAct(actBody("run_report", "r1"), deps)).body as ActAnswer;
  const b = (await handleAct(actBody("run_report", "r1"), deps)).body as ActAnswer;
  assert.deepEqual(b, a);
  assert.equal(w.charged, 1);
  const { deps: busy } = world({ claim: async () => ({ kind: "running" }) });
  assert.equal(((await handleAct(actBody("run_report", "r2"), busy)).body as ActAnswer).code, "in_progress");
});

test("an act that throws is stored as failed and never runs again under that key; the log holds no lead text", async () => {
  const ADDRESS = "14 Acacia Avenue, Leeds LS6 1AB";
  let calls = 0;
  const { deps, w } = world({
    act: async () => {
      calls += 1;
      throw new Error(`could not open ${ADDRESS}`);
    },
  });
  const logged: string[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
  try {
    const r = (await handleAct(actBody("run_report", "boom"), deps)).body as ActAnswer;
    const again = (await handleAct(actBody("run_report", "boom"), deps)).body as ActAnswer;
    assert.equal(r.code, "failed");
    assert.deepEqual(again, r);
    assert.equal(calls, 1);
    assert.equal(w.acts.size, 1);
    const readFail = await handleRead({ academyUserId: ACADEMY, read: "profile" }, { ...deps, read: async () => { throw new Error(ADDRESS); } });
    assert.deepEqual(readFail.body, { ok: false, code: "unavailable" });
  } finally {
    console.error = orig;
  }
  assert.ok(logged.length >= 2);
  assert.ok(logged.every((l) => !l.includes("Acacia") && !l.includes("LS6")), "a log line carried the address");
});

test("deal_facts carries reportPrice and reportPricePence; other reads do not", async () => {
  const card = world({ reportPrice: async () => ({ reportPrice: "£3.50 + VAT (£4.20)", reportPricePence: 420 }) });
  const r = (await handleRead({ academyUserId: ACADEMY, read: "deal_facts", args: { dealId: DEAL } }, card.deps)).body;
  assert.deepEqual(r.data, { name: "deal_facts", reportPrice: "£3.50 + VAT (£4.20)", reportPricePence: 420 });
  const credit = world();
  const c = (await handleRead({ academyUserId: ACADEMY, read: "deal_facts", args: { dealId: DEAL } }, credit.deps)).body;
  assert.deepEqual(c.data, { name: "deal_facts", reportPrice: "2 credits", reportPricePence: null });
  assert.deepEqual((await handleRead({ academyUserId: ACADEMY, read: "credit" }, credit.deps)).body.data, { name: "credit" });
});

test("an unreadable price (null or a throw) is reportPrice null, never an error", async () => {
  for (const reportPrice of [async () => null, async () => { throw new Error("boom"); }]) {
    const { deps } = world({ reportPrice });
    const r = (await handleRead({ academyUserId: ACADEMY, read: "deal_facts", args: { dealId: DEAL } }, deps)).body;
    assert.equal(r.ok, true);
    assert.deepEqual(r.data, { name: "deal_facts", reportPrice: null, reportPricePence: null });
  }
});

test("run_report with a mismatched expectedPricePence is price_changed and nothing is charged", async () => {
  const { w, deps } = world({ reportPrice: async () => ({ reportPrice: "£4.20", reportPricePence: 420 }) });
  const bad = (await handleAct(actBody("run_report", "r1", { dealId: DEAL, expectedPricePence: 350 }), deps)).body as ActAnswer;
  assert.equal(bad.code, "price_changed");
  assert.equal(bad.ok, false);
  assert.equal(w.runs, 0);
  assert.equal(w.charged, 0);
  // The refusal is not stored against the key: the same key may be tried again at the right price.
  const ok = (await handleAct(actBody("run_report", "r1", { dealId: DEAL, expectedPricePence: 420 }), deps)).body as ActAnswer;
  assert.equal(ok.code, "running");
  assert.equal(w.charged, 1);
  // No expectation sent: unchanged behaviour.
  assert.equal(((await handleAct(actBody("run_report", "r2"), deps)).body as ActAnswer).code, "running");
  // Unreadable price with an expectation: refused.
  const none = world({ reportPrice: async () => null });
  assert.equal(((await handleAct(actBody("run_report", "r3", { dealId: DEAL, expectedPricePence: 420 }), none.deps)).body as ActAnswer).code, "price_changed");
  assert.equal(none.w.charged, 0);
});
