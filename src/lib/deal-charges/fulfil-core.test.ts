import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fulfil, fulfilTries, runFulfilRetries, MAX_FULFIL_TRIES, type FulfilDeps, type FulfilPatch, type FulfilStep, type FulfilStore } from './fulfil-core.ts';
import { webhookDisputed, type ChargePatch, type ChargeRow, type ChargeStore } from './charge-core.ts';
import { dealChargeAlertMail } from './alerts.ts';

const NOW = new Date('2026-12-14T12:00:00Z');
const OLD = new Date(NOW.getTime() - 5 * 60_000).toISOString();

function row(over: Partial<ChargeRow> = {}): ChargeRow {
  return { id: 'ch_1', userId: 'u1', kind: 'deal', status: 'succeeded', totalPence: 350, netPence: 350, vatPence: 0, customerId: 'cus', paymentMethodId: 'pm', paymentIntentId: 'pi_1', attempt: 1, failureCode: null, createdAt: OLD, dealId: 'd1', propertyKey: null, alertedAt: null, ...over };
}

function world(rows: ChargeRow[], step: (r: ChargeRow) => Promise<FulfilStep> | FulfilStep = () => ({ ok: true }), opts: { refundThrows?: boolean; sendOk?: boolean } = {}) {
  const map = new Map(rows.map((r) => [r.id, { ...r }]));
  const alerts: string[] = [];
  const refunds: { id: string; key: string }[] = [];
  const store: FulfilStore = {
    get: async (id) => map.get(id) ?? null,
    update: async (id, p: FulfilPatch, from) => {
      const r = map.get(id)!;
      if (!from.includes(r.status)) return false;
      map.set(id, { ...r, ...p } as ChargeRow);
      return true;
    },
    claim: async (id, tries) => {
      const r = map.get(id)!;
      if (r.status !== 'succeeded' && r.status !== 'fulfil_failed') return false;
      if (r.failureCode?.startsWith('fulfilling:')) return false;
      map.set(id, { ...r, failureCode: `fulfilling:${tries}` });
      return true;
    },
    claimAlert: async (id) => {
      const r = map.get(id)!;
      if (r.alertedAt) return false;
      map.set(id, { ...r, alertedAt: NOW.toISOString() });
      return true;
    },
    releaseAlert: async (id) => void map.set(id, { ...map.get(id)!, alertedAt: null }),
    fulfilDue: async (iso) => [...map.values()].filter((r) => (r.status === 'succeeded' && r.createdAt < iso) || r.status === 'fulfil_failed'),
  };
  const deps: FulfilDeps = {
    store,
    runDeal: async (r) => step(r),
    refund: async (r, key) => {
      if (opts.refundThrows) throw new Error('stripe down');
      refunds.push({ id: r.id, key });
    },
    alert: async (_k, id) => {
      alerts.push(id);
      return opts.sendOk !== false;
    },
    now: () => NOW,
    log: () => {},
  };
  return { deps, map, alerts, refunds };
}

test('a deal charge is fulfilled: status fulfilled, fulfilled_at set, no alert', async () => {
  const w = world([row()]);
  assert.deepEqual(await fulfil('ch_1', w.deps), { code: 'fulfilled', id: 'ch_1' });
  assert.equal(w.map.get('ch_1')!.status, 'fulfilled');
  assert.equal((w.map.get('ch_1') as unknown as { fulfilledAt: string }).fulfilledAt, NOW.toISOString());
  assert.equal(w.alerts.length, 0);
});

test('fulfilment is for succeeded or fulfil_failed rows only (a pending, fulfilled or refunded row is left alone)', async () => {
  for (const status of ['pending', 'fulfilled', 'refunded', 'failed', 'disputed'] as const) {
    const w = world([row({ status })]);
    const r = await fulfil('ch_1', w.deps);
    assert.equal(r.code, 'skipped');
    assert.equal(w.map.get('ch_1')!.status, status);
  }
  assert.equal((await fulfil('nope', world([]).deps)).code, 'skipped');
});

test('an error: fulfil_failed, exactly one alert even across several failures', async () => {
  const w = world([row()], () => ({ ok: false, code: 'error', detail: 'run:failed' }));
  assert.equal((await fulfil('ch_1', w.deps)).code, 'failed');
  assert.equal(w.map.get('ch_1')!.status, 'fulfil_failed');
  assert.equal(fulfilTries(w.map.get('ch_1')!.failureCode), 1);
  await fulfil('ch_1', w.deps);
  await fulfil('ch_1', w.deps);
  assert.equal(fulfilTries(w.map.get('ch_1')!.failureCode), 3);
  assert.deepEqual(w.alerts, ['ch_1']);
});

test('a thrown error is a failure too, and a failed send gives the alert claim back so a later failure can send it', async () => {
  const w = world([row()], () => { throw new Error('boom'); }, { sendOk: false });
  assert.equal((await fulfil('ch_1', w.deps)).code, 'failed');
  assert.equal(w.map.get('ch_1')!.alertedAt, null);
  assert.equal(w.alerts.length, 1);
});

test('the cron retries a fulfil_failed row; success fulfils it; the alert already went once', async () => {
  let fail = true;
  const w = world([row()], () => (fail ? { ok: false, code: 'error' } : { ok: true }));
  await fulfil('ch_1', w.deps);
  fail = false;
  const dry = await runFulfilRetries(w.deps, { dry: true });
  assert.deepEqual(dry.items, [{ id: 'ch_1', action: 'fulfil' }]);
  assert.equal(w.map.get('ch_1')!.status, 'fulfil_failed');
  const live = await runFulfilRetries(w.deps, { dry: false });
  assert.equal(live.errors, 0);
  assert.equal(w.map.get('ch_1')!.status, 'fulfilled');
  assert.equal(w.alerts.length, 1);
});

test('the cron fulfils a charged row older than two minutes and leaves a fresh one alone', async () => {
  const fresh = row({ id: 'ch_2', createdAt: new Date(NOW.getTime() - 30_000).toISOString() });
  const w = world([row(), fresh]);
  const r = await runFulfilRetries(w.deps, { dry: false });
  assert.deepEqual(r.items.map((i) => i.id), ['ch_1']);
  assert.equal(w.map.get('ch_1')!.status, 'fulfilled');
  assert.equal(w.map.get('ch_2')!.status, 'succeeded');
});

test('after five tries the cron leaves the row for the admin', async () => {
  const w = world([row({ status: 'fulfil_failed', failureCode: `fulfil:${MAX_FULFIL_TRIES}` })]);
  const r = await runFulfilRetries(w.deps, { dry: false });
  assert.deepEqual(r.items, [{ id: 'ch_1', action: 'gave_up' }]);
  assert.equal(w.map.get('ch_1')!.status, 'fulfil_failed');
});

test('deal gone before the open: refunded once with key dealcharge-gone:<id>, status refunded, reason deal_gone', async () => {
  const w = world([row()], () => ({ ok: false, code: 'deal_gone' }));
  assert.equal((await fulfil('ch_1', w.deps)).code, 'refunded');
  assert.deepEqual(w.refunds, [{ id: 'ch_1', key: 'dealcharge-gone:ch_1' }]);
  const r = w.map.get('ch_1') as unknown as { status: string; refundReason: string; refundedAt: string };
  assert.equal(r.status, 'refunded');
  assert.equal(r.refundReason, 'deal_gone');
  assert.equal(r.refundedAt, NOW.toISOString());
  // A second pass finds a refunded row and refunds nothing more.
  assert.equal((await fulfil('ch_1', w.deps)).code, 'skipped');
  assert.equal(w.refunds.length, 1);
  assert.equal(w.alerts.length, 0);
});

test('deal gone but the refund fails: fulfil_failed with one alert, never marked refunded', async () => {
  const w = world([row()], () => ({ ok: false, code: 'deal_gone' }), { refundThrows: true });
  assert.equal((await fulfil('ch_1', w.deps)).code, 'failed');
  assert.equal(w.map.get('ch_1')!.status, 'fulfil_failed');
  assert.equal(w.alerts.length, 1);
});

test('an analyser charge: waits during the grace period, fails with one alert after it, and is never retried by the cron', async () => {
  const young = world([row({ kind: 'analyser', dealId: null, propertyKey: 'k', createdAt: new Date(NOW.getTime() - 10 * 60_000).toISOString() })]);
  assert.equal((await fulfil('ch_1', young.deps)).code, 'waiting');
  assert.equal(young.map.get('ch_1')!.status, 'succeeded');
  const old = world([row({ kind: 'analyser', dealId: null, propertyKey: 'k', createdAt: new Date(NOW.getTime() - 40 * 60_000).toISOString() })]);
  assert.equal((await fulfil('ch_1', old.deps)).code, 'failed');
  assert.equal(old.alerts.length, 1);
  const again = await runFulfilRetries(old.deps, { dry: false });
  assert.deepEqual(again.items, [{ id: 'ch_1', action: 'gave_up' }]);
  assert.equal(old.alerts.length, 1);
});

test('a dispute alerts once: only the call that moved the row to disputed sends it', async () => {
  const rows = new Map<string, ChargeRow>([['ch_1', row({ status: 'fulfilled' })]]);
  const store = { get: async (id: string) => rows.get(id) ?? null, update: async (id: string, p: ChargePatch) => void rows.set(id, { ...rows.get(id)!, ...p } as ChargeRow) } as unknown as ChargeStore;
  const sent: string[] = [];
  const alert = async (id: string) => void sent.push(id);
  assert.equal(await webhookDisputed(store, 'ch_1', alert), 'deal charge disputed');
  assert.equal(await webhookDisputed(store, 'ch_1', alert), 'deal charge stays disputed');
  assert.deepEqual(sent, ['ch_1']);
});

test('the alert wording names the charge and the admin page, and nothing about the member or the property', () => {
  const m = dealChargeAlertMail('fulfil_failed', 'ch_1', 'deal', 'https://x.test/admin/deal-charges');
  assert.equal(m.subject, 'A paid deal use did not complete');
  assert.match(m.text, /ch_1/);
  assert.match(m.text, /\/admin\/deal-charges/);
  assert.equal(dealChargeAlertMail('disputed', 'ch_1', 'deal', 'u').subject, 'A deal charge was disputed');
});

test('two fulfils at once: the second is busy and runs nothing (only one open)', async () => {
  let runs = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const w = world([row()], async () => {
    runs += 1;
    await gate;
    return { ok: true };
  });
  const first = fulfil('ch_1', w.deps);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(await fulfil('ch_1', w.deps), { code: 'busy', id: 'ch_1' });
  release();
  assert.equal((await first).code, 'fulfilled');
  assert.equal(runs, 1);
});

test('a charge refunded or disputed while fulfilment ran is never overwritten to fulfilled, and no alert goes', async () => {
  for (const status of ['refunded', 'disputed'] as const) {
    for (const outcome of [{ ok: true }, { ok: false, code: 'error' }] as FulfilStep[]) {
      const w = world([row()], () => {
        w.map.set('ch_1', { ...w.map.get('ch_1')!, status });
        return outcome;
      });
      await fulfil('ch_1', w.deps);
      assert.equal(w.map.get('ch_1')!.status, status);
      assert.equal(w.alerts.length, 0);
    }
  }
});
