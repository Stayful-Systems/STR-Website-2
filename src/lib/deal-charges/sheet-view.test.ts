import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardButtonLabel, isBusy, openingState, stateAfterPay, type SheetState } from './sheet-view.ts';
import type { ConfirmView } from './pay-core.ts';

const price = { netPence: 350, vatPence: 0, totalPence: 350, formatted: '£3.50', vatOn: false, formattedTotal: '£3.50' };
const withCard: ConfirmView = { enabled: true, price, card: { brand: 'visa', last4: '4242' }, needsCard: null, line: 'This costs £3.50, charged to Visa ending 4242. Continue?' };
const noCard: ConfirmView = { enabled: true, price, card: null, needsCard: { reason: 'none', target: 'academy' }, line: null };

test('opening state: confirm with a card, add card without, done when off', () => {
  assert.equal(openingState(withCard).kind, 'confirm');
  const add = openingState(noCard);
  assert.equal(add.kind, 'add_card');
  assert.equal((add as Extract<SheetState, { kind: 'add_card' }>).heading, 'Add your card');
  assert.equal(openingState({ ...withCard, enabled: false }).kind, 'done');
});

test('answers map to states', () => {
  assert.equal(stateAfterPay({ status: 'unlocked', chargeId: 'c' }).kind, 'done');
  assert.equal(stateAfterPay({ status: 'unlocked', free: true }).kind, 'done');
  assert.equal(stateAfterPay({ status: 'processing', chargeId: 'c' }).kind, 'done');
  assert.equal(stateAfterPay({ status: 'needs_card', reason: 'expired', target: 'academy' }).kind, 'add_card');
  assert.deepEqual(stateAfterPay({ status: 'declined', failure: 'x', message: 'Nope' }), { kind: 'declined', message: 'Nope' });
  assert.deepEqual(stateAfterPay({ status: 'cap', cap: 10, message: 'Limit' }), { kind: 'cap', message: 'Limit' });
  assert.equal(stateAfterPay({ status: 'deal_gone' }).kind, 'gone');
  assert.equal(stateAfterPay({ status: 'missing' }).kind, 'gone');
  assert.equal(stateAfterPay({ status: 'signed_out' }).kind, 'sign_in');
  assert.equal(stateAfterPay({ status: 'pending' }).kind, 'error');
});

test('card button label and busy flag', () => {
  assert.equal(cardButtonLabel({ kind: 'declined', message: 'm' }), 'Update card');
  assert.equal(cardButtonLabel(openingState(noCard)), 'Add card');
  assert.equal(cardButtonLabel({ kind: 'add_card', heading: 'h', line: 'l', reason: 'expired' }), 'Update card');
  assert.equal(isBusy({ kind: 'paying' }), true);
  assert.equal(isBusy({ kind: 'confirm', line: 'l', card: { brand: 'visa', last4: '1' } }), false);
});
