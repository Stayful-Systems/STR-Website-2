import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../../../supabase/schema.sql', import.meta.url), 'utf8');
const marker = '-- Academy Batch 17: deal charges (card per deal use)';
const block = sql.slice(sql.lastIndexOf(marker));

test('the block is the last in schema.sql and was found', () => {
  assert.ok(sql.includes(marker));
  assert.ok(block.includes('create table if not exists public.deal_charges'));
});

test('both tables have RLS on, no policies, no browser access', () => {
  for (const t of ['deal_charges', 'deal_charge_caps']) {
    assert.match(block, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(block, new RegExp(`revoke all on public\\.${t} from anon, authenticated`));
  }
  assert.doesNotMatch(block, /create policy/i);
});

test('the claim function is service role only', () => {
  assert.match(block, /grant execute on function public\.deal_charge_claim\([^)]*\) to service_role/);
  assert.match(block, /pg_advisory_xact_lock/);
});

test('member_payments kinds: every old kind kept, deal_charge added', () => {
  const m = block.match(/member_payments_kind_check\s*check \(kind in \(([^)]*)\)\)/);
  assert.ok(m, 'the kind check is restated');
  const kinds = [...m![1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
  assert.deepEqual(kinds, ['ad_report_block', 'auto_topup', 'deal_charge', 'starter_pack', 'subscription', 'topup']);
});

test('academy_links gains the three columns', () => {
  for (const c of ['stripe_account', 'stripe_customer_id', 'deal_pm_id'])
    assert.match(block, new RegExp(`alter table public\\.academy_links add column if not exists ${c} text`));
});
