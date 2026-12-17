import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { acceptGuideEvent, GUIDE_SITE, GUIDE_STEPS, guideJobs, guideRunFor } from "./guide-steps.ts";
import { GUIDE_SELECTOR, outlineBox, placeBubble, visibleBox } from "./guide-layout.ts";
import { takeEvents } from "./ndjson.ts";

const SRC = join(import.meta.dirname, "..", "..");
const idOf = (selector: string) => selector.replace(/^\[data-ai-guide="/, "").replace(/"\]$/, "");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (/\.(tsx|ts)$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "guide-steps.ts") out.push(p);
  }
  return out;
}
const files = sourceFiles(SRC).map((f) => readFileSync(f, "utf8"));

test("every guide step has a data-ai-guide marker in this repo's source (moving or deleting a marked control fails the build)", () => {
  assert.ok(GUIDE_STEPS.length > 0);
  for (const j of GUIDE_STEPS)
    for (const s of j.steps) {
      assert.match(s.selector, GUIDE_SELECTOR);
      assert.ok(idOf(s.selector).startsWith(`${j.job}.`), s.selector);
      assert.ok(files.some((t) => t.includes(`data-ai-guide="${idOf(s.selector)}"`)), `no marker for ${s.selector}`);
    }
});

test("no marker in the source is missing from the copy", () => {
  const known = new Set(GUIDE_STEPS.flatMap((j) => j.steps.map((s) => idOf(s.selector))));
  for (const t of files) for (const m of Array.from(t.matchAll(/data-ai-guide="([a-z_]+\.[a-z_]+)"/g))) assert.ok(known.has(m[1]), m[1]);
});

test("the Intelligence job is create_deal_feed on the deal feeds page", () => {
  assert.deepEqual(GUIDE_STEPS.map((j) => [j.job, j.page]), [["create_deal_feed", "intel_feeds"]]);
  assert.deepEqual(guideJobs().map((j) => j.job), ["create_deal_feed"]);
});

test("a guide event is accepted only for this site and a known job, and uses this file's steps, never the event's", () => {
  const run = acceptGuideEvent({ job: "create_deal_feed", site: GUIDE_SITE });
  assert.deepEqual(run?.steps, guideRunFor("create_deal_feed")?.steps);
  assert.equal(acceptGuideEvent({ job: "swap_lead", site: "leads" }), null);
  assert.equal(acceptGuideEvent({ job: "swap_lead", site: GUIDE_SITE }), null);
  assert.equal(acceptGuideEvent({ job: "nope", site: GUIDE_SITE }), null);
  const ev = takeEvents('{"type":"guide","job":"create_deal_feed","site":"intelligence","steps":[{"selector":"body","say":"x"}]}\n').events[0];
  assert.equal(ev.type, "guide");
  if (ev.type === "guide") assert.deepEqual(acceptGuideEvent(ev)?.steps, guideRunFor("create_deal_feed")?.steps);
});

test("the bubble sits under the target, over it, or at the foot of the screen, always inside it", () => {
  const view = { width: 320, height: 640 };
  assert.equal(placeBubble({ top: 100, left: 20, width: 100, height: 40 }, 150, view).side, "below");
  assert.equal(placeBubble({ top: 500, left: 20, width: 100, height: 40 }, 150, view).side, "above");
  assert.equal(placeBubble({ top: 100, left: 20, width: 100, height: 600 }, 150, view).side, "bottom");
  const none = placeBubble(null, 150, view);
  assert.equal(none.side, "bottom");
  assert.ok(none.left >= 8 && none.left + none.width <= 312);
  assert.deepEqual(outlineBox({ top: 10, left: 10, width: 20, height: 20 }), { top: 6, left: 6, width: 28, height: 28 });
  assert.equal(visibleBox({ top: 0, left: 0, width: 0, height: 10 }, view), null);
});
