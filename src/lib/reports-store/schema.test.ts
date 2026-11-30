import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../../../supabase/schema.sql', import.meta.url), 'utf8');
const start = sql.indexOf('-- Batch 70: Reports tab (read-only list functions)');
const rest = start >= 0 ? sql.slice(start) : '';
const next = rest.indexOf('\n-- Batch', 10);
const block = (next > 0 ? rest.slice(0, next) : rest).toLowerCase();

function fn(name: string): string {
  const i = block.indexOf(`create or replace function public.${name}(`);
  assert.ok(i >= 0, `${name} exists`);
  const j = block.indexOf('create or replace function', i + 10);
  return block.slice(i, j > 0 ? j : undefined);
}

test('the Batch 70 block exists', () => assert.ok(start >= 0));

test('both functions filter on the owner and skip archived leads', () => {
  for (const n of ['reports_page', 'reports_resolve']) {
    const f = fn(n);
    assert.match(f, /user_id = p_owner/);
    assert.match(f, /archived_at is null/);
  }
});

test('grants go to service_role only', () => {
  assert.equal((block.match(/revoke all on function/g) ?? []).length, 2);
  assert.equal((block.match(/grant execute on function/g) ?? []).length, 2);
  for (const m of block.matchAll(/revoke all on function [^;]*;/g)) {
    assert.match(m[0], /from public, anon, authenticated;/);
  }
  for (const m of block.matchAll(/grant execute on function [^;]*;/g)) {
    assert.match(m[0], / to service_role;$/);
  }
});

test('the block only creates or replaces functions and is read only', () => {
  for (const bad of ['insert ', 'update ', 'delete ', 'create table', 'alter table', 'credit_debit', 'access_columns', 'drop ']) {
    assert.equal(block.includes(bad), false, bad);
  }
  const creates = block.match(/\bcreate\b[^\n]*/g) ?? [];
  assert.ok(creates.length >= 2);
  for (const c of creates) assert.match(c, /^create or replace function /);
});

test('reports_resolve matches months in UK time as YYYY-MM', () => {
  const f = fn('reports_resolve');
  assert.match(f, /at time zone 'europe\/london'/);
  assert.match(f, /'yyyy-mm'/);
});

test('reports_resolve only returns available reports', () => {
  const f = fn('reports_resolve');
  assert.match(f, /result #> '\{property\}' is not null/);
  assert.match(f, /result #> '\{financials\}' is not null/);
});

test('reports_resolve ORs ids and months inside one group, ANDed with owner and archived', () => {
  const f = fn('reports_resolve');
  const w = f.slice(f.indexOf('where'), f.indexOf('order by'));
  const idx = (s: string) => w.indexOf(s);
  assert.ok(idx('user_id = p_owner') >= 0 && idx('archived_at is null') >= 0);
  const open = w.indexOf('and (\n');
  assert.ok(open > idx('financials'), 'the OR group opens after the AND conditions');
  assert.ok(idx('user_id = p_owner') < open && idx('archived_at is null') < open);
  const group = w.slice(open);
  assert.match(group, /= any\(coalesce\(p_ids/);
  assert.match(group, /\bor\b[\s\S]*= any\(coalesce\(p_months/);
  assert.doesNotMatch(w.slice(0, open), /any\(/);
});
