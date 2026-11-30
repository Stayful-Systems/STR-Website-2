import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAGE_SIZE, ZIP_CAP, parseReportsQuery, escapeLike, parseZipRequest, ukMonthKey, monthLabel,
  groupByMonth, buildZipHref, pageHref,
} from './params.ts';

const U1 = '0a1b2c3d-1111-4222-8333-444455556666';
const U2 = 'ABCDEF01-2222-4333-8444-555566667777';

test('constants', () => {
  assert.equal(PAGE_SIZE, 50);
  assert.equal(ZIP_CAP, 100);
});

test('parseReportsQuery defaults and fallbacks', () => {
  assert.deepEqual(parseReportsQuery(new URLSearchParams('')), { q: '', sort: 'newest', page: 1 });
  assert.equal(parseReportsQuery(new URLSearchParams('sort=bogus')).sort, 'newest');
  assert.equal(parseReportsQuery(new URLSearchParams('sort=cost')).sort, 'cost');
  for (const p of ['0', '-3', 'abc', '2.5', '']) {
    assert.equal(parseReportsQuery({ page: p }).page, 1, p);
  }
  assert.equal(parseReportsQuery({ page: '7' }).page, 7);
  assert.equal(parseReportsQuery({ page: '999999' }).page, 10000);
});

test('parseReportsQuery trims and caps q, accepts plain objects', () => {
  assert.equal(parseReportsQuery({ q: '  High St  ' }).q, 'High St');
  assert.equal(parseReportsQuery({ q: 'x'.repeat(200) }).q.length, 80);
  assert.equal(parseReportsQuery({ q: ['a', 'b'] }).q, 'a');
});

test('escapeLike', () => {
  assert.equal(escapeLike('50%_off\\'), '50\\%\\_off\\\\');
});

test('parseZipRequest drops bad ids/months and dedupes', () => {
  const sp = new URLSearchParams();
  sp.append('ids', `${U1},not-a-uuid,${U2.toLowerCase()}`);
  sp.append('ids', U2);
  sp.append('ids', U1);
  sp.set('months', '2026-11,2026-13,2019-05,2101-01,2026-11,26-01,2026-00,2026-06');
  sp.set('q', '  abc ');
  assert.deepEqual(parseZipRequest(sp), {
    ids: [U1, U2.toLowerCase()],
    months: ['2026-11', '2026-06'],
    q: 'abc',
  });
});

test('parseZipRequest caps ids at 500 and months at 36', () => {
  const ids = Array.from({ length: 600 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  assert.equal(parseZipRequest({ ids: ids.join(',') }).ids.length, 500);
  const months: string[] = [];
  for (let y = 2020; y < 2025; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
  assert.equal(parseZipRequest({ months: months.join(',') }).months.length, 36);
});

test('ukMonthKey crosses month edges in GMT and BST', () => {
  assert.equal(ukMonthKey('2026-10-31T23:30:00Z'), '2026-10');
  assert.equal(ukMonthKey('2026-06-30T23:30:00Z'), '2026-07');
  assert.equal(ukMonthKey('2026-11-30T23:59:00Z'), '2026-11');
  assert.equal(ukMonthKey(new Date('2026-12-31T23:30:00Z')), '2026-12');
});

test('monthLabel', () => {
  assert.equal(monthLabel('2026-11'), 'November 2026');
  assert.equal(monthLabel('2026-01'), 'January 2026');
});

test('groupByMonth keeps order and contiguous runs', () => {
  const rows = [
    { createdAt: '2026-11-20T10:00:00Z', n: 1 },
    { createdAt: '2026-11-02T10:00:00Z', n: 2 },
    { createdAt: '2026-10-15T10:00:00Z', n: 3 },
    { createdAt: '2026-11-01T10:00:00Z', n: 4 },
  ];
  const g = groupByMonth(rows);
  assert.deepEqual(g.map((x) => [x.month, x.label, x.rows.map((r) => r.n)]), [
    ['2026-11', 'November 2026', [1, 2]],
    ['2026-10', 'October 2026', [3]],
    ['2026-11', 'November 2026', [4]],
  ]);
  assert.deepEqual(groupByMonth([]), []);
});

test('buildZipHref carries only ids, months and q', () => {
  const href = buildZipHref({ ids: [U1, U2.toLowerCase()], months: ['2026-11'], q: 'high st' });
  const url = new URL(href, 'https://x.test');
  assert.equal(url.pathname, '/leads/reports/zip');
  assert.equal(url.searchParams.get('ids'), `${U1},${U2.toLowerCase()}`);
  assert.equal(url.searchParams.get('months'), '2026-11');
  assert.equal(url.searchParams.get('q'), 'high st');
  assert.ok(!/ /.test(href));
  assert.equal(buildZipHref({ ids: [U1], months: [], q: '' }), `/leads/reports/zip?ids=${encodeURIComponent(U1)}`);
});

test('pageHref omits defaults', () => {
  assert.equal(pageHref({ q: '', sort: 'newest', page: 1 }), '/leads/reports');
  assert.equal(pageHref({ q: 'a b', sort: 'cost', page: 3 }), '/leads/reports?q=a+b&sort=cost&page=3');
});
