import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILD_STAGES, buildStage, statusAnswer, type StageFacts } from './stage.ts';

/** Academy Batch 5, S3: every stage, and the order they are decided in. */
const BASE: StageFacts = {
  problemCode: null,
  hasLink: true,
  hasBuildRow: true,
  site: { status: 'setup', missing: [] },
  held: false,
  packStatus: null,
  adsMarkedLiveAt: null,
};
const f = (over: Partial<StageFacts>) => ({ ...BASE, ...over });
const LIVE = { status: 'live', missing: [] } as const;

test('every stage is reachable', () => {
  const got = {
    problem: buildStage(f({ problemCode: 'has_calculator' })),
    not_started: buildStage(f({ hasBuildRow: false })),
    details_needed: buildStage(f({ site: { status: 'setup', missing: ['your company name'] } })),
    waiting_unlock: buildStage(f({ held: true })),
    building: buildStage(f({})),
    site_live: buildStage(f({ site: LIVE })),
    ads_making: buildStage(f({ site: LIVE, packStatus: 'generating' })),
    ads_ready: buildStage(f({ site: LIVE, packStatus: 'approved' })),
    ads_live: buildStage(f({ site: LIVE, packStatus: 'approved', adsMarkedLiveAt: '2026-12-07T10:00:00Z' })),
  };
  for (const [want, stage] of Object.entries(got)) assert.equal(stage, want);
  assert.deepEqual(new Set(Object.values(got)), new Set(BUILD_STAGES));
});

test('order: a problem wins over everything; no link or no row is not_started', () => {
  assert.equal(buildStage(f({ problemCode: 'invite_failed', site: LIVE, packStatus: 'approved' })), 'problem');
  assert.equal(buildStage(f({ hasLink: false })), 'not_started');
  assert.equal(buildStage(f({ hasLink: false, held: true })), 'not_started');
});

test('order: details come before the hold; the hold before building; no site yet needs details', () => {
  assert.equal(buildStage(f({ held: true, site: { status: 'setup', missing: ['at least one area'] } })), 'details_needed');
  assert.equal(buildStage(f({ held: true, site: { status: 'preview', missing: [] } })), 'waiting_unlock');
  assert.equal(buildStage(f({ site: null })), 'details_needed');
  assert.equal(buildStage(f({ site: { status: 'preview', missing: [] } })), 'building');
});

test('a live site skips the details and hold stages', () => {
  assert.equal(buildStage(f({ site: { status: 'live', missing: ['your management fee'] }, held: true })), 'site_live');
});

test('pack states: draft or failed is still site_live; preview and checks_failed are ads_making', () => {
  for (const s of [null, 'draft', 'failed'] as const) assert.equal(buildStage(f({ site: LIVE, packStatus: s })), 'site_live', String(s));
  for (const s of ['generating', 'preview', 'checks_failed'] as const) assert.equal(buildStage(f({ site: LIVE, packStatus: s })), 'ads_making', s);
});

test('the answer carries codes, the site address only once live, the mark time and the plan flag', () => {
  assert.deepEqual(statusAnswer('building', { siteUrl: 'https://x.test/s/a', adsMarkedLiveAt: null, paid: false }), { stage: 'building', paid_plan: false });
  assert.deepEqual(statusAnswer('site_live', { siteUrl: 'https://x.test/s/a', adsMarkedLiveAt: null, paid: true }), { stage: 'site_live', site_url: 'https://x.test/s/a', paid_plan: true });
  assert.deepEqual(statusAnswer('ads_live', { siteUrl: 'https://x.test/s/a', adsMarkedLiveAt: '2026-12-07T10:00:00Z', paid: true }), { stage: 'ads_live', site_url: 'https://x.test/s/a', ads_marked_live_at: '2026-12-07T10:00:00Z', paid_plan: true });
  assert.deepEqual(Object.keys(statusAnswer('not_started', { siteUrl: null, adsMarkedLiveAt: null, paid: false })), ['stage', 'paid_plan']);
});
