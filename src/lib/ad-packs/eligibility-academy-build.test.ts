import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateAcademyBuildEligibility, evaluateEligibility, plainReason, tryAcademyBuild, type AcademyBuildFacts, type EligibilityFacts } from './eligibility.ts';
import { harness } from './test-store.ts';
import type { GenerateInput, GenerateOk, GenerateResult } from './generate-core.ts';

/** Academy Batch 5, S3: a done-for-you build may have its ads with no purchase row and no domain. Allowed/blocked pairs. */
const OK: AcademyBuildFacts = { isOwner: true, hasBuildRow: true, unlocked: true, hasSite: true, siteLive: true, switchOn: true };
const why = (over: Partial<AcademyBuildFacts>, opts?: { admin?: boolean }) => evaluateAcademyBuildEligibility({ ...OK, ...over }, opts).reasons;

test('allowed: owner, build row, unlocked, live site (no domain needed), switch on', () => {
  assert.deepEqual(evaluateAcademyBuildEligibility(OK), { eligible: true, reasons: [] });
});

test('blocked, each reason on its own', () => {
  assert.deepEqual(why({ isOwner: false }), ['not_owner']);
  assert.deepEqual(why({ hasBuildRow: false }), ['no_academy']);
  assert.deepEqual(why({ unlocked: false }), ['build_held']);
  assert.deepEqual(why({ hasSite: false, siteLive: false }), ['no_site']);
  assert.deepEqual(why({ siteLive: false }), ['site_not_live']);
  assert.deepEqual(why({ switchOn: false }), ['switch_off']);
  assert.deepEqual(why({ switchOn: false }, { admin: true }), []);
  assert.match(plainReason('build_held'), /unlock/i);
});

test('the pinned check still blocks the same facts (a build never loosens it)', () => {
  const pinned: EligibilityFacts = { isOwner: true, academy: 'none', hasSite: true, siteLive: true, hasDomain: false, domainLive: false, switchOn: true };
  assert.equal(evaluateEligibility(pinned).eligible, false);
  assert.deepEqual(evaluateEligibility(pinned).reasons, ['no_academy', 'no_domain']);
});

test('a build is tried only when the pinned check failed on no_academy / no_domain / domain_not_live (and the switch)', () => {
  assert.equal(tryAcademyBuild({ eligible: false, reasons: ['no_academy', 'no_domain'] }), true);
  assert.equal(tryAcademyBuild({ eligible: false, reasons: ['no_academy', 'domain_not_live'] }), true);
  assert.equal(tryAcademyBuild({ eligible: false, reasons: ['no_academy', 'no_domain', 'switch_off'] }), true);
  assert.equal(tryAcademyBuild({ eligible: false, reasons: ['academy_refunded', 'no_domain'] }), false, 'a refund is never worked around');
  assert.equal(tryAcademyBuild({ eligible: false, reasons: ['not_owner'] }), false);
  assert.equal(tryAcademyBuild({ eligible: false, reasons: ['no_site'] }), false);
  assert.equal(tryAcademyBuild({ eligible: false, reasons: ['site_not_live', 'no_domain'] }), false);
  assert.equal(tryAcademyBuild({ eligible: true, reasons: [] }), false);
});

test('packEligibility tries the build only with an academy_builds row, and keeps the route academy', () => {
  const src = readFileSync(new URL('./eligibility-server.ts', import.meta.url), 'utf8');
  assert.match(src, /if \(website && tryAcademyBuild\(verdict\)\)/);
  assert.match(src, /resolveBuildHold\(ownerId\)/);
  assert.match(src, /if \(hold\.batch5\)/);
});

// ── The links: /s/<slug> on this app's host, route stays academy ──
const OWNER = '3f9a2c11-1111-4111-8111-111111111111';
const APP_HOST = 'stay' + 'ful.co.uk';
const SLUG = 'brightstone-stays';
function input(over: Partial<GenerateInput> = {}): GenerateInput {
  return {
    areaKey: 'NG7',
    photos: ['https://cdn.example.test/photo-1.jpg'],
    brand: { company: 'Brightstone Stays', logoUrl: 'https://cdn.example.test/logo.png', brandColour: '#1F6F5C', feePct: 12, areas: ['Nottingham'], photoUrl: null },
    domain: APP_HOST,
    websiteId: '00000000-0000-4000-8000-0000000000aa',
    ...over,
  };
}
const made = (r: GenerateResult): GenerateOk => {
  assert.ok(r.ok && !r.dry, JSON.stringify(r.ok ? 'dry' : { code: r.code }));
  return r as GenerateOk;
};

test('a Batch 5 pack links every ad to /s/<slug>, stays on the Academy route, and passes its checks', async () => {
  const h = harness();
  const r = made(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input({ academyBuild: true, sitePath: SLUG }) }));
  assert.equal(r.checks.ok, true, JSON.stringify(r.checks.failures));
  for (const a of r.ads) {
    assert.ok(a.link.startsWith(`https://${APP_HOST}/s/${SLUG}?ad=${a.code}&utm_source=facebook&utm_medium=paid_social&utm_campaign=SI-`), a.link);
    assert.ok(a.link.endsWith('utm_content={{ad.id}}'));
  }
  assert.equal((await h.store.getPack(OWNER))?.route, 'academy');
});

test('academyBuild needs a site path, and a site path without it is still refused on the Academy route', async () => {
  const h = harness();
  const code = (r: GenerateResult) => (r.ok ? 'ok' : r.code);
  assert.equal(code(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input({ academyBuild: true }) })), 'invalid_input');
  assert.equal(code(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input({ sitePath: SLUG }) })), 'invalid_input');
  assert.equal(code(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input({ route: 'leaddb', academyBuild: true, sitePath: SLUG }) })), 'invalid_input');
});
