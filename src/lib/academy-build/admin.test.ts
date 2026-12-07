import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAdminRows, problemText, stageLabel, targetDaysOf, unlockSwitchedOff, STAGE_LABELS, BUILD_STAGES, type AdminBuildInput } from './admin.ts';

const NOW = new Date('2026-12-10T12:00:00Z');
const base = (over: Partial<AdminBuildInput>): AdminBuildInput => ({
  ownerId: 'o1', name: 'Ann Lee', email: 'ann@example.test', createdAt: '2026-12-08T12:00:00Z', stage: 'building', siteUrl: null, siteLive: false,
  websiteBuild: 'unlocked', packStatus: null, problemCode: null, switchOffWarning: false, ...over,
});

test('sorted most overdue first; a finished build is never overdue', () => {
  const rows = buildAdminRows([
    base({ ownerId: 'a', createdAt: '2026-12-09T12:00:00Z' }),
    base({ ownerId: 'b', createdAt: '2026-11-20T12:00:00Z' }),
    base({ ownerId: 'c', createdAt: '2026-10-01T12:00:00Z', stage: 'ads_live' }),
  ], 7, NOW);
  assert.deepEqual(rows.map((r) => r.ownerId), ['b', 'c', 'a']);
  assert.equal(rows[0].overdueDays, 20 - 7);
  assert.equal(rows[1].overdueDays, 0);
  assert.equal(rows[2].daysSince, 1);
});

test('unlock switched off only when live and no longer unlocked', () => {
  assert.equal(unlockSwitchedOff({ siteLive: true, websiteBuild: 'held' }), true);
  assert.equal(unlockSwitchedOff({ siteLive: true, websiteBuild: null }), true);
  assert.equal(unlockSwitchedOff({ siteLive: true, websiteBuild: 'unlocked' }), false);
  assert.equal(unlockSwitchedOff({ siteLive: false, websiteBuild: 'held' }), false);
});

test('site link only when live; names fall back to email; problems in plain English', () => {
  const [r] = buildAdminRows([base({ name: null, siteUrl: 'https://x.test/s/a', siteLive: false, problemCode: 'has_calculator', stage: 'problem' })], 7, NOW);
  assert.equal(r.siteUrl, null);
  assert.equal(r.member, 'ann@example.test');
  assert.match(r.problem ?? '', /calculator/);
  assert.equal(problemText(null), null);
  assert.ok(problemText('weird'));
  const [live] = buildAdminRows([base({ siteUrl: 'https://x.test/s/a', siteLive: true, switchOffWarning: true })], 7, NOW);
  assert.equal(live.siteUrl, 'https://x.test/s/a');
  assert.equal(live.switchOffWarning, true);
});

test('every stage has a label; target days fall back to 7', () => {
  for (const s of BUILD_STAGES) assert.ok(STAGE_LABELS[s]);
  assert.equal(stageLabel('nope'), 'Unknown');
  assert.equal(targetDaysOf(10), 10);
  assert.equal(targetDaysOf('abc'), 7);
  assert.equal(targetDaysOf(0), 7);
});
