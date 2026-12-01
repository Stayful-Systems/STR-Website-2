import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { START_INTRO, START_INTRO_LD, LD_START_ADS, LD_ADS_WHERE, LD_NEW_EACH_TIME, START_NOTE_LD, AD_TITLES } from './view.ts';

const PUBLIC = new URL('../../../../public', import.meta.url).pathname;
const src = readFileSync(new URL('./SampleGallery.tsx', import.meta.url), 'utf8');

test('every file the sample gallery points at exists in public/ad-samples', () => {
  const files = [...src.matchAll(/\$\{BASE\}\/([\w.-]+)/g)].map((m) => m[1]).filter((f) => f !== 'carousel-');
  assert.ok(files.length >= 3);
  for (const f of files) assert.ok(existsSync(`${PUBLIC}/ad-samples/${f}`), f);
  for (const i of [1, 2, 3, 4, 5]) assert.ok(existsSync(`${PUBLIC}/ad-samples/carousel-${i}.png`), `carousel-${i}.png`);
  assert.ok(src.includes('${BASE}/carousel-${i}.png'));
});

test('the lead database start lines name the three ads, where they run, and the button note', () => {
  assert.equal(LD_START_ADS.length, 3);
  assert.deepEqual(LD_START_ADS.map((a) => a.number), [1, 2, 3]);
  // 30 Nov 2026: a video, a swipe-through and a picture ad, each on its own story (chosen when the ads are made).
  assert.match(LD_START_ADS[0].line, /30-second video.*opening line over a room.*example figures/);
  assert.match(LD_START_ADS[1].line, /swipe-through of 5 pictures/);
  assert.match(LD_START_ADS[2].line, /One picture in three sizes/);
  assert.match(LD_NEW_EACH_TIME, /three new stories/);
  assert.match(LD_ADS_WHERE, /Facebook and Instagram feed, Stories and Reels/);
  assert.equal(START_NOTE_LD, 'About a minute. You’ll see every ad before you download anything.');
  assert.match(START_INTRO_LD, /a video, a swipe-through and a picture ad/);
});

test('the Academy wording is unchanged', () => {
  assert.equal(START_INTRO, 'We’ll make 3 ready-to-use ads in your company’s colours: two pictures and a short video.');
  assert.equal(AD_TITLES['5b'].title, 'Your tenant has given notice');
});

test('the samples carry no Stayful word in the gallery text', () => {
  assert.doesNotMatch(src, /stayful/i);
});
