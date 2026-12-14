import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choosePayer, cardExpired, type PayerFacts, type PayerCard } from './payer.ts';

const now = new Date('2026-12-14T10:00:00Z');
const card = (id: string, o: Partial<PayerCard> = {}): PayerCard => ({ id, brand: 'visa', last4: id.slice(-4), expMonth: 12, expYear: 2028, ...o });
const base = (o: Partial<PayerFacts> = {}): PayerFacts => ({
  link: { memberStatus: 'active', stripeAccount: 'acct_1', stripeCustomerId: 'cus_a', dealPmId: null, checkedAt: '2026-12-14T09:55:00Z' },
  ownAccountId: 'acct_1',
  academyCustomer: { invoiceDefaultPmId: null, subscriptions: [], cards: [card('pm_one')] },
  profile: { stripeCustomerId: 'cus_i', defaultPmId: 'pm_int' },
  intelligenceCard: card('pm_int'),
  now,
  ...o,
});
const ac = (c: Partial<NonNullable<PayerFacts['academyCustomer']>>) => ({ invoiceDefaultPmId: null, subscriptions: [], cards: [card('pm_one')], ...c });

test('cardExpired: this month is good, last month is not', () => {
  assert.equal(cardExpired({ expMonth: 12, expYear: 2026 }, now), false);
  assert.equal(cardExpired({ expMonth: 11, expYear: 2026 }, now), true);
  assert.equal(cardExpired({ expMonth: 1, expYear: 2027 }, now), false);
});

test('academy happy path: the single attached card', () => {
  const d = choosePayer(base());
  assert.deepEqual(d, { kind: 'academy', customerId: 'cus_a', paymentMethodId: 'pm_one', card: { brand: 'visa', last4: '_one' } });
});

test('deal_pm_id is preferred over the invoice default and subscription', () => {
  const f = base({
    link: { memberStatus: 'active', stripeAccount: 'acct_1', stripeCustomerId: 'cus_a', dealPmId: 'pm_deal', checkedAt: '2026-12-14T09:55:00Z' },
    academyCustomer: ac({ invoiceDefaultPmId: 'pm_inv', subscriptions: [{ status: 'active', defaultPmId: 'pm_sub' }], cards: [card('pm_deal'), card('pm_inv'), card('pm_sub')] }),
  });
  const d = choosePayer(f);
  assert.equal(d.kind === 'academy' && d.paymentMethodId, 'pm_deal');
});

test('invoice default, then live subscription default, then the single card', () => {
  const cards = [card('pm_inv'), card('pm_sub'), card('pm_x')];
  assert.equal((choosePayer(base({ academyCustomer: ac({ invoiceDefaultPmId: 'pm_inv', subscriptions: [{ status: 'active', defaultPmId: 'pm_sub' }], cards }) })) as { paymentMethodId: string }).paymentMethodId, 'pm_inv');
  assert.equal((choosePayer(base({ academyCustomer: ac({ subscriptions: [{ status: 'canceled', defaultPmId: 'pm_x' }, { status: 'past_due', defaultPmId: 'pm_sub' }], cards }) })) as { paymentMethodId: string }).paymentMethodId, 'pm_sub');
  assert.equal((choosePayer(base()) as { paymentMethodId: string }).paymentMethodId, 'pm_one');
  // Several cards and nothing marked: not guessed.
  const none = choosePayer(base({ academyCustomer: ac({ cards }) }));
  assert.deepEqual(none, { kind: 'needs_card', reason: 'not_usable', target: 'academy' });
  // A deal_pm_id no longer attached falls through.
  const gone = choosePayer(base({ link: { memberStatus: 'active', stripeAccount: 'acct_1', stripeCustomerId: 'cus_a', dealPmId: 'pm_detached', checkedAt: '2026-12-14T09:55:00Z' } }));
  assert.equal(gone.kind === 'academy' && gone.paymentMethodId, 'pm_one');
});

test('an expired deal_pm_id falls to the next card; never an expired card', () => {
  const f = base({
    link: { memberStatus: 'active', stripeAccount: 'acct_1', stripeCustomerId: 'cus_a', dealPmId: 'pm_old', checkedAt: '2026-12-14T09:55:00Z' },
    academyCustomer: ac({ invoiceDefaultPmId: 'pm_inv', cards: [card('pm_old', { expYear: 2025 }), card('pm_inv')] }),
  });
  assert.equal(choosePayer(f).kind === 'academy' && (choosePayer(f) as { paymentMethodId: string }).paymentMethodId, 'pm_inv');
  const allExpired = choosePayer(base({ academyCustomer: ac({ cards: [card('pm_old', { expYear: 2025 })] }) }));
  assert.deepEqual(allExpired, { kind: 'needs_card', reason: 'expired', target: 'academy' });
});

test('account mismatch or missing ids go to Intelligence', () => {
  for (const link of [
    { memberStatus: 'active', stripeAccount: 'acct_other', stripeCustomerId: 'cus_a', dealPmId: null, checkedAt: '2026-12-14T09:55:00Z' },
    { memberStatus: 'active', stripeAccount: null, stripeCustomerId: 'cus_a', dealPmId: null, checkedAt: '2026-12-14T09:55:00Z' },
    { memberStatus: 'active', stripeAccount: 'acct_1', stripeCustomerId: null, dealPmId: null, checkedAt: '2026-12-14T09:55:00Z' },
  ]) {
    const d = choosePayer(base({ link }));
    assert.equal(d.kind, 'intelligence');
    assert.equal(d.kind === 'intelligence' && d.customerId, 'cus_i');
  }
  assert.equal(choosePayer(base({ ownAccountId: null })).kind, 'intelligence');
});

test('member not active: Intelligence even with stripe ids present', () => {
  for (const memberStatus of ['paused', 'none', null]) {
    const d = choosePayer(base({ link: { memberStatus, stripeAccount: 'acct_1', stripeCustomerId: 'cus_a', dealPmId: 'pm_one', checkedAt: '2026-12-14T09:55:00Z' } }));
    assert.equal(d.kind, 'intelligence');
  }
  assert.equal(choosePayer(base({ link: null })).kind, 'intelligence');
});

test('active and matching but no usable card: needs_card for the academy customer', () => {
  assert.deepEqual(choosePayer(base({ academyCustomer: ac({ cards: [] }) })), { kind: 'needs_card', reason: 'none', target: 'academy' });
  assert.deepEqual(choosePayer(base({ academyCustomer: null })), { kind: 'needs_card', reason: 'not_usable', target: 'academy' });
});

test('no card anywhere: needs_card none; expired Intelligence card; unreadable card', () => {
  assert.deepEqual(choosePayer(base({ link: null, profile: { stripeCustomerId: null, defaultPmId: null }, intelligenceCard: null })), { kind: 'needs_card', reason: 'none', target: 'intelligence' });
  assert.deepEqual(choosePayer(base({ link: null, profile: null })), { kind: 'needs_card', reason: 'none', target: 'intelligence' });
  assert.deepEqual(choosePayer(base({ link: null, intelligenceCard: card('pm_int', { expYear: 2020 }) })), { kind: 'needs_card', reason: 'expired', target: 'intelligence' });
  assert.deepEqual(choosePayer(base({ link: null, intelligenceCard: null })), { kind: 'needs_card', reason: 'not_usable', target: 'intelligence' });
});

test('an old Intelligence customer is kept as it is', () => {
  const d = choosePayer(base({ link: null }));
  assert.deepEqual(d, { kind: 'intelligence', customerId: 'cus_i', paymentMethodId: 'pm_int', card: { brand: 'visa', last4: '_int' } });
});

test('a stale academy answer (older than 10 minutes) never selects the academy card; Intelligence card is used', () => {
  const stale = base({ link: { memberStatus: 'active', stripeAccount: 'acct_1', stripeCustomerId: 'cus_a', dealPmId: null, checkedAt: '2026-12-14T09:00:00Z' } });
  assert.equal(choosePayer(stale).kind, 'intelligence');
  const never = base({ link: { memberStatus: 'active', stripeAccount: 'acct_1', stripeCustomerId: 'cus_a', dealPmId: null, checkedAt: null } });
  assert.equal(choosePayer(never).kind, 'intelligence');
  assert.equal(choosePayer(base()).kind, 'academy');
});
