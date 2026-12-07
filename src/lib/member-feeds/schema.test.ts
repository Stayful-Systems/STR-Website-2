import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../../../supabase/schema.sql', import.meta.url), 'utf8');
const start = sql.indexOf("-- Batch 3 member feeds (academy members' custom deal feeds)");
const end = sql.indexOf("notify pgrst, 'reload schema';", start);
const section = start === -1 ? '' : sql.slice(start, end === -1 ? undefined : end);

test('the section exists', () => {
  assert.ok(section.length > 0);
});

test('each new table enables row level security, and only the two owner reads have policies', () => {
  const tables = [...section.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(tables, ['academy_handover_claims', 'academy_links', 'member_feed_events', 'member_feeds']);
  for (const t of tables) assert.match(section, new RegExp(`alter table public\\.${t} enable row level security;`), `${t}: RLS`);
  const policies = [...section.matchAll(/create policy "[^"]+" on public\.(\w+)\s+for (\w+)/g)].map((m) => `${m[1]}:${m[2]}`).sort();
  assert.deepEqual(policies, ['academy_links:select', 'member_feeds:select']);
});

test('the four functions are security definer, locked search_path, revoked from anon/authenticated, service role only', () => {
  const fns = [...section.matchAll(/create or replace function public\.(\w+)\(([^)]*)\)/g)];
  assert.deepEqual(fns.map((m) => m[1]).sort(), ['create_member_feed', 'delete_member_feed', 'mark_member_feed_opened', 'update_member_feed']);
  for (const [, name, args] of fns) {
    const sig = args.split(',').map((a) => a.trim().split(/\s+/)[1]).join(', ');
    const esc = `public\\.${name}\\(${sig.replace(/[()]/g, '\\$&')}\\)`;
    assert.match(section, new RegExp(`revoke all on function ${esc} from public, anon, authenticated;`), `${name}: revoke`);
    assert.match(section, new RegExp(`grant execute on function ${esc} to service_role;`), `${name}: grant`);
  }
  assert.equal([...section.matchAll(/security definer/g)].length, 4);
  assert.equal([...section.matchAll(/set search_path = ''/g)].length, 4);
  assert.doesNotMatch(section, /grant [^;]* to (anon|authenticated)\b/i);
});

test('the 3-feed limit and lock are in create_member_feed', () => {
  assert.match(section, /pg_advisory_xact_lock\(hashtext\('member_feeds:' \|\| p_profile::text\)\)/);
  assert.match(section, />= 3 then\s+raise exception 'feed_limit'/);
});
