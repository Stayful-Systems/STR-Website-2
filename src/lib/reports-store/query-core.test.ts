import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listReportsWith, resolveZipLeadsWith, type ReportsDb, type ReportsQuery } from './query-core.ts';

type Call = { kind: string; name: string; args: unknown };

function fakeDb(opts: {
  pageRows?: Record<string, unknown>[];
  links?: Record<string, unknown>[];
  ads?: Record<string, unknown>[];
  resolveRows?: Record<string, unknown>[];
  rpcError?: string;
}) {
  const calls: Call[] = [];
  const db: ReportsDb = {
    rpc(name, args) {
      calls.push({ kind: 'rpc', name, args });
      if (opts.rpcError) return Promise.resolve({ data: null, error: { message: opts.rpcError } });
      const data = name === 'reports_page' ? opts.pageRows ?? [] : opts.resolveRows ?? [];
      return Promise.resolve({ data, error: null });
    },
    from(table) {
      const filters: Record<string, unknown> = {};
      const q: ReportsQuery = {
        select: () => q,
        in: (c, v) => ((filters[`in:${c}`] = v), q),
        eq: (c, v) => ((filters[`eq:${c}`] = v), q),
        then: (ok, bad) => {
          calls.push({ kind: 'from', name: table, args: { ...filters } });
          const data = table === 'ad_pack_lead_links' ? opts.links ?? [] : opts.ads ?? [];
          return Promise.resolve({ data, error: null }).then(ok, bad);
        },
      };
      return q;
    },
  };
  return { db, calls };
}

const row = (id: string, total = 1) => ({ lead_id: id, created_at: '2026-01-01T00:00:00Z', title: 'T', total, available: true });

test('listReportsWith sends the owner and pages by 50 with identical q and sort', async () => {
  const seen: Record<string, unknown>[] = [];
  for (const page of [1, 2, 3]) {
    const { db, calls } = fakeDb({ pageRows: [row('a', 120)] });
    const r = await listReportsWith(db, 'owner-1', { q: 'abc', sort: 'oldest', page });
    const rpc = calls.filter((c) => c.kind === 'rpc');
    assert.equal(rpc.length, 1);
    assert.equal(rpc[0].name, 'reports_page');
    const args = rpc[0].args as Record<string, unknown>;
    assert.equal(args.p_owner, 'owner-1');
    assert.equal(args.p_offset, 50 * (page - 1));
    seen.push(args);
    assert.equal(r.total, 120);
    assert.equal(r.pageCount, 3);
  }
  assert.equal(seen[1].p_offset, 50);
  assert.equal(seen[2].p_offset, 100);
  for (const a of seen) {
    assert.equal(a.p_q, seen[0].p_q);
    assert.equal(a.p_sort, seen[0].p_sort);
  }
});

test('listReportsWith: no rows gives total 0 and one page, and no ad lookup', async () => {
  const { db, calls } = fakeDb({});
  const r = await listReportsWith(db, 'o', { q: '', sort: 'newest', page: 1 });
  assert.deepEqual(r, { rows: [], total: 0, pageCount: 1 });
  assert.equal(calls.some((c) => c.kind === 'from'), false);
});

test('listReportsWith: the ad lookup is scoped to the owner and the page ids; stray links are ignored', async () => {
  const { db, calls } = fakeDb({
    pageRows: [row('l1', 2), row('l2', 2)],
    links: [
      { lead_id: 'l1', match: 'code', pack_ad_id: 'ad1' },
      { lead_id: 'other-lead', match: 'code', pack_ad_id: 'ad1' },
    ],
    ads: [{ id: 'ad1', code: 'SI-ab-5b-1', angle: '5b' }],
  });
  const r = await listReportsWith(db, 'owner-9', { q: '', sort: 'newest', page: 1 });
  const lookup = calls.find((c) => c.kind === 'from' && c.name === 'ad_pack_lead_links');
  assert.ok(lookup);
  const f = lookup.args as Record<string, unknown>;
  assert.equal(f['eq:owner_id'], 'owner-9');
  assert.deepEqual(f['in:lead_id'], ['l1', 'l2']);
  assert.equal(r.rows.length, 2);
  assert.notEqual(r.rows[0].ad, 'Not from an ad');
  assert.equal(r.rows[1].ad, 'Not from an ad');
});

test('RPC errors throw a code only, never address text', async () => {
  const msg = '12 Secret Street, Leeds LS1 1AA';
  const a = fakeDb({ rpcError: msg });
  await assert.rejects(listReportsWith(a.db, 'o', { q: '', sort: 'newest', page: 1 }), (e: Error) => {
    assert.ok(e instanceof Error);
    assert.equal(e.message.includes('Secret Street'), false);
    assert.equal(e.message.includes('LS1'), false);
    return true;
  });
  await assert.rejects(resolveZipLeadsWith(a.db, 'o', { ids: [], months: [], q: '' }), (e: Error) => {
    assert.equal(e.message.includes('Secret Street'), false);
    return true;
  });
});

const zipRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ lead_id: `l${i}`, created_at: '2026-01-01T00:00:00Z', title: null }));

test('resolveZipLeadsWith passes the request through with the owner and limit 100', async () => {
  const { db, calls } = fakeDb({ resolveRows: zipRows(2) });
  const r = await resolveZipLeadsWith(db, 'owner-2', { ids: ['x', 'y'], months: ['2026-01'], q: 'leeds' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'reports_resolve');
  const a = calls[0].args as Record<string, unknown>;
  assert.equal(a.p_owner, 'owner-2');
  assert.deepEqual(a.p_ids, ['x', 'y']);
  assert.deepEqual(a.p_months, ['2026-01']);
  assert.equal(a.p_q, 'leeds');
  assert.equal(a.p_limit, 100);
  assert.equal(r.overCap, false);
  assert.equal(r.leads[0].title, '');
});

test('resolveZipLeadsWith: 101 rows is over the cap, 100 is not', async () => {
  const over = await resolveZipLeadsWith(fakeDb({ resolveRows: zipRows(101) }).db, 'o', { ids: [], months: ['2026-01'], q: '' });
  assert.equal(over.overCap, true);
  assert.equal(over.leads.length, 100);
  const at = await resolveZipLeadsWith(fakeDb({ resolveRows: zipRows(100) }).db, 'o', { ids: [], months: ['2026-01'], q: '' });
  assert.equal(at.overCap, false);
  assert.equal(at.leads.length, 100);
});

test("ids belonging to another owner resolve to nothing", async () => {
  const { db } = fakeDb({ resolveRows: [] });
  const r = await resolveZipLeadsWith(db, 'owner-me', { ids: ['someone-elses'], months: [], q: '' });
  assert.deepEqual(r, { leads: [], overCap: false });
});
