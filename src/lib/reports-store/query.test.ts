import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageArgs, resolveArgs, toReportRow, type ReportsDbRow } from './query.ts';
import { escapeLike } from './params.ts';

const OWNER = '11111111-1111-4111-8111-111111111111';

test('pageArgs uses the given owner and 50 per page', () => {
  const a = pageArgs(OWNER, { q: 'high st', sort: 'cost', page: 1 });
  assert.equal(a.p_owner, OWNER);
  assert.equal(a.p_offset, 0);
  assert.equal(a.p_limit, 50);
  const b = pageArgs(OWNER, { q: 'high st', sort: 'cost', page: 2 });
  const c = pageArgs(OWNER, { q: 'high st', sort: 'cost', page: 3 });
  assert.equal(b.p_offset, 50);
  assert.equal(c.p_offset, 100);
  assert.equal(b.p_q, c.p_q);
  assert.equal(b.p_sort, 'cost');
  assert.equal(c.p_sort, 'cost');
});

test('the search is escaped for ilike', () => {
  assert.equal(pageArgs(OWNER, { q: '50%_a\\b', sort: 'newest', page: 1 }).p_q, escapeLike('50%_a\\b'));
  assert.equal(pageArgs(OWNER, { q: '50%', sort: 'newest', page: 1 }).p_q, '50\\%');
});

test('resolveArgs passes months and search through and caps at 100', () => {
  const a = resolveArgs(OWNER, { ids: ['x'], months: ['2026-11', '2026-10'], q: 'leeds' });
  assert.deepEqual(a, { p_owner: OWNER, p_ids: ['x'], p_months: ['2026-11', '2026-10'], p_q: 'leeds', p_limit: 100 });
});

const base: ReportsDbRow = {
  lead_id: 'L1', created_at: '2026-11-30T10:00:00Z', title: '1 High St', postcode: 'LS1 1AA',
  funnel_id: null, website_id: null, available: true, poor_data: false,
  funnel_pence: null, website_pence: null, website_status: null, website_refunded: false,
  website_billing_mode: null, calc_billable: null, source: 'other',
};

test('funnel charge shows in pounds', () => {
  const r = toReportRow({ ...base, source: 'funnel', funnel_id: 'f', funnel_pence: '350' });
  assert.equal(r.cost, '£3.50');
  assert.equal(r.costPence, 350);
});

test('website charge, refund, free and older pricing', () => {
  assert.equal(toReportRow({ ...base, source: 'website', website_pence: 500, website_status: 'charged' }).cost, '£5.00');
  const ref = toReportRow({ ...base, source: 'website', website_pence: 500, website_status: 'charged', website_refunded: true });
  assert.equal(ref.cost, 'Refunded');
  assert.equal(ref.costPence, 0);
  assert.equal(toReportRow({ ...base, source: 'website', website_billing_mode: 'free' }).cost, 'Free');
  assert.equal(toReportRow({ ...base, source: 'funnel', funnel_id: 'f' }).cost, 'Older pricing');
});

test('ad label comes from the link', () => {
  assert.equal(toReportRow(base).ad, 'Not from an ad');
  const r = toReportRow(base, { match: 'code', code: 'SI-ab-5b-1', angle: '5b' });
  assert.notEqual(r.ad, 'Not from an ad');
});

test('an unavailable report says so and exposes only the view fields', () => {
  const r = toReportRow({ ...base, available: false, poor_data: true, title: null });
  assert.equal(r.available, false);
  assert.deepEqual(Object.keys(r).sort(), ['ad', 'available', 'cost', 'costPence', 'createdAt', 'id', 'title']);
});
