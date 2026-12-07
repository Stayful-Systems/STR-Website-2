import test from "node:test";
import assert from "node:assert/strict";
import { HEALTH_BODY } from "./health.ts";

test("health body is exactly {ok:true, contract:10}", () => {
  assert.equal(JSON.stringify(HEALTH_BODY), '{"ok":true,"contract":10}');
});
