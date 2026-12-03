import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AdAccountState, LeadDbAdAccount } from './ad-account.ts';
import { parseProvisionBody, runProvision, type EnsureSiteResult, type ProvisionDeps } from './provision-run.ts';

/** Batch 55 Part A, phase A3: the provision decision, with fake dependencies. */

const STATE: AdAccountState = { accountStatus: 'active', cardOnFile: true, cancelEffectiveAt: null, lapsed: false, stateAsOf: '2026-11-26T10:00:00Z' };
const BODY = { ld_customer_id: 'cust_1', email: 'Op@Example.com', company: 'Op Homes', phone: '07123 456789', state: STATE };

const account = (over: Partial<LeadDbAdAccount> = {}): LeadDbAdAccount => ({
  ownerId: 'owner-1', ldCustomerId: 'cust_1', linkId: null, allowed: false, cardOnFile: true, accountStatus: 'active',
  cancelEffectiveAt: null, lapsed: false, stateAsOf: new Date('2026-11-26T09:00:00Z'), ...over,
});

interface World {
  byCustomer: Map<string, LeadDbAdAccount>;
  byOwner: Map<string, LeadDbAdAccount>;
  profiles: Map<string, string>; // email -> id
  team: Set<string>;
  siteOwners: Set<string>;
  ensure: EnsureSiteResult;
  createMemberFails: boolean;
  calls: string[];
  created: Array<{ ownerId: string; ldCustomerId: string; state: AdAccountState }>;
  applied: Array<{ ownerId: string; state: AdAccountState }>;
  ensured: Array<{ ownerId: string; company: string; email: string; phone: string | null }>;
}

function world(over: Partial<World> = {}): { w: World; deps: ProvisionDeps } {
  const w: World = {
    byCustomer: new Map(), byOwner: new Map(), profiles: new Map(), team: new Set(), siteOwners: new Set(),
    ensure: { ok: true, slug: 'op-homes', created: true }, createMemberFails: false,
    calls: [], created: [], applied: [], ensured: [], ...over,
  };
  const deps: ProvisionDeps = {
    readAccountByCustomerId: async (id) => w.byCustomer.get(id) ?? null,
    readAccountByOwner: async (id) => w.byOwner.get(id) ?? null,
    applyState: async (ownerId, state) => { w.calls.push('apply'); w.applied.push({ ownerId, state }); return 'applied'; },
    createAccount: async (input) => {
      w.calls.push('create');
      w.created.push(input);
      const row = account({ ownerId: input.ownerId, ldCustomerId: input.ldCustomerId });
      w.byCustomer.set(input.ldCustomerId, row);
      w.byOwner.set(input.ownerId, row);
      return 'created';
    },
    findOwnerByEmail: async (email) => w.profiles.get(email) ?? null,
    isTeamMember: async (id) => w.team.has(id),
    hasSiteWebsite: async (id) => w.siteOwners.has(id),
    createMember: async (email) => {
      w.calls.push('createMember');
      if (w.createMemberFails) return null;
      w.profiles.set(email, 'new-owner');
      return 'new-owner';
    },
    ensureSite: async (input) => { w.calls.push('ensure'); w.ensured.push(input); return w.ensure; },
  };
  return { w, deps };
}

const parsed = () => {
  const p = parseProvisionBody(BODY);
  assert.ok(p);
  return p;
};

test('a new customer: member created, account stored (allowed false), site made', async () => {
  const { w, deps } = world();
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 200, body: { ok: true, code: 'created' } });
  assert.deepEqual(w.calls, ['createMember', 'create', 'ensure']);
  assert.equal(w.created[0].ownerId, 'new-owner');
  assert.deepEqual(w.ensured[0], { ownerId: 'new-owner', company: 'Op Homes', email: 'op@example.com', phone: '07123 456789' });
});

test('an existing owner with the same email is linked, not recreated', async () => {
  const { w, deps } = world({ profiles: new Map([['op@example.com', 'owner-9']]) });
  const out = await runProvision(deps, parsed());
  assert.equal(out.body.ok && out.body.code, 'created');
  assert.ok(!w.calls.includes('createMember'));
  assert.equal(w.created[0].ownerId, 'owner-9');
});

test('a repeat for the same ld_customer_id is 200 exists, applies the state, finishes the site, creates nothing', async () => {
  const { w, deps } = world();
  w.byCustomer.set('cust_1', account());
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 200, body: { ok: true, code: 'exists' } });
  assert.deepEqual(w.calls, ['apply', 'ensure']);
  assert.equal(w.applied[0].ownerId, 'owner-1');
  assert.deepEqual(w.applied[0].state, STATE);
});

test('a repeat whose site could not be made is a 500 so the lead database retries', async () => {
  const { w, deps } = world({ ensure: { ok: false, reason: 'failed' } });
  w.byCustomer.set('cust_1', account());
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 500, body: { ok: false, code: 'server_error' } });
});

test('an existing owner who has a website of their own is refused: 409 has_website, nothing created', async () => {
  const { w, deps } = world({ profiles: new Map([['op@example.com', 'owner-9']]), siteOwners: new Set(['owner-9']) });
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 409, body: { ok: false, code: 'has_website' } });
  assert.deepEqual(w.calls, []);
});

test('a team member is never linked: 409 conflict', async () => {
  const { w, deps } = world({ profiles: new Map([['op@example.com', 'member-1']]), team: new Set(['member-1']) });
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 409, body: { ok: false, code: 'conflict' } });
  assert.deepEqual(w.calls, []);
});

test('an owner with a DIFFERENT lead database account is a 409 conflict', async () => {
  const { w, deps } = world({ profiles: new Map([['op@example.com', 'owner-9']]) });
  w.byOwner.set('owner-9', account({ ownerId: 'owner-9', ldCustomerId: 'cust_other' }));
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 409, body: { ok: false, code: 'conflict' } });
  assert.deepEqual(w.calls, []);
});

test('createAccount saying conflict (the customer id is another owner\'s) is a 409 and makes no site', async () => {
  const { w, deps } = world({ profiles: new Map([['op@example.com', 'owner-9']]) });
  deps.createAccount = async () => 'conflict';
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 409, body: { ok: false, code: 'conflict' } });
  assert.ok(!w.calls.includes('ensure'));
});

test('losing a race to another identical call answers exists and applies the state', async () => {
  const { w, deps } = world({ profiles: new Map([['op@example.com', 'owner-9']]) });
  deps.createAccount = async () => 'exists';
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 200, body: { ok: true, code: 'exists' } });
  assert.deepEqual(w.calls, ['apply', 'ensure']);
});

test('a member that cannot be created is a 500 server_error and nothing else happens', async () => {
  const { w, deps } = world({ createMemberFails: true });
  const out = await runProvision(deps, parsed());
  assert.deepEqual(out, { status: 500, body: { ok: false, code: 'server_error' } });
  assert.deepEqual(w.calls, ['createMember']);
});

test('the site refusing for has_website after the account is made is 409 has_website; failing is 500', async () => {
  const a = world({ ensure: { ok: false, reason: 'has_website' } });
  assert.deepEqual(await runProvision(a.deps, parsed()), { status: 409, body: { ok: false, code: 'has_website' } });
  const b = world({ ensure: { ok: false, reason: 'failed' } });
  assert.deepEqual(await runProvision(b.deps, parsed()), { status: 500, body: { ok: false, code: 'server_error' } });
});

test('the response never carries the email, company or phone', async () => {
  const { deps } = world();
  const out = await runProvision(deps, parsed());
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /example\.com|Op Homes|07123/);
});

test('parseProvisionBody: strict about every field', () => {
  assert.ok(parseProvisionBody(BODY));
  assert.equal(parseProvisionBody(BODY)?.email, 'op@example.com');
  assert.equal(parseProvisionBody({ ...BODY, phone: null })?.phone, null);
  const noPhone: Record<string, unknown> = { ...BODY };
  delete noPhone.phone;
  assert.equal(parseProvisionBody(noPhone)?.phone, null);
  assert.equal(parseProvisionBody({ ...BODY, phone: '  ' })?.phone, null);
  for (const bad of [
    null, [], 'x', 7,
    { ...BODY, ld_customer_id: '' },
    { ...BODY, ld_customer_id: 'has space' },
    { ...BODY, ld_customer_id: 5 },
    { ...BODY, ld_customer_id: 'x'.repeat(129) },
    { ...BODY, email: 'nope' },
    { ...BODY, email: 5 },
    { ...BODY, company: '' },
    { ...BODY, company: '   ' },
    { ...BODY, company: 'x'.repeat(121) },
    { ...BODY, company: 5 },
    { ...BODY, phone: 12345 },
    { ...BODY, phone: '<script>' },
    { ...BODY, state: undefined },
    { ...BODY, state: { ...STATE, cardOnFile: 'yes' } },
    { ...BODY, state: { ...STATE, stateAsOf: 'yesterday' } },
  ]) {
    assert.equal(parseProvisionBody(bad), null, JSON.stringify(bad));
  }
});

// Batch 55 step 2: the first-login fix. A created or linked member is stamped a management company; only a member this
// call created is marked as checked for the welcome credit.
test('settleMember: new member (true), linked owner (false), repeat (false); never on a refusal; a throw never fails the call', async () => {
  const run = async (over: Partial<World>, settle?: (o: string, n: boolean) => Promise<void>) => {
    const { w, deps } = world(over);
    const settled: [string, boolean][] = [];
    deps.settleMember = settle ?? (async (o, n) => { settled.push([o, n]); });
    const out = await runProvision(deps, parsed());
    return { out, settled, w };
  };
  const fresh = await run({});
  assert.deepEqual(fresh.settled, [['new-owner', true]]);
  const linked = await run({ profiles: new Map([['op@example.com', 'owner-9']]) });
  assert.deepEqual(linked.settled, [['owner-9', false]]);
  const repeat = await run({ byCustomer: new Map([['cust_1', account()]]) });
  assert.deepEqual(repeat.settled, [['owner-1', false]]);
  const refused = await run({ profiles: new Map([['op@example.com', 'owner-9']]), siteOwners: new Set(['owner-9']) });
  assert.deepEqual(refused.settled, []);
  assert.equal(refused.out.status, 409);
  const boom = await run({}, async () => { throw new Error('db down'); });
  assert.deepEqual(boom.out, { status: 200, body: { ok: true, code: 'created' } });
});

test('the live settleMember writes the management stamp directly (never stampManagement or a Meta conversion), and the welcome check only for a new member', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./provision-server.ts', import.meta.url), 'utf8');
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(codeOnly, /stampManagement|recordConversion|recordActivity|queueFunnelSync|management\/stamp-server|meta\/conversions/);
  const fn = codeOnly.slice(codeOnly.indexOf('async settleMember('));
  assert.match(fn, /update\(\{ signup_path: 'management', signup_path_at: nowIso, signup_path_via: 'account' \}\)\s*\.eq\('id', ownerId\)\s*\.is\('signup_path', null\)/);
  assert.match(fn, /!\(await quizDone\(ownerId\)\)[\s\S]*?update\(\{ sourcing_alerts: false \}\)/);
  assert.ok(fn.indexOf('if (!isNew) return;') < fn.indexOf('welcome_checked_at'));
  assert.match(fn, /update\(\{ welcome_checked_at: nowIso, welcome_withheld_reason: 'leaddb_ad_route' \}\)[\s\S]*?\.is\('welcome_checked_at', null\)/);
});

// ── Batch 55 step 5: the optional profile inside provision (contract sections 9 and 13) ──

const PROFILE = { logoUrl: 'https://store.example.test/sign/logo.png?token=t1', brandColour: '#1F4E79', feePct: 18, areas: ['Leicester'], bedrooms: { min: 2, max: 3 }, profileAsOf: '2026-11-26T10:00:00Z' };

test('provision: no profile (absent or null) parses exactly as v1; a profile is parsed; a bad profile refuses the whole body', () => {
  const v1 = parseProvisionBody(BODY);
  assert.ok(v1 && !('profile' in v1));
  const withNull = parseProvisionBody({ ...BODY, profile: null });
  assert.deepEqual(withNull, v1);
  const withProfile = parseProvisionBody({ ...BODY, profile: PROFILE });
  assert.equal(withProfile?.profile?.brandColour, '#1f4e79');
  assert.deepEqual(withProfile?.profile?.areas, ['Leicester']);
  for (const bad of [{ ...PROFILE, logoUrl: 'http://x.test/a.png' }, { ...PROFILE, brandColour: 'red' }, { ...PROFILE, feePct: 150 }, { ...PROFILE, profileAsOf: undefined }, 'x']) {
    assert.equal(parseProvisionBody({ ...BODY, profile: bad }), null, JSON.stringify(bad));
  }
});

test('provision: the profile is applied once the site exists, on a new customer and on a repeat; never without one', async () => {
  const applied: string[] = [];
  const fresh = world();
  fresh.deps.applyProfile = async (ownerId) => { fresh.w.calls.push('profile'); applied.push(ownerId); };
  const input = parseProvisionBody({ ...BODY, profile: PROFILE });
  assert.ok(input);
  assert.equal((await runProvision(fresh.deps, input)).body.ok, true);
  assert.deepEqual(fresh.w.calls, ['createMember', 'create', 'ensure', 'profile']);

  const again = world();
  again.w.byCustomer.set('cust_1', account());
  again.deps.applyProfile = async () => { again.w.calls.push('profile'); };
  assert.deepEqual(await runProvision(again.deps, input), { status: 200, body: { ok: true, code: 'exists' } });
  assert.deepEqual(again.w.calls, ['apply', 'ensure', 'profile']);

  const none = world();
  none.deps.applyProfile = async () => { none.w.calls.push('profile'); };
  await runProvision(none.deps, parsed());
  assert.ok(!none.w.calls.includes('profile'));

  // A site that could not be made: no profile is applied.
  const failed = world({ ensure: { ok: false, reason: 'failed' } });
  failed.deps.applyProfile = async () => { failed.w.calls.push('profile'); };
  assert.equal((await runProvision(failed.deps, input)).status, 500);
  assert.ok(!failed.w.calls.includes('profile'));
});

test('provision: a database error applying the profile reaches the route (server_error), so the lead database repeats it', async () => {
  const { deps } = world();
  deps.applyProfile = async () => { throw new Error('ad_profile_settings_failed:XX000'); };
  const input = parseProvisionBody({ ...BODY, profile: PROFILE });
  assert.ok(input);
  await assert.rejects(() => runProvision(deps, input), /ad_profile_settings_failed/);
});

// Batch 71: grant_allowed.
test('grant_allowed: parsed only as a boolean; absent, null and false leave it off; unknown fields are ignored', () => {
  assert.equal(parseProvisionBody({ ...BODY, grant_allowed: true })?.grantAllowed, true);
  assert.equal(parseProvisionBody({ ...BODY, grant_allowed: false })?.grantAllowed, undefined);
  assert.equal(parseProvisionBody({ ...BODY, grant_allowed: null })?.grantAllowed, undefined);
  assert.equal(parseProvisionBody(BODY)?.grantAllowed, undefined);
  for (const bad of ['true', 1, {}, []]) assert.equal(parseProvisionBody({ ...BODY, grant_allowed: bad }), null);
  assert.ok(parseProvisionBody({ ...BODY, something_else: 1 }));
});

function granting() {
  const { w, deps } = world();
  const granted: string[] = [];
  deps.grantAllowed = async (ownerId) => { granted.push(ownerId); };
  return { w, deps, granted };
}

test('grant_allowed on create: the owner is granted after the account is made', async () => {
  const { w, deps, granted } = granting();
  const out = await runProvision(deps, { ...parsed(), grantAllowed: true });
  assert.equal(out.body.ok && out.body.code, 'created');
  assert.deepEqual(granted, ['new-owner']);
  assert.ok(w.calls.indexOf('create') < w.calls.length);
});

test('grant_allowed on exists: a repeat grants too', async () => {
  const { w, deps, granted } = granting();
  w.byCustomer.set('cust_1', account());
  const out = await runProvision(deps, { ...parsed(), grantAllowed: true });
  assert.equal(out.body.ok && out.body.code, 'exists');
  assert.deepEqual(granted, ['owner-1']);
});

test('grant_allowed absent: nothing is granted, on create or on exists', async () => {
  const a = granting();
  await runProvision(a.deps, parsed());
  assert.deepEqual(a.granted, []);
  const b = granting();
  b.w.byCustomer.set('cust_1', account());
  await runProvision(b.deps, parsed());
  assert.deepEqual(b.granted, []);
});

test('grant_allowed never downgrades: the live grant only updates rows where allowed is false, and never writes false', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./provision-server.ts', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('async grantAllowed'));
  assert.match(block, /allowed: true/);
  assert.match(block, /\.eq\('allowed', false\)/);
  assert.doesNotMatch(block.slice(0, block.indexOf('},\n')), /allowed: false/);
});
