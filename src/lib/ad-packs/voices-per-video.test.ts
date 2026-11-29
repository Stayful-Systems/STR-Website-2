import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adVoiceOf, voiceFilePathsFor, type GenerateInput, type GenerateOk, type GenerateResult } from './generate-core.ts';
import { harness, type Harness } from './test-store.ts';
import { synthesiseCore } from './voice-core.ts';
import { enqueueRender } from './render-core.ts';
import { v2VoicePaths } from './video-v2-step.ts';
import { VOICES, voiceByKey } from './voices.ts';

/**
 * Batch 68 (Phase 2a): a voice for each video. Two voiced videos on the lead database route (5b phone, 17 loupe), each with
 * its own voice stored on its ad; one change per video; the other video untouched; a voice that is not in the house
 * account is never generated with; an older row with no voice falls back to the pack's.
 */

const OWNER = '3f9a2c11-1111-4111-8111-111111111111';
const OWNER_2 = '3f9a2c22-2222-4222-8222-222222222222';
const APP_HOST = 'stay' + 'ful.co.uk';

function input(over: Partial<GenerateInput> = {}): GenerateInput {
  return {
    areaKey: 'NG7',
    photos: ['https://cdn.example.test/photo-1.jpg'],
    brand: { company: 'Brightstone Stays', logoUrl: 'https://cdn.example.test/logo.png', brandColour: '#1F6F5C', feePct: 12, areas: ['Nottingham'], photoUrl: null },
    domain: APP_HOST,
    websiteId: '00000000-0000-4000-8000-0000000000aa',
    route: 'leaddb',
    sitePath: 'brightstone-calc',
    ...over,
  };
}

function ok(r: GenerateResult): GenerateOk {
  assert.ok(r.ok && !r.dry, `expected a made pack, got ${JSON.stringify(r.ok ? { dry: true } : { code: r.code })}`);
  return r as GenerateOk;
}

async function made(h: Harness, over: Partial<GenerateInput> = {}, owner = OWNER) {
  const r = ok(await h.engine.generatePack({ ownerId: owner, by: 'operator', input: input(over) }));
  const pack = (await h.store.getPack(owner))!;
  const ads = await h.store.listAds(owner, pack.id);
  const ad = (angle: string) => ads.find((a) => a.angle === angle && a.version === pack.version)!;
  return { r, pack, ad };
}

/** The worker queues the two videos once the example report is done: do the same by hand. */
async function queueVideos(h: Harness, owner = OWNER) {
  const pack = (await h.store.getPack(owner))!;
  const ads = await h.store.listAds(owner, pack.id);
  for (const [kind, angle] of [['phone', '5b'], ['loupe', '17']] as const) {
    const ad = ads.find((a) => a.angle === angle && a.version === pack.version)!;
    await enqueueRender(h.renders, { packId: pack.id, version: pack.version, voiceKey: adVoiceOf(ad, pack)!, kind });
  }
  return pack;
}

test('mix: the two videos get two different British voices, all in house, stored on their ads', async () => {
  for (const owner of [OWNER, OWNER_2]) {
    const h = harness();
    const { pack, ad } = await made(h, {}, owner);
    const a = ad('5b').voiceKey;
    const b = ad('17').voiceKey;
    assert.ok(a && b && a !== b, `${a} / ${b}`);
    assert.equal(voiceByKey(a)?.inHouse, true);
    assert.equal(voiceByKey(b)?.inHouse, true);
    assert.equal(pack.voiceKey, a, 'the pack voice follows the 5b video');
    assert.equal(pack.voiceMode, 'mix');
    assert.equal(ad('3a').voiceKey ?? null, null, 'the picture ad has no voice');
  }
});

test('choose: one ticked voice is the same voice on both videos; two ticked are different', async () => {
  const h = harness();
  const one = await made(h, { voiceMode: 'choose', voiceChoices: ['marcus'] });
  assert.equal(one.ad('5b').voiceKey, 'marcus');
  assert.equal(one.ad('17').voiceKey, 'marcus');
  assert.deepEqual(one.pack.voiceChoices, ['marcus']);
  const h2 = harness();
  const two = await made(h2, { voiceMode: 'choose', voiceChoices: ['tom', 'june'] });
  assert.notEqual(two.ad('5b').voiceKey, two.ad('17').voiceKey);
  assert.ok(['tom', 'june'].includes(two.ad('5b').voiceKey!) && ['tom', 'june'].includes(two.ad('17').voiceKey!));
});

test('a voice that is not in house is refused as input, and never picked', async () => {
  const h = harness();
  const notIn = VOICES.find((v) => !v.inHouse)!.key;
  for (const bad of [{ voiceMode: 'choose' as const, voiceChoices: [notIn] }]) {
    const r = await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input(bad) });
    // Ticked only a not-in-house voice: it falls back to a mix of in-house voices, never uses it.
    const m = ok(r);
    void m;
  }
  const pack = (await h.store.getPack(OWNER))!;
  for (const a of await h.store.listAds(OWNER, pack.id)) if (a.voiceKey) assert.equal(voiceByKey(a.voiceKey)?.inHouse, true);
  const refused = await h.engine.generatePack({ ownerId: OWNER_2, by: 'operator', input: input({ voiceKey: notIn }) });
  assert.equal(refused.ok, false);
  // The Academy cannot send a mode or ticks.
  const academy = await h.engine.generatePack({ ownerId: OWNER_2, by: 'operator', input: { ...input(), route: undefined, sitePath: undefined, domain: 'brightstone.co.uk', voiceMode: 'mix' } });
  assert.equal(academy.ok, false);
});

test('a new round rotates away from the last pack\'s voices', async () => {
  const h = harness();
  const first = await made(h);
  const lastPack = [first.ad('5b').voiceKey, first.ad('17').voiceKey];
  const again = ok(await h.engine.generatePack({ ownerId: OWNER, by: 'admin', input: input() }));
  assert.ok(again.ok);
  const pack = (await h.store.getPack(OWNER))!;
  const ads = (await h.store.listAds(OWNER, pack.id)).filter((a) => a.version === pack.version);
  for (const angle of ['5b', '17']) assert.ok(!lastPack.includes(ads.find((a) => a.angle === angle)!.voiceKey!), 'a fresh voice');
});

test('re-voicing one video changes only that ad; the other keeps its voice, row and slot', async () => {
  const h = harness();
  const { ad } = await made(h);
  await queueVideos(h);
  const otherBefore = ad('17').voiceKey;
  const mine = ad('5b').voiceKey;
  const target = VOICES.find((v) => v.inHouse && v.key !== mine && v.key !== otherBefore)!.key;
  const out = await h.engine.changeVoice({ ownerId: OWNER, voiceKey: target, angle: '5b' });
  assert.ok(out.ok, JSON.stringify(out));
  const pack = (await h.store.getPack(OWNER))!;
  const ads = await h.store.listAds(OWNER, pack.id);
  const a5 = ads.find((a) => a.angle === '5b')!;
  const a17 = ads.find((a) => a.angle === '17')!;
  assert.equal(a5.voiceKey, target);
  assert.equal(a5.voiceChanges, 1);
  assert.equal(pack.voiceKey, target);
  assert.equal(a17.voiceKey, otherBefore, 'the other video keeps its voice');
  assert.equal(a17.voiceChanges ?? 0, 0);
  assert.equal((await h.renders.getRender(pack.id, pack.version, 'loupe'))!.voiceKey, otherBefore);
  assert.equal((await h.renders.getRender(pack.id, pack.version, 'phone'))!.voiceKey, target);
  assert.equal(pack.voiceChanges, 0, 'the pack allowance is not used');
  assert.ok(h.deleted.includes(voiceFilePathsFor(OWNER, pack.id, pack.version, 'phone')[0]));
  assert.ok(!h.deleted.some((p) => p.includes('voice-loupe')));
  // One change per video: a second try on the same video is refused; the other video can still change.
  const second = await h.engine.changeVoice({ ownerId: OWNER, voiceKey: mine!, angle: '5b' });
  assert.equal(second.ok, false);
  const other = VOICES.find((v) => v.inHouse && v.key !== target && v.key !== otherBefore)!.key;
  const third = await h.engine.changeVoice({ ownerId: OWNER, voiceKey: other, angle: '17' });
  assert.ok(third.ok, JSON.stringify(third));
});

test('re-voicing refuses the other video\'s voice, an unusable voice, and the same voice', async () => {
  const h = harness();
  const { ad } = await made(h);
  await queueVideos(h);
  const same = await h.engine.changeVoice({ ownerId: OWNER, voiceKey: ad('5b').voiceKey!, angle: '5b' });
  assert.equal(same.ok === false && same.code, 'same_voice');
  const taken = await h.engine.changeVoice({ ownerId: OWNER, voiceKey: ad('17').voiceKey!, angle: '5b' });
  assert.equal(taken.ok === false && taken.code, 'same_voice');
  const notIn = VOICES.find((v) => !v.inHouse)!.key;
  const bad = await h.engine.changeVoice({ ownerId: OWNER, voiceKey: notIn, angle: '5b' });
  assert.equal(bad.ok === false && bad.code, 'invalid_input');
  const view = await h.engine.listPackForOwner(OWNER);
  assert.equal(view?.adVoices?.['5b']?.canChange, true);
  assert.equal(view?.adVoices?.['17']?.key, ad('17').voiceKey);
});

test('no render uses a voice that is not in house; every voice call goes through the one door', async () => {
  const notIn = VOICES.filter((v) => !v.inHouse);
  assert.ok(notIn.length >= 8);
  for (const v of notIn) {
    let calls = 0;
    const r = await synthesiseCore({ voiceKey: v.key, lines: ['Hello there.'], fetchImpl: (async () => { calls++; throw new Error('must not be called'); }) as unknown as typeof fetch, apiKey: 'k' });
    assert.deepEqual(r, { ok: false, code: 'voice_unavailable' }, v.key);
    assert.equal(calls, 0, `${v.key}: never reaches the network`);
  }
});

test('an older ad with no voice of its own reads as the pack\'s voice', () => {
  assert.equal(adVoiceOf({ voiceKey: null }, { voiceKey: 'olivia' }), 'olivia');
  assert.equal(adVoiceOf({ voiceKey: undefined }, { voiceKey: 'oliver' }), 'oliver');
  assert.equal(adVoiceOf({ voiceKey: 'tom' }, { voiceKey: 'oliver' }), 'tom');
  assert.equal(adVoiceOf({ voiceKey: 'nobody' }, { voiceKey: null }), null);
});

test('the cache paths of a lead database video match the worker\'s', () => {
  for (const kind of ['phone', 'loupe'] as const) {
    const p = v2VoicePaths('o', 'p', 3, kind);
    assert.deepEqual(voiceFilePathsFor('o', 'p', 3, kind), [p.audio, p.script]);
  }
});

test('an Academy pack is unchanged: one voice, none stored on its ads', async () => {
  const h = harness();
  const r = ok(await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input({ route: undefined, sitePath: undefined, domain: 'brightstone.co.uk', voiceKey: 'olivia' }) }));
  assert.equal(r.voiceKey, 'olivia');
  const pack = (await h.store.getPack(OWNER))!;
  assert.equal(pack.voiceMode ?? null, null);
  for (const a of await h.store.listAds(OWNER, pack.id)) assert.equal(a.voiceKey ?? null, null);
  const view = await h.engine.listPackForOwner(OWNER);
  assert.deepEqual(view?.adVoices, {});
});


test('two quick voice changes on the same video: only one goes through (the count is guarded)', async () => {
  const h = harness();
  const { ad } = await made(h);
  await queueVideos(h);
  const mine = ad('5b').voiceKey;
  const otherVoice = ad('17').voiceKey;
  const picks = VOICES.filter((v) => v.inHouse && v.key !== mine && v.key !== otherVoice).map((v) => v.key);
  const [a, b] = await Promise.all([
    h.engine.changeVoice({ ownerId: OWNER, voiceKey: picks[0], angle: '5b' }),
    h.engine.changeVoice({ ownerId: OWNER, voiceKey: picks[1], angle: '5b' }),
  ]);
  assert.equal([a, b].filter((r) => r.ok).length, 1, JSON.stringify([a, b]));
  const pack = (await h.store.getPack(OWNER))!;
  const a5 = (await h.store.listAds(OWNER, pack.id)).find((x) => x.angle === '5b')!;
  assert.equal(a5.voiceChanges, 1);
});
