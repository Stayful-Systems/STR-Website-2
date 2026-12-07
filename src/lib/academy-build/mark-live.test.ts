import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markAdsLiveWith, MARK_LIVE_MESSAGES, type MarkLiveDeps } from './mark-live.ts';

/** Academy Batch 5, S3: "My ads are live" is owner only, only for a build, and stamps once. */
function world(over: { owner?: boolean; row?: boolean; markedAt?: string | null; siteLive?: boolean; packApproved?: boolean } = {}) {
  const state = { markedAt: over.markedAt ?? null, stamps: 0, records: 0, by: null as string | null };
  const deps: MarkLiveDeps = {
    session: async () => (over.owner === false ? { ok: false } : { ok: true, ownerId: 'owner-1', userId: 'owner-1' }),
    read: async () => (over.row === false ? null : { markedAt: state.markedAt }),
    ready: async () => ({ siteLive: over.siteLive ?? true, packApproved: over.packApproved ?? true }),
    stamp: async (_o, by, at) => {
      if (state.markedAt) return false;
      state.markedAt = at;
      state.by = by;
      state.stamps += 1;
      return true;
    },
    record: async () => {
      state.records += 1;
    },
    now: () => new Date('2026-12-07T10:00:00Z'),
  };
  return { state, deps };
}

test('the owner stamps it once and one activity row is logged', async () => {
  const w = world();
  assert.deepEqual(await markAdsLiveWith(w.deps), { ok: true, markedAt: '2026-12-07T10:00:00.000Z', already: false });
  assert.equal(w.state.stamps, 1);
  assert.equal(w.state.records, 1);
  assert.equal(w.state.by, 'owner-1');
});

test('a second tap changes nothing and logs nothing (idempotent)', async () => {
  const w = world();
  await markAdsLiveWith(w.deps);
  const again = await markAdsLiveWith(w.deps);
  assert.deepEqual(again, { ok: true, markedAt: '2026-12-07T10:00:00.000Z', already: true });
  assert.equal(w.state.stamps, 1);
  assert.equal(w.state.records, 1);
});

test('not the owner (or signed out): refused, nothing written', async () => {
  const w = world({ owner: false });
  assert.deepEqual(await markAdsLiveWith(w.deps), { ok: false, error: MARK_LIVE_MESSAGES.not_owner });
  assert.equal(w.state.stamps, 0);
  assert.equal(w.state.records, 0);
});

test('no build row: refused, nothing written', async () => {
  const w = world({ row: false });
  assert.deepEqual(await markAdsLiveWith(w.deps), { ok: false, error: MARK_LIVE_MESSAGES.not_found });
  assert.equal(w.state.stamps, 0);
});

test('a failure in the database never throws', async () => {
  const w = world();
  w.deps.read = async () => {
    throw new Error('boom');
  };
  assert.deepEqual(await markAdsLiveWith(w.deps), { ok: false, error: MARK_LIVE_MESSAGES.failed });
});

test('pack not approved: refused with not_ready, nothing written', async () => {
  const w = world({ packApproved: false });
  assert.deepEqual(await markAdsLiveWith(w.deps), { ok: false, error: MARK_LIVE_MESSAGES.not_ready, code: 'not_ready' });
  assert.equal(w.state.stamps, 0);
  assert.equal(w.state.records, 0);
});

test('site not live: refused with not_ready, nothing written', async () => {
  const w = world({ siteLive: false });
  assert.deepEqual(await markAdsLiveWith(w.deps), { ok: false, error: MARK_LIVE_MESSAGES.not_ready, code: 'not_ready' });
  assert.equal(w.state.stamps, 0);
});

test('site live and pack approved: allowed, then a second call is a no-op', async () => {
  const w = world();
  assert.equal((await markAdsLiveWith(w.deps)).ok, true);
  const again = await markAdsLiveWith(w.deps);
  assert.deepEqual(again, { ok: true, markedAt: '2026-12-07T10:00:00.000Z', already: true });
  assert.equal(w.state.stamps, 1);
});

test('non-owner is refused before readiness is even read', async () => {
  const w = world({ owner: false, siteLive: true, packApproved: true });
  assert.deepEqual(await markAdsLiveWith(w.deps), { ok: false, error: MARK_LIVE_MESSAGES.not_owner });
  assert.equal(w.state.stamps, 0);
});
