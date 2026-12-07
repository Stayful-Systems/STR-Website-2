import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signatureHeader } from '../crm/signature.ts';
import { handleBuildStatusRequest } from './status-api.ts';
import { buildStatusWith, type StatusReads } from './stage-run.ts';
import type { PackStatusFact } from './stage.ts';

/** Academy Batch 5: the build-status door end to end (signature, body, stage) over injected reads. */
const SECRET = 'a'.repeat(40);
const NOW = 1_800_000_000;
const ID = '3f9a2c11-1111-4111-8111-111111111111';
const SITE_URL = 'https://stayful.example/s/acme-lets';

function reads(o: { linked?: boolean; build?: boolean; live?: boolean; pack?: PackStatusFact | null; paid?: boolean; marked?: string | null } = {}): StatusReads {
  return {
    linkProfileId: async () => (o.linked === false ? null : 'owner-1'),
    build: async () => (o.build === false ? null : { problemCode: null, adsMarkedLiveAt: o.marked ?? null }),
    paid: async () => o.paid ?? false,
    site: async () => (o.live === false ? null : { status: 'live', missing: [], url: SITE_URL }),
    held: async () => false,
    packStatus: async () => (o.pack === undefined ? 'approved' : o.pack),
  };
}

function req(body: string, secret = SECRET): Request {
  return new Request('https://example.test/api/internal/academy/build-status', {
    method: 'POST',
    headers: { 'content-type': 'application/json', [TIMESTAMP_HEADER]: String(NOW), [SIGNATURE_HEADER]: signatureHeader(secret, body, NOW) },
    body,
  });
}
const door = (r: Request, rd: StatusReads, env: Record<string, string | undefined> = { ACADEMY_INTELLIGENCE_SECRET: SECRET }) =>
  handleBuildStatusRequest(r, { statusFor: (id) => buildStatusWith(id, rd), serviceRole: () => true }, { env, nowSeconds: NOW });
const good = JSON.stringify({ academy_user_id: ID });

test('unset or short secret: plain 404', async () => {
  for (const secret of [undefined, 'short']) {
    const res = await door(req(good), reads(), { ACADEMY_INTELLIGENCE_SECRET: secret });
    assert.equal(res.status, 404);
    assert.equal(await res.text(), '');
  }
});

test('bad signature: 401 and no read happens', async () => {
  let touched = false;
  const rd = { ...reads(), linkProfileId: async () => { touched = true; return null; } };
  const res = await door(req(good, 'b'.repeat(40)), rd);
  assert.equal(res.status, 401);
  assert.equal(touched, false);
});

test('valid signature, unknown academy user: not_started', async () => {
  const res = await door(req(good), reads({ linked: false }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { stage: 'not_started', paid_plan: false });
});

test('valid, live site, approved pack not marked: ads_ready with site_url', async () => {
  const res = await door(req(good), reads());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { stage: 'ads_ready', site_url: SITE_URL, paid_plan: false });
});

test('marked live: ads_live carries ads_marked_live_at', async () => {
  const body = (await (await door(req(good), reads({ marked: '2026-12-07T10:00:00.000Z' }))).json()) as Record<string, unknown>;
  assert.equal(body.stage, 'ads_live');
  assert.equal(body.ads_marked_live_at, '2026-12-07T10:00:00.000Z');
});

test('paid_plan reflects isPaid', async () => {
  assert.equal(((await (await door(req(good), reads({ paid: true }))).json()) as { paid_plan: boolean }).paid_plan, true);
  assert.equal(((await (await door(req(good), reads({ paid: false }))).json()) as { paid_plan: boolean }).paid_plan, false);
  assert.equal(((await (await door(req(good), reads({ build: false, paid: true }))).json()) as { paid_plan: boolean }).paid_plan, true);
});

test('the body never carries a name, email or address, only the allowed keys', async () => {
  const text = await (await door(req(good), reads({ paid: true, marked: '2026-12-07T10:00:00.000Z' }))).text();
  const keys = Object.keys(JSON.parse(text)).sort();
  assert.deepEqual(keys, ['ads_marked_live_at', 'paid_plan', 'site_url', 'stage']);
  assert.doesNotMatch(text, /name|email|@|address|owner-1|postcode/i);
});

test('a bad body is 400 and a failing read is a 500 with a code only', async () => {
  assert.equal((await door(req('{"academy_user_id":"nope"}'), reads())).status, 400);
  const rd = { ...reads(), build: async () => { throw new Error('boom'); } };
  const res = await door(req(good), rd);
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { ok: false, code: 'unavailable' });
});

test('stage-server wiring: not live site stays site_live without site_url when pack missing', async () => {
  const a = await buildStatusWith(ID, reads({ pack: null }));
  assert.deepEqual(a, { stage: 'site_live', site_url: SITE_URL, paid_plan: false });
});
