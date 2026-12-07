import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_AD_REPORT_SETTINGS as S } from './settings.ts';
import { alertsDue, blockPrice, countdownText, isAdRunnable, leftLine, priceLine, shouldSwitchToContactOnly, stripeTaxOn, switchAt } from './rules.ts';

const H = 3_600_000;
const failed = new Date('2026-12-01T10:00:00Z');
const at = (h: number) => new Date(failed.getTime() + h * H);

test('a block is flat 35 pounds with VAT off, 42 pounds with Stripe Tax on', () => {
  assert.deepEqual(blockPrice(S, false), { pricePence: 3500, vatPence: 0, amountPence: 3500 });
  assert.deepEqual(blockPrice(S, true), { pricePence: 3500, vatPence: 700, amountPence: 4200 });
  assert.equal(blockPrice({ blockSize: 3, pricePence: 333 }, true).vatPence, 200); // 999 * 0.2 = 199.8
});

test('stripeTaxOn is true only for the exact string true', () => {
  assert.equal(stripeTaxOn({ STRIPE_TAX: 'true' }), true);
  for (const v of ['TRUE', '1', 'false', '', undefined]) assert.equal(stripeTaxOn({ STRIPE_TAX: v }), false);
});

test('priceLine and leftLine', () => {
  assert.equal(priceLine(blockPrice(S, false)), '£35');
  assert.equal(priceLine(blockPrice(S, true)), '£35 + VAT');
  assert.equal(priceLine({ pricePence: 3550, vatPence: 0 }), '£35.50');
  assert.equal(leftLine(7, 10), '7 of 10 reports left');
  assert.equal(leftLine(-1, 10), '0 of 10 reports left');
});

test('which states run reports', () => {
  assert.equal(isAdRunnable('active'), true);
  assert.equal(isAdRunnable('payment_failed'), true);
  assert.equal(isAdRunnable('plan_ended'), true);
  assert.equal(isAdRunnable('contact_only'), false);
  assert.equal(isAdRunnable('off'), false);
  assert.equal(isAdRunnable(null), false);
});

test('alertsDue: nothing before the failure, the decline at the failure', () => {
  assert.deepEqual(alertsDue(failed, at(-1), 24, new Set()), []);
  assert.deepEqual(alertsDue(failed, at(0), 24, new Set()), ['declined']);
  assert.deepEqual(alertsDue(failed, at(5), 24, new Set(['declined'])), []);
});

test('alertsDue: 12 hours, 2 hours and the switch each at their time', () => {
  const sent = new Set(['declined']);
  assert.deepEqual(alertsDue(failed, at(11.9), 24, sent), []);
  assert.deepEqual(alertsDue(failed, at(12), 24, sent), ['twelve_hours']);
  assert.deepEqual(alertsDue(failed, at(22), 24, new Set(['declined', 'twelve_hours'])), ['two_hours']);
  assert.deepEqual(alertsDue(failed, at(24), 24, new Set(['declined', 'twelve_hours', 'two_hours'])), ['switched']);
  assert.deepEqual(alertsDue(failed, at(30), 24, new Set(['declined', 'twelve_hours', 'two_hours', 'switched'])), []);
});

test('alertsDue: overdue alerts collapse to the latest, plus an unsent decline', () => {
  assert.deepEqual(alertsDue(failed, at(23), 24, new Set()), ['declined', 'two_hours']);
  assert.deepEqual(alertsDue(failed, at(25), 24, new Set(['declined'])), ['switched']);
  assert.deepEqual(alertsDue(failed, at(25), 24, new Set()), ['declined', 'switched']);
});

test('alertsDue: dedupe, and an earlier kind is never sent after a later one', () => {
  assert.deepEqual(alertsDue(failed, at(23), 24, new Set(['declined', 'two_hours'])), []);
  assert.deepEqual(alertsDue(failed, at(25), 24, new Set(['declined', 'switched'])), []);
  assert.deepEqual(alertsDue(failed, at(23), 24, new Set(['two_hours'])), ['declined']);
});

test('switchAt, shouldSwitchToContactOnly and countdownText', () => {
  assert.equal(switchAt(failed, 24).toISOString(), '2026-12-02T10:00:00.000Z');
  assert.equal(shouldSwitchToContactOnly('payment_failed', failed, at(23.9), 24), false);
  assert.equal(shouldSwitchToContactOnly('payment_failed', failed, at(24), 24), true);
  assert.equal(shouldSwitchToContactOnly('active', failed, at(30), 24), false);
  assert.equal(shouldSwitchToContactOnly('payment_failed', null, at(30), 24), false);
  const sw = switchAt(failed, 24);
  assert.equal(countdownText(sw, at(12.5)), 'Reports stop in 11 hours');
  assert.equal(countdownText(sw, at(23)), 'Reports stop in 1 hour');
  assert.equal(countdownText(sw, at(23.5)), 'Reports stop in 30 minutes');
  assert.equal(countdownText(sw, at(24)), 'Reports have stopped');
});
