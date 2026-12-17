import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { destinationFor, hasUnsavedFields, safeDestination, takeEvents } from "./ndjson.ts";
import { AI_COPY, errorText } from "./copy.ts";

test("takeEvents reads whole lines, keeps a split line for the next chunk, skips junk and unknown types", () => {
  const a = takeEvents('{"type":"text","delta":"he"}\nnot json\n{"type":"mystery"}\n{"type":"card","card":{"id":"c1","kind":"report","title":"Run","lines":["a"],"price":"x","token":"tok"}}\n{"type":"do');
  assert.deepEqual(a.events.map((e) => e.type), ["text", "card"]);
  const b = takeEvents(a.rest + 'ne"}\n{"type":"undo","label":"Undo","token":"u"}\n{"type":"error","code":"unavailable"}\n');
  assert.deepEqual(b.events.map((e) => e.type), ["done", "undo", "error"]);
  assert.equal(b.rest, "");
});

test("a card without a token is dropped (nothing to confirm)", () => {
  assert.equal(takeEvents('{"type":"card","card":{"id":"c","title":"t","lines":[]}}\n').events.length, 0);
});

test("safeDestination keeps only same-site paths", () => {
  assert.equal(safeDestination("/deals/abc"), "/deals/abc");
  for (const bad of ["https://evil.test", "//evil.test", "javascript:alert(1)", "\\evil", "/a\nb"]) assert.equal(safeDestination(bad), null);
});

test("destinationFor: same-site paths and only the academy's /login and /stayful-ai/go, query kept", () => {
  const A = "https://academy.example";
  assert.deepEqual(destinationFor("/deals/abc", A), { href: "/deals/abc", external: false });
  assert.deepEqual(destinationFor(`${A}/login?next=%2Flessons%2Fx`, A), { href: `${A}/login?next=%2Flessons%2Fx`, external: true });
  assert.deepEqual(destinationFor(`${A}/stayful-ai/go?site=leads&next=%2Fdashboard`, A), { href: `${A}/stayful-ai/go?site=leads&next=%2Fdashboard`, external: true });
  for (const bad of ["https://evil.test/login", `${A}/admin`, `${A}.evil.test/login`, `http://academy.example/login`, `https://u:p@academy.example/login`, "javascript:alert(1)"]) assert.equal(destinationFor(bad, A), null, bad);
  assert.equal(destinationFor(`${A}/login`, null), null);
});

test("hasUnsavedFields: changed text/checkbox is unsaved; untouched, hidden and password are not", () => {
  assert.equal(hasUnsavedFields([{ type: "text", value: "a", defaultValue: "a" }, { type: "checkbox", checked: true, defaultChecked: true }]), false);
  assert.equal(hasUnsavedFields([{ type: "text", value: "b", defaultValue: "a" }]), true);
  assert.equal(hasUnsavedFields([{ type: "checkbox", checked: true, defaultChecked: false }]), true);
  assert.equal(hasUnsavedFields([{ type: "hidden", value: "b", defaultValue: "a" }, { type: "password", value: "b", defaultValue: "" }, { type: "text", value: "b", defaultValue: "a", disabled: true }]), false);
});

test("the panel says Stayful AI, never Stayful Intelligence, and explains the academy's error codes", () => {
  const dir = new URL("../../components/intelligence/chat/", import.meta.url);
  const panel = readFileSync(new URL("StayfulAiPanel.tsx", dir), "utf8");
  const copy = readFileSync(new URL("copy.ts", import.meta.url), "utf8");
  assert.equal(/Stayful Intelligence/.test(panel + copy), false);
  for (const code of ["limit_reached", "switched_off", "not_member", "card_invalid", "action_unrecorded", "leads_down"]) {
    assert.notEqual(errorText(code), AI_COPY.errors.unknown, code);
  }
  assert.equal(AI_COPY.name, "Stayful AI");
  assert.match(panel, /text-base/); // 16px input
  assert.match(panel, /min-h-11/); // 44px targets
});

test("destinationFor: an http academy origin is refused unless it is localhost (Batch 22 review finding)", () => {
  assert.equal(destinationFor('http://academy.example.com/login?next=/home', 'http://academy.example.com'), null);
  assert.deepEqual(destinationFor('http://localhost:3000/login?next=/home', 'http://localhost:3000'), { href: 'http://localhost:3000/login?next=/home', external: true });
});
