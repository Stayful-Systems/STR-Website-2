import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANGLE_CARDS, STORY_ANGLES, storyConceptId, type StoryAngle } from './angle-cards.ts';
import { ANGLES } from './codes.ts';
import { CONCEPT_ID_RE } from './concepts.ts';
import { factsFor, checkLineAgainstFacts } from './facts.ts';
import { renderLdTexts, storyLdDef, CTA_LINE } from './ld-angles.ts';
import { ldGateChecks } from './ld-gate.ts';
import { AD_LIMITS } from './limits.ts';
import { angleLabel } from './links.ts';
import { attributesOf } from './pack-plan.ts';

/** Customer ad packs, three different angles (30 Nov 2026): the catalogue of angles ported from the ad kit's ANGLES.md. */

const brand = { company: 'Harbour & Pine', area: 'Leeds', feePct: 12, coverage: { mode: 'areas' as const, areas: ['Leeds', 'York'] } };
const facts = factsFor({ company: brand.company, areas: ['Leeds', 'York'], feePct: 12, figure: null, coverage: brand.coverage });

test('the customer-safe angles Zac chose, and never 4, 14, 18, 10, 11 or 3 (3 is only a benefit line)', () => {
  assert.deepEqual([...STORY_ANGLES].sort(), ['1', '12', '13', '15', '16', '17', '2', '3a', '3b', '5', '6', '7', '8', '9'].sort());
  for (const never of ['4', '14', '18', '10', '11', '3']) assert.ok(!(never in ANGLE_CARDS), `${never} is not a customer angle`);
  // 8 and 12 need the quietest month (lead database only); nothing else does.
  assert.deepEqual(STORY_ANGLES.filter((a) => ANGLE_CARDS[a].needs), ['8', '12']);
});

test('every card carries the kit attributes, a telling, its formats, a label and a concept id that fits the column', () => {
  for (const id of STORY_ANGLES) {
    const c = ANGLE_CARDS[id];
    assert.equal(c.id, id);
    for (const k of ['persona', 'message', 'hookType', 'telling', 'label', 'name'] as const) assert.ok(String(c[k]).length > 0, `${id} ${k}`);
    assert.deepEqual([...c.prefer].sort(), ['carousel', 'photo', 'video']);
    assert.match(storyConceptId(id), CONCEPT_ID_RE);
    assert.equal(angleLabel(id), c.label);
    assert.ok(c.stills.hook.length <= 60 && c.stills.hook.split('*').length === 3, `${id} photo hook: one accent, at most 60`);
    assert.ok(c.stills.card1.every((l) => l.length <= 160 && [1, 3].includes(l.split('*').length)), `${id} carousel card 1`);
    assert.ok(c.stills.card4.split('*').length === 3, `${id} card 4 has one accent`);
  }
});

test('the words come from the kit: the approved angles name their kit source, the rest are marked proposed', () => {
  for (const id of ['5', '1', '2', '3a', '3b', '9'] as const) {
    assert.equal(ANGLE_CARDS[id].proposed, false, id);
    assert.match(ANGLE_CARDS[id].source, /^kit: /, id);
  }
  for (const id of ['7', '8', '12', '13', '15', '16', '17', '6'] as const) {
    assert.equal(ANGLE_CARDS[id].proposed, true, id);
    assert.match(ANGLE_CARDS[id].source, /^proposed: ANGLES\.md/, id);
  }
  // The kit's winning hooks, word for word (Zac, 1 Dec 2026: hook first, like the kit).
  assert.equal(ANGLE_CARDS['5'].hooks.a, 'Tenant handed in their notice?');
  assert.ok(ANGLE_CARDS['5'].headlines.includes('Before your agent relets'));
  assert.equal(ANGLE_CARDS['1'].hooks.a, 'Long let or Airbnb? Find out which earns more');
  assert.match(ANGLE_CARDS['9'].primary[0], /^Most companies say your house could earn a fortune\. We're \{company\}, and we tell you when it can't\./);
  assert.match(ANGLE_CARDS['3b'].primary[0], /^On the market and sitting empty\?/);
  assert.ok(ANGLE_CARDS['3b'].headlines.includes('Earning nothing while it waits?'));
});

test('every angle, in every place, passes the lead database gate: hook first, owner, facts, CTA last, voice rules', () => {
  for (const id of STORY_ANGLES) {
    const ads = ANGLES.map((slot) => {
      const r = renderLdTexts({ angle: slot, brand, figure: null, def: storyLdDef(ANGLE_CARDS[id], slot) });
      const fmt = slot === '5b' ? 'video' : slot === '3a' ? 'carousel' : 'photo';
      // The kit attributes mark the ad as hook first (Zac, 1 Dec 2026), as a real pack's ads are.
      const attributes = attributesOf(ANGLE_CARDS[id], fmt, fmt === 'video' ? 'paper' : 'dark', fmt === 'photo' ? ['photo_compare', 'photo_big'] : [], fmt === 'video' ? 'jane' : null);
      return { angle: slot, format: slot === '5b' ? ('phone_recording' as const) : slot === '3a' ? ('carousel' as const) : ('photo' as const), texts: r, screenLines: r.screenLines, script: r.script, attributes };
    });
    // One angle in all three places repeats lines by design; only the per-ad rules matter here.
    const failures = ldGateChecks({ ads, facts, areaLabel: 'Leeds', coverage: brand.coverage }).filter((f) => f.check !== 'ld_message' && f.check !== 'ld_angles');
    assert.deepEqual(failures, [], `${id}: ${JSON.stringify(failures)}`);
    for (const a of ads) {
      for (const h of a.texts.headlines) assert.ok(h.length <= AD_LIMITS.headline.hard, `${id} headline "${h}"`);
      for (const p of a.texts.primary) assert.ok(p.length <= AD_LIMITS.primary.hard, `${id} primary`);
      assert.equal(a.screenLines[a.screenLines.length - 1], CTA_LINE);
    }
    assert.ok((ads[0].script?.length ?? 0) >= 4, `${id}: the video's script`);
    assert.match(ads[0].script!.at(-1)!, /get your free income report\.$/i);
    assert.equal(ads[1].script, null);
    // No digits in a spoken line: numbers are spelled out (ElevenLabs, DECISIONS 28 Nov).
    for (const l of ads[0].script ?? []) assert.ok(!/\d/.test(l), `${id} voiceover "${l}"`);
  }
});

test('no line of one angle is in another angle (so any three make a pack with no shared line)', () => {
  const owner = new Map<string, StoryAngle>();
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase().replace(/[.\s]+$/, '');
  for (const id of STORY_ANGLES) {
    const r = renderLdTexts({ angle: '5b', brand, figure: null, def: storyLdDef(ANGLE_CARDS[id], '5b') });
    const mine = new Set([...r.primary, ...r.headlines, ...r.descriptions, ...r.screenLines, ...(r.script ?? [])].map(norm).filter((l) => l !== norm(CTA_LINE)));
    for (const l of mine) {
      assert.ok(!owner.has(l), `"${l}" is in ${owner.get(l)} and ${id}`);
      owner.set(l, id);
    }
  }
});

test('nothing of Stayful: no source word or figure, no claim, in any card text', () => {
  for (const id of STORY_ANGLES) {
    const c = ANGLE_CARDS[id];
    const lines = [c.name, c.label, c.concept.sentence, c.concept.forWho, ...c.primary, ...c.headlines, ...c.descriptions, c.hooks.a, c.hooks.b, ...c.screen, ...c.script, c.stills.hook, c.stills.sub, ...c.stills.benefits, ...c.stills.card1, c.stills.card4];
    for (const l of lines) {
      const plain = l.replace(/\{[^}]*\}/g, ' ').replace(/\*/g, '');
      assert.deepEqual(checkLineAgainstFacts(plain, facts), [], `${id}: "${l}"`);
    }
  }
});
