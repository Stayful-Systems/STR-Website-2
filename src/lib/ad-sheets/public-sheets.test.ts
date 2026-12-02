import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPublicSheets, exportUrl, gidOfTitle, parseCsv } from './public-sheets.ts';
import { GoogleSheetsError } from './google.ts';
import { adsOpen, sheetGuard } from './sheet-guard.ts';

/** Public lead form sheets (Zac, 2 Dec 2026): read by link through Google's CSV export, no Google account of ours. */

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const res = (status: number, body: string, type = 'text/csv') => new Response(body, { status, headers: { 'content-type': type } });

test('CSV: quotes, doubled quotes, commas and line breaks inside cells, CRLF rows, a byte-order mark', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n"two\nlines",z'), [['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', 'z']]);
  assert.deepEqual(parseCsv('only'), [['only']]);
});

test('the export address carries the sheet and the tab; a tab title names its gid', () => {
  assert.equal(exportUrl(ID, 7), `https://docs.google.com/spreadsheets/d/${ID}/export?format=csv&gid=7`);
  assert.equal(gidOfTitle('gid:7'), 7);
  assert.equal(gidOfTitle('Form responses'), null);
});

test('a public sheet is read once per tab and sliced by rows', async () => {
  let calls = 0;
  const g = createPublicSheets({ fetch: (async () => (calls++, res(200, 'name,email\nAnn,a@b.test\nBob,b@c.test'))) as typeof fetch });
  assert.deepEqual(await g.sheetMeta(ID, 3), [{ gid: 3, title: 'gid:3' }]);
  assert.deepEqual(await g.readRange(ID, 'gid:3', 2, 3), [['Ann', 'a@b.test'], ['Bob', 'b@c.test']]);
  assert.deepEqual(await g.readRange(ID, 'gid:3', 1, 1), [['name', 'email']]);
  assert.equal(calls, 1);
  assert.equal(g.serviceAccountEmail(), null);
});

test('a private sheet (sign-in page or 401/403) is not_shared; 404 not_found; 429 rate_limited; a bad id never asks Google', async () => {
  const code = async (r: Response) => {
    const g = createPublicSheets({ fetch: (async () => r) as typeof fetch });
    try {
      await g.sheetMeta(ID);
      return 'ok';
    } catch (e) {
      return (e as GoogleSheetsError).code;
    }
  };
  assert.equal(await code(res(200, '<!DOCTYPE html><html>Sign in</html>', 'text/html; charset=utf-8')), 'not_shared');
  assert.equal(await code(res(403, '')), 'not_shared');
  assert.equal(await code(res(404, '')), 'not_found');
  assert.equal(await code(res(429, '')), 'rate_limited');
  let asked = false;
  const g = createPublicSheets({ fetch: (async () => ((asked = true), res(200, 'a'))) as typeof fetch });
  await assert.rejects(g.sheetMeta('../evil'), (e: GoogleSheetsError) => e.code === 'not_found');
  assert.equal(asked, false);
});

test('the guard: off unless switched on and a lead database customer; needed until first connected; lost after', () => {
  const link = (state: 'waiting_test_row' | 'active' | 'error' | 'disconnected', everActive: boolean) => ({ state, everActive });
  assert.equal(sheetGuard({ enabled: false, leadDb: true, link: null }), 'off');
  assert.equal(sheetGuard({ enabled: true, leadDb: false, link: null }), 'off');
  assert.equal(sheetGuard({ enabled: true, leadDb: true, link: null }), 'needed');
  assert.equal(sheetGuard({ enabled: true, leadDb: true, link: link('waiting_test_row', false) }), 'needed');
  assert.equal(sheetGuard({ enabled: true, leadDb: true, link: link('active', true) }), 'active');
  for (const s of ['error', 'disconnected', 'waiting_test_row'] as const) assert.equal(sheetGuard({ enabled: true, leadDb: true, link: link(s, true) }), 'lost', s);
  assert.deepEqual((['off', 'needed', 'active', 'lost'] as const).map(adsOpen), [true, false, true, false]);
});
