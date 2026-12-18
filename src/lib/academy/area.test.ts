import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExplorerData, type AreaCardData } from '../market/explorer.ts';
import { pdRegionForArea } from '../market/key-stats.ts';
import { grossRevenueFor, screenRentToRent } from '../listing/screen.ts';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signatureHeader } from '../crm/signature.ts';
import { answerAreaQuery, resolveQuery, buildAreaBlock, parseAreaBody, type AreaAnswer } from './area.ts';
import { handleAreaRequest, makeRateLimiter, type AreaDeps } from './area-api.ts';
import type { KeyStatsRow } from '../apis/propertydata-parse.ts';
import type { MarketBedroomAgg } from '../market/types.ts';

/** Batch 25, Phase 1c: the academy area read answers from Market Explorer's own cards, and the door is signed. */
const BASE = 'https://intelligence.example.test';

function bed(bedrooms: number, n: number, gross: number, occ: number): MarketBedroomAgg {
  return { bedrooms, sample_count: n, avg_adr: 120, avg_occupancy: occ, avg_gross_revenue: gross, avg_net_revenue: gross / 2, avg_property_value_low: 200000, avg_property_value_high: 300000 };
}
const keyRow = (outcode: string, weekly: number): KeyStatsRow => ({
  outcode, avgPrice: 250000, avgPricePsf: null, avgRentWeekly: weekly, avgYieldPct: 5, growth1y: 1, growth3y: 3, growth5y: 5, growth7y: null, salesPerMonth: 10, turnoverPct: null,
});

async function fixtureCards(): Promise<AreaCardData[]> {
  const ng7 = { district: 'NG7', postcode_area: 'NG', total_sample_count: 12, by_bedrooms: [bed(2, 8, 31200, 71.4), bed(3, 4, 40100, 66)] };
  const ng8 = { district: 'NG8', postcode_area: 'NG', total_sample_count: 1, by_bedrooms: [bed(2, 1, 20000, 50)] };
  const snapshot = {
    generated_at: '2026-12-01T00:00:00.000Z',
    months: [],
    national: [],
    total_reports: 30,
    areas: [{ postcode_area: 'NG', total_sample_count: 20, by_bedrooms: [bed(2, 14, 30000, 70), bed(3, 6, 39000, 65)], districts: [ng7, ng8] }],
    regions: [],
  };
  const region = pdRegionForArea('NG');
  assert.ok(region, 'NG has a PropertyData region');
  return (await buildExplorerData(snapshot, { keyStats: new Map([[region, [keyRow('NG7', 242), keyRow('NG8', 230)]]]) })).cards;
}

const opts = { baseUrl: BASE };

test('an area answer carries exactly the figures Market Explorer built for it', async () => {
  const cards = await fixtureCards();
  const card = cards.find((c) => c.code === 'NG')!;
  const a = answerAreaQuery('NG', cards, opts) as Extract<AreaAnswer, { status: 'ok' }>;
  assert.equal(a.status, 'ok');
  assert.equal(a.area.kind, 'area');
  assert.equal(a.area.code, 'NG');
  assert.equal(a.area.parent_area, 'NG');
  assert.equal(a.area.figures.sample_count, card.headline.totalSamples);
  assert.deepEqual(
    a.area.figures.by_bedrooms,
    card.byBedrooms.map((s) => ({ bedrooms: s.bedrooms, sample_count: s.samples, avg_gross_revenue: s.grossRevenue, avg_occupancy: s.occupancy })),
  );
  assert.equal(a.area.figures.rent_pcm, card.verdict!.longLetMonthlyRent);
  assert.equal(a.area.figures.rent_pcm, card.keyStats!.avgRentPcm);
  assert.equal(a.area.figures.rent_scope, 'area');
  assert.equal(a.area.figures.licensing_note, card.licensing.headline);
  assert.equal(a.area.area_url, `${BASE}/markets/nottingham`);
  assert.ok(a.area.centroid && a.area.neighbours.length === 6);
  assert.ok(a.area.neighbours.every((n, i, arr) => i === 0 || arr[i - 1].miles <= n.miles), 'nearest first');
  assert.ok(!a.area.neighbours.some((n) => n.code === 'NG'));
});

test('a district answer carries the district figures and the PARENT area rent, labelled area', async () => {
  const cards = await fixtureCards();
  const card = cards.find((c) => c.code === 'NG')!;
  const d = card.districts.find((x) => x.code === 'NG7')!;
  for (const q of ['NG7', 'ng7', 'NG7 2RD', 'ng72rd']) {
    const a = answerAreaQuery(q, cards, opts) as Extract<AreaAnswer, { status: 'ok' }>;
    assert.equal(a.status, 'ok', q);
    assert.equal(a.area.kind, 'district');
    assert.equal(a.area.code, 'NG7');
    assert.equal(a.area.parent_area, 'NG');
    assert.equal(a.area.figures.sample_count, d.headline.totalSamples);
    assert.deepEqual(a.area.figures.by_bedrooms.map((b) => b.avg_gross_revenue), d.byBedrooms.map((b) => b.grossRevenue));
    // Market Explorer has no district rent: the area's, and the answer says so.
    assert.equal(a.area.figures.rent_pcm, card.verdict!.longLetMonthlyRent);
    assert.notEqual(a.area.figures.rent_pcm, d.keyStats!.avgRentPcm, 'not the outcode own rent');
    assert.equal(a.area.figures.rent_scope, 'area');
    assert.equal(a.area.area_url, `${BASE}/markets/nottingham?district=NG7`);
    const sib = a.area.neighbours;
    assert.ok(sib.length > 0 && sib.length <= 6, 'sibling districts of the same area');
    assert.ok(!sib.some((n) => n.code === 'NG7') && sib.every((n) => /^NG\d/.test(n.code) && n.miles === 0));
    assert.deepEqual(sib.map((n) => n.code), [...sib.map((n) => n.code)].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })), 'sorted by code');
    assert.ok(a.area.localities.length > 0 && a.area.localities.length <= 12);
  }
});

test('the rent-to-rent figure is the existing screen run on the busiest size; null with no rent', async () => {
  const cards = await fixtureCards();
  const card = cards.find((c) => c.code === 'NG')!;
  const a = answerAreaQuery('NG', cards, opts) as Extract<AreaAnswer, { status: 'ok' }>;
  const modal = card.byBedrooms.reduce((b, s) => (s.samples > b.samples ? s : b));
  const direct = screenRentToRent({
    bedrooms: modal.bedrooms,
    grossRevenue: grossRevenueFor(modal.grossRevenue, true),
    marketRent: { value: card.verdict!.longLetMonthlyRent, source: 'estimated', confidence: 'low' },
  });
  assert.deepEqual(a.area.figures.r2r, { bedrooms: modal.bedrooms, gross_revenue: modal.grossRevenue, rent_pcm: card.verdict!.longLetMonthlyRent, profit: direct.annualProfit, verdict: direct.band });
  // No rent anywhere: the same area with the rent stripped has no r2r, and r2r is flagged weak.
  const noRent = cards.map((c) => ({ ...c, verdict: null, keyStats: null }));
  const b = answerAreaQuery('NG', noRent, opts) as Extract<AreaAnswer, { status: 'ok' }>;
  assert.equal(b.area.figures.rent_pcm, null);
  assert.equal(b.area.figures.rent_scope, null);
  assert.equal(b.area.figures.r2r, null);
  assert.equal(b.area.figures.weak.r2r, true);
});

test('thin and weak use the existing thresholds', async () => {
  const cards = await fixtureCards();
  const area = (answerAreaQuery('NG', cards, opts) as Extract<AreaAnswer, { status: 'ok' }>).area;
  const ng7 = (answerAreaQuery('NG7', cards, opts) as Extract<AreaAnswer, { status: 'ok' }>).area;
  const ng8 = (answerAreaQuery('NG8', cards, opts) as Extract<AreaAnswer, { status: 'ok' }>).area;
  assert.equal(area.figures.thin, false); // 20 reports: Confirmed
  assert.equal(ng7.figures.thin, false); // 12
  assert.equal(ng8.figures.thin, true); // 1, and Market Explorer withholds a district under 3 reports
  assert.deepEqual(ng8.figures.by_bedrooms, []);
  assert.equal(ng8.figures.weak.management, true);
  // A long let beating the short let marks management weak (the explorer's own verdict winner).
  const longWins = cards.map((c) => (c.verdict ? { ...c, verdict: { ...c.verdict, winner: 'long-let' as const } } : c));
  assert.equal((answerAreaQuery('NG', longWins, opts) as Extract<AreaAnswer, { status: 'ok' }>).area.figures.weak.management, true);
  assert.equal(buildAreaBlock('area', 'NG', cards, opts).figures.weak.management, area.figures.weak.management);
});

test('a town with several matches returns candidates; one match returns the block', async () => {
  const cards = await fixtureCards();
  const town = answerAreaQuery('Newport', cards, opts);
  assert.equal(town.status, 'ambiguous');
  if (town.status === 'ambiguous') {
    assert.ok(town.candidates.length >= 2 && town.candidates.length <= 8);
    assert.deepEqual(town.candidates[0], { kind: 'area', code: 'NP', label: 'NP, Newport' });
    assert.ok(town.candidates.some((c) => c.kind === 'district'));
    assert.ok(town.candidates.every((c) => /^[A-Z]{1,2}\d*, /.test(c.label)));
  }
  const clifton = answerAreaQuery('Clifton', cards, opts);
  assert.equal(clifton.status, 'ambiguous');
  if (clifton.status === 'ambiguous') assert.ok(clifton.candidates.every((c) => c.kind === 'district'));
  // The academy re-sends a chosen candidate's code, which resolves.
  assert.equal(answerAreaQuery('NP', cards, opts).status, 'ok');
  // One match resolves straight to its block: a town that is a whole postcode area, a locality in one district.
  const nott = answerAreaQuery('Nottingham', cards, opts) as Extract<AreaAnswer, { status: 'ok' }>;
  assert.equal(nott.status, 'ok');
  assert.equal(nott.area.code, 'NG');
  const lenton = answerAreaQuery('Lenton', cards, opts) as Extract<AreaAnswer, { status: 'ok' }>;
  assert.equal(lenton.area.code, 'NG7');
  assert.ok(lenton.area.localities.includes('Lenton'));
  assert.equal(answerAreaQuery('qqqqzzzz', cards, opts).status, 'not_found');
  assert.equal(answerAreaQuery('ZZ99', cards, opts).status, 'not_found');
});

test('body parsing: 2 to 80 characters once trimmed', () => {
  assert.equal(parseAreaBody({ query: '  NG7 ' }), 'NG7');
  for (const bad of [null, {}, { query: 5 }, { query: 'N' }, { query: ' a ' }, { query: 'x'.repeat(81) }]) assert.equal(parseAreaBody(bad), null);
  assert.equal(parseAreaBody({ query: 'x'.repeat(80) }), 'x'.repeat(80));
});

// ── The door ──

const SECRET = 'a'.repeat(40);
const NOW = 1_800_000_000;
const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET };

function signed(body: string, secret = SECRET): Request {
  return new Request('https://example.test/api/internal/academy/area', {
    method: 'POST',
    headers: { 'content-type': 'application/json', [TIMESTAMP_HEADER]: String(NOW), [SIGNATURE_HEADER]: signatureHeader(secret, body, NOW) },
    body,
  });
}
const unsigned = (body: string) => new Request('https://example.test/api/internal/academy/area', { method: 'POST', headers: { 'content-type': 'application/json' }, body });

async function deps(over: Partial<AreaDeps> = {}): Promise<AreaDeps> {
  const cards = await fixtureCards();
  return { enabled: async () => true, cards: async () => cards, screenOptions: async () => ({}), baseUrl: BASE, allow: () => true, ...over };
}
const call = (req: Request, d: AreaDeps) => handleAreaRequest(req, d, { env, nowSeconds: NOW });

test('a signed call is answered; unsigned and bad-signature calls are 401', async () => {
  const d = await deps();
  const body = JSON.stringify({ query: 'NG7' });
  const ok = await call(signed(body), d);
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { status: string }).status, 'ok');
  assert.equal((await call(unsigned(body), d)).status, 401);
  assert.equal((await call(signed(body, 'b'.repeat(40)), d)).status, 401);
});

test('an unset or short secret is an empty 404, and so is the switch off', async () => {
  const body = JSON.stringify({ query: 'NG7' });
  const d = await deps();
  assert.equal((await handleAreaRequest(signed(body), d, { env: {}, nowSeconds: NOW })).status, 404);
  const off = await call(signed(body), await deps({ enabled: async () => false }));
  assert.equal(off.status, 404);
  assert.equal(await off.text(), '');
  assert.equal((await call(signed(body), d)).status, 200);
});

test('400 for a bad body, 429 over the limit, 503 when market data cannot be read', async () => {
  const d = await deps();
  const bad = await call(signed(JSON.stringify({ query: 'x' })), d);
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { ok: false, code: 'bad_request' });
  assert.equal((await call(signed(JSON.stringify({ query: 'NG' })), d)).status, 200);

  const limited = makeRateLimiter(2);
  const dl = await deps({ allow: limited });
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await call(signed(JSON.stringify({ query: 'NG' })), dl)).status);
  assert.deepEqual(statuses, [200, 200, 429]);

  for (const cards of [async () => null, async () => [], async () => { throw new Error('x'); }]) {
    const r = await call(signed(JSON.stringify({ query: 'NG' })), await deps({ cards }));
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { ok: false, code: 'unavailable' });
  }
});

test('the route code never logs', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['area.ts', 'area-api.ts', 'area-server.ts', '../../app/api/internal/academy/area/route.ts']) {
    assert.ok(!/console\./.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f);
  }
});
