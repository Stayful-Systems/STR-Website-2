import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signatureHeader } from '../crm/signature.ts';
import { verifyInbound } from '../leaddb/inbound.ts';
import { handleBuildStatus } from './status-api.ts';

/** Academy Batch 5, S3: the build-status door: 404 unset, 401 bad signature, 400 bad body, codes only. */
const SECRET = 'a'.repeat(40);
const NOW = 1_800_000_000;
const ID = '3f9a2c11-1111-4111-8111-111111111111';
const env = { ACADEMY_INTELLIGENCE_SECRET: SECRET };
const opts = { env, nowSeconds: NOW, secretEnv: 'ACADEMY_INTELLIGENCE_SECRET' } as const;

function req(body: string, secret = SECRET): Request {
  return new Request('https://example.test/api/internal/academy/build-status', {
    method: 'POST',
    headers: { 'content-type': 'application/json', [TIMESTAMP_HEADER]: String(NOW), [SIGNATURE_HEADER]: signatureHeader(secret, body, NOW) },
    body,
  });
}

test('a good signature passes and the body is handed on', async () => {
  const res = await verifyInbound(req(JSON.stringify({ academy_user_id: ID })), opts);
  assert.equal(res.ok, true);
});

test('a bad signature is 401', async () => {
  const res = await verifyInbound(req(JSON.stringify({ academy_user_id: ID }), 'b'.repeat(40)), opts);
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.response.status, 401);
});

test('an unset or short secret is a plain 404', async () => {
  for (const secret of [undefined, 'short']) {
    const res = await verifyInbound(req('{}'), { ...opts, env: { ACADEMY_INTELLIGENCE_SECRET: secret } });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.response.status, 404);
      assert.equal(await res.response.text(), '');
    }
  }
});

test('the body must hold an academy_user_id; the answer is the read, errors are codes', async () => {
  const deps = { statusFor: async () => ({ stage: 'building' as const, domain: 'none' as const, paid_plan: false }) };
  assert.deepEqual(await handleBuildStatus({ academy_user_id: ID }, deps), { status: 200, body: { stage: 'building', domain: 'none', paid_plan: false } });
  for (const bad of [null, {}, { academy_user_id: 5 }, { academy_user_id: 'nope' }]) assert.equal((await handleBuildStatus(bad, deps)).status, 400);
  const failing = await handleBuildStatus({ academy_user_id: ID }, { statusFor: async () => { throw new Error('x@y.z'); } });
  assert.deepEqual(failing, { status: 500, body: { ok: false, code: 'unavailable' } });
});

test('the route hands everything to the door, which checks the signature first with the academy secret and logs nothing', () => {
  const src = readFileSync(new URL('../../app/api/internal/academy/build-status/route.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const handler = src.slice(src.indexOf('export async function POST'));
  assert.match(handler, /^export async function POST\(request: Request\) \{\s*return handleBuildStatusRequest\(request, /);
  assert.doesNotMatch(src, /console\./);
  const door = readFileSync(new URL('./status-api.ts', import.meta.url), 'utf8');
  assert.match(door, /const verified = await verifyInbound\(request, \{ \.\.\.opts, secretEnv: 'ACADEMY_INTELLIGENCE_SECRET' \}\);\s*if \(!verified\.ok\) return verified\.response;/);
  assert.doesNotMatch(door, /console\./);
});
