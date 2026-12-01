import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertsToSend, runAdReportsCron, type CronDeps } from './cron.ts';
import { onDeclinedAlert, sendAlert, type AlertSendKind } from './alerts.ts';
import { fakeAlertDeps } from './alerts.test.ts';
import type { AdAccountState } from './rules.ts';
import type { AccountRow } from './store.ts';

const HOUR = 3_600_000;
const T0 = new Date('2026-11-30T08:00:00Z');
const at = (h: number) => new Date(T0.getTime() + h * HOUR);

function acct(o: Partial<AccountRow> = {}): AccountRow {
  return {
    ownerId: 'O1', switchedOn: true, state: 'payment_failed', failedAt: T0.toISOString(),
    slotsPaid: 10, slotsUsed: 4, slotsReserved: 0, declines: 1, disputes: 0, switchOnPending: false, ...o,
  };
}

function world(o: {
  account?: Partial<AccountRow>;
  paid?: boolean;
  hasCard?: boolean;
  held?: number;
  stalePending?: boolean;
  unpaid?: boolean;
  mobile?: string | null;
  stale?: number;
} = {}) {
  const row = acct(o.account);
  const alerts = fakeAlertDeps({ mobile: o.mobile });
  const calls: string[] = [];
  const sentKinds: AlertSendKind[] = [];
  const deps: CronDeps = {
    settings: async () => ({ graceHours: 24, blockSize: 10, rechargeAt: 8 }),
    accounts: async () => [{ ...row }],
    account: async () => ({ ...row }),
    owner: async () => ({ paid: o.paid ?? true, hasCard: o.hasCard ?? true }),
    setState: async (_o, state: AdAccountState) => {
      calls.push(`setState:${state}`);
      row.state = state;
    },
    failedBlockNo: async () => 3,
    sentAlerts: async (owner, blockNo) => {
      const email = new Set<string>();
      const sms = new Set<string>();
      for (const key of alerts.claimed) {
        const m = key.match(/^adrep:([^:]+):(\d+):([a-z_]+):(email|sms)$/);
        if (m && m[1] === owner && Number(m[2]) === blockNo) (m[4] === 'sms' ? sms : email).add(m[3]!);
      }
      return { email, sms };
    },
    sendAlert: async (owner, blockNo, kind, now) => {
      calls.push(`sendAlert:${kind}`);
      sentKinds.push(kind);
      return sendAlert(owner, blockNo, kind, now, alerts.deps);
    },
    hasStalePendingBlock: async () => o.stalePending === true,
    hasUnpaidBlock: async () => o.unpaid === true,
    chargeNextBlock: async () => void calls.push('charge'),
    heldCount: async () => o.held ?? 0,
    drain: async () => (calls.push('drain'), { ran: 1 }),
    recoverStale: async (minutes) => (calls.push(`recoverStale:${minutes}`), o.stale ?? 0),
    staleRunCount: async (minutes) => (calls.push(`staleRunCount:${minutes}`), o.stale ?? 0),
    nowMs: () => 0,
  };
  const emailKinds = () => alerts.log.emails.map((e) => e.kind);
  return { deps, row, alerts, calls, emailKinds, sentKinds };
}

test('+12h sends twelve_hours once, +22h two_hours, +24h switches and sends switched, and repeats send nothing new', async () => {
  const w = world();
  await onDeclinedAlert('O1', 3, { disputed: false }, T0, w.alerts.deps);
  assert.deepEqual(w.emailKinds(), ['declined']);

  // Nothing is due early.
  await runAdReportsCron({ dry: false, now: at(6) }, w.deps);
  assert.deepEqual(w.emailKinds(), ['declined']);

  await runAdReportsCron({ dry: false, now: at(12) }, w.deps);
  await runAdReportsCron({ dry: false, now: at(12.5) }, w.deps);
  assert.deepEqual(w.emailKinds(), ['declined', 'twelve_hours']);

  await runAdReportsCron({ dry: false, now: at(22) }, w.deps);
  await runAdReportsCron({ dry: false, now: at(22.5) }, w.deps);
  assert.deepEqual(w.emailKinds(), ['declined', 'twelve_hours', 'two_hours']);
  assert.equal(w.row.state, 'payment_failed');

  await runAdReportsCron({ dry: false, now: at(24) }, w.deps);
  assert.equal(w.row.state, 'contact_only');
  assert.deepEqual(w.emailKinds(), ['declined', 'twelve_hours', 'two_hours', 'switched']);

  const before = w.alerts.log.emails.length;
  for (const h of [24.5, 25, 30, 40]) await runAdReportsCron({ dry: false, now: at(h) }, w.deps);
  assert.equal(w.alerts.log.emails.length, before);
  assert.equal(w.calls.filter((c) => c === 'setState:contact_only').length, 1);
});

test('the backup path: a decline the hook missed is sent by the cron, once', async () => {
  const w = world();
  await runAdReportsCron({ dry: false, now: at(0.5) }, w.deps);
  await runAdReportsCron({ dry: false, now: at(1) }, w.deps);
  assert.deepEqual(w.emailKinds(), ['declined']);
});

test('a text held back overnight goes on the next run in the window, the email does not repeat', async () => {
  const night = new Date('2026-11-30T02:00:00Z');
  const w = world({ account: { failedAt: night.toISOString() } });
  await onDeclinedAlert('O1', 3, { disputed: false }, night, w.alerts.deps);
  assert.equal(w.alerts.log.emails.length, 1);
  assert.equal(w.alerts.log.sms.length, 0);
  await runAdReportsCron({ dry: false, now: new Date('2026-11-30T05:13:00Z') }, w.deps);
  assert.equal(w.alerts.log.sms.length, 0, 'still outside the window');
  await runAdReportsCron({ dry: false, now: new Date('2026-11-30T08:13:00Z') }, w.deps);
  assert.equal(w.alerts.log.sms.length, 1);
  assert.equal(w.alerts.log.emails.length, 1);
  await runAdReportsCron({ dry: false, now: new Date('2026-11-30T08:43:00Z') }, w.deps);
  assert.equal(w.alerts.log.sms.length, 1);
});

test('alertsToSend: a missing text is sent again only while nothing later is due', () => {
  const failed = T0;
  const email = new Set(['declined', 'twelve_hours']);
  const sms = new Set(['declined']);
  assert.deepEqual(alertsToSend(failed, at(13), 24, { email, sms }), ['twelve_hours']);
  assert.deepEqual(alertsToSend(failed, at(22.5), 24, { email, sms }), ['two_hours']);
  assert.deepEqual(alertsToSend(failed, at(30), 24, { email, sms }), ['switched']);
});

test('a plan that ended: no new block, and contact-only only once the reports run out', async () => {
  const w = world({ account: { state: 'active', failedAt: null, slotsPaid: 10, slotsUsed: 6 }, paid: false, held: 0 });
  await runAdReportsCron({ dry: false, now: T0 }, w.deps);
  assert.equal(w.row.state, 'plan_ended');
  assert.ok(!w.calls.includes('charge'), 'no block is charged');
  assert.ok(!w.calls.includes('setState:contact_only'));

  // The reports run out.
  w.row.slotsUsed = 10;
  await runAdReportsCron({ dry: false, now: at(1) }, w.deps);
  assert.equal(w.row.state, 'contact_only');
  assert.deepEqual(w.emailKinds(), ['plan_ended_switched']);
  assert.ok(w.alerts.claimed.has('adrep:O1:0:plan_ended_switched:email'));
  assert.ok(!w.calls.includes('charge'));

  await runAdReportsCron({ dry: false, now: at(2) }, w.deps);
  assert.equal(w.alerts.log.emails.length, 1);
});

test('a plan-end text held back overnight keeps the account until the window opens', async () => {
  const w = world({ account: { state: 'plan_ended', failedAt: null, slotsPaid: 10, slotsUsed: 10 }, paid: false });
  await runAdReportsCron({ dry: false, now: new Date('2026-11-30T03:13:00Z') }, w.deps);
  assert.equal(w.row.state, 'plan_ended');
  assert.equal(w.alerts.log.emails.length, 1);
  await runAdReportsCron({ dry: false, now: new Date('2026-11-30T08:13:00Z') }, w.deps);
  assert.equal(w.row.state, 'contact_only');
  assert.equal(w.alerts.log.emails.length, 1);
  assert.equal(w.alerts.log.sms.length, 1);
});

test('a stuck block attempt, or a recharge that never fired, is charged for a paid member with a card', async () => {
  const stuck = world({ account: { state: 'active', failedAt: null }, stalePending: true });
  await runAdReportsCron({ dry: false, now: T0 }, stuck.deps);
  assert.ok(stuck.calls.includes('charge'));

  const missed = world({ account: { state: 'active', failedAt: null, slotsPaid: 10, slotsUsed: 8 } });
  await runAdReportsCron({ dry: false, now: T0 }, missed.deps);
  assert.ok(missed.calls.includes('charge'));

  const fine = world({ account: { state: 'active', failedAt: null, slotsPaid: 10, slotsUsed: 3 } });
  await runAdReportsCron({ dry: false, now: T0 }, fine.deps);
  assert.ok(!fine.calls.includes('charge'));

  const unpaidBlock = world({ account: { state: 'active', failedAt: null, slotsPaid: 10, slotsUsed: 8 }, unpaid: true });
  await runAdReportsCron({ dry: false, now: T0 }, unpaidBlock.deps);
  assert.ok(!unpaidBlock.calls.includes('charge'));

  for (const o of [{ paid: false }, { hasCard: false }]) {
    const w = world({ account: { state: 'active', failedAt: null }, stalePending: true, ...o });
    await runAdReportsCron({ dry: false, now: T0 }, w.deps);
    assert.ok(!w.calls.includes('charge'));
  }
});

test('held leads and a free report run the drain; no free report or a switched-off account does not', async () => {
  const w = world({ account: { state: 'active', failedAt: null, slotsPaid: 10, slotsUsed: 4 }, held: 3 });
  const r = await runAdReportsCron({ dry: false, now: T0 }, w.deps);
  assert.ok(w.calls.includes('drain'));
  assert.equal(r.owners[0]!.wouldDrain, 3);

  const full = world({ account: { state: 'active', failedAt: null, slotsPaid: 10, slotsUsed: 10 }, held: 3 });
  await runAdReportsCron({ dry: false, now: T0 }, full.deps);
  assert.ok(!full.calls.includes('drain'));

  const contactOnly = world({ account: { state: 'contact_only', failedAt: null }, held: 3 });
  await runAdReportsCron({ dry: false, now: T0 }, contactOnly.deps);
  assert.ok(!contactOnly.calls.includes('drain'));
});

test('a dry run calls no write or send, and lists what is due per owner', async () => {
  const w = world({ held: 2, stalePending: true });
  const r = await runAdReportsCron({ dry: true, now: at(24) }, w.deps);
  assert.deepEqual(w.calls, ['staleRunCount:10']);
  assert.equal(w.alerts.log.emails.length, 0);
  assert.equal(w.alerts.log.sms.length, 0);
  assert.equal(w.alerts.claimed.size, 0);
  assert.equal(w.row.state, 'payment_failed');
  assert.equal(r.dry, true);
  assert.equal(r.owners.length, 1);
  const e = r.owners[0]!;
  assert.equal(e.ownerId, 'O1');
  assert.equal(e.state, 'payment_failed');
  assert.deepEqual(e.alertsDue, ['switched']);
  assert.equal(e.wouldSwitch, true);
  assert.equal(e.wouldCharge, true);
  assert.deepEqual(e.did, []);
});

test('a dry run of a plan that ended says so and writes nothing', async () => {
  const w = world({ account: { state: 'active', failedAt: null, slotsUsed: 10 }, paid: false });
  const r = await runAdReportsCron({ dry: true, now: T0 }, w.deps);
  assert.deepEqual(w.calls, ['staleRunCount:10']);
  assert.equal(r.owners[0]!.wouldPlanEnd, true);
  assert.deepEqual(r.owners[0]!.alertsDue, ['plan_ended_switched']);
});

test('an off account is left alone, and one owner failing does not stop the rest', async () => {
  const w = world();
  let n = 0;
  const base = w.deps;
  const deps: CronDeps = {
    ...base,
    accounts: async () => [acct({ ownerId: 'BAD' }), acct({ state: 'off', ownerId: 'OFF' }), acct()],
    owner: async (id) => {
      if (id === 'BAD') {
        n += 1;
        throw new Error('db');
      }
      return { paid: true, hasCard: true };
    },
  };
  const r = await runAdReportsCron({ dry: false, now: at(0.5) }, deps);
  assert.equal(n, 1);
  assert.ok(r.owners.some((o) => o.ownerId === 'BAD' && o.error === true));
  assert.ok(!r.owners.some((o) => o.ownerId === 'OFF'));
  assert.deepEqual(w.emailKinds(), ['declined']);
});

test('a lead stuck running is given back first: the recovery runs before anything else and its count is reported', async () => {
  const w = world({ stale: 2 });
  const r = await runAdReportsCron({ dry: false, now: at(0.5) }, w.deps);
  assert.equal(w.calls[0], 'recoverStale:10');
  assert.equal(r.staleRuns, 2);
});

test('a dry run only counts stale runs and writes nothing', async () => {
  const w = world({ stale: 3 });
  const r = await runAdReportsCron({ dry: true, now: at(0.5) }, w.deps);
  assert.deepEqual(w.calls, ['staleRunCount:10']);
  assert.equal(w.calls.includes('recoverStale:10'), false);
  assert.equal(r.staleRuns, 3);
});

test('a failing recovery never stops the cron', async () => {
  const w = world();
  w.deps.recoverStale = async () => {
    throw new Error('db');
  };
  const r = await runAdReportsCron({ dry: false, now: at(0.5) }, w.deps);
  assert.equal(r.staleRuns, 0);
  assert.deepEqual(w.emailKinds(), ['declined']);
});
