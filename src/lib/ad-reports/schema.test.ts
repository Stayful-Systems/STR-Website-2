import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCESS_COLUMNS } from '../access.ts';

/**
 * The "Batch 69" section of supabase/schema.sql. supabase/tests/batch-69-ad-reports-smoke.sql checks what the
 * database enforces; this pins the shape and the seeds.
 */
const sql = readFileSync(new URL('../../../supabase/schema.sql', import.meta.url), 'utf8');
const start = sql.indexOf('-- Batch 69: SI member ads, Part A (ad report accounts, blocks, slots)');
// Later blocks (Academy Batch 17 onward) are their own sections, so this one stops where they start.
const laterBlock = sql.indexOf('\n-- =========================\n-- Academy Batch 17', start + 1);
const section = start === -1 ? '' : sql.slice(start, laterBlock === -1 ? undefined : laterBlock);

const TABLES = ['ad_report_accounts', 'ad_report_blocks', 'ad_report_slots', 'ad_report_leads', 'ad_report_alerts'];

function tableBody(name: string): string {
  const from = section.indexOf(`create table if not exists public.${name} (`);
  assert.ok(from >= 0, `${name} is missing`);
  return section.slice(from, section.indexOf('\n);', from));
}

test('the section exists, comes last and reloads the schema cache', () => {
  assert.ok(start > 0, 'the Batch 69 header is missing');
  assert.match(section.trimEnd(), /notify pgrst, 'reload schema';$/);
});

test('the five tables exist, with RLS on and nothing granted to the browser roles', () => {
  assert.deepEqual([...section.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]), TABLES);
  for (const t of TABLES) {
    assert.ok(section.includes(`alter table public.${t} enable row level security;`), `${t} has no RLS`);
    assert.ok(section.includes(`revoke all on public.${t} from anon, authenticated;`), `${t} is not revoked`);
  }
  assert.doesNotMatch(section, /create policy/i);
  assert.doesNotMatch(section, /grant [^;]* to (anon|authenticated)\b/i);
});

test('the five seeds and their values', () => {
  const seeds = {
    ad_report_price_pence: 350,
    ad_report_block_size: 10,
    ad_report_recharge_at: 8,
    ad_report_daily_cap: 20,
    ad_report_grace_hours: 24,
  };
  const block = section.slice(section.indexOf('insert into public.billing_settings'), section.indexOf('on conflict (key) do nothing;'));
  const found = Object.fromEntries([...block.matchAll(/\('(ad_report_\w+)', '(\d+)'::jsonb\)/g)].map((m) => [m[1], Number(m[2])]));
  assert.deepEqual(found, seeds);
  assert.ok(section.includes('on conflict (key) do nothing;'));
});

test('slots and blocks have no foreign key to leads (or profiles): they are kept for six years', () => {
  for (const t of ['ad_report_slots', 'ad_report_blocks']) {
    assert.doesNotMatch(tableBody(t), /references/i, `${t} must carry no foreign key`);
  }
  assert.match(tableBody('ad_report_leads'), /lead_id uuid primary key references public\.leads\(id\) on delete cascade/);
  assert.match(tableBody('ad_report_accounts'), /owner_id uuid primary key references public\.profiles\(id\) on delete cascade/);
});

test('one unpaid block per owner, and every function is service role only', () => {
  assert.match(section, /unique index if not exists ad_report_blocks_one_unpaid_idx\s+on public\.ad_report_blocks \(owner_id\) where status in \('pending', 'failed'\)/);
  const fns = [...section.matchAll(/create or replace function public\.(\w+)\(([^)]*)\)/g)];
  assert.ok(fns.length >= 7);
  for (const [, name, args] of fns) {
    const sig = args.split(',').map((a) => a.trim().split(/\s+/)[1]).filter(Boolean).join(', ');
    assert.ok(section.includes(`revoke all on function public.${name}(${sig}) from public, anon, authenticated;`), `${name} is not revoked`);
    assert.ok(section.includes(`grant execute on function public.${name}(${sig}) to service_role;`), `${name} is not granted to service_role only`);
  }
});

test('none of the new tables is in ACCESS_COLUMNS', () => {
  for (const t of TABLES) assert.ok(!ACCESS_COLUMNS.includes(t), `${t} is in ACCESS_COLUMNS`);
});
