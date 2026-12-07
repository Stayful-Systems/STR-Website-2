import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { landingFor, planEnsure, planSlugReset, provisionalCandidates, provisionalSlug, resolveResetSlug } from './ensure.ts';
import { inviteChecklist } from '../websites/invite-run.ts';
import { slugProblem } from '../websites/slug.ts';

const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const read = (rel: string) => code(readFileSync(new URL(rel, import.meta.url), 'utf8'));

test('planEnsure: a new member gets the management path, a website and a build row', () => {
  assert.deepEqual(planEnsure({ signupPath: null, isOwner: true, site: null }), { setSignupPath: true, createSite: true, problemCode: null, upsertBuild: true });
  assert.equal(planEnsure({ signupPath: '', isOwner: true, site: null }).setSignupPath, true);
});

test('planEnsure: an existing signup_path is never overwritten', () => {
  for (const signupPath of ['management', 'landlord', 'investor', 'something-else']) {
    assert.equal(planEnsure({ signupPath, isOwner: true, site: null }).setSignupPath, false, signupPath);
  }
  // And the writer only updates a row whose path is still null.
  assert.match(read('./ensure-server.ts'), /update\(\{ signup_path: 'management' \}\)\.eq\('id', user\.id\)\.is\('signup_path', null\)/);
});

test('planEnsure: an existing website is never recreated; a calculator site is never converted', () => {
  const site = { mode: 'site', status: 'setup', slug: 'zac-1234' };
  assert.equal(planEnsure({ signupPath: 'management', isOwner: true, site }).createSite, false);
  const calc = planEnsure({ signupPath: 'management', isOwner: true, site: { mode: 'calculator', status: 'live', slug: 'acme' } });
  assert.deepEqual(calc, { setSignupPath: false, createSite: false, problemCode: 'has_calculator', upsertBuild: true });
  const src = read('./ensure-server.ts');
  assert.doesNotMatch(src, /mode:\s*'(site|calculator)'/, 'the runner never writes a mode');
  assert.doesNotMatch(src, /\.from\('websites'\)\.update\(\{[^}]*mode/);
});

test('planEnsure: a team member gets nothing', () => {
  assert.deepEqual(planEnsure({ signupPath: null, isOwner: false, site: null }), { setSignupPath: false, createSite: false, problemCode: 'not_owner', upsertBuild: false });
});

test('the runner upserts only owner, academy user and problem code, so a build keeps its live-ads and alert stamps', () => {
  assert.match(read('./ensure-server.ts'), /upsert\(\{ owner_id: user\.id, academy_user_id: academyUserId, problem_code: problem \}, \{ onConflict: 'owner_id' \}\)/);
});

test('the invite checks are the existing ones (inviteChecklist / runInvite), with the plan gate met as a fact', () => {
  const src = read('./ensure-server.ts');
  assert.match(src, /runInvite\(facts, \(\) => inviteWebsite\(/);
  // With the plan gate ON and the member counted as meeting it, the checklist passes; as an unpaid ordinary member it would not.
  const base = { email: 'a@b.co', slug: 'zac-1234', isOwner: true, hasSite: false, slugTaken: false, planGateOn: true };
  assert.equal(inviteChecklist({ ...base, member: { id: 'x', isManagement: true, paid: true } }).canRun, true);
  assert.equal(inviteChecklist({ ...base, member: { id: 'x', isManagement: true, paid: false } }).canRun, false);
});

// ── Slugs ──

test('provisional slug: academy first name, normalised, + 4 digits, always a valid address', () => {
  assert.equal(provisionalSlug('Zac', () => 0.1234), 'zac-1234');
  assert.equal(provisionalSlug('  Zoë Ann ', () => 0.0007), 'zoe-0007');
  assert.equal(provisionalSlug("O'Brien-Smith", () => 0.5), 'o-brien-smith-5000');
  assert.equal(provisionalSlug(null, () => 0.9999), 'site-9999');
  assert.equal(provisionalSlug('', () => 0), 'site-0000');
  for (const n of ['Zac', 'Al', 'X', 'Test', 'Admin', null]) assert.equal(slugProblem(provisionalSlug(n, () => 0.42)), null, String(n));
});

test('provisional slug: a clash retries with new digits', () => {
  let i = 0;
  const seq = [0.1111, 0.2222, 0.3333];
  const out = provisionalCandidates('Zac', 3, () => seq[i++ % 3]);
  assert.deepEqual(out, ['zac-1111', 'zac-2222', 'zac-3333']);
  assert.match(read('./ensure-server.ts'), /for \(const slug of provisionalCandidates\(firstName\)\)/);
});

test('slug re-set: while not live, step 1 sets the slug from the company name', () => {
  const f = { batch5: true, status: 'setup', currentSlug: 'zac-1234', companyName: 'Northern Lets & Co.' };
  assert.equal(planSlugReset(f), 'northern-lets-and-co');
  assert.equal(planSlugReset({ ...f, status: 'invited' }), 'northern-lets-and-co');
  assert.equal(planSlugReset({ ...f, status: 'preview' }), 'northern-lets-and-co');
});

test('slug re-set: never once live or paused, never for a non-Batch 5 owner, never for an unusable name', () => {
  const f = { batch5: true, status: 'setup', currentSlug: 'zac-1234', companyName: 'Northern Lets' };
  assert.equal(planSlugReset({ ...f, status: 'live' }), null);
  assert.equal(planSlugReset({ ...f, status: 'paused' }), null);
  assert.equal(planSlugReset({ ...f, batch5: false }), null, 'a non-academy site keeps its slug');
  assert.equal(planSlugReset({ ...f, companyName: '' }), null);
  assert.equal(planSlugReset({ ...f, companyName: 'ab' }), null, 'too short: keep the provisional one');
  assert.equal(planSlugReset({ ...f, companyName: 'Admin' }), null, 'reserved: keep the provisional one');
  assert.equal(planSlugReset({ ...f, companyName: '!!!' }), null);
});

test('slug re-set: already the company\'s address (or with -2, -3) is left alone', () => {
  const f = { batch5: true, status: 'setup', currentSlug: 'northern-lets', companyName: 'Northern Lets' };
  assert.equal(planSlugReset(f), null);
  assert.equal(planSlugReset({ ...f, currentSlug: 'northern-lets-2' }), null);
  assert.equal(planSlugReset({ ...f, currentSlug: 'northern-lets-1234' }), 'northern-lets', 'a provisional-looking 4 digit tail is not the company');
});

test('slug re-set: a clash adds -2, -3 ...', () => {
  assert.equal(resolveResetSlug('northern-lets', new Set()), 'northern-lets');
  assert.equal(resolveResetSlug('northern-lets', new Set(['northern-lets'])), 'northern-lets-2');
  assert.equal(resolveResetSlug('northern-lets', new Set(['northern-lets', 'northern-lets-2'])), 'northern-lets-3');
  // The member's own current slug is not "taken" by themselves: the runner removes it from the set first.
  assert.match(read('./ensure-server.ts'), /taken\.delete\(site\.slug\)/);
});

test('step 1 re-sets the slug only for a Batch 5 build, and never on a live site', () => {
  const actions = read('../../app/leads/setup/website/actions.ts');
  const step1 = actions.slice(actions.indexOf('export async function saveCompanyAction'), actions.indexOf('export async function saveAreasAction'));
  assert.match(step1, /isBatch5Build\(who\.actor\.userId\)/);
  assert.match(step1, /resetSlugFromCompany\(/);
  assert.match(read('./ensure-server.ts'), /\.in\('status', \['invited', 'setup', 'preview'\]\)/);
});

// ── Where the page sends the member ──

test('landingFor', () => {
  const base = { problemCode: null, siteStatus: 'setup', detailsMissing: true };
  assert.deepEqual(landingFor(base), { kind: 'redirect', to: '/leads/setup/website/1' });
  assert.deepEqual(landingFor({ ...base, siteStatus: 'invited' }), { kind: 'redirect', to: '/leads/setup/website/1' });
  assert.deepEqual(landingFor({ ...base, detailsMissing: false }), { kind: 'redirect', to: '/leads/setup/website/5' });
  assert.deepEqual(landingFor({ ...base, siteStatus: 'preview', detailsMissing: false }), { kind: 'redirect', to: '/leads/setup/website/5' });
  assert.deepEqual(landingFor({ ...base, siteStatus: 'live', detailsMissing: false }), { kind: 'redirect', to: '/leads/ads' });
  assert.deepEqual(landingFor({ ...base, problemCode: 'has_calculator' }), { kind: 'problem', code: 'has_calculator' });
});

test('the page: signed out goes to login with the redirect back', () => {
  const page = read('../../app/academy/website/page.tsx');
  assert.match(page, /redirect\("\/login\?redirect=\/academy\/website"\)/);
  assert.ok(page.indexOf('runEnsure(') > page.indexOf('/login?redirect'));
});
