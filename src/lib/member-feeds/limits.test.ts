import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FEEDS, FEED_NAME_MAX, NEW_WINDOW_MINUTES, canCreateFeed, validateFeedName, shouldShiftOpened } from './limits.ts';

test('a 3rd feed is allowed, a 4th is refused', () => {
  assert.equal(MAX_FEEDS, 3);
  assert.equal(canCreateFeed(0), true);
  assert.equal(canCreateFeed(2), true);
  assert.equal(canCreateFeed(3), false);
  assert.equal(canCreateFeed(4), false);
});

test('feed names are 1 to 60 characters after trimming', () => {
  assert.equal(FEED_NAME_MAX, 60);
  assert.equal(validateFeedName('  Leeds flats '), 'Leeds flats');
  assert.equal(validateFeedName('a'.repeat(60)), 'a'.repeat(60));
  assert.equal(validateFeedName('a'.repeat(61)), null);
  assert.equal(validateFeedName('   '), null);
  assert.equal(validateFeedName(''), null);
});

test('the New badge window shifts after 30 minutes and not before', () => {
  assert.equal(NEW_WINDOW_MINUTES, 30);
  const now = new Date('2026-12-03T12:00:00Z');
  assert.equal(shouldShiftOpened(null, now), true);
  assert.equal(shouldShiftOpened(new Date('2026-12-03T11:29:00Z'), now), true);
  assert.equal(shouldShiftOpened(new Date('2026-12-03T11:31:00Z'), now), false);
  assert.equal(shouldShiftOpened(new Date('2026-12-03T12:00:00Z'), now), false);
});
