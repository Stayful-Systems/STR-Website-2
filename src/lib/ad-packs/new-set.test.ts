import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './test-store.ts';
import { ROUND_UNKNOWN, type GenerateInput, type GenerateResult } from './generate-core.ts';

/**
 * 1 Dec 2026: "Make new ads" on the lead database route follows the round rule (2 sets per 30 days by default): the pack
 * view says whether a new set may be made now and, when not, the date the next opens. House accounts are never limited.
 */

const OWNER = '3f9a2c11-1111-4111-8111-111111111111';
const APP_HOST = 'stay' + 'ful.co.uk';
const DAY = 86_400_000;

const input = (route: 'academy' | 'leaddb' = 'leaddb'): GenerateInput => ({
  areaKey: 'NG7',
  photos: [],
  brand: { company: 'Brightstone Stays', logoUrl: 'https://cdn.example.test/logo.png', brandColour: '#1F6F5C', feePct: 12, areas: ['Nottingham'], photoUrl: null },
  ...(route === 'leaddb' ? { domain: APP_HOST, route, sitePath: 'brightstone-calc' } : { domain: 'brightstone.co.uk' }),
  websiteId: '00000000-0000-4000-8000-0000000000aa',
});
const made = (r: GenerateResult) => assert.ok(r.ok && !r.dry, JSON.stringify(r.ok ? 'dry' : r));

test('open with sets left; closed at the limit with the date the next set opens; open again once the window passes', async () => {
  const h = harness();
  made(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input() }));
  let view = await h.engine.listPackForOwner(OWNER);
  assert.deepEqual(view?.round, { allowed: true, house: false, rounds: 2, days: 30 });

  h.now = new Date(h.now.getTime() + 2 * DAY);
  made(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input() }));
  view = await h.engine.listPackForOwner(OWNER);
  assert.equal(view?.round?.allowed, false);
  if (view?.round && !view.round.allowed) {
    assert.match(view.round.message, /^You've made 2 sets of ads in the last 30 days\. Your next set opens on \d{1,2} [A-Z][a-z]+\.$/);
    // The oldest set leaves the window 30 days after it was made: 28 days from now.
    assert.equal(Date.parse(view.round.nextRoundAt!), h.now.getTime() - 2 * DAY + 30 * DAY);
  }
  // The generator refuses the third set with the same rule.
  const third = await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input() });
  assert.equal(third.ok, false);
  assert.equal((third as { code: string }).code, 'round_limit');

  h.now = new Date(h.now.getTime() + 29 * DAY);
  assert.equal((await h.engine.listPackForOwner(OWNER))?.round?.allowed, true);
});

test('a house account is never limited: always open, and its third set in a day is made', async () => {
  const h = harness();
  h.store.settings.houseOwnerIds = [OWNER];
  for (let i = 0; i < 3; i++) {
    made(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input() }));
    h.now = new Date(h.now.getTime() + 60_000);
  }
  assert.deepEqual((await h.engine.listPackForOwner(OWNER))?.round, { allowed: true, house: true, rounds: 2, days: 30 });
});

test('a failed read never opens the button', async () => {
  const h = harness();
  made(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input() }));
  h.store.listOperatorRunsSince = async () => {
    throw new Error('down');
  };
  const view = await h.engine.listPackForOwner(OWNER);
  assert.deepEqual(view?.round && !view.round.allowed ? view.round.message : null, ROUND_UNKNOWN);
});

test('the Academy keeps its free regenerate: no round on its view', async () => {
  const h = harness();
  made(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input('academy') }));
  assert.equal((await h.engine.listPackForOwner(OWNER))?.round, undefined);
});
