import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK_METADATA_KEYS,
  applyBlockFailed,
  applyBlockPaid,
  chargeNextBlock,
  onCardUpdated,
  safeReturnPath,
  startCardSetup,
  switchOff,
  switchOn,
  type IntentLike,
  type IntentParams,
  type StripeCoreDeps,
} from './stripe-core.ts';
import type { AccountRow } from './store.ts';

const acct = (o: Partial<AccountRow> = {}): AccountRow => ({
  ownerId: 'O1', switchedOn: true, state: 'active', failedAt: null, slotsPaid: 0, slotsUsed: 0, slotsReserved: 0, declines: 0, disputes: 0, switchOnPending: false, ...o,
});

function fake(o: {
  paid?: boolean; card?: boolean; account?: AccountRow | null; tax?: boolean; intent?: 'succeeded' | 'requires_action' | 'throw';
  unpaid?: boolean; applied?: boolean; firstFailure?: boolean; attempt?: number;
  earlierPi?: string | null; earlierStatus?: string; retrieveFails?: boolean;
} = {}) {
  const log: string[] = [];
  const intents: IntentParams[] = [];
  const upserts: unknown[] = [];
  const payments: string[] = [];
  const receipts: unknown[] = [];
  const declined: unknown[] = [];
  const store = {
    blockOpen: async (_o: string, size: number, price: number, vat: number) => (log.push(`open:${size}:${price}:${vat}`), { blockId: 'B1', blockNo: 3, attempt: o.attempt ?? 1, status: 'pending', existing: o.earlierPi !== undefined, inFlight: false, paymentIntentId: o.earlierPi ?? null }),
    blockPaid: async () => (log.push('paid'), { applied: o.applied ?? true }),
    blockFailed: async (_b: string, code: string, disputed?: boolean, pi?: string | null) => (log.push(`failed:${code}:${disputed === true}${pi ? `:${pi}` : ''}`), { applied: true, firstFailure: o.firstFailure ?? true }),
    setBlockPaymentIntent: async (_b: string, id: string) => void log.push(`savepi:${id}`),
    account: async () => (o.account === undefined ? acct() : o.account),
    upsertAccount: async (_o: string, patch: unknown) => void upserts.push(patch),
    hasUnpaidBlock: async () => o.unpaid ?? false,
  };
  const deps: StripeCoreDeps = {
    store,
    settings: async () => ({ blockSize: 10, pricePence: 350 }),
    stripeTax: o.tax ?? false,
    profile: async () => ({ email: 'a@b.c', stripeCustomerId: 'cus_1', defaultPaymentMethodId: o.card === false ? null : 'pm_1', paid: o.paid ?? true }),
    createIntent: async (p) => {
      intents.push(p);
      if (o.intent === 'throw') throw Object.assign(new Error('declined'), { code: 'card_declined' });
      return { id: 'pi_1', status: o.intent ?? 'succeeded', amount: p.amountPence } as IntentLike;
    },
    retrieveIntent: async (id) => {
      log.push(`retrieve:${id}`);
      if (o.retrieveFails) throw new Error('stripe down');
      return { id, status: o.earlierStatus ?? 'canceled', amount: 3500 } as IntentLike;
    },
    recordPayment: async (pi) => void payments.push(pi.id),
    sendReceipt: async (_o, p) => void receipts.push(p),
    onDeclined: async (...a) => void declined.push(a),
    drainHeld: async () => void log.push('drain'),
    recordActivity: async (_o, kind, key) => void log.push(`activity:${kind}:${key}`),
    adminDisputeEmail: async () => void log.push('admin'),
    createSetupSession: async (p) => `https://stripe.test${p.returnPath}`,
    now: () => new Date('2026-11-30T10:00:00Z'),
  };
  return { deps, log, intents, upserts, payments, receipts, declined };
}

test('the idempotency key includes the attempt, and the metadata is exactly the allowed keys', async () => {
  const a = fake({ attempt: 1 });
  await chargeNextBlock('O1', a.deps);
  const b = fake({ attempt: 2 });
  await chargeNextBlock('O1', b.deps);
  assert.equal(a.intents[0].idempotencyKey, 'adblock:O1:3:1');
  assert.equal(b.intents[0].idempotencyKey, 'adblock:O1:3:2');
  assert.deepEqual(Object.keys(a.intents[0].metadata).sort(), [...BLOCK_METADATA_KEYS].sort());
  assert.equal(a.intents[0].metadata.kind, 'ad_report_block');
  assert.equal(a.intents[0].description, 'Stayful ad reports: 10 reports');
});

test('VAT off charges 3500, on charges 4200', async () => {
  const off = fake();
  await chargeNextBlock('O1', off.deps);
  assert.equal(off.intents[0].amountPence, 3500);
  assert.ok(off.log.includes('open:10:3500:0'));
  const on = fake({ tax: true });
  await chargeNextBlock('O1', on.deps);
  assert.equal(on.intents[0].amountPence, 4200);
  assert.ok(on.log.includes('open:10:3500:700'));
});

test('a free member is refused: no block, no charge; an active account moves to plan_ended', async () => {
  const f = fake({ paid: false });
  const r = await chargeNextBlock('O1', f.deps);
  assert.equal(r.outcome, 'plan_ended');
  assert.equal(f.intents.length, 0);
  assert.equal(f.log.some((l) => l.startsWith('open')), false);
  assert.deepEqual(f.upserts, [{ state: 'plan_ended' }]);
  const g = fake({ paid: false, account: acct({ state: 'off' }) });
  await chargeNextBlock('O1', g.deps);
  assert.deepEqual(g.upserts, []);
  const s = fake({ paid: false });
  assert.deepEqual(await switchOn('O1', s.deps), { outcome: 'not_paid' });
  assert.deepEqual(s.upserts, []);
});

test('a success adds the slots, records the payment and sends one receipt; applied twice is one receipt', async () => {
  const f = fake();
  assert.equal((await chargeNextBlock('O1', f.deps)).outcome, 'paid');
  assert.equal(f.receipts.length, 1);
  assert.deepEqual(f.receipts[0], { size: 10, amountPence: 3500 });
  assert.deepEqual(f.payments, ['pi_1']);
  const pi = { id: 'pi_1', status: 'succeeded', amount: 3500 };
  const first = fake({ applied: true });
  await applyBlockPaid(first.deps, { ownerId: 'O1', blockId: 'B1', pi, size: 10 });
  const second = fake({ applied: false });
  await applyBlockPaid(second.deps, { ownerId: 'O1', blockId: 'B1', pi, size: 10 });
  assert.equal(first.receipts.length, 1);
  assert.equal(second.receipts.length, 0);
});

test('a decline fails the block and calls onDeclined once; a second failure on the same block does not', async () => {
  const f = fake({ intent: 'throw' });
  const r = await chargeNextBlock('O1', f.deps);
  assert.deepEqual(r, { outcome: 'declined', code: 'card_declined' });
  assert.ok(f.log.includes('failed:card_declined:false'));
  assert.deepEqual(f.declined, [['O1', 3, { disputed: false }]]);
  const again = fake({ intent: 'throw', firstFailure: false });
  await chargeNextBlock('O1', again.deps);
  assert.equal(again.declined.length, 0);
  assert.equal(f.receipts.length, 0);
});

test('authentication required and a missing card are declines (no_card makes no PaymentIntent)', async () => {
  const a = fake({ intent: 'requires_action' });
  assert.deepEqual(await chargeNextBlock('O1', a.deps), { outcome: 'declined', code: 'authentication_required' });
  const n = fake({ card: false });
  assert.deepEqual(await chargeNextBlock('O1', n.deps), { outcome: 'declined', code: 'no_card' });
  assert.equal(n.intents.length, 0);
  assert.equal(n.declined.length, 1);
});

test('chargeNextBlock never throws', async () => {
  const f = fake();
  f.deps.store.blockOpen = async () => {
    throw new Error('db');
  };
  assert.deepEqual(await chargeNextBlock('O1', f.deps), { outcome: 'error' });
});

test('a dispute fails the block as disputed, calls the decline hook and emails the admins once', async () => {
  const f = fake();
  await applyBlockFailed(f.deps, { ownerId: 'O1', blockId: 'B1', blockNo: 3, code: 'disputed', disputed: true });
  assert.ok(f.log.includes('failed:disputed:true'));
  assert.deepEqual(f.declined, [['O1', 3, { disputed: true }]]);
  assert.ok(f.log.includes('admin'));
});

test('switchOn needs a paid plan and a card; with no slots it charges the first block and logs once a day', async () => {
  const noCard = fake({ card: false });
  assert.deepEqual(await switchOn('O1', noCard.deps), { outcome: 'needs_card' });
  const f = fake({ account: null });
  const r = await switchOn('O1', f.deps);
  assert.equal(r.outcome, 'on');
  assert.equal(r.charge?.outcome, 'paid');
  assert.deepEqual(f.upserts[0], { switchedOn: true, switchOnPending: false, state: 'active' });
  assert.ok(f.log.includes('activity:ad_reports_switched_on:ad_reports_on:O1:2026-11-30'));
  // slots left: no charge
  const g = fake({ account: acct({ state: 'off', switchedOn: false, slotsPaid: 10, slotsUsed: 2 }) });
  const s = await switchOn('O1', g.deps);
  assert.equal(s.charge, undefined);
  assert.equal(g.intents.length, 0);
});

test('switchOff keeps the slots: off, nothing else', async () => {
  const f = fake();
  assert.deepEqual(await switchOff('O1', f.deps), { outcome: 'off' });
  assert.deepEqual(f.upserts, [{ switchedOn: false, switchOnPending: false, state: 'off' }]);
});

test('onCardUpdated pays when payment_failed, contact_only or owing; drains on success; skips otherwise', async () => {
  for (const state of ['payment_failed', 'contact_only'] as const) {
    const f = fake({ account: acct({ state }) });
    assert.equal((await onCardUpdated('O1', f.deps)).outcome, 'paid');
    assert.ok(f.log.includes('drain'));
  }
  const owing = fake({ unpaid: true });
  assert.equal((await onCardUpdated('O1', owing.deps)).outcome, 'paid');
  const fine = fake();
  assert.equal((await onCardUpdated('O1', fine.deps)).outcome, 'skipped');
  assert.equal(fine.intents.length, 0);
  const none = fake({ account: null });
  assert.equal((await onCardUpdated('O1', none.deps)).outcome, 'skipped');
  const declined = fake({ account: acct({ state: 'payment_failed' }), intent: 'throw' });
  assert.equal((await onCardUpdated('O1', declined.deps)).outcome, 'declined');
  assert.equal(declined.log.includes('drain'), false);
});

test('card setup returns the Stripe url and only ever returns to a path on this site', async () => {
  const f = fake();
  assert.deepEqual(await startCardSetup('O1', '/leads/ads/reports', f.deps), { url: 'https://stripe.test/leads/ads/reports' });
  assert.equal(safeReturnPath('//evil.com'), '/leads/ads/reports');
  assert.equal(safeReturnPath('https://evil.com'), '/leads/ads/reports');
  assert.equal(safeReturnPath('/account/billing'), '/account/billing');
});

test('a block already in flight starts no PaymentIntent; two concurrent card updates charge once', async () => {
  const f = fake({ account: acct({ state: 'payment_failed' }) });
  let open = false;
  f.deps.store.blockOpen = async () => {
    const inFlight = open;
    open = true;
    return { blockId: 'B1', blockNo: 3, attempt: 1, status: 'pending', existing: inFlight, inFlight, paymentIntentId: null };
  };
  const [a, b] = await Promise.all([onCardUpdated('O1', f.deps), onCardUpdated('O1', f.deps)]);
  assert.equal(f.intents.length, 1);
  assert.deepEqual([a.outcome, b.outcome].sort(), ['in_flight', 'paid']);
  assert.equal(f.receipts.length, 1);
});

test('the PaymentIntent id is saved on the block as soon as it exists, and a decline keeps the declined intent', async () => {
  const f = fake();
  await chargeNextBlock('O1', f.deps);
  assert.ok(f.log.indexOf('savepi:pi_1') >= 0 && f.log.indexOf('savepi:pi_1') < f.log.indexOf('paid'));
  const d = fake({ intent: 'throw' });
  d.deps.createIntent = async () => {
    throw Object.assign(new Error('declined'), { code: 'card_declined', payment_intent: { id: 'pi_dec' } });
  };
  await chargeNextBlock('O1', d.deps);
  assert.ok(d.log.includes('savepi:pi_dec'));
});

test('a stale pending block asks Stripe about the earlier PaymentIntent first: succeeded is paid, no new charge', async () => {
  const f = fake({ earlierPi: 'pi_old', earlierStatus: 'succeeded' });
  assert.equal((await chargeNextBlock('O1', f.deps)).outcome, 'paid');
  assert.equal(f.intents.length, 0);
  assert.ok(f.log.includes('retrieve:pi_old') && f.log.includes('paid'));
  assert.equal(f.receipts.length, 1);
});

test('a stale pending block whose earlier PaymentIntent is still settling starts no new charge', async () => {
  for (const status of ['processing', 'requires_action', 'requires_confirmation']) {
    const f = fake({ earlierPi: 'pi_old', earlierStatus: status });
    assert.equal((await chargeNextBlock('O1', f.deps)).outcome, 'in_flight', status);
    assert.equal(f.intents.length, 0, status);
  }
});

test('a failed or canceled earlier PaymentIntent lets the new attempt go ahead; one Stripe cannot read charges nothing', async () => {
  for (const status of ['canceled', 'requires_payment_method']) {
    const f = fake({ earlierPi: 'pi_old', earlierStatus: status });
    assert.equal((await chargeNextBlock('O1', f.deps)).outcome, 'paid', status);
    assert.equal(f.intents.length, 1, status);
  }
  const down = fake({ earlierPi: 'pi_old', retrieveFails: true });
  assert.equal((await chargeNextBlock('O1', down.deps)).outcome, 'error');
  assert.equal(down.intents.length, 0);
  // A block with no earlier attempt asks Stripe nothing.
  const fresh = fake();
  await chargeNextBlock('O1', fresh.deps);
  assert.equal(fresh.log.some((l) => l.startsWith('retrieve:')), false);
});

test('a failure webhook passes its PaymentIntent id on, so the store can ignore an earlier attempt', async () => {
  const f = fake();
  await applyBlockFailed(f.deps, { ownerId: 'O1', blockId: 'B1', blockNo: 3, code: 'card_declined', paymentIntentId: 'pi_old' });
  assert.ok(f.log.includes('failed:card_declined:false:pi_old'));
});

test('switchOn with no card remembers the wish; the card arriving switches on and charges the first block', async () => {
  const none = fake({ card: false, account: null });
  assert.deepEqual(await switchOn('O1', none.deps), { outcome: 'needs_card' });
  assert.deepEqual(none.upserts, [{ switchedOn: false, switchOnPending: true }]);
  assert.equal(none.intents.length, 0);
  // an account that is already on keeps its switch
  const on = fake({ card: false, account: acct({ switchedOn: true }) });
  await switchOn('O1', on.deps);
  assert.deepEqual(on.upserts, [{ switchOnPending: true }]);

  // the card is saved: the webhook calls onCardUpdated, which switches on
  const pending = fake({ account: acct({ switchedOn: false, state: 'off', switchOnPending: true }) });
  const r = await onCardUpdated('O1', pending.deps);
  assert.equal(r.outcome, 'paid');
  assert.deepEqual(pending.upserts[0], { switchedOn: true, switchOnPending: false, state: 'active' });
  assert.equal(pending.intents.length, 1);
  assert.ok(pending.log.includes('drain'));
  assert.ok(pending.log.some((l) => l.startsWith('activity:ad_reports_switched_on')));
});

test('a pending switch with a plan that has ended is not switched on', async () => {
  const f = fake({ paid: false, account: acct({ switchedOn: false, state: 'off', switchOnPending: true }) });
  assert.equal((await onCardUpdated('O1', f.deps)).outcome, 'plan_ended');
  assert.equal(f.intents.length, 0);
});
