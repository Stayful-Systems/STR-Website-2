import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AD_UNAVAILABLE_MESSAGE, runAdLead, tagFunnelLead, type AdEvent, type AdRunDeps, type TagDeps } from './funnel-branch.ts';
import type { ReserveResult } from './store.ts';

const OWN = 'SI-3F9A2C-5B-1';

function tagFake(o: { codes?: string[]; account?: boolean; saveFails?: boolean } = {}) {
  const calls: string[] = [];
  const deps: TagDeps = {
    saveSources: async () => {
      calls.push('sources');
      if (o.saveFails) throw new Error('x');
    },
    ownerAds: async () => (calls.push('ads'), { codes: o.codes ?? [OWN], operatorCode: '3F9A2C' }),
    hasAccount: async () => (calls.push('account'), o.account ?? true),
    insertAdLead: async () => void calls.push('insert'),
    link: () => void calls.push('link'),
  };
  return { deps, calls };
}
const tag = (deps: TagDeps, rawCode: unknown, stamp?: boolean) => tagFunnelLead(deps, { leadId: 'L1', ownerId: 'O1', funnelId: 'F1', rawCode, stamp });

function runFake(o: { reserve?: ReserveResult; state?: 'running' | 'done' | 'held'; complete?: boolean; trusted?: boolean; consume?: string; runFails?: boolean } = {}) {
  const calls: string[] = [];
  const events: AdEvent[] = [];
  const deps: AdRunDeps = {
    queuedMessage: 'QUEUED',
    start: async () => (calls.push('start'), o.reserve ?? 'reserved'),
    leadState: async () => o.state ?? 'running',
    run: async () => {
      calls.push('run');
      if (o.runFails) throw new Error('boom');
      return { r: 1 };
    },
    isComplete: () => o.complete ?? true,
    isTrustworthy: () => o.trusted ?? true,
    consume: async (q) => (calls.push(`consume:${q.complete}:${q.trustworthy}`), { outcome: o.consume ?? 'done' }),
    fail: async (r) => void calls.push(`fail:${r}`),
    save: async () => (calls.push('save'), true),
    notifyOwner: async () => void calls.push('notify'),
  };
  return { deps, calls, events, send: (e: AdEvent) => void events.push(e) };
}

test('a pack-coded lead is stamped once the sources are saved, then linked', async () => {
  const f = tagFake();
  const r = await tag(f.deps, OWN);
  assert.deepEqual(r, { adLead: true, code: OWN });
  assert.deepEqual(f.calls, ['sources', 'ads', 'account', 'insert', 'link']);
});

test('an untagged lead is never stamped, so the ad branch never runs', async () => {
  for (const raw of [undefined, '', 'nonsense']) {
    const f = tagFake();
    const r = await tag(f.deps, raw);
    assert.equal(r.adLead, false);
    assert.equal(f.calls.includes('insert'), false);
  }
});

test("another member's code is treated as untagged", async () => {
  const f = tagFake();
  const r = await tag(f.deps, 'SI-AAAAAA-5B-1');
  assert.deepEqual(r, { adLead: false, code: null });
  assert.equal(f.calls.includes('insert'), false);
});

test('a valid code with no ad report account is untagged', async () => {
  const f = tagFake({ account: false });
  assert.equal((await tag(f.deps, OWN)).adLead, false);
  assert.equal(f.calls.includes('insert'), false);
});

test('a failed sources save is logged and never stops the lead', async () => {
  const f = tagFake({ saveFails: true });
  assert.equal((await tag(f.deps, OWN)).adLead, true);
});

test('a reused lead with its report is not stamped but its sources are kept', async () => {
  const f = tagFake();
  const r = await tag(f.deps, OWN, false);
  assert.equal(r.adLead, false);
  assert.deepEqual(f.calls, ['sources', 'link']);
});

test('lead_sources is saved before the analysis runs', async () => {
  const log: string[] = [];
  const t = tagFake();
  const wrapped: TagDeps = { ...t.deps, saveSources: async () => void log.push('sources') };
  await tag(wrapped, OWN);
  const r = runFake();
  const deps = { ...r.deps, run: async () => (log.push('run'), {}) };
  await runAdLead(deps, r.send);
  assert.ok(log.indexOf('sources') >= 0 && log.indexOf('sources') < log.indexOf('run'));
});

test('a pack-coded lead is paid by a slot: start, run, consume, save, notify; no credit or tier charge in the branch', async () => {
  const f = runFake();
  await runAdLead(f.deps, f.send);
  assert.deepEqual(f.calls, ['start', 'run', 'consume:true:true', 'save', 'notify']);
  assert.equal(f.events.at(-1)?.stage, 'complete');
  const src = readFileSync(new URL('./funnel-branch.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from ['"][^'"]*(\/credit|\/funnels)[/'"]/);
  assert.doesNotMatch(src, /chargeFunnelLead|funnel_lead_charge|quoteFunnelLead|reserveSpend|reserveAnalysis|getBalance/);
});

test('the route never quotes, checks credit, reserves or charges for an ad lead', () => {
  const route = readFileSync(new URL('../../app/api/f/[token]/analyse/route.ts', import.meta.url), 'utf8');
  const branch = route.indexOf('if (tag.adLead)');
  assert.ok(branch > 0);
  for (const call of ['quoteFunnelLead(', 'getBalance(', 'reserveSpend(', 'reserveAnalysis(', 'finishFunnelLead(']) {
    assert.ok(route.indexOf(call) > branch, `${call} must come after the ad branch has returned`);
  }
  assert.match(route.slice(branch, route.indexOf('const quote')), /return new Response\(adStream/);
});

test('held results run no analysis and answer with the queued wording', async () => {
  for (const reserve of ['held_cap', 'held_slots', 'held_off'] as const) {
    const f = runFake({ reserve });
    await runAdLead(f.deps, f.send);
    assert.deepEqual(f.calls, ['start']);
    assert.deepEqual(f.events, [{ stage: 'queued', progress: 100, message: 'QUEUED' }]);
  }
});

test('already: a lead mid-run under our lease runs; a finished one is not run again', async () => {
  const mid = runFake({ reserve: 'already', state: 'running' });
  await runAdLead(mid.deps, mid.send);
  assert.ok(mid.calls.includes('run'));
  const done = runFake({ reserve: 'already', state: 'done' });
  await runAdLead(done.deps, done.send);
  assert.deepEqual(done.calls, ['start']);
  assert.equal(done.events[0].stage, 'queued');
});

test('poor quality: consume gets complete false, no slot, the result is not saved, the landlord sees a neutral line', async () => {
  const f = runFake({ complete: false, consume: 'unavailable' });
  await runAdLead(f.deps, f.send);
  assert.ok(f.calls.includes('consume:false:false'));
  assert.equal(f.calls.includes('save'), false);
  assert.equal(f.calls.includes('notify'), false);
  assert.deepEqual(f.events.at(-1), { stage: 'error', progress: 0, message: AD_UNAVAILABLE_MESSAGE });
  assert.doesNotMatch(AD_UNAVAILABLE_MESSAGE, /slot|pay|card|credit|£/i);
});

test('untrustworthy but complete: consume sees trustworthy false and nothing is saved', async () => {
  const f = runFake({ trusted: false, consume: 'unavailable' });
  await runAdLead(f.deps, f.send);
  assert.ok(f.calls.includes('consume:true:false'));
  assert.equal(f.calls.includes('save'), false);
});

test('an error in the run fails the report (slot released) and shows the neutral line', async () => {
  const f = runFake({ runFails: true });
  await runAdLead(f.deps, f.send);
  assert.deepEqual(f.calls, ['start', 'run', 'fail:run_error']);
  assert.equal(f.events.at(-1)?.message, AD_UNAVAILABLE_MESSAGE);
});

test('no slot at the end means the report is not shown or saved', async () => {
  const f = runFake({ consume: 'no_slot' });
  await runAdLead(f.deps, f.send);
  assert.equal(f.calls.includes('save'), false);
  assert.equal(f.events.at(-1)?.stage, 'error');
});
