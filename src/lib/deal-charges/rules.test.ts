import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargePrice, effectiveCap, formatPounds, idempotencyKey } from './rules.ts';

test('VAT off: net is the total', () => {
  assert.deepEqual(chargePrice({ netPence: 350, vatOn: false, vatPct: 20 }), { netPence: 350, vatPence: 0, totalPence: 350 });
});

test('VAT on: 20% of 350 is 70', () => {
  assert.deepEqual(chargePrice({ netPence: 350, vatOn: true, vatPct: 20 }), { netPence: 350, vatPence: 70, totalPence: 420 });
});

test('VAT rounds half up', () => {
  assert.equal(chargePrice({ netPence: 350, vatOn: true, vatPct: 15 }).vatPence, 53); // 52.5
  assert.equal(chargePrice({ netPence: 333, vatOn: true, vatPct: 20 }).vatPence, 67); // 66.6
  assert.equal(chargePrice({ netPence: 342, vatOn: true, vatPct: 20 }).vatPence, 68); // 68.4
});

test('formatPounds', () => {
  assert.equal(formatPounds(350), '£3.50');
  assert.equal(formatPounds(420), '£4.20');
  assert.equal(formatPounds(5), '£0.05');
  assert.equal(formatPounds(0), '£0.00');
  assert.equal(formatPounds(100000), '£1000.00');
});

test('effectiveCap: an override wins, including 0', () => {
  assert.equal(effectiveCap(10, null), 10);
  assert.equal(effectiveCap(10, undefined), 10);
  assert.equal(effectiveCap(10, 25), 25);
  assert.equal(effectiveCap(10, 0), 0);
  assert.equal(effectiveCap(10, -3), 10);
  assert.equal(effectiveCap(10, 1.5), 10);
});

test('idempotencyKey', () => {
  assert.equal(idempotencyKey('abc', 2), 'dealcharge:abc:2');
  assert.notEqual(idempotencyKey('abc', 1), idempotencyKey('abc', 2));
});

import { creditPurchaseRefused } from './rules.ts';
test('credit purchase of a full analysis is refused only with the switch on and for non-admins', () => {
  assert.equal(creditPurchaseRefused({ enabled: true }, false), true);
  assert.equal(creditPurchaseRefused({ enabled: true }, true), false);
  assert.equal(creditPurchaseRefused({ enabled: false }, false), false);
});
