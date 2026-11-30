import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adReportStatus, consumeAdReport, failAdReport, holdAdReport, isAdLead, startAdReport } from './consume.ts';
import { DEFAULT_AD_REPORT_SETTINGS } from './settings.ts';
import type { AccountRow, AdLeadRow, AdReportStore, ConsumeOutcome as StoreConsume } from './store.ts';

const GOOD = { complete: true, trustworthy: true };

function fake(opts: { leadState?: AdLeadRow['state'] | null; consume?: StoreConsume; reserve?: string; account?: AccountRow | null; held?: number } = {}) {
  const calls: string[] = [];
  const lead: AdLeadRow | null =
    opts.leadState === null
      ? null
      : { leadId: 'L1', ownerId: 'O1', funnelId: null, packCode: 'SI-3F9A2C-5B-1', state: opts.leadState ?? 'running', reason: null, createdAt: '' };
  const store = {
    reserve: async () => (calls.push('reserve'), opts.reserve ?? 'reserved'),
    consume: async () => (calls.push('consume'), opts.consume ?? { result: 'consumed', left: 5, rechargeDue: false }),
    release: async (_l: string, state: string, reason: string | null) => void calls.push(`release:${state}:${reason}`),
    adLead: async () => lead,
    account: async () => opts.account ?? null,
    heldCount: async () => opts.held ?? 0,
  } as unknown as AdReportStore;
  const charges: string[] = [];
  const deps = { store, chargeNextBlock: async (o: string) => void charges.push(o) };
  return { deps, calls, charges: () => charges };
}

test('isAdLead and startAdReport pass through', async () => {
  assert.equal(await isAdLead('L1', fake().deps), true);
  assert.equal(await isAdLead('L1', fake({ leadState: null }).deps), false);
  assert.equal(await startAdReport('L1', fake({ reserve: 'held_slots' }).deps), 'held_slots');
});

test('a poor-data or failed report takes no slot: release, never consume, no charge', async () => {
  for (const q of [{ complete: false, trustworthy: true }, { complete: true, trustworthy: false }]) {
    const f = fake({ consume: { result: 'consumed', left: 0, rechargeDue: true } });
    const r = await consumeAdReport('L1', q, f.deps);
    assert.equal(r.outcome, 'unavailable');
    assert.deepEqual(f.calls, ['release:unavailable:low_quality']);
    assert.deepEqual(f.charges(), []);
  }
});

test('a poor retry never demotes a lead that is already done', async () => {
  const f = fake({ leadState: 'done' });
  assert.equal((await consumeAdReport('L1', { complete: false, trustworthy: false }, f.deps)).outcome, 'already');
  await failAdReport('L1', 'error', f.deps);
  await holdAdReport('L1', f.deps);
  assert.deepEqual(f.calls, []);
});

test('a repeat consume (already) triggers no charge', async () => {
  const f = fake({ consume: { result: 'already', left: 4, rechargeDue: true } });
  const r = await consumeAdReport('L1', GOOD, f.deps);
  assert.equal(r.outcome, 'already');
  assert.deepEqual(f.charges(), []);
});

test('consumed with a recharge due charges the next block exactly once, for the owner', async () => {
  const f = fake({ consume: { result: 'consumed', left: 2, rechargeDue: true } });
  const r = await consumeAdReport('L1', GOOD, f.deps);
  assert.deepEqual(r, { outcome: 'done', left: 2 });
  assert.deepEqual(f.charges(), ['O1']);
  assert.deepEqual(f.calls, ['consume']);
});

test('consumed with no recharge due charges nothing; a failing charge never fails the report', async () => {
  const f = fake();
  assert.equal((await consumeAdReport('L1', GOOD, f.deps)).outcome, 'done');
  assert.deepEqual(f.charges(), []);
  const g = fake({ consume: { result: 'consumed', left: 1, rechargeDue: true } });
  const r = await consumeAdReport('L1', GOOD, { ...g.deps, chargeNextBlock: async () => { throw new Error('boom'); } });
  assert.equal(r.outcome, 'done');
});

test('no slot, funnel-charged and non-ad leads come back as they are, with no charge', async () => {
  for (const result of ['no_slot', 'charged_by_funnel', 'not_ad'] as const) {
    const f = fake({ consume: { result, left: null, rechargeDue: false } });
    assert.equal((await consumeAdReport('L1', GOOD, f.deps)).outcome, result);
    assert.deepEqual(f.charges(), []);
  }
});

test('failAdReport releases as unavailable, holdAdReport as held', async () => {
  const f = fake();
  await failAdReport('L1', 'run_error', f.deps);
  await holdAdReport('L1', f.deps);
  assert.deepEqual(f.calls, ['release:unavailable:run_error', 'release:held:null']);
});

test('status: no account is off; failed payment carries the countdown; VAT on shows + VAT', async () => {
  const settings = async () => DEFAULT_AD_REPORT_SETTINGS;
  const now = new Date('2026-12-01T20:30:00Z');
  const off = await adReportStatus('O1', { ...fake({ held: 2 }).deps, settings, stripeTax: false, now });
  assert.equal(off.state, 'off');
  assert.equal(off.left, 0);
  assert.equal(off.heldCount, 2);
  assert.equal(off.nextChargePence, 3500);
  assert.equal(off.priceLine, '£35');
  assert.equal(off.countdownEndsAt, null);

  const acc: AccountRow = {
    ownerId: 'O1', switchedOn: true, state: 'payment_failed', failedAt: '2026-12-01T10:00:00Z',
    slotsPaid: 10, slotsUsed: 2, slotsReserved: 1, declines: 1, disputes: 0, switchOnPending: false,
  };
  const s = await adReportStatus('O1', { ...fake({ account: acc }).deps, settings, stripeTax: true, now });
  assert.equal(s.left, 7);
  assert.equal(s.leftLine, '7 of 10 reports left');
  assert.equal(s.nextChargePence, 4200);
  assert.equal(s.vatPence, 700);
  assert.equal(s.priceLine, '£35 + VAT');
  assert.equal(s.countdownEndsAt, '2026-12-02T10:00:00.000Z');
  assert.equal(s.countdownText, 'Reports stop in 13 hours');
});

test('structure: consume logic and its wrapper import nothing from credit or funnels', () => {
  for (const f of ['consume.ts', 'consume-server.ts', 'store.ts', 'charge-hook.ts']) {
    const text = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
    const specs = [...text.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const s of specs) assert.doesNotMatch(s, /(^|\/)(credit|funnels)(\/|$)/, `${f} imports ${s}`);
  }
});
