import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY_PHOTOS, libraryFileOf, pickLibraryPhoto, isLibraryPhotoId } from './photo-library.ts';

/** The photo library (Zac, 1 Dec 2026): which photo a customer's picture ads open on when they have none of their own. */

const usable = new Set(LIBRARY_PHOTOS.filter((p) => p.ok && p.tallOk && p.room !== 'bathroom').map((p) => p.id));

test('the same seed gives the same photo; different customers get different photos', () => {
  assert.equal(pickLibraryPhoto({ seed: 'a:1', recent: [], area: [] }), pickLibraryPhoto({ seed: 'a:1', recent: [], area: [] }));
  const picks = new Set(Array.from({ length: 40 }, (_, i) => pickLibraryPhoto({ seed: `owner-${i}:1`, recent: [], area: [] })));
  assert.ok(picks.size >= 15, `only ${picks.size} different photos for 40 customers`);
});

test('never an unusable photo (TV logo, face print, toilet, duplicate), never one that does not crop tall', () => {
  for (let i = 0; i < 300; i++) {
    const id = pickLibraryPhoto({ seed: `s${i}`, recent: [], area: [] })!;
    assert.ok(usable.has(id), `${id} is not usable`);
    assert.ok(libraryFileOf(id));
  }
  for (const p of LIBRARY_PHOTOS.filter((x) => !x.ok)) assert.equal(libraryFileOf(p.id), null, `${p.id} has a file path though it is unusable`);
  assert.ok(LIBRARY_PHOTOS.filter((p) => !p.ok).every((p) => p.watch), 'every unusable photo says why');
});

test('never a photo from the customer\'s last two sets or another customer\'s pack in the area, while any is free', () => {
  const all = [...usable];
  for (let i = 0; i < 50; i++) {
    const recent = all.slice(0, 6);
    const area = all.slice(6, 20);
    const id = pickLibraryPhoto({ seed: `x${i}:2`, recent, area })!;
    assert.ok(!recent.includes(id) && !area.includes(id), id);
  }
  // all taken by the area: the customer's own rule still holds
  const id = pickLibraryPhoto({ seed: 'y:3', recent: all.slice(0, 3), area: all })!;
  assert.ok(!all.slice(0, 3).includes(id));
  // all taken: still a usable photo, never none
  assert.ok(usable.has(pickLibraryPhoto({ seed: 'z:4', recent: all, area: all })!));
});

test('ids: only the library\'s own', () => {
  assert.ok(isLibraryPhotoId('lib01'));
  assert.ok(!isLibraryPhotoId('lib99') && !isLibraryPhotoId('../x') && !isLibraryPhotoId(1));
});
