import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyserGate, confirmView, payForAnalysis, payForDeal, type PayAnalyserDeps, type PayDealDeps } from './pay-core.ts';
import { chargeUse, type ChargeDeps, type ChargeOutcome, type ChargeRow, type ChargeStore } from './charge-core.ts';
import { DEFAULT_DEAL_CHARGE_SETTINGS } from './settings.ts';
import { analyserPropertyKey } from './analyser-key.ts';
import { houseSpend } from './paid.ts';

const ON = { ...DEFAULT_DEAL_CHARGE_SETTINGS, enabled: true };
const OFF = DEFAULT_DEAL_CHARGE_SETTINGS;

function dealWorld(over: Partial<PayDealDeps> & { enabled?: boolean } = {}) {
  const calls: string[] = [];
  const deps: PayDealDeps = {
    settings: async () => (over.enabled === false ? OFF : ON),
    dealExists: async () => (calls.push('exists'), true),
    isFreeUse: async () => (calls.push('free?'), false),
    openFree: async () => (calls.push('openFree'), { ok: true }),
    unlockState: async () => (calls.push('state'), { opened: false, reportDone: false }),
    charge: async () => (calls.push('charge'), { code: 'charged', id: 'ch_1' }),
    fulfil: async (id) => (calls.push('fulfil'), { code: 'fulfilled', id }),
    ...over,
  };
  return { deps, calls };
}

test('switch off: payForDeal answers off and touches nothing else (the credit path stays in use)', async () => {
  const w = dealWorld({ enabled: false });
  assert.deepEqual(await payForDeal('d1', w.deps), { status: 'off' });
  assert.deepEqual(w.calls, []);
});

test('switch off: the analyser gate and payForAnalysis touch no store and charge nothing', async () => {
  const calls: string[] = [];
  const g = { settings: async () => OFF, reusableReport: async () => (calls.push('reuse'), 'r1'), findPaid: async () => (calls.push('paid'), 'c1') };
  assert.deepEqual(await analyserGate(g), { kind: 'off' });
  const pay: PayAnalyserDeps = { ...g, adminUser: false, charge: async () => (calls.push('charge'), { code: 'charged', id: 'c' }) };
  assert.deepEqual(await payForAnalysis(pay), { status: 'off' });
  assert.deepEqual(calls, []);
});

test('no credit change when no charge id is given: houseSpend is the admin flag', () => {
  assert.equal(houseSpend(false), false);
  assert.equal(houseSpend(false, undefined), false);
  assert.equal(houseSpend(false, null), false);
  assert.equal(houseSpend(true), true);
  assert.equal(houseSpend(false, 'ch_1'), true);
});

test('already unlocked (open and a full analysis, any old price): no charge', async () => {
  const w = dealWorld({ unlockState: async () => ({ opened: true, reportDone: true }) });
  assert.deepEqual(await payForDeal('d1', w.deps), { status: 'unlocked' });
  assert.ok(!w.calls.includes('charge'));
});

test('opened at the old price without a report: one charge, then fulfilment (which starts only the analysis)', async () => {
  const w = dealWorld({ unlockState: async () => ({ opened: true, reportDone: false }) });
  assert.deepEqual(await payForDeal('d1', w.deps), { status: 'unlocked', chargeId: 'ch_1' });
  assert.equal(w.calls.filter((c) => c === 'charge').length, 1);
  assert.equal(w.calls.filter((c) => c === 'fulfil').length, 1);
});

test('a free standout pick or an admin opens free and is never charged', async () => {
  const w = dealWorld({ isFreeUse: async () => true });
  assert.deepEqual(await payForDeal('d1', w.deps), { status: 'unlocked', free: true });
  assert.ok(w.calls.includes('openFree'));
  assert.ok(!w.calls.includes('charge'));
  const gone = dealWorld({ isFreeUse: async () => true, openFree: async () => ({ ok: false, code: 'just_gone' }) });
  assert.deepEqual(await payForDeal('d1', gone.deps), { status: 'deal_gone' });
});

test('charged but fulfilment failed: processing (the cron finishes it); refunded when the deal was gone', async () => {
  const failed = dealWorld({ fulfil: async (id) => ({ code: 'failed', id, tries: 1 }) });
  assert.deepEqual(await payForDeal('d1', failed.deps), { status: 'processing', chargeId: 'ch_1' });
  const gone = dealWorld({ fulfil: async (id) => ({ code: 'refunded', id }) });
  assert.deepEqual(await payForDeal('d1', gone.deps), { status: 'deal_gone' });
});

test('the screen codes: needs_card, cap, declined, pending, deal_gone, off', async () => {
  const cases: [ChargeOutcome, string][] = [
    [{ code: 'needs_card', reason: 'none', target: 'intelligence' }, 'needs_card'],
    [{ code: 'cap', cap: 10 }, 'cap'],
    [{ code: 'declined', id: 'c', failure: 'card_declined' }, 'declined'],
    [{ code: 'pending', id: 'c' }, 'pending'],
    [{ code: 'deal_gone' }, 'deal_gone'],
    [{ code: 'off' }, 'off'],
  ];
  for (const [outcome, status] of cases) {
    const w = dealWorld({ charge: async () => outcome });
    assert.equal((await payForDeal('d1', w.deps)).status, status);
    assert.ok(!w.calls.includes('fulfil'));
  }
});

test('double payForDealAction: two presses make one charge (the second finds the first row) and one fulfilment', async () => {
  const rows = new Map<string, ChargeRow>();
  let stripe = 0;
  const store: ChargeStore = {
    claim: async (a) => {
      const hit = [...rows.values()].find((r) => r.userId === a.userId && (r as ChargeRow & { dealId?: string }).dealId === (a.use.kind === 'deal' ? a.use.dealId : null) && r.status !== 'failed');
      if (hit) return { ok: false, code: 'already', id: hit.id, status: hit.status };
      const id = `ch_${rows.size + 1}`;
      rows.set(id, { id, userId: a.userId, kind: a.use.kind, status: 'pending', totalPence: 350, netPence: 350, vatPence: 0, customerId: 'c', paymentMethodId: 'p', paymentIntentId: null, attempt: 1, failureCode: null, createdAt: new Date().toISOString(), dealId: a.use.kind === 'deal' ? a.use.dealId : null });
      return { ok: true, id };
    },
    get: async (id) => rows.get(id) ?? null,
    update: async (id, p) => void rows.set(id, { ...rows.get(id)!, ...p } as ChargeRow),
    recordPayment: async () => {},
    pendingBefore: async () => [],
  };
  const cdeps: ChargeDeps = {
    store,
    settings: async () => ON,
    dealLive: async () => true,
    decidePayer: async () => ({ kind: 'intelligence', customerId: 'c', paymentMethodId: 'p', card: { brand: 'visa', last4: '4242' } }),
    receiptEmail: async () => null,
    createIntent: async () => (stripe++, { id: `pi_${stripe}`, status: 'succeeded' }),
    cancelIntent: async () => {},
    describeError: () => ({}),
    now: () => new Date(),
    log: () => {},
  };
  let fulfils = 0;
  const w = dealWorld({
    charge: (id) => chargeUse('u1', { kind: 'deal', dealId: id }, cdeps),
    fulfil: async (id) => {
      fulfils++;
      rows.set(id, { ...rows.get(id)!, status: 'fulfilled' });
      return { code: 'fulfilled', id };
    },
  });
  const first = await payForDeal('d1', w.deps);
  const second = await payForDeal('d1', w.deps);
  assert.equal(first.status, 'unlocked');
  assert.equal(second.status, 'unlocked');
  assert.equal(stripe, 1);
  assert.equal(fulfils, 1);
  assert.equal(rows.size, 1);
});

test('analyser: a saved report inside the reuse window is free, with no charge', async () => {
  let charged = 0;
  const deps: PayAnalyserDeps = { settings: async () => ON, reusableReport: async () => 'rep1', findPaid: async () => null, adminUser: false, charge: async () => (charged++, { code: 'charged', id: 'c' }) };
  assert.deepEqual(await analyserGate(deps), { kind: 'reuse', reportId: 'rep1' });
  assert.deepEqual(await payForAnalysis(deps), { status: 'unlocked', reused: true, reportId: 'rep1' });
  assert.equal(charged, 0);
});

test('analyser gate: no report and no paid charge needs payment; a succeeded charge lets the run go; a charge is made once', async () => {
  const base = { settings: async () => ON, reusableReport: async () => null };
  assert.deepEqual(await analyserGate({ ...base, findPaid: async () => null }), { kind: 'payment_required' });
  assert.deepEqual(await analyserGate({ ...base, findPaid: async () => 'c9' }), { kind: 'paid', chargeId: 'c9' });
  let charged = 0;
  const pay: PayAnalyserDeps = { ...base, findPaid: async () => null, adminUser: false, charge: async () => (charged++, { code: 'charged', id: 'c1' }) };
  assert.deepEqual(await payForAnalysis(pay), { status: 'unlocked', chargeId: 'c1' });
  assert.equal(charged, 1);
  assert.deepEqual(await payForAnalysis({ ...pay, adminUser: true }), { status: 'unlocked', free: true });
  assert.equal(charged, 1);
  assert.equal((await payForAnalysis({ ...pay, charge: async () => ({ code: 'needs_card', reason: 'none', target: 'intelligence' }) })).status, 'needs_card');
});

test('the property key ignores case, spacing, punctuation and the postcode space', () => {
  assert.equal(analyserPropertyKey({ address: '12 High St.,  Leeds', postcode: 'ls1 4ab', bedrooms: 2 }), analyserPropertyKey({ address: '12  high st leeds', postcode: 'LS14AB', bedrooms: 2 }));
  assert.notEqual(analyserPropertyKey({ address: '12 High St', postcode: 'LS1 4AB', bedrooms: 2 }), analyserPropertyKey({ address: '12 High St', postcode: 'LS1 4AB', bedrooms: 3 }));
});

test('the confirm view: price with VAT off and on, the card, or what is needed to add one', () => {
  const card = { kind: 'academy', customerId: 'c', paymentMethodId: 'p', card: { brand: 'visa', last4: '4242' } } as const;
  const off = confirmView(ON, card);
  assert.equal(off.price.formatted, '£3.50');
  assert.equal(off.price.vatOn, false);
  assert.equal(off.line, 'This costs £3.50, charged to Visa ending 4242. Continue?');
  const vat = confirmView({ ...ON, vatOn: true }, card);
  assert.equal(vat.price.formattedTotal, '£4.20');
  assert.match(vat.line ?? '', /\+ VAT \(£4\.20\)/);
  const none = confirmView(ON, { kind: 'needs_card', reason: 'expired', target: 'intelligence' });
  assert.equal(none.card, null);
  assert.equal(none.line, null);
  assert.deepEqual(none.needsCard, { reason: 'expired', target: 'intelligence' });
});

test('a full analysis already running on credit is not charged again', async () => {
  const w = dealWorld({ unlockState: async () => ({ opened: true, reportDone: false, purchaseRunning: true }) });
  const r = await payForDeal('d1', w.deps);
  assert.equal(r.status, 'pending');
  assert.ok(!w.calls.includes('charge'));
});
