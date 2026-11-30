import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { examplePagePath } from './example-report.ts';

// render-store-server.ts is server-only, so its read rule is taken from the source and checked against the real paths.
const src = readFileSync(new URL('./render-store-server.ts', import.meta.url), 'utf8');
const m = /export const OWN_PATH = \/(.+)\/i;/.exec(src);
assert.ok(m, 'OWN_PATH is exported from render-store-server.ts');
const OWN_PATH = new RegExp(m[1], 'i');

const OWNER = '52a3413e-0f6c-4356-9cb1-a38f6ffa2273';
const PACK = 'fbf7cd30-3929-4d38-ac8d-b5d30f9a3a4b';

test('the storage read rule accepts the example report pages (one folder deeper than the rest)', () => {
  for (const i of [1, 2, 3, 4]) assert.ok(OWN_PATH.test(examplePagePath(OWNER, PACK, 1, i)), examplePagePath(OWNER, PACK, 1, i));
});

test('the storage read rule still accepts pack files and uploads, and refuses anything else', () => {
  assert.ok(OWN_PATH.test(`${OWNER}/${PACK}/v1/5b-card1-1x1.png`));
  assert.ok(OWN_PATH.test(`${OWNER}/uploads/abc.jpg`));
  assert.ok(!OWN_PATH.test(`not-an-owner/${PACK}/v1/x.png`));
  assert.ok(!OWN_PATH.test(`${OWNER}/${PACK}/v1/a/b/c.png`), 'no deeper than the example folder');
  assert.ok(!OWN_PATH.test(`${OWNER}/${PACK}`));
});
