import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseAdRoute, evaluateAcademyBuildEligibility, evaluateEligibility, tryAcademyBuild, type AcademyBuildFacts, type EligibilityFacts } from '../ad-packs/eligibility.ts';
import { harness } from '../domains/test-store.ts';
import { memberDomainView } from '../domains/member-view.ts';
import { createHostRouter, type HostLookups } from '../domains/host-lookup.ts';
import { connectOwnDomain } from '../domains/own-domain-run.ts';
import { statusAnswer } from './stage.ts';

/**
 * Academy Batch 5 Phase 3 (contract 12): the Stayful-bought path for a done-for-you build, and what happens to the
 * ad route once its domain is live. Fakes only; the pinned evaluateEligibility is read, never changed.
 */
const APP = 'www.stayful.co.uk';
const BUILD_OK: AcademyBuildFacts = { isOwner: true, hasBuildRow: true, unlocked: true, hasSite: true, siteLive: true, switchOn: true };
const PINNED = (over: Partial<EligibilityFacts> = {}): EligibilityFacts => ({ isOwner: true, academy: 'none', hasSite: true, siteLive: true, hasDomain: false, domainLive: false, switchOn: true, ...over });

test('a live Batch 5 site gets "choose" when a registrar is configured, and nothing to choose when none is (a pair)', () => {
  const live = { siteStatus: 'live', row: null, releasedBefore: false } as const;
  assert.deepEqual(memberDomainView({ ...live, buyingOn: true }), { kind: 'choose', again: false });
  assert.deepEqual(memberDomainView({ ...live, buyingOn: false }), { kind: 'none' });
  assert.deepEqual(statusAnswer('site_live', { siteUrl: 'https://x.test/s/a', adsMarkedLiveAt: null, paid: false, domain: memberDomainView({ ...live, buyingOn: true }) }).domain, 'choose');
  assert.equal(statusAnswer('site_live', { siteUrl: 'https://x.test/s/a', adsMarkedLiveAt: null, paid: false, domain: memberDomainView({ ...live, buyingOn: false }) }).domain, 'none');
  // A site that is not live yet never offers one.
  assert.deepEqual(memberDomainView({ ...live, siteStatus: 'setup', buyingOn: true }), { kind: 'none' });
});

test('the bought path end to end on the fakes: choose, buy, connect, live; the ad route and the /s/<slug> link survive it', async () => {
  const h = harness();
  const d = await h.chosen({ auto: true, company: 'Brightstone Stays Ltd' });
  const site = h.store.sites.get(d.siteId)!;
  // Before the domain is live: the member is told it is being set up, and the old address stays.
  assert.deepEqual(memberDomainView({ siteStatus: 'live', row: await h.store.domain(d.domainId), releasedBefore: false, buyingOn: true }), { kind: 'setting_up', name: d.name });
  await h.engine.advance(d.domainId);
  const row = await h.store.domain(d.domainId);
  assert.equal(row?.status, 'live');
  assert.equal(site.domain, d.name);
  assert.deepEqual(memberDomainView({ siteStatus: 'live', row, releasedBefore: false, buyingOn: true }), { kind: 'live', address: `https://${d.name}/` });
  assert.equal(statusAnswer('site_live', { siteUrl: 'x', adsMarkedLiveAt: null, paid: false, domain: { kind: 'live', address: `https://${d.name}/` } }).site_url, `https://${d.name}/`);

  // The ad route: with a live domain and no academy purchase the pinned check still fails only for no_academy, which a Batch 5 build gets around.
  const pinned = evaluateEligibility(PINNED({ hasDomain: true, domainLive: true }));
  assert.deepEqual(pinned.reasons, ['no_academy']);
  assert.equal(tryAcademyBuild(pinned), true);
  assert.deepEqual(evaluateAcademyBuildEligibility(BUILD_OK), { eligible: true, reasons: [] });
  assert.deepEqual(evaluateAcademyBuildEligibility({ ...BUILD_OK, siteLive: false }).reasons, ['site_not_live']);
  assert.equal(chooseAdRoute({ hasAdAccount: false, hasSiteWebsite: true }), 'academy');
  assert.equal(chooseAdRoute({ hasAdAccount: true, hasSiteWebsite: true }), 'academy', 'a site of their own keeps them on the Academy route');

  // The pack's ad link is /s/<slug> on the app host: once the domain is live it 301s to the domain, utm and ad kept.
  const lookups: HostLookups = {
    siteByDomain: async (name) => ([...h.store.domains.values()].find((x) => x.name === name && ['connecting', 'live'].includes(x.status)) ? { slug: site.slug } : null),
    liveDomainBySlug: async (slug) => ([...h.store.domains.values()].find((x) => x.status === 'live' && h.store.sites.get(x.websiteId)?.slug === slug)?.name ?? null),
  };
  const decide = createHostRouter(lookups);
  const link = await decide({ host: APP, pathname: `/s/${site.slug}`, search: '?ad=A1&utm_source=facebook&utm_medium=paid_social&utm_campaign=SI-1&utm_content=123', appHost: APP });
  assert.deepEqual(link, { kind: 'redirect', url: `https://${d.name}/?ad=A1&utm_source=facebook&utm_medium=paid_social&utm_campaign=SI-1&utm_content=123` });
  // The control: a site with no live domain is not redirected.
  assert.deepEqual(await decide({ host: APP, pathname: '/s/some-other-site', search: '?ad=A1', appHost: APP }), { kind: 'next' });
});

test('the same holds when the live domain is the member\'s own .com: the ad link 301s to it and the route stays academy', async () => {
  const h = harness();
  h.store.settingsNow.byoOn = true;
  const site = h.store.addSite({ id: 'b5-site', status: 'live', slug: 'brightstone-stays' });
  const r = await connectOwnDomain({ store: h.store, vercel: () => h.vercel }, { websiteId: site.id, name: 'brightstonestays.com' });
  assert.ok(r.ok);
  await h.engine.advance(r.domainId);
  assert.equal(site.domain, 'brightstonestays.com');
  const decide = createHostRouter({
    siteByDomain: async (name) => ([...h.store.domains.values()].some((x) => x.name === name && x.status === 'live') ? { slug: site.slug } : null),
    liveDomainBySlug: async (slug) => ([...h.store.domains.values()].find((x) => x.status === 'live' && h.store.sites.get(x.websiteId)?.slug === slug)?.name ?? null),
  });
  assert.deepEqual(await decide({ host: APP, pathname: '/s/brightstone-stays/fees', search: '?ad=B2&utm_source=facebook', appHost: APP }), { kind: 'redirect', url: 'https://brightstonestays.com/fees?ad=B2&utm_source=facebook' });
  // The domain itself serves the site, and an unknown .com is a 404 through the same lookup.
  assert.deepEqual(await decide({ host: 'www.brightstonestays.com', pathname: '/', search: '', appHost: APP }), { kind: 'rewrite', pathname: '/s/brightstone-stays' });
  assert.deepEqual(await decide({ host: 'unknown.com', pathname: '/', search: '', appHost: APP }), { kind: 'notfound' });
  assert.deepEqual(evaluateAcademyBuildEligibility(BUILD_OK), { eligible: true, reasons: [] });
  assert.equal(tryAcademyBuild(evaluateEligibility(PINNED({ hasDomain: true, domainLive: true }))), true);
  assert.equal(chooseAdRoute({ hasAdAccount: false, hasSiteWebsite: true }), 'academy');
});
