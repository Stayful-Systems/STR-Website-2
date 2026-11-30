import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANGLE_CARDS } from './angle-cards.ts';
import { eligibleAngles, pickAngles, planPack, PHOTO_LAYOUTS_BY_TELLING, parseStory, type StoryPlan } from './pack-plan.ts';
import { parseAttributes } from './difference.ts';
import type { Angle } from './codes.ts';

/** Customer ad packs, three different angles (30 Nov 2026): the plan of a pack's three ads. */

const base = { route: 'leaddb' as const, recent: [], area: [], previous: [], videoBase: 'cream' as const };
const slots = ['5b', '3a', '17'] as const;

test('three different angles, personas, messages and tellings; one video, one carousel, one photo ad; three looks', () => {
  for (let i = 0; i < 60; i++) {
    const p = planPack({ ...base, seed: `owner-${i}:1` });
    const plans = slots.map((s) => p.bySlot[s]);
    assert.equal(new Set(plans.map((x) => x.angle)).size, 3);
    assert.equal(new Set(plans.map((x) => ANGLE_CARDS[x.angle].persona)).size, 3);
    assert.equal(new Set(plans.map((x) => x.attributes.message)).size, 3);
    assert.equal(new Set(plans.map((x) => x.telling)).size, 3, 'one example, told three ways');
    assert.deepEqual(plans.map((x) => x.format), ['video', 'carousel', 'photo']);
    assert.equal(new Set(plans.map((x) => x.attributes.look)).size, 3);
    assert.deepEqual(p.bySlot['17'].layouts, [...PHOTO_LAYOUTS_BY_TELLING[p.bySlot['17'].telling]]);
    assert.deepEqual(p.stops, [], 'never a hard stop inside a pack');
    assert.deepEqual(p.warnings, [], 'nor a warning');
  }
});

test('the same seed gives the same plan (a dry run and the real run agree); different customers get different sets', () => {
  assert.deepEqual(planPack({ ...base, seed: 'a:1' }), planPack({ ...base, seed: 'a:1' }));
  const sets = new Set(Array.from({ length: 30 }, (_, i) => slots.map((s) => planPack({ ...base, seed: `o${i}:1` }).bySlot[s].angle).sort().join(',')));
  assert.ok(sets.size >= 10, `only ${sets.size} different sets`);
});

test('rotation: no angle comes back within two rounds, the looks swap, and the next round has no hard stop against the last', () => {
  let previous: { slot: Angle; story: StoryPlan }[] = [];
  const history: string[][] = [];
  for (let round = 1; round <= 6; round++) {
    const recent = history.slice(-2).flat();
    const frame = round % 2 === 0 ? 'b' : 'a';
    const p = planPack({ ...base, seed: `owner:${round}`, recent, previous, videoBase: round % 2 === 0 ? 'white' : 'cream', videoFrame: frame, videoVoice: round % 2 === 0 ? 'oliver' : 'jane' });
    const angles = slots.map((s) => p.bySlot[s].angle);
    for (const a of angles) assert.ok(!recent.includes(a), `round ${round}: ${a} was in the last two rounds`);
    if (previous.length > 0) {
      assert.notEqual(p.bySlot['17'].look, previous.find((x) => x.slot === '17')!.story.look, 'the photo ad changes look');
      assert.deepEqual(p.warnings, [], `round ${round}: ${JSON.stringify(p.warnings)}`);
    }
    history.push(angles);
    previous = slots.map((slot) => ({ slot, story: p.bySlot[slot] }));
  }
});

test('the area: angles other customers nearby are running go to the back', () => {
  const area = ['5', '17', '1', '9', '3a', '7'];
  for (let i = 0; i < 20; i++) {
    const got = pickAngles({ seed: `x${i}:1`, route: 'leaddb', recent: [], area });
    for (const a of got) assert.ok(!area.includes(a), `${a} is taken in the area`);
  }
});

test('8 and 12 need the quietest month: only on the lead database route', () => {
  assert.ok(eligibleAngles('leaddb').includes('8') && eligibleAngles('leaddb').includes('12'));
  assert.ok(!eligibleAngles('academy').includes('8') && !eligibleAngles('academy').includes('12'));
  for (let i = 0; i < 40; i++) for (const a of pickAngles({ seed: `ac${i}`, route: 'academy', recent: [], area: [] })) assert.ok(a !== '8' && a !== '12');
});

test('a stored plan reads back the same, and anything else reads as none', () => {
  const p = planPack({ ...base, seed: 's:1' }).bySlot['17'];
  assert.deepEqual(parseStory(JSON.parse(JSON.stringify(p)), parseAttributes), p);
  assert.equal(parseStory({ ...p, angle: '4' }, parseAttributes), null);
  assert.equal(parseStory({ ...p, look: 'neon' }, parseAttributes), null);
  assert.equal(parseStory(null, parseAttributes), null);
});
