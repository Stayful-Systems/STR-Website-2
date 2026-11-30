import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costLabel, costSortPence, adLabel, reportAvailable, type CostFacts } from './labels.ts';

const base: CostFacts = {
  source: 'funnel', funnelPence: null, websitePence: null, websiteStatus: null, websiteRefunded: false,
  websiteBillingMode: null, calcBillable: null, available: true, poorData: false,
};
const f = (o: Partial<CostFacts>): CostFacts => ({ ...base, ...o });

test('funnel charge shows money', () => {
  assert.equal(costLabel(f({ funnelPence: 600 })), '£6.00');
  assert.equal(costLabel(f({ funnelPence: 1250 })), '£12.50');
  assert.equal(costSortPence(f({ funnelPence: 600 })), 600);
});

test('website charge: charged, refunded, unpaid', () => {
  const w = { source: 'website' as const, websitePence: 400 };
  assert.equal(costLabel(f({ ...w, websiteStatus: 'charged' })), '£4.00');
  assert.equal(costLabel(f({ ...w, websiteStatus: 'charged', websiteRefunded: true })), 'Refunded');
  assert.equal(costLabel(f({ ...w, websiteStatus: 'unpaid' })), 'Unpaid');
  assert.equal(costSortPence(f({ ...w, websiteStatus: 'charged' })), 400);
  assert.equal(costSortPence(f({ ...w, websiteStatus: 'unpaid' })), 0);
  assert.equal(costSortPence(f({ ...w, websiteStatus: 'charged', websiteRefunded: true })), 0);
});

test('free and calculator', () => {
  assert.equal(costLabel(f({ source: 'website', websiteBillingMode: 'free' })), 'Free');
  assert.equal(costLabel(f({ source: 'calculator', calcBillable: false })), 'Free');
  assert.equal(costLabel(f({ source: 'calculator', calcBillable: true })), 'Billed by your lead database');
  assert.equal(costSortPence(f({ source: 'calculator', calcBillable: true })), 0);
});

test('funnel with no row', () => {
  assert.equal(costLabel(f({})), 'Older pricing');
  assert.equal(costLabel(f({ poorData: true })), 'Free');
  assert.equal(costLabel(f({ available: false })), 'Free');
  assert.equal(costLabel(f({ funnelPence: 0 })), 'Older pricing');
});

test('website and other with no row', () => {
  assert.equal(costLabel(f({ source: 'website' })), 'Not charged');
  assert.equal(costLabel(f({ source: 'website', poorData: true })), 'Free');
  assert.equal(costLabel(f({ source: 'website', available: false })), 'Free');
  assert.equal(costLabel(f({ source: 'other' })), 'Not charged');
  assert.equal(costLabel(f({ source: 'other', poorData: true })), 'Free');
  assert.equal(costLabel(f({ source: 'calculator' })), 'Not charged');
});

test('adLabel', () => {
  assert.equal(adLabel(null), 'Not from an ad');
  assert.equal(adLabel({ match: null, code: 'SI-AB-5b-1', angle: '5b' }), 'Not from an ad');
  assert.equal(adLabel({ match: 'unknown', code: null, angle: null }), 'Not from an ad');
  assert.equal(adLabel({ match: 'code', code: null, angle: '5b' }), 'Not from an ad');
  const l = adLabel({ match: 'code', code: 'SI-AB-5b-1', angle: '5b' });
  assert.ok(l.length > 0 && l !== 'Not from an ad');
  assert.equal(adLabel({ match: 'ad_id', code: 'SI-AB-5b-1', angle: '5b' }), l);
});

test('reportAvailable', () => {
  assert.equal(reportAvailable(null), false);
  assert.equal(reportAvailable({ property: {} }), false);
  assert.equal(reportAvailable({ financials: {} }), false);
  assert.equal(reportAvailable({ property: {}, financials: {} }), true);
});
