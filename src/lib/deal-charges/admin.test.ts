import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amountLine, canRefund, capFormSchema, failureLabel, monthTotals, nextMonthKey, parseSettingsForm, previousMonthKey, refundKey, statusLabel, ukMonthKey,
  ukMonthStartIso, type AdminChargeInput,
} from './admin.ts';

const row = (o: Partial<AdminChargeInput>): AdminChargeInput => ({
  id: 'a', userId: 'u', kind: 'deal', dealId: 'd', status: 'fulfilled', netPence: 350, vatPence: 0, totalPence: 350, paymentIntentId: 'pi_1',
  failureCode: null, createdAt: '2026-12-02T10:00:00Z', chargedAt: '2026-12-02T10:00:05Z', refundedAt: null, refundReason: null, ...o,
});
const fd = (o: Record<string, string>) => ({ get: (k: string) => (k in o ? o[k] : null) });

test('totals count a UK month by charge time, refunded rows only in gross and refunded', () => {
  const rows = [
    row({ id: '1' }),
    row({ id: '2', status: 'succeeded', netPence: 350, vatPence: 70, totalPence: 420 }),
    row({ id: '3', status: 'refunded', totalPence: 350 }),
    row({ id: '4', status: 'failed' }),
    row({ id: '5', status: 'pending' }),
    row({ id: '6', chargedAt: '2026-11-30T23:30:00Z', createdAt: '2026-11-30T23:29:00Z' }), // 30 Nov UK
    row({ id: '7', chargedAt: '2026-05-31T23:30:00Z' }), // 1 June in BST
  ];
  const dec = monthTotals(rows, '2026-12');
  assert.deepEqual(dec, { month: '2026-12', count: 3, grossPence: 1120, refundedPence: 350, netPence: 700, vatPence: 70 });
  assert.equal(monthTotals(rows, '2026-11').count, 1);
  assert.equal(monthTotals(rows, '2026-06').count, 1);
  assert.equal(monthTotals(rows, '2026-05').count, 0);
});

test('UK month keys and boundaries', () => {
  assert.equal(ukMonthKey('2026-05-31T23:30:00Z'), '2026-06');
  assert.equal(previousMonthKey('2026-01'), '2025-12');
  assert.equal(nextMonthKey('2026-12'), '2027-01');
  assert.equal(ukMonthStartIso('2026-06'), '2026-05-31T23:00:00.000Z');
  assert.equal(ukMonthStartIso('2026-12'), '2026-12-01T00:00:00.000Z');
});

test('status and failure labels are plain English', () => {
  for (const s of ['pending', 'requires_action', 'failed', 'succeeded', 'fulfilled', 'fulfil_failed', 'refunded', 'disputed']) assert.doesNotMatch(statusLabel(s), /_/);
  assert.equal(statusLabel('fulfilled'), 'Paid and unlocked');
  assert.equal(statusLabel('nonsense'), 'Unknown');
  assert.equal(failureLabel(null), null);
  assert.match(failureLabel('expired_card') ?? '', /expired/);
  assert.equal(failureLabel('weird_code'), 'The payment failed.');
});

test('only paid rows with a Stripe payment can be refunded', () => {
  for (const s of ['succeeded', 'fulfilled', 'fulfil_failed'] as const) assert.equal(canRefund(row({ status: s })), true, s);
  for (const s of ['pending', 'requires_action', 'failed', 'refunded', 'disputed'] as const) assert.equal(canRefund(row({ status: s })), false, s);
  assert.equal(canRefund(row({ paymentIntentId: null })), false);
  assert.equal(canRefund(row({ totalPence: 0 })), false);
  assert.equal(refundKey('abc'), 'dealcharge-admin-refund:abc');
});

test('amount shows net and VAT', () => {
  assert.equal(amountLine({ netPence: 350, vatPence: 70, totalPence: 420 }), '£3.50 + £0.70 VAT');
  assert.equal(amountLine({ netPence: 350, vatPence: 0, totalPence: 350 }), '£3.50');
});

test('settings form: valid and invalid', () => {
  const ok = parseSettingsForm(fd({ enabled: 'on', net_pounds: '3.50', vat_on: 'on', vat_pct: '20', daily_cap: '10' }));
  assert.deepEqual(ok, { ok: true, value: { enabled: true, netPence: 350, vatOn: true, vatPct: 20, dailyCap: 10 } });
  const off = parseSettingsForm(fd({ net_pounds: '3.5', vat_pct: '0', daily_cap: '0' }));
  assert.ok(off.ok && !off.value.enabled && !off.value.vatOn && off.value.dailyCap === 0);
  for (const bad of [
    { net_pounds: '0.49', vat_pct: '20', daily_cap: '10' },
    { net_pounds: '1000.01', vat_pct: '20', daily_cap: '10' },
    { net_pounds: '3.5', vat_pct: '101', daily_cap: '10' },
    { net_pounds: '3.5', vat_pct: '-1', daily_cap: '10' },
    { net_pounds: '3.5', vat_pct: '20', daily_cap: '1001' },
    { net_pounds: '3.5', vat_pct: '20', daily_cap: '2.5' },
    { net_pounds: '', vat_pct: '20', daily_cap: '10' },
    { net_pounds: '3.5', vat_pct: '20', daily_cap: '' },
  ]) assert.equal(parseSettingsForm(fd(bad)).ok, false, JSON.stringify(bad));
  assert.equal(parseSettingsForm(fd({ net_pounds: '0.5', vat_pct: '0', daily_cap: '1000' })).ok, true);
});

test('cap form', () => {
  assert.equal(capFormSchema.safeParse({ who: 'a@b.co', cap: 25 }).success, true);
  assert.equal(capFormSchema.safeParse({ who: ' ', cap: 25 }).success, false);
  assert.equal(capFormSchema.safeParse({ who: 'a@b.co', cap: 1001 }).success, false);
  assert.equal(capFormSchema.safeParse({ who: 'a@b.co', cap: -1 }).success, false);
});
