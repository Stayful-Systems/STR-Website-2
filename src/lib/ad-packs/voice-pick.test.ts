import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickVoices } from './voice-pick.ts';
import { VOICES, usableVoices, voiceByKey, type VoiceKey } from './voices.ts';

const KINDS = ['phone', 'loupe'];
const none = { lastPack: [] as VoiceKey[], areaRecent: [] as VoiceKey[] };

test('mix: two videos get two different usable voices, a woman and a man where possible', () => {
  for (let s = 0; s < 40; s++) {
    const r = pickVoices({ videoKinds: KINDS, mode: 'mix', chosen: [], avoid: none, seed: `s${s}` });
    assert.notEqual(r.phone, r.loupe);
    for (const k of KINDS) assert.equal(voiceByKey(r[k])?.inHouse, true);
    assert.notEqual(voiceByKey(r.phone)!.gender, voiceByKey(r.loupe)!.gender);
  }
});

test('mix: deterministic for a seed, and varies across seeds', () => {
  const a = pickVoices({ videoKinds: KINDS, mode: 'mix', chosen: [], avoid: none, seed: 'x' });
  const b = pickVoices({ videoKinds: KINDS, mode: 'mix', chosen: [], avoid: none, seed: 'x' });
  assert.deepEqual(a, b);
  const seen = new Set<string>();
  for (let s = 0; s < 30; s++) seen.add(JSON.stringify(pickVoices({ videoKinds: KINDS, mode: 'mix', chosen: [], avoid: none, seed: s })));
  assert.ok(seen.size > 3);
});

test('mix: rotates away from the last pack, then from the area', () => {
  const usable = usableVoices().map((v) => v.key);
  for (let s = 0; s < 40; s++) {
    const lastPack = usable.slice(0, 4);
    const areaRecent = usable.slice(4, 8);
    const r = pickVoices({ videoKinds: KINDS, mode: 'mix', chosen: [], avoid: { lastPack, areaRecent }, seed: s });
    for (const k of KINDS) {
      assert.ok(!lastPack.includes(r[k]), `${r[k]} was in the last pack`);
      assert.ok(!areaRecent.includes(r[k]), `${r[k]} is in use nearby`);
    }
  }
  // When every voice but two is avoided by the last pack, the two free ones are used.
  const free = usable.slice(0, 2);
  const r = pickVoices({ videoKinds: KINDS, mode: 'mix', chosen: [], avoid: { lastPack: usable.slice(2), areaRecent: [] }, seed: 1 });
  assert.deepEqual([r.phone, r.loupe].sort(), [...free].sort());
});

test('choose: only ticked usable voices, different per video', () => {
  const r = pickVoices({ videoKinds: KINDS, mode: 'choose', chosen: ['tom', 'june', 'george'], avoid: none, seed: 3 });
  assert.notEqual(r.phone, r.loupe);
  for (const k of KINDS) assert.ok(['tom', 'june', 'george'].includes(r[k]));
});

test('choose: one ticked voice is the same voice on both videos (the only allowed repeat)', () => {
  const r = pickVoices({ videoKinds: KINDS, mode: 'choose', chosen: ['marcus'], avoid: none, seed: 3 });
  assert.deepEqual(r, { phone: 'marcus', loupe: 'marcus' });
});

test('a voice that is not in house is never picked, ticked or not', () => {
  const notInHouse = VOICES.filter((v) => !v.inHouse).map((v) => v.key);
  assert.ok(notInHouse.length > 0);
  for (let s = 0; s < 40; s++) {
    for (const mode of ['mix', 'choose'] as const) {
      const r = pickVoices({ videoKinds: KINDS, mode, chosen: [...notInHouse, 'jane'], avoid: none, seed: s });
      for (const k of KINDS) assert.equal(voiceByKey(r[k])?.inHouse, true);
    }
  }
  // Only not-in-house ticked: falls back to a mix of usable voices.
  const r = pickVoices({ videoKinds: KINDS, mode: 'choose', chosen: notInHouse, avoid: none, seed: 1 });
  assert.notEqual(r.phone, r.loupe);
  // A single ticked usable voice among not-in-house ones: same voice on both.
  const one = pickVoices({ videoKinds: KINDS, mode: 'choose', chosen: [...notInHouse, 'jane'], avoid: none, seed: 1 });
  assert.deepEqual(one, { phone: 'jane', loupe: 'jane' });
});

test('three videos with two ticked repeat only because there are fewer voices than videos', () => {
  const r = pickVoices({ videoKinds: ['a', 'b', 'c'], mode: 'choose', chosen: ['jane', 'oliver'], avoid: none, seed: 2 });
  assert.equal(new Set(Object.values(r)).size, 2);
});
