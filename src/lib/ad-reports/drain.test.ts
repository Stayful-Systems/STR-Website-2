import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAIN_MAX, drainOwner, type DrainDeps, type DrainRunResult } from './drain.ts';
import type { ReserveResult } from './store.ts';

function fake(o: { held: string[]; script?: Record<string, { reserve: ReserveResult; result?: DrainRunResult }>; clock?: () => number; throwOn?: string }) {
  const ran: string[] = [];
  let asked = 0;
  const deps: DrainDeps = {
    heldLeads: async (_o, limit) => {
      asked = limit;
      return o.held.slice(0, limit).map((leadId) => ({ leadId }));
    },
    runLead: async (leadId) => {
      ran.push(leadId);
      if (o.throwOn === leadId) throw new Error('boom');
      const s = o.script?.[leadId] ?? { reserve: 'reserved' as const, result: 'complete' as const };
      return { reserve: s.reserve, result: s.result ?? 'queued' };
    },
    nowMs: o.clock ?? (() => 0),
  };
  return { deps, ran, asked: () => asked };
}

test('a card update runs the held leads oldest first and stops at the daily cap', async () => {
  const f = fake({
    held: ['L1', 'L2', 'L3', 'L4'],
    script: { L3: { reserve: 'held_cap' } },
  });
  const r = await drainOwner('O1', f.deps);
  assert.deepEqual(f.ran, ['L1', 'L2', 'L3']);
  assert.equal(r.done, 2);
  assert.equal(r.ran, 2);
  assert.equal(r.stoppedBy, 'held_cap');
});

test('it stops at no slots or switched off too', async () => {
  for (const reserve of ['held_slots', 'held_off'] as const) {
    const f = fake({ held: ['L1', 'L2'], script: { L1: { reserve } } });
    const r = await drainOwner('O1', f.deps);
    assert.deepEqual(f.ran, ['L1']);
    assert.equal(r.stoppedBy, reserve);
    assert.equal(r.ran, 0);
  }
});

test('at most five a call, and only five are asked for', async () => {
  const held = Array.from({ length: 9 }, (_, i) => `L${i + 1}`);
  const f = fake({ held });
  const r = await drainOwner('O1', f.deps);
  assert.equal(DRAIN_MAX, 5);
  assert.equal(f.asked(), 5);
  assert.equal(r.ran, 5);
  assert.deepEqual(f.ran, ['L1', 'L2', 'L3', 'L4', 'L5']);
});

test('no new lead starts after the budget', async () => {
  let t = 0;
  const f = fake({ held: ['L1', 'L2', 'L3'], clock: () => (t += 8_000) });
  const r = await drainOwner('O1', f.deps, { budgetMs: 15_000 });
  assert.equal(r.stoppedBy, 'budget');
  assert.ok(f.ran.length < 3);
});

test('an unavailable report is counted, a lead already running is skipped, and a throw stops the run', async () => {
  const f = fake({
    held: ['L1', 'L2', 'L3'],
    script: { L1: { reserve: 'reserved', result: 'unavailable' }, L2: { reserve: 'already', result: 'queued' } },
  });
  const r = await drainOwner('O1', f.deps);
  assert.equal(r.unavailable, 1);
  assert.equal(r.done, 1);
  assert.deepEqual(f.ran, ['L1', 'L2', 'L3']);
  const g = fake({ held: ['L1', 'L2'], throwOn: 'L1' });
  const e = await drainOwner('O1', g.deps);
  assert.equal(e.stoppedBy, 'error');
  assert.deepEqual(g.ran, ['L1']);
});
