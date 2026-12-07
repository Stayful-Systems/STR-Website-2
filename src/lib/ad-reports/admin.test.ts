import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSetActive, planSetActive, shapeAdReportsAdmin, type AdReportsAccountInput } from './admin.ts';

const acct = (ownerId: string, over: Partial<AdReportsAccountInput> = {}): AdReportsAccountInput => ({
  ownerId, switchedOn: true, state: 'active', failedAt: null, slotsPaid: 10, slotsUsed: 3, slotsReserved: 1, declines: 0, disputes: 0, ...over,
});

test('rows carry counts and states, totals add them, trouble sorts first', () => {
  const view = shapeAdReportsAdmin({
    accounts: [acct('b'), acct('a', { state: 'payment_failed', failedAt: '2026-11-01T10:00:00Z', declines: 2, slotsPaid: 20, slotsUsed: 20, slotsReserved: 0 }), acct('c', { switchedOn: false, state: 'off', slotsPaid: 0, slotsUsed: 0, slotsReserved: 0 })],
    emails: new Map([['a', 'a@example.com']]),
    paidBlocks: new Map([['a', 2], ['b', 1]]),
    heldByOwner: new Map([['a', 4]]),
    contactOnlyByOwner: new Map([['a', 1]]),
    untaggedByOwner: new Map([['b', 7]]),
  });
  assert.deepEqual(view.rows.map((r) => r.ownerId), ['a', 'b', 'c']);
  const a = view.rows[0];
  assert.equal(a.email, 'a@example.com');
  assert.equal(a.slotsLeft, 0);
  assert.equal(a.held, 4);
  assert.equal(a.canSetActive, true);
  const b = view.rows[1];
  assert.equal(b.email, null);
  assert.equal(b.slotsLeft, 6);
  assert.equal(b.untagged, 7);
  assert.equal(view.totals.members, 3);
  assert.equal(view.totals.switchedOn, 2);
  assert.equal(view.totals.blocksBought, 3);
  assert.equal(view.totals.slotsLeft, 6);
  assert.equal(view.totals.held, 4);
  assert.equal(view.totals.paymentFailed, 1);
  assert.equal(view.totals.untagged, 7);
});

test('a row carries no field that could hold landlord details', () => {
  const view = shapeAdReportsAdmin({
    accounts: [acct('a')], emails: new Map(), paidBlocks: new Map(), heldByOwner: new Map(), contactOnlyByOwner: new Map(), untaggedByOwner: new Map(),
  });
  const keys = Object.keys(view.rows[0]).sort();
  assert.deepEqual(keys, [
    'blocksBought', 'canSetActive', 'contactOnly', 'declines', 'disputes', 'email', 'failedAt', 'held', 'ownerId',
    'slotsLeft', 'slotsPaid', 'slotsReserved', 'slotsUsed', 'state', 'switchedOn', 'untagged',
  ]);
});

test('set active is offered only from contact only and payment failed', () => {
  assert.equal(canSetActive('contact_only'), true);
  assert.equal(canSetActive('payment_failed'), true);
  for (const s of ['active', 'plan_ended', 'off'] as const) assert.equal(canSetActive(s), false);
  assert.equal(planSetActive('contact_only').ok, true);
  assert.equal(planSetActive('active').ok, false);
  assert.equal(planSetActive('off').ok, false);
  assert.equal(planSetActive(null).ok, false);
});
