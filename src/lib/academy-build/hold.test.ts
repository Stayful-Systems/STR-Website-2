import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HELD_MESSAGE, LOCKED_MESSAGE, NOT_BATCH5, buildUnlocked, decideHold, holdMessage, mayProceed, planGatePaid } from './hold.ts';
import { goLive, goLiveMessages, type GoLiveDeps, type PageFetch } from '../websites/golive-server.ts';
import { buildSitePages } from '../websites/page-model.ts';
import { SAMPLE_COPY, SAMPLE_SETTINGS, SAMPLE_SITE } from '../websites/sample-site.ts';

/** Academy Batch 5, S2: the hold on a done-for-you build. */

const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const read = (rel: string) => code(readFileSync(new URL(rel, import.meta.url), 'utf8'));

test('a full member with no unlock is held; an unlocked one is open', () => {
  assert.deepEqual(decideHold({ hasBuildRow: true, websiteBuild: 'held', paid: false }), { batch5: true, state: 'held' });
  assert.deepEqual(decideHold({ hasBuildRow: true, websiteBuild: 'unlocked', paid: false }), { batch5: true, state: 'open' });
  // Unknown (academy unreachable, nothing cached) fails closed.
  assert.deepEqual(decideHold({ hasBuildRow: true, websiteBuild: null, paid: false }), { batch5: true, state: 'held' });
});

test('a held full member\'s paid SI plan does not unlock it (only lead buyer / free do)', () => {
  assert.equal(buildUnlocked({ websiteBuild: 'held', paid: true }), false);
  assert.equal(buildUnlocked({ websiteBuild: null, tier: 'full', paid: true }), false);
});

test('lead buyer / free: paid unlocks, unpaid is locked', () => {
  assert.deepEqual(decideHold({ hasBuildRow: true, websiteBuild: 'locked', paid: true }), { batch5: true, state: 'open' });
  assert.deepEqual(decideHold({ hasBuildRow: true, websiteBuild: 'locked', paid: false }), { batch5: true, state: 'locked' });
  for (const tier of ['lead_buyer', 'free'] as const) {
    assert.equal(decideHold({ hasBuildRow: true, websiteBuild: null, tier, paid: true }).batch5 && (decideHold({ hasBuildRow: true, websiteBuild: null, tier, paid: true }) as { state: string }).state, 'open', tier);
    assert.deepEqual(decideHold({ hasBuildRow: true, websiteBuild: null, tier, paid: false }), { batch5: true, state: 'locked' }, tier);
  }
});

test('a non-academy owner (no academy_builds row) is unchanged, whatever the academy says', () => {
  for (const websiteBuild of ['unlocked', 'held', 'locked', null] as const) {
    for (const paid of [true, false]) assert.deepEqual(decideHold({ hasBuildRow: false, websiteBuild, paid }), NOT_BATCH5);
  }
  assert.equal(mayProceed(NOT_BATCH5), true);
  assert.equal(holdMessage(NOT_BATCH5), null);
  assert.equal(planGatePaid(NOT_BATCH5, false), false, 'the plan gate is unchanged for everyone else');
});

test('messages: held says unlock it now, locked points at a plan', () => {
  assert.equal(holdMessage({ batch5: true, state: 'held' }), 'Your site is ready to build: unlock it now.');
  assert.equal(HELD_MESSAGE, 'Your site is ready to build: unlock it now.');
  assert.equal(holdMessage({ batch5: true, state: 'locked' }), LOCKED_MESSAGE);
  assert.equal(holdMessage({ batch5: true, state: 'open' }), null);
});

test('a Batch 5 build meets the plan gate as a fact passed in', () => {
  assert.equal(planGatePaid({ batch5: true, state: 'held' }, false), true);
  assert.equal(planGatePaid({ batch5: true, state: 'open' }, false), true);
});

// ── golive-server refuses on its own ──

const FORM = '<form><input name="email"/><input type="checkbox"/></form>';
function deps(hold?: GoLiveDeps['hold']) {
  const calls = { markLive: 0, fetched: 0, events: 0 };
  const fetchPage: PageFetch = async () => {
    calls.fetched++;
    return { status: 200, text: async () => `<main><p>Hello</p>${FORM}</main>` };
  };
  const d: GoLiveDeps = {
    site: SAMPLE_SITE,
    settings: SAMPLE_SETTINGS,
    pages: buildSitePages({ site: SAMPLE_SITE, settings: SAMPLE_SETTINGS, copy: SAMPLE_COPY }),
    baseUrl: 'https://app.example.test',
    fetchPage,
    markLive: async () => {
      calls.markLive++;
      return true;
    },
    rollback: async () => true,
    record: async () => {
      calls.events++;
    },
    hold,
  };
  return { d, calls };
}

test('golive-server: a held or locked build is refused before any status move or fetch', async () => {
  for (const state of ['held', 'locked'] as const) {
    const { d, calls } = deps({ batch5: true, state });
    const r = await goLive(d);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.stage, 'held');
    assert.equal(calls.markLive, 0);
    assert.equal(calls.fetched, 0);
    assert.equal(calls.events, 0);
    assert.deepEqual(goLiveMessages(r), [state === 'held' ? HELD_MESSAGE : LOCKED_MESSAGE]);
  }
});

test('golive-server: an unlocked build goes live; so does a non-academy owner (no hold, or NOT_BATCH5)', async () => {
  for (const hold of [{ batch5: true, state: 'open' } as const, NOT_BATCH5, undefined]) {
    const { d, calls } = deps(hold);
    const r = await goLive(d);
    assert.equal(r.ok, true, JSON.stringify(hold));
    assert.equal(calls.markLive, 1);
  }
});

// ── The actions enforce it too (source pins, in the repo's style) ──

test('actions.ts: copy generation and approve both ask the academy fresh before refusing; approve passes the hold on', () => {
  const actions = read('../../app/leads/setup/website/actions.ts');
  const gen = actions.slice(actions.indexOf('export async function generateCopyAction'), actions.indexOf('export async function saveCopyAction'));
  assert.match(gen, /holdMessage\(await holdForAction\(actor\.userId\)\)/);
  assert.ok(gen.indexOf('holdForAction') < gen.indexOf('generateSiteCopy('), 'the hold is checked before any copy is generated');
  const approve = actions.slice(actions.indexOf('export async function approveAction'));
  assert.match(approve, /const hold = await holdForAction\(actor\.userId\)/);
  assert.ok(approve.indexOf('holdForAction') < approve.indexOf('goLive('), 'the hold is checked before going live');
  assert.match(approve, /hold,\n/);
  // Steps 1 to 4 never look at the hold.
  for (const name of ['saveAreasAction', 'saveContactAction', 'saveAboutAction']) {
    const body = actions.slice(actions.indexOf(`export async function ${name}`)).split('\nexport async function')[0];
    assert.doesNotMatch(body, /hold/i, name);
  }
});

test('hold-server: fresh asks the academy and writes the cache; holdForAction asks fresh only when the cache holds the build', () => {
  const s = read('./hold-server.ts');
  assert.match(s, /askAcademy\(/);
  assert.match(s, /from\('academy_links'\)\.update\(\{ member_status: answer\.status, website_build: websiteBuild/);
  assert.match(s, /if \(!cached\.batch5 \|\| cached\.state === 'open'\) return cached/);
  assert.match(s, /from\('academy_builds'\)/);
});

test('the plan gate stays unchanged for everyone else: context.ts only adds the Batch 5 fact', () => {
  const c = read('../../app/leads/setup/website/context.ts');
  assert.match(c, /planGatePaid\(/);
  assert.match(c, /websiteAccess\(/);
});
