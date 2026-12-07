import test from "node:test";
import assert from "node:assert/strict";
import { HEALTH_BODY } from "./health.ts";

test("health body is exactly {ok:true,contract:11}", () => {
  assert.equal(JSON.stringify(HEALTH_BODY), '{"ok":true,"contract":11}');
});
