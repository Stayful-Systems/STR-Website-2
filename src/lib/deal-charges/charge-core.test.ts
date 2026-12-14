import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeUse, retryCharge, webhookPaid, webhookFailed, webhookRefunded, webhookDisputed, type ChargeDeps, type ChargePatch, type ChargeRow, type ChargeStore, type ClaimArgs, type IntentParams, type PaymentRow } from './charge-core.ts';
import { runReconcile, type FoundIntent } from './reconcile.ts';
import { DEFAULT_DEAL_CHARGE_SETTINGS } from './settings.ts';
import type { PayerDecision } from './payer.ts';

const NOW = new Date('2026-12-14T12:00:00Z');
const CARD: PayerDecision = { kind: 'intelligence', customerId: 'cus_1', paymentMethodId: 'pm_1', card: { brand: 'visa', last4: '4242' } };

function world(over: { settings?: Partial<typeof DEFAULT_DEAL_CHARGE_SETTINGS>; payer?: PayerDecision; live?: boolean; pi?: (p: IntentParams, key: string) => Promise<{ id: string; status: string }>; err?: unknown } = {}) {
  const rows = new Map<string, ChargeRow>();
  const payments = new Map<string, PaymentRow>();
  const stripeCalls: { p: IntentParams; key: string }[] = [];
  const cancelled: string[] = [];
  let n = 0;
  const store: ChargeStore = {
    claim: async (a: ClaimArgs) => {
      const dealId = a.use.kind === 'deal' ? a.use.dealId : null;
      for (const r of rows.values()) if (r.userId === a.userId && (dealId ? (r as ChargeRow & { dealId?: string | null }).dealId === dealId : false) && r.status !== 'failed') return { ok: false, code: 'already', id: r.id, status: r.status };
      if ([...rows.values()].filter((r) => r.userId === a.userId && r.status !== 'failed').length >= a.cap) return { ok: false, code: 'cap' };
      const id = `ch_${++n}`;
      rows.set(id, { id, userId: a.userId, kind: a.use.kind, status: 'pending', totalPence: a.netPence + a.vatPence, netPence: a.netPence, vatPence: a.vatPence, customerId: a.customerId, paymentMethodId: a.paymentMethodId, paymentIntentId: null, attempt: 1, failureCode: null, createdAt: NOW.toISOString(), dealId } as ChargeRow & { dealId: string | null });
      return { ok: true, id };
    },
    get: async (id) => rows.get(id) ?? null,
    update: async (id, patch: ChargePatch) => {
      const r = rows.get(id)!;
      rows.set(id, { ...r, ...patch } as ChargeRow);
    },
    recordPayment: async (p) => {
      if (!payments.has(p.id)) payments.set(p.id, p);
    },
    pendingBefore: async (iso) => [...rows.values()].filter((r) => r.status === 'pending' && r.createdAt < iso),
  };
  const deps: ChargeDeps = {
    store,
    settings: async () => ({ ...DEFAULT_DEAL_CHARGE_SETTINGS, enabled: true, ...over.settings }),
    dealLive: async () => over.live ?? true,
    decidePayer: async () => over.payer ?? CARD,
    receiptEmail: async () => 'a@example.com',
    createIntent: async (p, key) => {
      stripeCalls.push({ p, key });
      if (over.err) throw over.err;
      return over.pi ? over.pi(p, key) : { id: 'pi_1', status: 'succeeded' };
    },
    cancelIntent: async (id) => void cancelled.push(id),
    describeError: (e) => e as { type?: string; code?: string },
    now: () => NOW,
    log: () => {},
  };
  return { deps, rows, payments, stripeCalls, cancelled };
}

const use = { kind: 'deal', dealId: 'd1' } as const;

test('succeeded: row succeeded, member_payments once even if the webhook also fires', async () => {
  const w = world();
  const r = await chargeUse('u1', use, w.deps);
  assert.deepEqual(r, { code: 'charged', id: 'ch_1' });
  assert.equal(w.rows.get('ch_1')!.status, 'succeeded');
  assert.equal(w.stripeCalls[0].p.metadata.kind, 'deal_charge');
  assert.equal(w.stripeCalls[0].p.description, 'Stayful Intelligence deal report');
  assert.equal(w.stripeCalls[0].p.receipt_email, 'a@example.com');
  assert.equal(w.stripeCalls[0].key, 'dealcharge:ch_1:1');
  await webhookPaid(w.deps.store, 'ch_1', { id: 'pi_1', amount: 350 }, NOW);
  assert.equal(w.payments.size, 1);
  assert.equal(w.payments.get('pi:pi_1')!.amountPence, 350);
});

test('VAT is named in the description', async () => {
  const w = world({ settings: { vatOn: true } });
  await chargeUse('u1', { kind: 'analyser', propertyKey: 'k' }, w.deps);
  assert.equal(w.stripeCalls[0].p.amount, 420);
  assert.equal(w.stripeCalls[0].p.description, 'Stayful Intelligence deal analysis (includes £0.70 VAT)');
});

test('double click: the second claim is already and Stripe is called once', async () => {
  const w = world();
  await chargeUse('u1', use, w.deps);
  const second = await chargeUse('u1', use, w.deps);
  assert.deepEqual(second, { code: 'already', id: 'ch_1', status: 'succeeded' });
  assert.equal(w.stripeCalls.length, 1);
});

test('the same attempt re-sent uses the same idempotency key; a retry uses the next', async () => {
  const w = world({ err: { type: 'StripeCardError', code: 'card_declined' } });
  const r = await chargeUse('u1', use, w.deps);
  assert.deepEqual(r, { code: 'declined', id: 'ch_1', failure: 'card_declined' });
  assert.equal(w.rows.get('ch_1')!.status, 'failed');
  w.deps.createIntent = async (p, key) => (w.stripeCalls.push({ p, key }), { id: 'pi_2', status: 'succeeded' });
  const retry = await retryCharge('ch_1', w.deps);
  assert.deepEqual(retry, { code: 'charged', id: 'ch_1' });
  assert.deepEqual(w.stripeCalls.map((c) => c.key), ['dealcharge:ch_1:1', 'dealcharge:ch_1:2']);
  assert.equal(w.rows.get('ch_1')!.status, 'succeeded');
  // A row that is not failed cannot be retried.
  assert.equal((await retryCharge('ch_1', w.deps)).code, 'already');
  assert.equal(w.stripeCalls.length, 2);
});

test('cap: no Stripe call', async () => {
  const w = world({ settings: { dailyCap: 1 } });
  await chargeUse('u1', use, w.deps);
  const r = await chargeUse('u1', { kind: 'deal', dealId: 'd2' }, w.deps);
  assert.deepEqual(r, { code: 'cap', cap: 1 });
  assert.equal(w.stripeCalls.length, 1);
});

test('needs_card: nothing written, no Stripe call', async () => {
  const w = world({ payer: { kind: 'needs_card', reason: 'expired', target: 'academy' } });
  const r = await chargeUse('u1', use, w.deps);
  assert.deepEqual(r, { code: 'needs_card', reason: 'expired', target: 'academy' });
  assert.equal(w.rows.size, 0);
  assert.equal(w.stripeCalls.length, 0);
});

test('switch off and deal gone: nothing happens', async () => {
  const off = world({ settings: { enabled: false } });
  assert.deepEqual(await chargeUse('u1', use, off.deps), { code: 'off' });
  assert.equal(off.stripeCalls.length + off.rows.size, 0);
  const gone = world({ live: false });
  assert.deepEqual(await chargeUse('u1', use, gone.deps), { code: 'deal_gone' });
  assert.equal(gone.rows.size, 0);
  // The analyser has no deal to check.
  const an = world({ live: false });
  assert.equal((await chargeUse('u1', { kind: 'analyser', propertyKey: 'p' }, an.deps)).code, 'charged');
});

test('SCA: a thrown authentication_required and a requires_action PI both fail the row and unlock nothing', async () => {
  const thrown = world({ err: { type: 'StripeCardError', code: 'authentication_required', paymentIntentId: 'pi_x' } });
  assert.deepEqual(await chargeUse('u1', use, thrown.deps), { code: 'declined', id: 'ch_1', failure: 'authentication_required' });
  assert.deepEqual(thrown.cancelled, ['pi_x']);
  assert.equal(thrown.payments.size, 0);
  const action = world({ pi: async () => ({ id: 'pi_y', status: 'requires_action' }) });
  assert.deepEqual(await chargeUse('u1', use, action.deps), { code: 'declined', id: 'ch_1', failure: 'authentication_required' });
  assert.equal(action.rows.get('ch_1')!.failureCode, 'authentication_required');
  assert.deepEqual(action.cancelled, ['pi_y']);
  assert.equal(action.payments.size, 0);
});

test('declines map to their code', async () => {
  for (const code of ['card_declined', 'expired_card', 'insufficient_funds']) {
    const w = world({ err: { type: 'StripeCardError', code } });
    const r = await chargeUse('u1', use, w.deps);
    assert.deepEqual(r, { code: 'declined', id: 'ch_1', failure: code });
    assert.equal(w.rows.get('ch_1')!.failureCode, code);
  }
});

test('an unclear error leaves the row pending, never failed', async () => {
  for (const err of [{ type: 'StripeConnectionError' }, { type: 'StripeAPIError' }, { type: 'StripeRateLimitError' }, new Error('boom')]) {
    const w = world({ err });
    const r = await chargeUse('u1', use, w.deps);
    assert.deepEqual(r, { code: 'pending', id: 'ch_1' });
    assert.equal(w.rows.get('ch_1')!.status, 'pending');
    assert.equal(w.rows.get('ch_1')!.failureCode, 'unclear');
  }
});

test('webhook helpers: never downgrade, failed only from pending, refunded and disputed mark the row', async () => {
  const w = world();
  await chargeUse('u1', use, w.deps);
  w.rows.set('ch_1', { ...w.rows.get('ch_1')!, status: 'fulfilled' });
  assert.match(await webhookPaid(w.deps.store, 'ch_1', { id: 'pi_1', amount: 350 }, NOW), /already fulfilled/);
  assert.equal(w.rows.get('ch_1')!.status, 'fulfilled');
  assert.match(await webhookFailed(w.deps.store, 'ch_1', 'card_declined'), /stays fulfilled/);
  assert.equal(await webhookDisputed(w.deps.store, 'ch_1'), 'deal charge disputed');
  assert.equal(w.rows.get('ch_1')!.status, 'disputed');
  assert.equal(await webhookRefunded(w.deps.store, 'ch_1', NOW), 'deal charge refunded');
  assert.equal(w.rows.get('ch_1')!.status, 'refunded');
  assert.ok((w.rows.get('ch_1') as unknown as { refundedAt: string }).refundedAt);
  assert.equal(await webhookPaid(w.deps.store, 'missing', { id: 'p', amount: 1 }, NOW), 'no charge row');
  // pending + payment_failed -> failed; failed row + later success -> succeeded.
  const p = world({ err: { type: 'StripeAPIError' } });
  await chargeUse('u1', use, p.deps);
  assert.equal(await webhookFailed(p.deps.store, 'ch_1', 'card_declined'), 'deal charge failed');
  assert.equal(await webhookPaid(p.deps.store, 'ch_1', { id: 'pi_9', amount: 350 }, NOW), 'deal charge succeeded');
  assert.equal(p.payments.size, 1);
});

async function reconcileWorld(ageMin: number, intents: FoundIntent[], dry = false) {
  const w = world({ err: { type: 'StripeAPIError' } });
  await chargeUse('u1', use, w.deps);
  w.rows.set('ch_1', { ...w.rows.get('ch_1')!, createdAt: new Date(NOW.getTime() - ageMin * 60_000).toISOString() });
  const result = await runReconcile({ store: w.deps.store, findIntents: async () => intents, now: () => NOW, log: () => {} }, { dry });
  return { w, result };
}

test('reconcile: pending + PI succeeded settles and records the payment', async () => {
  const { w, result } = await reconcileWorld(15, [{ id: 'pi_7', status: 'succeeded', amount: 350 }]);
  assert.deepEqual(result.items, [{ id: 'ch_1', action: 'succeeded' }]);
  assert.equal(w.rows.get('ch_1')!.status, 'succeeded');
  assert.equal(w.payments.size, 1);
});

test('reconcile: no PI after 30 minutes is failed not_charged; before that it waits; a declined PI fails', async () => {
  const late = await reconcileWorld(31, []);
  assert.equal(late.w.rows.get('ch_1')!.status, 'failed');
  assert.equal(late.w.rows.get('ch_1')!.failureCode, 'not_charged');
  const early = await reconcileWorld(15, []);
  assert.equal(early.w.rows.get('ch_1')!.status, 'pending');
  const young = await reconcileWorld(5, [{ id: 'pi_7', status: 'succeeded', amount: 350 }]);
  assert.equal(young.result.checked, 0);
  assert.equal(young.w.rows.get('ch_1')!.status, 'pending');
  const declined = await reconcileWorld(15, [{ id: 'pi_8', status: 'requires_payment_method', amount: 350 }]);
  assert.equal(declined.w.rows.get('ch_1')!.status, 'failed');
  const processing = await reconcileWorld(40, [{ id: 'pi_9', status: 'processing', amount: 350 }]);
  assert.equal(processing.w.rows.get('ch_1')!.status, 'pending');
});

test('reconcile dry run lists and writes nothing', async () => {
  const { w, result } = await reconcileWorld(15, [{ id: 'pi_7', status: 'succeeded', amount: 350 }], true);
  assert.equal(result.dry, true);
  assert.deepEqual(result.items, [{ id: 'ch_1', action: 'succeeded' }]);
  assert.equal(w.rows.get('ch_1')!.status, 'pending');
  assert.equal(w.payments.size, 0);
});
