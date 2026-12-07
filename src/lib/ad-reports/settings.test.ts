import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AD_REPORT_SETTING_KEYS, DEFAULT_AD_REPORT_SETTINGS, parseAdReportSettings } from './settings.ts';

test('no rows: the defaults the schema seeds', () => {
  assert.deepEqual(parseAdReportSettings([]), { pricePence: 350, blockSize: 10, rechargeAt: 8, dailyCap: 20, graceHours: 24 });
  assert.deepEqual(parseAdReportSettings(null), DEFAULT_AD_REPORT_SETTINGS);
});

test('the defaults match the seeds in schema.sql, key for key', () => {
  const sql = readFileSync(new URL('../../../supabase/schema.sql', import.meta.url), 'utf8');
  const from = sql.indexOf("('ad_report_price_pence'");
  assert.ok(from > 0);
  const block = sql.slice(from, sql.indexOf('on conflict', from));
  const seeds = new Map<string, string>();
  for (const m of block.matchAll(/\('([a-z_]+)',\s*'([^']*)'::jsonb\)/g)) seeds.set(m[1], m[2]);
  assert.equal(seeds.size, Object.keys(AD_REPORT_SETTING_KEYS).length);
  assert.deepEqual(parseAdReportSettings([...seeds].map(([key, v]) => ({ key, value: JSON.parse(v) }))), DEFAULT_AD_REPORT_SETTINGS);
});

test('numbers and numeric strings are read; malformed values fall back', () => {
  assert.deepEqual(
    parseAdReportSettings([
      { key: 'ad_report_price_pence', value: 400 },
      { key: 'ad_report_block_size', value: '5' },
      { key: 'ad_report_recharge_at', value: 4 },
      { key: 'ad_report_daily_cap', value: 'x' },
      { key: 'ad_report_grace_hours', value: 48.5 },
      { key: 'other', value: 1 },
    ]),
    { pricePence: 400, blockSize: 5, rechargeAt: 4, dailyCap: 20, graceHours: 24 },
  );
});
