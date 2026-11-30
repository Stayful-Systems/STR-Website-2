import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTIVITY_KINDS } from '../../../lib/activity/kinds.ts';

/** Batch 70 (Phase 4): source pins for the two Reports routes and for "nothing is charged or re-run". */
const here = fileURLToPath(new URL('.', import.meta.url));
const libDir = fileURLToPath(new URL('../../../lib/reports-store', import.meta.url));
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const zip = code(readFileSync(join(here, 'zip/route.ts'), 'utf8'));
const pdf = code(readFileSync(join(here, 'pdf/[id]/route.ts'), 'utf8'));

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(name) && !/\.test\.ts$/.test(name)) out.push(p);
  }
  return out;
}
const files = [...walk(here), ...walk(libDir)];

test('both routes use leadScopeOrPaused, answer 403 when paused and 401 with no user', () => {
  for (const [name, src] of [['zip', zip], ['pdf', pdf]] as const) {
    assert.match(src, /leadScopeOrPaused\(/, name);
    assert.match(src, /scope === 'paused'\)\s*return[^;]*403/, name);
    assert.match(src, /if \(!user\)\s*return[^;]*401/, name);
  }
});

test('every read is scoped by scope.ownerId, never a request value', () => {
  for (const src of [zip, pdf]) {
    for (const m of src.matchAll(/\.eq\('user_id',\s*([^)]*)\)/g)) assert.equal(m[1].trim(), 'scope.ownerId');
  }
  assert.match(zip, /resolveZipLeads\(scope\.ownerId,/);
  assert.match(zip, /loadReportForPdf\(scope\.ownerId,/);
  assert.doesNotMatch(zip, /ownerId:\s*req|req\.owner|searchParams\.get\(['"](owner|user)/i);
  assert.doesNotMatch(pdf, /searchParams/);
});

test('the zip route checks the cap before it builds the stream', () => {
  const cap = zip.indexOf('overCap');
  assert.ok(cap > 0);
  assert.ok(cap < zip.indexOf('zipEntries('));
  assert.ok(cap < zip.indexOf('entriesStream('));
  assert.match(zip, /413/);
});

test('the zip route allows five minutes', () => {
  assert.match(zip, /export const maxDuration = 300;/);
});

test('nothing under the Reports screen or store charges, credits or re-runs an analysis', () => {
  assert.ok(files.length > 3);
  for (const f of files) {
    const src = code(readFileSync(f, 'utf8'));
    const imports = [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const i of imports) assert.doesNotMatch(i, /charge-server|credit|ledger|analyse|analyze|stripe/i, `${f}: ${i}`);
    assert.doesNotMatch(src, /credit_debit/, f);
    assert.doesNotMatch(src, /\.insert\(/, f);
    assert.doesNotMatch(src, /\.update\(/, f);
  }
});

test('no console line names a title, address, postcode or the search text', () => {
  for (const f of files) {
    const src = code(readFileSync(f, 'utf8'));
    for (const m of src.matchAll(/console\.\w+\(([^;]*)\)/g)) assert.doesNotMatch(m[1], /title|address|postcode|\bq\b/i, f);
  }
});

test('the three Batch 70 kinds exist and count as in-app', () => {
  for (const k of ['reports_tab_opened', 'report_pdf_downloaded', 'reports_zip_downloaded'] as const) {
    assert.ok(k in ACTIVITY_KINDS, k);
    assert.equal(ACTIVITY_KINDS[k].qualifying, true, k);
  }
});
