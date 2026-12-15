import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEAL_CHARGE_SETTING_KEYS, DEFAULT_DEAL_CHARGE_SETTINGS, parseDealChargeSettings } from './settings.ts';

test('no rows: switch off, 350p, VAT off at 20%, cap 10', () => {
  assert.deepEqual(parseDealChargeSettings([]), { enabled: false, netPence: 350, vatOn: false, vatPct: 20, dailyCap: 10 });
  assert.deepEqual(parseDealChargeSettings(null), DEFAULT_DEAL_CHARGE_SETTINGS);
  assert.deepEqual(parseDealChargeSettings(undefined), DEFAULT_DEAL_CHARGE_SETTINGS);
});

test('the defaults match the seeds in schema.sql, key for key', () => {
  const sql = readFileSync(new URL('../../../supabase/schema.sql', import.meta.url), 'utf8');
  const start = sql.indexOf("('deal_charge_enabled'");
  assert.ok(start > 0, 'the Academy Batch 17 seeds are in schema.sql');
  const block = sql.slice(start, sql.indexOf('on conflict', start));
  const seeds = new Map<string, string>();
  for (const m of block.matchAll(/\('([a-z_]+)',\s*'([^']*)'::jsonb\)/g)) seeds.set(m[1], m[2]);
  assert.equal(seeds.size, Object.keys(DEAL_CHARGE_SETTING_KEYS).length);
  assert.deepEqual(parseDealChargeSettings([...seeds].map(([key, v]) => ({ key, value: JSON.parse(v) }))), DEFAULT_DEAL_CHARGE_SETTINGS);
});

test('values are read; other keys are ignored', () => {
  const k = DEAL_CHARGE_SETTING_KEYS;
  const s = parseDealChargeSettings([
    { key: k.enabled, value: true },
    { key: k.netPence, value: '400' },
    { key: k.vatOn, value: 'true' },
    { key: k.vatPct, value: 17.5 },
    { key: k.dailyCap, value: 0 },
    { key: 'something_else', value: 99 },
  ]);
  assert.deepEqual(s, { enabled: true, netPence: 400, vatOn: true, vatPct: 17.5, dailyCap: 0 });
});

test('malformed values fall back; a switch is off unless true', () => {
  const k = DEAL_CHARGE_SETTING_KEYS;
  const s = parseDealChargeSettings([
    { key: k.enabled, value: 'yes' },
    { key: k.netPence, value: 3.5 },
    { key: k.vatOn, value: 1 },
    { key: k.vatPct, value: 'abc' },
    { key: k.dailyCap, value: -1 },
  ]);
  assert.deepEqual(s, DEFAULT_DEAL_CHARGE_SETTINGS);
  assert.equal(parseDealChargeSettings([{ key: k.dailyCap, value: 5000 }]).dailyCap, 10);
});
