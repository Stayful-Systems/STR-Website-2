import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adViewModel, PICTURES_PENDING } from './view.ts';
import type { AdFiles, AdTexts } from '../../../lib/ad-packs/store-types.ts';

/** 1 Dec 2026: a picture ad that tells its own angle says "being drawn" until its pictures are done, never stand-in cards. */

const files: AdFiles = { images: [{ name: '17-card1-4x5.png', path: 'o/p/v2/17-card1-4x5.png', width: 1080, height: 1350, contentType: 'image/png', bytes: 1 }], video: null };
const texts = (story: boolean): Pick<AdTexts, 'primary' | 'headlines' | 'descriptions' | 'story'> => ({
  primary: ['x'],
  headlines: ['y'],
  descriptions: ['z'],
  ...(story ? { story: { angle: '7', format: 'photo', telling: 'empty', look: 'dark', layouts: ['photo_compare', 'photo_year'], attributes: {} as never } } : {}),
});
const vm = (story: boolean, stills: string | null) =>
  adViewModel({ id: 'a', angle: '17', adName: 'n', link: 'l', texts: texts(story), files }, (p) => `https://x/${p}`, null, { route: 'leaddb', stills });

test('while the stills are queued or running, no cards or downloads: the being-drawn line instead', () => {
  for (const s of [null, 'queued', 'running']) {
    const v = vm(true, s);
    assert.equal(v.picturesPending, true, String(s));
    assert.deepEqual(v.cards, []);
    assert.deepEqual(v.downloads, []);
  }
  assert.match(PICTURES_PENDING, /being drawn/);
});

test('done or failed: the pictures show; an older pack (no story) is never held back', () => {
  for (const s of ['done', 'failed']) assert.equal(vm(true, s).picturesPending, undefined);
  assert.equal(vm(false, 'queued').picturesPending, undefined);
  assert.equal(vm(true, 'done').cards.length > 0, true);
});
