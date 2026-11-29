import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DEFAULT_VOICE_KEY, VOICES, VOICE_ACCENTS, isUsableVoiceKey, isVoiceKey, previewUrlFor, usableVoices, voiceById, voiceByKey } from './voices.ts';

test('twenty voices, unique keys, ids and labels, the first three kept', () => {
  assert.equal(VOICES.length, 20);
  assert.deepEqual(VOICES.slice(0, 3).map((v) => v.key), ['jane', 'olivia', 'oliver']);
  assert.equal(new Set(VOICES.map((v) => v.key)).size, 20);
  assert.equal(new Set(VOICES.map((v) => v.id)).size, 20);
  assert.equal(new Set(VOICES.map((v) => v.label)).size, 20);
  for (const v of VOICES) {
    assert.match(v.id, /^[A-Za-z0-9]{20}$/);
    assert.ok(v.description.trim().length > 10 && v.description.length <= 100, v.key);
    assert.ok(v.gender === 'woman' || v.gender === 'man', v.key);
    assert.ok(VOICE_ACCENTS.includes(v.accent), v.key);
    assert.equal(typeof v.inHouse, 'boolean');
  }
});

test('usable voices are exactly the in-house ones, and jane stays the default', () => {
  const u = usableVoices();
  assert.equal(u.length, 12);
  assert.ok(u.every((v) => v.inHouse));
  assert.equal(isUsableVoiceKey(DEFAULT_VOICE_KEY), true);
  assert.equal(isUsableVoiceKey('shelley'), false);
  assert.equal(isVoiceKey('shelley'), true);
  assert.equal(isUsableVoiceKey('nobody'), false);
  assert.ok(u.some((v) => v.gender === 'woman') && u.some((v) => v.gender === 'man'));
});

test('every preview is a local /ad-voices mp3 that exists, or an https mp3 link', () => {
  for (const v of VOICES) {
    if (v.previewUrl.startsWith('/ad-voices/')) {
      assert.equal(v.previewUrl, `/ad-voices/${v.key}.mp3`);
      assert.ok(existsSync(new URL(`../../../public${v.previewUrl}`, import.meta.url)), `${v.key}: the file is in public/`);
    } else {
      const u = new URL(v.previewUrl);
      assert.equal(u.protocol, 'https:');
    }
  }
});

test('lookups', () => {
  assert.equal(isVoiceKey('jane'), true);
  assert.equal(isVoiceKey('Jane'), false);
  assert.equal(isVoiceKey(''), false);
  assert.equal(isVoiceKey(null), false);
  assert.equal(isVoiceKey('toString'), false);
  assert.equal(isVoiceKey(DEFAULT_VOICE_KEY), true);
  assert.equal(voiceById('lo1O1Dz1Tu4FWVEPaxuT')?.key, 'oliver');
  assert.equal(voiceById('nope'), null);
  assert.equal(voiceById(undefined), null);
  assert.equal(voiceByKey('olivia')?.id, 'NbkKnEAZ7Bqw4EAkVEaz');
  assert.equal(voiceByKey('x'), null);
  assert.equal(previewUrlFor('jane'), VOICES[0].previewUrl);
  assert.equal(previewUrlFor('x'), null);
});

test('no source-brand words in the operator-facing text', () => {
  for (const v of VOICES) assert.doesNotMatch(`${v.label} ${v.description}`, /stayful/i);
});
