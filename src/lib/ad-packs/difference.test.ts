import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareDimension, evaluate, packDifferences, parseAttributes, voiceKey, type AdAttributes } from './difference.ts';

/** The ad kit's "genuinely different" rules (stayful-ads tools/studio/difference.py), ported. */

const A: AdAttributes = {
  angle: '5',
  persona: 'tenant-left-landlord',
  message: 'long-vs-short-compare',
  format: 'video',
  hook_type: 'question',
  hook_idea: 'Tenant just moved out',
  look: 'paper',
  colour: 'cream',
  layout: 'phone-screen',
  opening_shot: 'phone-upright',
  pacing_band: 'medium',
  cuts_per_10s: 'unknown',
  voice: 'jane',
};

test('the three hard stops: same concept, same voice, a reskin', () => {
  assert.deepEqual(evaluate({ ...A, look: 'dark', layout: 'big-number', opening_shot: 'receipt', voice: 'oliver' }, [{ id: 'x', attrs: A }]).stops.map((s) => s.code), ['same_concept']);
  assert.deepEqual(evaluate({ ...A, angle: '9', persona: 'sceptic', look: 'dark', layout: 'big-number', opening_shot: 'receipt' }, [{ id: 'x', attrs: A }]).stops.map((s) => s.code), ['same_voice']);
  assert.deepEqual(evaluate({ ...A, angle: '9', persona: 'sceptic', voice: 'oliver' }, [{ id: 'x', attrs: A }]).stops.map((s) => s.code), ['reskin']);
});

test('a still ad has no voice: the voice rule is skipped', () => {
  const still = { ...A, voice: 'none' };
  assert.deepEqual(evaluate({ ...still, angle: '9', persona: 'sceptic', look: 'dark', layout: 'big-number', opening_shot: 'receipt' }, [{ id: 'x', attrs: still }]).stops, []);
});

test('unknown never counts as different: all-same-or-unknown keys warn, not stop', () => {
  const r = evaluate({ ...A, angle: 'unknown', voice: 'oliver', look: 'dark' }, [{ id: 'x', attrs: A }]);
  assert.deepEqual(r.stops, []);
  assert.ok(r.warnings.some((w) => w.code === 'possible_clash'));
});

test('hook: a different type is different; else word overlap of 0.5 or more is the same', () => {
  assert.equal(compareDimension('hook', A, { ...A, hook_type: 'number' }), 'different');
  assert.equal(compareDimension('hook', A, { ...A, hook_idea: 'Has your tenant just moved out' }), 'same');
  assert.equal(compareDimension('hook', A, { ...A, hook_idea: 'Renting rules changed' }), 'different');
});

test('pacing: another band is different; in a band, more than 2 cuts per 10 s apart', () => {
  const s = { ...A, pacing_band: 'short', cuts_per_10s: 4 } as AdAttributes;
  assert.equal(compareDimension('pacing', s, { ...s, cuts_per_10s: 7 }), 'different');
  assert.equal(compareDimension('pacing', s, { ...s, cuts_per_10s: 5.5 }), 'same');
  assert.equal(compareDimension('pacing', s, { ...s, pacing_band: 'long' }), 'different');
});

test('the counts: fewer than 5 of 11, 2 concept or 2 visual differing warns', () => {
  const r = evaluate({ ...A, voice: 'oliver', look: 'dark' }, [{ id: 'x', attrs: { ...A } }]);
  const codes = r.warnings.map((w) => w.code);
  assert.ok(codes.includes('too_few_different') && codes.includes('too_few_concept') && codes.includes('too_few_visual'));
});

test('voices are compared the way voices.csv writes them', () => {
  assert.equal(voiceKey('Olivia J - Confident'), 'olivia j');
  assert.equal(compareDimension('voice', { ...A, voice: 'Jane - Warm' }, A), 'same');
});

test('packDifferences names the ad; parseAttributes reads back only the shape it wrote', () => {
  const r = packDifferences([
    { id: 'ad 5b', attrs: A },
    { id: 'ad 17', attrs: { ...A, voice: 'none', format: 'photo' } },
  ]);
  assert.ok(r.stops.every((s) => s.ad === 'ad 5b'));
  assert.deepEqual(parseAttributes(JSON.parse(JSON.stringify(A))), A);
  assert.equal(parseAttributes({ ...A, look: 3 }), null);
  assert.equal(parseAttributes({ ...A, cuts_per_10s: 'fast' }), null);
});
