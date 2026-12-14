import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADD_CARD_HEADING, ADD_CARD_LINE, brandName, capMessage, confirmLine, declineMessage } from './wording.ts';

const off = { netPence: 350, vatPence: 0, totalPence: 350 };
const on = { netPence: 350, vatPence: 70, totalPence: 420 };

test('confirm line, VAT off and on', () => {
  assert.equal(confirmLine(off, { brand: 'visa', last4: '4242' }), 'This costs £3.50, charged to Visa ending 4242. Continue?');
  assert.equal(confirmLine(on, { brand: 'visa', last4: '4242' }), 'This costs £3.50 + VAT (£4.20), charged to Visa ending 4242. Continue?');
});

test('brand names', () => {
  assert.equal(brandName('visa'), 'Visa');
  assert.equal(brandName('mastercard'), 'Mastercard');
  assert.equal(brandName('amex'), 'American Express');
  assert.equal(brandName('diners'), 'Diners');
  assert.equal(brandName('cartes_bancaires'), 'Cartes Bancaires');
});

test('add card and cap wording', () => {
  assert.equal(ADD_CARD_HEADING, 'Add your card');
  assert.equal(ADD_CARD_LINE, 'Nothing is charged until you confirm.');
  assert.equal(capMessage(10), "You have reached today's limit of 10 deal uses. It resets at midnight. Ask us if you need more.");
});

test('decline messages', () => {
  const sca = 'Your bank needs you to confirm this payment. Please update your card and try again.';
  assert.equal(declineMessage('authentication_required'), sca);
  assert.equal(declineMessage('requires_action'), sca);
  assert.equal(declineMessage('expired_card'), 'Your card has expired. Please add a new card.');
  const generic = 'Your card was declined. Nothing was charged and nothing was unlocked. Please check with your bank or add another card.';
  for (const c of ['card_declined', 'insufficient_funds', 'weird', null, undefined]) assert.equal(declineMessage(c), generic);
});
