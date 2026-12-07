import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adCodeForOwner } from './attribution.ts';

const OWNER = 'o1';
const MINE = ['SI-3F9A2C-5B-1', 'SI-3F9A2C-3A-1', 'SI-3F9A2C-17-1'];

test('a code on one of the owner pack ads gives that normalised code', () => {
  assert.equal(adCodeForOwner('si-3f9a2c-5b-1', OWNER, MINE, '3F9A2C'), 'SI-3F9A2C-5B-1');
  assert.equal(adCodeForOwner(' SI-3F9A2C-17-1 ', OWNER, MINE, '3F9A2C'), 'SI-3F9A2C-17-1');
  assert.equal(adCodeForOwner('SI%2D3F9A2C%2D3A%2D1', OWNER, MINE, '3F9A2C'), 'SI-3F9A2C-3A-1');
});

test('another member code is no code', () => {
  assert.equal(adCodeForOwner('SI-AAAAAA-5B-1', OWNER, MINE, '3F9A2C'), null);
});

test('an operator-matching code with no pack ad row is no code', () => {
  assert.equal(adCodeForOwner('SI-3F9A2C-5B-9', OWNER, MINE, '3F9A2C'), null);
});

test('junk, empty and non-strings are no code', () => {
  for (const v of ['', 'hello', 'SI-3F9A2C', null, undefined, 42]) assert.equal(adCodeForOwner(v, OWNER, MINE, '3F9A2C'), null);
  assert.equal(adCodeForOwner('SI-3F9A2C-5B-1', OWNER, [], '3F9A2C'), null);
});
