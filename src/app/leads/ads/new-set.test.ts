import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newSetView } from './state.ts';
import { NEW_SET_HOUSE, NEW_SET_TITLE, newSetLine } from './view.ts';
import type { PackView } from '../../../lib/ad-packs/generate-core.ts';

/** 1 Dec 2026: the "Make new ads" section on the lead database route. */

const view = (round: PackView['round']) => ({ round }) as unknown as PackView;

test('open: the rule in one line, from the settings; a house account says it has no limit', () => {
  assert.deepEqual(newSetView(view({ allowed: true, house: false, rounds: 2, days: 30 })), { open: true, line: newSetLine(2, 30) });
  assert.equal(newSetLine(2, 30), 'You can make 2 sets of ads every 30 days. Each new set tells three new stories to three kinds of landlord.');
  assert.equal(newSetLine(1, 14).startsWith('You can make one set of ads every 14 days.'), true);
  assert.deepEqual(newSetView(view({ allowed: true, house: true, rounds: 2, days: 30 })), { open: true, line: NEW_SET_HOUSE });
});

test('closed: the sentence with the date; the Academy has no section', () => {
  const message = "You've made 2 sets of ads in the last 30 days. Your next set opens on 14 December.";
  assert.deepEqual(newSetView(view({ allowed: false, message, nextRoundAt: '2026-12-14T10:00:00.000Z', rounds: 2, days: 30 })), { open: false, line: message });
  assert.equal(newSetView(view(undefined)), null);
});

test('the page shows the section under the ads, outside More options, and a greyed-out button when closed', () => {
  const page = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
  const screens = readFileSync(new URL('./Screens.tsx', import.meta.url), 'utf8');
  assert.match(page, /const newSet = newSetView\(view\)/);
  assert.match(page, /const showForm = newSet \? newSet\.open : regen\.left > 0/);
  assert.match(page, /regenerate=\{moreRegen\}/);
  assert.match(page, /stage === "making" \? null : newSetSection/);
  assert.match(screens, /export function NewSetSection/);
  assert.match(screens, /disabled aria-disabled="true"/);
  assert.equal(NEW_SET_TITLE, 'Make new ads');
});
