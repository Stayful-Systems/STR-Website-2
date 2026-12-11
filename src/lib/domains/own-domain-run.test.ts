import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harness, type Harness } from './test-store.ts';
import { connectOwnDomain, connectProblemText, ownDomainRecords, type ConnectReason } from './own-domain-run.ts';
import { memberDomainView } from './member-view.ts';
import { normaliseOwnDomain, validOwnDomain } from './name.ts';
import { START_BUDGET_MS, plan, runDomains, type CronDeps } from './cron-run.ts';
import type { DomainStatus } from './types.ts';

/** Academy Batch 5 Phase 3: a member's own domain. Everything runs on the fakes; the real Vercel and registrar are never called. */

const DAY = 86_400_000;

function setup(over: { byo?: boolean; siteStatus?: string; company?: string } = {}) {
  const h = harness();
  h.store.settingsNow.byoOn = over.byo ?? true;
  const site = h.store.addSite({ id: 'site-own', status: over.siteStatus ?? 'live', company: over.company ?? 'Harbour Management Ltd' });
  const deps = { store: h.store, vercel: () => h.vercel, appHost: 'www.stayful.co.uk' };
  const connect = (name: string, websiteId = site.id) => connectOwnDomain(deps, { websiteId, name });
  return { h, site, deps, connect };
}

/** Every registrar call of any kind (the fake counts them by operation). */
const registrarCalls = (h: Harness) => Object.values(h.registrar.calls).reduce((n, c) => n + c, 0);

function cron(h: Harness) {
  const emails: string[] = [];
  const deps: CronDeps = {
    engine: h.engine,
    list: async (statuses: readonly DomainStatus[]) => [...h.store.domains.values()].filter((d) => statuses.includes(d.status)).map((d) => ({ ...d })),
    stamp: (id, patch) => h.store.updateDomain(id, patch),
    sendAdmin: async (copy) => { emails.push(copy.subject); return true; },
    panelUrl: 'https://app.example.test/admin/management',
    now: () => h.deps.now(),
  };
  return { deps, emails };
}

// ── The switch ──

test('refused while the switch is off; the same call is allowed when it is on (a pair)', async () => {
  const off = setup({ byo: false });
  assert.deepEqual(await off.connect('harbour.com'), { ok: false, reason: 'off' });
  assert.equal(off.h.vercel.writeCalls(), 0, 'Vercel is not touched while off');
  assert.equal(off.h.store.domains.size, 0);
  const on = setup({ byo: true });
  const r = await on.connect('harbour.com');
  assert.equal(r.ok, true);
  assert.equal(on.h.store.domains.size, 1);
});

// ── Who and what may be connected ──

test('the site must be live, and must have no active domain row already', async () => {
  const draft = setup({ siteStatus: 'setup' });
  assert.deepEqual(await draft.connect('harbour.com'), { ok: false, reason: 'not_live' });
  assert.deepEqual(await draft.connect('harbour.com', 'no-such-site'), { ok: false, reason: 'no_site' });

  const s = setup();
  assert.equal((await s.connect('harbour.com')).ok, true);
  assert.deepEqual(await s.connect('other.com'), { ok: false, reason: 'has_domain' }, 'one connecting own domain per site');
  // A bought domain in any active state blocks it too.
  const b = setup();
  await b.h.store.insertDomain({ websiteId: b.site.id, ownerId: b.site.userId, name: 'harbourmanagement.co.uk', costPence: 900 });
  assert.deepEqual(await b.connect('harbour.com'), { ok: false, reason: 'has_domain' });
  // A released one does not.
  const r = setup();
  const first = await r.connect('harbour.com');
  assert.ok(first.ok);
  await r.h.engine.release(first.domainId);
  assert.equal((await r.connect('harbour.uk')).ok, true);
});

test('names: .co.uk, .uk and .com are accepted and normalised; punycode, ours, other endings and sub-domains are refused', async () => {
  for (const [typed, stored] of [['Harbour.COM', 'harbour.com'], ['www.harbour.com', 'harbour.com'], ['https://www.harbour.co.uk/', 'harbour.co.uk'], ['http://Harbour.uk/about?x=1', 'harbour.uk'], ['  harbour.com. ', 'harbour.com'], ['harbour.com:443', 'harbour.com']]) {
    const s = setup();
    const r = await s.connect(typed);
    assert.ok(r.ok, typed);
    assert.equal(r.name, stored, typed);
  }
  const bad = ['', 'harbour', 'harbour.org', 'harbour.net', 'a.b.com', 'blog.harbour.com', 'xn--harbour-9ya.com', 'xn--x.co.uk', 'ab--cd.com', '-harbour.com', 'harbour-.com', 'har bour.com', 'co.uk', 'org.uk', 'stayful.co.uk', 'www.stayful.co.uk', 'stayful.com', 'WWW.STAYFUL.CO.UK', 'harbour.vercel.app', `${'a'.repeat(64)}.com`, 'javascript:alert(1)'];
  for (const name of bad) {
    const s = setup();
    assert.deepEqual(await s.connect(name), { ok: false, reason: 'bad_name' }, name);
    assert.equal(s.h.vercel.writeCalls(), 0, `${name}: nothing was added to Vercel`);
    assert.equal(s.h.store.domains.size, 0, name);
  }
  // The app's own host is refused whatever it ends with.
  const s = setup();
  assert.equal(await connectOwnDomain({ ...s.deps, appHost: 'portal.harbour.com' }, { websiteId: s.site.id, name: 'portal.harbour.com' }).then((r) => r.ok), false);
  assert.equal(validOwnDomain('app.com', 'www.app.com'), false);
  assert.equal(validOwnDomain('app.com', 'www.other.com'), true);
  assert.equal(normaliseOwnDomain(42), '');
});

test('a name another site already holds is refused before Vercel is touched', async () => {
  const a = setup();
  const second = a.h.store.addSite({ id: 'site-two', status: 'live' });
  assert.ok((await a.connect('harbour.com')).ok);
  const writes = a.h.vercel.writeCalls();
  assert.deepEqual(await a.connect('www.Harbour.com', second.id), { ok: false, reason: 'name_taken' });
  assert.equal(a.h.vercel.writeCalls(), writes, 'the first site\'s domain is not added again or removed');
  assert.equal([...a.h.vercel.domains.keys()].includes('harbour.com'), true);
});

// ── What is stored and what Vercel is told ──

test('a good name: bare and www added to Vercel, a connecting own row, the DNS records returned, the registrar never called', async () => {
  const { h, site, connect } = setup();
  const r = await connect('www.Harbour.com');
  assert.ok(r.ok);
  assert.deepEqual([...h.vercel.domains.entries()], [['harbour.com', null], ['www.harbour.com', 'harbour.com']]);
  const row = await h.store.domain(r.domainId);
  assert.equal(row?.source, 'own');
  assert.equal(row?.status, 'connecting');
  assert.equal(row?.name, 'harbour.com');
  assert.equal(row?.websiteId, site.id);
  assert.equal(row?.costPence, null);
  assert.ok(row?.vercelAddedAt);
  assert.equal(row?.registrar, null);
  assert.deepEqual(r.records, [
    { type: 'A', host: '@', value: '76.76.21.21' },
    { type: 'CNAME', host: 'www', value: 'cname.vercel-dns.com' },
  ]);
  // Plain data: it survives a JSON round trip unchanged.
  assert.deepEqual(JSON.parse(JSON.stringify(r.records)), r.records);
  assert.equal(registrarCalls(h), 0, 'the registrar is never called');
  assert.equal(site.domain, null, 'the site keeps its /s/<slug> address until the domain is live');
  assert.deepEqual(h.store.charges, []);
  assert.equal(h.store.spend.size, 0, 'nothing is claimed against the daily cap');
});

test('Vercel refusing or being unreachable is "unavailable", leaves no row, and a missing records answer is an empty list', async () => {
  const a = setup();
  a.h.vercel.failNext.set('addDomain', 'refused');
  assert.deepEqual(await a.connect('harbour.com'), { ok: false, reason: 'unavailable' });
  assert.equal(a.h.store.domains.size, 0);
  const b = setup();
  assert.deepEqual(await connectOwnDomain({ ...b.deps, vercel: () => { throw new Error('not_configured'); } }, { websiteId: b.site.id, name: 'harbour.com' }), { ok: false, reason: 'unavailable' });
  const c = setup();
  c.h.vercel.failNext.set('domainConfig', 'unclear');
  const r = await c.connect('harbour.com');
  assert.ok(r.ok);
  assert.deepEqual(r.records, []);
  assert.deepEqual(await ownDomainRecords(c.h.vercel, 'harbour.com'), [{ type: 'A', host: '@', value: '76.76.21.21' }, { type: 'CNAME', host: 'www', value: 'cname.vercel-dns.com' }]);
});

test('every refusal has plain words and none shows a code', () => {
  const reasons: ConnectReason[] = ['off', 'no_site', 'not_live', 'has_domain', 'bad_name', 'name_taken', 'unavailable', 'conflict'];
  for (const r of reasons) assert.match(connectProblemText(r), /^[A-Z][^_]+[.]$/, r);
});

// ── The member's view ──

test('an own domain in connecting is dns_needed with its records; once live it is live; a bought one in connecting is setting_up', () => {
  const records = [{ type: 'A' as const, host: '@', value: '76.76.21.21' }];
  const base = { siteStatus: 'live', releasedBefore: false, buyingOn: false };
  assert.deepEqual(memberDomainView({ ...base, row: { status: 'connecting', name: 'harbour.com', source: 'own' }, records }), { kind: 'dns_needed', name: 'harbour.com', records });
  assert.deepEqual(memberDomainView({ ...base, row: { status: 'connecting', name: 'harbour.com', source: 'own' } }), { kind: 'dns_needed', name: 'harbour.com', records: [] });
  assert.deepEqual(memberDomainView({ ...base, row: { status: 'live', name: 'harbour.com', source: 'own' } }), { kind: 'live', address: 'https://harbour.com/' });
  assert.deepEqual(memberDomainView({ ...base, row: { status: 'connecting', name: 'harbour.co.uk', source: 'bought' } }), { kind: 'setting_up', name: 'harbour.co.uk' });
  assert.deepEqual(memberDomainView({ ...base, row: { status: 'connecting', name: 'harbour.co.uk' } }), { kind: 'setting_up', name: 'harbour.co.uk' });
  assert.deepEqual(memberDomainView({ ...base, row: { status: 'registering', name: 'harbour.co.uk', source: 'bought' } }), { kind: 'setting_up', name: 'harbour.co.uk' });
  assert.deepEqual(memberDomainView({ ...base, siteStatus: 'setup', row: { status: 'connecting', name: 'harbour.com', source: 'own' } }), { kind: 'none' });
});

// ── Going live: the same path as a bought domain ──

test('the cron advances an own domain to live once Vercel verifies it, sets the site address, and sends the live email once; the registrar is never called', async () => {
  const { h, site, connect } = setup();
  const r = await connect('harbour.com');
  assert.ok(r.ok);
  // DNS not pointing yet: waiting, nothing live.
  h.vercel.config = { ...h.vercel.config, misconfigured: true };
  const { deps } = cron(h);
  let rep = await runDomains(deps, { dry: false });
  assert.deepEqual(rep.outcomes?.filter((o) => o.step === 'connecting'), [{ step: 'connecting', id: r.domainId, outcome: 'waiting' }]);
  assert.equal((await h.store.domain(r.domainId))?.status, 'connecting');
  assert.equal(site.domain, null);
  // The member adds the records: Vercel verifies, HTTPS answers.
  h.vercel.config = { ...h.vercel.config, misconfigured: false };
  rep = await runDomains(deps, { dry: false });
  assert.deepEqual(rep.outcomes?.filter((o) => o.step === 'connecting'), [{ step: 'connecting', id: r.domainId, outcome: 'live' }]);
  const row = await h.store.domain(r.domainId);
  assert.equal(row?.status, 'live');
  assert.equal(site.domain, 'harbour.com');
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].address, 'https://harbour.com/');
  assert.deepEqual(h.probes, ['https://harbour.com/', 'https://harbour.com/'].slice(0, h.probes.length));
  assert.equal(registrarCalls(h), 0);
  // A second run does nothing more and sends no second email.
  await runDomains(deps, { dry: false });
  assert.equal(h.sent.length, 1);
  assert.equal(row?.dnsSetAt, null, 'the registrar DNS step never ran');
});

test('advance on an own domain does not need a registrar at all', async () => {
  const { h, connect } = setup();
  const r = await connect('harbour.com');
  assert.ok(r.ok);
  const bare = { ...h.deps, registrar: () => { throw new Error('registrar must not be asked for'); } };
  const { createDomainEngine } = await import('./purchase-server.ts');
  const engine = createDomainEngine(bare);
  assert.equal((await engine.advance(r.domainId)).outcome, 'live');
  // And the same engine refuses to advance a BOUGHT row without one (the control that proves the test could fail).
  const d = await h.chosen({ auto: false, company: 'Alder Homes Ltd' });
  await h.store.updateDomain(d.domainId, { status: 'connecting' });
  assert.equal((await engine.advance(d.domainId)).outcome, 'not_configured');
});

// ── Never buy, renew or charge ──

test('buy, retry-as-purchase, renew, the renewal decision and the auto-renew verdict all refuse an own row; a bought row is the allowed twin', async () => {
  const { h, connect } = setup({ byo: true });
  const r = await connect('harbour.com');
  assert.ok(r.ok);
  await h.engine.advance(r.domainId);
  const own = await h.store.domain(r.domainId);
  assert.equal(own?.status, 'live');
  // Give it an expiry and a price to prove it is the source that stops it, not missing data.
  await h.store.updateDomain(r.domainId, { expiresAt: new Date(h.deps.now().getTime() + 3 * DAY).toISOString(), costPence: 900 });
  const regCalls = registrarCalls(h);
  const spend = h.store.spend.size;
  assert.equal((await h.engine.buy(r.domainId, { admin: true })).outcome, 'own_domain');
  assert.equal((await h.engine.renew(r.domainId)).outcome, 'own_domain');
  assert.equal((await h.engine.decideRenewal(r.domainId, 'renew', 'admin-1')).outcome, 'own_domain');
  assert.equal(await h.engine.autoRenewVerdict((await h.store.domain(r.domainId))!), 'not_yet');
  assert.equal(registrarCalls(h), regCalls, 'no registrar call');
  assert.equal(h.store.spend.size, spend, 'no spend claim');
  assert.deepEqual(h.store.charges, [], 'no charge');
  // The twin: a bought live domain with the same expiry IS renewed.
  h.store.settingsNow.chargeOn = true;
  const b = await h.chosen({ auto: true, company: 'Birch Homes Ltd' });
  await h.engine.advance(b.domainId);
  await h.store.updateDomain(b.domainId, { expiresAt: new Date(h.deps.now().getTime() + 3 * DAY).toISOString(), costPence: 900 });
  assert.match((await h.engine.renew(b.domainId)).outcome, /^renewed/);
});

test('the cron skips an own row for held_cap, registering, renewal window, auto-renew and renew decisions, and a bought row beside it is not skipped', async () => {
  const { h, connect } = setup();
  const r = await connect('harbour.com');
  assert.ok(r.ok);
  await h.engine.advance(r.domainId);
  const soon = new Date(h.deps.now().getTime() + 3 * DAY).toISOString();
  // Make the own row look like every renewal case, and a stale registering/held_cap one.
  await h.store.updateDomain(r.domainId, { expiresAt: soon, costPence: 900, renewDecision: 'renew' });
  const own2 = h.store.addSite({ id: 'site-own-2', status: 'live' });
  const r2 = await connectOwnDomain({ store: h.store, vercel: () => h.vercel }, { websiteId: own2.id, name: 'second.uk' });
  assert.ok(r2.ok);
  await h.store.updateDomain(r2.domainId, { status: 'registering' });
  const own3 = h.store.addSite({ id: 'site-own-3', status: 'live' });
  const r3 = await connectOwnDomain({ store: h.store, vercel: () => h.vercel }, { websiteId: own3.id, name: 'third.com' });
  assert.ok(r3.ok);
  await h.store.updateDomain(r3.domainId, { status: 'held_cap' });
  // The bought twin: live, decided renew.
  const b = await h.chosen({ auto: true, company: 'Cedar Homes Ltd' });
  await h.engine.advance(b.domainId);
  await h.store.updateDomain(b.domainId, { expiresAt: soon, costPence: 900, renewDecision: 'renew' });
  h.setNow(new Date(h.deps.now().getTime() + 2 * DAY));
  const { deps } = cron(h);
  const p = await plan(deps);
  const ids = (rows: Array<{ id: string }>) => rows.map((x) => x.id);
  for (const key of ['heldCap', 'registering', 'renewalWindow', 'autoRenew', 'renewDecisions'] as const) {
    for (const own of [r.domainId, r2.domainId, r3.domainId]) assert.ok(!ids(p[key]).includes(own), `${key} skips own ${own}`);
  }
  assert.deepEqual(ids(p.renewDecisions), [b.domainId], 'the bought twin is still renewed');
  const before = { ...h.registrar.calls };
  const rep = await runDomains(deps, { dry: false });
  assert.deepEqual(rep.outcomes?.filter((o) => o.step === 'renewDecisions').map((o) => o.id), [b.domainId]);
  // Exactly one renewal (the bought twin) and no purchase: the own rows added no registrar call of any kind.
  assert.equal(h.registrar.calls.renew - before.renew, 1);
  assert.equal(h.registrar.calls.register - before.register, 0);
  assert.equal(h.registrar.calls.setDns - before.setDns, 0);
  assert.equal(h.store.spend.size > 0 ? [...h.store.spend.values()].every((s) => s.domainId === b.domainId) : true, true, 'only the bought domain was ever claimed');
  assert.ok(START_BUDGET_MS > 0);
});

test('an own domain stuck connecting for 24 hours is still reported to the admin (it is the only own step that is)', async () => {
  const { h, connect } = setup();
  const r = await connect('harbour.com');
  assert.ok(r.ok);
  h.vercel.config = { ...h.vercel.config, misconfigured: true };
  h.setNow(new Date(h.deps.now().getTime() + 2 * DAY));
  const { deps, emails } = cron(h);
  await runDomains(deps, { dry: false });
  assert.equal(emails.length, 1);
});

// ── Releasing ──

test('releasing an own domain removes it from Vercel only: no registrar call, the site goes back to /s/<slug>', async () => {
  const { h, site, connect } = setup();
  const r = await connect('harbour.com');
  assert.ok(r.ok);
  await h.engine.advance(r.domainId);
  assert.equal(site.domain, 'harbour.com');
  const bare = { ...h.deps, registrar: () => { throw new Error('registrar must not be asked for'); } };
  const { createDomainEngine } = await import('./purchase-server.ts');
  const dry = await createDomainEngine(bare).release(r.domainId, { dryRun: true });
  assert.ok(dry.steps?.some((s) => /never called/.test(s.detail)));
  const done = await createDomainEngine(bare).release(r.domainId);
  assert.equal(done.outcome, 'released');
  assert.deepEqual([...h.vercel.domains.keys()], []);
  assert.equal(site.domain, null);
  assert.equal(registrarCalls(h), 0);
  assert.ok(h.vercel.log.some((l) => l === 'removeDomain:www.harbour.com') && h.vercel.log.some((l) => l === 'removeDomain:harbour.com'));
});

test('a failed own domain retried goes back to connecting and advances; it is never bought', async () => {
  const { h, connect } = setup();
  const r = await connect('harbour.com');
  assert.ok(r.ok);
  await h.store.updateDomain(r.domainId, { status: 'failed', attempts: 3, lastError: 'vercel:unclear:504' });
  const out = await h.engine.retry(r.domainId);
  assert.equal(out.outcome, 'live');
  assert.equal(registrarCalls(h), 0);
});

// ── The pins ──

test('the connect code never names the registrar, and the store is the only place a row is written', () => {
  const src = readFileSync(new URL('./own-domain-run.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /registrar|getRegistrar|\.register\(|\.renew\(|charge|claimSpend/i);
});
