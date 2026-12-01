/**
 * Customer ad packs (Zac, 30 Nov 2026): the plan of a lead database pack's three ads, each on its OWN angle.
 *
 * A pack keeps its three places (ad_pack_ads.angle, the slot): '5b' the video, '3a' the carousel, '17' the photo ad. What
 * changed is that each place now tells a different angle from the catalogue (angle-cards.ts), chosen here, so the three
 * ads differ by construction on:
 *   angle, persona, message     three different cards (persona and message never repeat in a pack)
 *   telling                     three different ways of showing the one labelled example
 *   format                      one video, one photo ad, one carousel
 *   look                        the video on its paper base (cream or white, ld-gate chooseLook); the photo ad and the
 *                               carousel one each of dark and sage, swapped every round
 *   layout, opening shot        from the format and the telling
 *   voice                       only the video speaks (voice-pick.ts rotates it away from the last round)
 *
 * ROTATION: an angle the customer had in either of their last two rounds goes to the back of the queue, then angles that
 * other customers in the same area have in their latest pack. Ties are broken by a seeded shuffle (`ownerId:version`), so
 * a dry run and the real run pick the same, and every customer does not get the same three.
 *
 * The kit's difference rules (difference.ts) are run on the result: within the pack a hard stop cannot happen by
 * construction (a test pins it); against the customer's last round a stop or warning is reported, never blocking.
 *
 * Pure: no network, no database, no server-only.
 */
import { isLibraryPhotoId } from './photo-library.ts';
import type { Angle } from './codes.ts';
import { ANGLE_CARDS, STORY_ANGLES, type AngleCard, type PackFormat, type StoryAngle, type Telling } from './angle-cards.ts';
import { evaluate, packDifferences, UNKNOWN, type AdAttributes, type Difference } from './difference.ts';

/** The pack's three places and the kind of ad each is. */
export const SLOT_FORMAT: Record<Angle, PackFormat> = { '5b': 'video', '3a': 'carousel', '17': 'photo' };
export const FORMAT_SLOT: Record<PackFormat, Angle> = { video: '5b', carousel: '3a', photo: '17' };

/** The still ads' looks (ad-render/v2/palette.py themes, each built on the customer's colour). */
export const STILLS_LOOKS = ['paper', 'sage', 'dark'] as const;
export type StillsLook = (typeof STILLS_LOOKS)[number];

/** The photo ad's two pictures, per telling (ad-render/v2/layouts.py). */
export const PHOTO_LAYOUTS = ['photo_compare', 'photo_breakdown', 'photo_big', 'photo_ledger', 'photo_year', 'kit_big0', 'kit_big', 'kit_bigq', 'kit_ledger', 'kit_race', 'kit_bars'] as const;
export type PhotoLayout = (typeof PHOTO_LAYOUTS)[number];
/**
 * 1 Dec 2026 (Zac: use the kit's ads): the photo ad's two pictures are the kit's own frames (ad-render/v2/kitdesigns.py),
 * chosen from the approved ad that told that telling: the paper two-card photo ad (photo_tenant_left), the bar race (5b, the
 * Winner), B002's one big number and "£0", B008's receipt, and the bold Anton hook (on the customer's own photo when there
 * is one).
 */
export const PHOTO_LAYOUTS_BY_TELLING: Record<Telling, readonly [PhotoLayout, PhotoLayout]> = {
  compare: ['photo_compare', 'kit_race'],
  empty: ['kit_big0', 'kit_big'],
  ledger: ['kit_ledger', 'kit_race'],
  quietest: ['kit_bigq', 'photo_year'],
  year: ['kit_bars', 'kit_big'],
  big: ['kit_big', 'kit_ledger'],
};

/** The kit's layout and opening-shot words for each picture (ATTRIBUTES.md). */
const LAYOUT_WORD: Record<PhotoLayout, { layout: string; opening: string }> = {
  photo_compare: { layout: 'compare-cards', opening: 'compare-cards' },
  photo_breakdown: { layout: 'big-number', opening: 'number-on-card' },
  photo_big: { layout: 'big-number', opening: 'number-on-card' },
  photo_ledger: { layout: 'record-card', opening: 'receipt' },
  photo_year: { layout: 'bar-chart', opening: 'bar-chart' },
  kit_big0: { layout: 'big-number', opening: 'number-on-card' },
  kit_big: { layout: 'big-number', opening: 'number-on-card' },
  kit_bigq: { layout: 'big-number', opening: 'number-on-card' },
  kit_ledger: { layout: 'record-card', opening: 'receipt' },
  kit_race: { layout: 'bar-race', opening: 'bar-race' },
  kit_bars: { layout: 'bold-blocks', opening: 'headline-text' },
};

const COLOUR_WORD: Record<StillsLook, string> = { paper: 'cream', sage: 'brand-pale', dark: 'brand-dark' };

/** What the pack stores on each ad (texts.story) so the next round, the stills and the screen can read it. */
export type StoryPlan = {
  angle: StoryAngle;
  format: PackFormat;
  telling: Telling;
  /** The still ads' look; the video's is 'paper' (its base is ld look.base). */
  look: StillsLook;
  /** Photo ad: its two pictures. Carousel and video: none. */
  layouts: PhotoLayout[];
  attributes: AdAttributes;
  /** 1 Dec 2026: the library photo (photo-library.ts id) the picture ads open on when the customer has none of their own. */
  photo?: string;
};

export type PlanInput = {
  seed: string;
  route: 'academy' | 'leaddb';
  /** Angles the customer had in their last two rounds (newest first, any order is fine). */
  recent: readonly string[];
  /** Angles other customers in the same area have in their latest pack (one entry per ad). */
  area: readonly string[];
  /** The customer's last round, as stored (texts.story), for the looks and the difference check. */
  previous: readonly { slot: Angle; story: StoryPlan }[];
  /** The video's look base and first-frame variant (ld-gate chooseLook: both change every round). */
  videoBase: 'cream' | 'white';
  videoFrame?: 'a' | 'b';
  /** The video's voice, when known (voice-pick.ts). */
  videoVoice?: string | null;
};

export type PackPlan = { bySlot: Record<Angle, StoryPlan>; warnings: (Difference & { ad: string })[]; stops: (Difference & { ad: string })[] };

// ── A small seeded random (FNV-1a hash into mulberry32) ──

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function rng(seed: string): () => number {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The angles this route may use (8 and 12 need the example's 12 months: the lead database route only). */
export function eligibleAngles(route: PlanInput['route']): StoryAngle[] {
  return STORY_ANGLES.filter((id) => ANGLE_CARDS[id].needs !== 'quietest_month' || route === 'leaddb');
}

/**
 * The three angles: the trio with the lowest cost over every possible trio (14 angles: 364 trios).
 *   an angle from the customer's last two rounds   +100 (only when nothing else is left)
 *   each other customer nearby running it          +10
 *   two of the trio share a persona               +1000 (the kit's same-concept rule)
 *   two share a message                           +30
 *   two share a telling                           +15 (one example, told three ways)
 * Ties are broken by a seeded shuffle, so a dry run and the real run agree and customers do not all get the same three.
 */
export function pickAngles(input: Pick<PlanInput, 'seed' | 'route' | 'recent' | 'area'>): StoryAngle[] {
  const r = rng(`angles:${input.seed}`);
  const recent = new Set(input.recent);
  const areaCount = new Map<string, number>();
  for (const a of input.area) areaCount.set(a, (areaCount.get(a) ?? 0) + 1);
  const ids = eligibleAngles(input.route);
  const own = new Map(ids.map((id) => [id, (recent.has(id) ? 100 : 0) + (areaCount.get(id) ?? 0) * 10 + r()]));
  const pair = (a: AngleCard, b: AngleCard) => (a.persona === b.persona ? 1000 : 0) + (a.message === b.message ? 30 : 0) + (a.telling === b.telling ? 15 : 0);
  let best: StoryAngle[] = ids.slice(0, 3);
  let bestCost = Infinity;
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++)
      for (let k = j + 1; k < ids.length; k++) {
        const [a, b, c] = [ANGLE_CARDS[ids[i]], ANGLE_CARDS[ids[j]], ANGLE_CARDS[ids[k]]];
        const cost = (own.get(a.id) as number) + (own.get(b.id) as number) + (own.get(c.id) as number) + pair(a, b) + pair(a, c) + pair(b, c);
        if (cost < bestCost) {
          bestCost = cost;
          best = [a.id, b.id, c.id];
        }
      }
  return best;
}

const PERMUTATIONS: [number, number, number][] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];
const FORMATS: readonly PackFormat[] = ['video', 'photo', 'carousel'];

/** Which angle goes to which format: the one that suits the three cards best (each card's `prefer`), first on a tie. */
export function assignFormats(angles: readonly StoryAngle[]): Record<PackFormat, StoryAngle> {
  let best: [number, number, number] = PERMUTATIONS[0];
  let bestScore = Infinity;
  for (const p of PERMUTATIONS) {
    let score = 0;
    FORMATS.forEach((f, i) => {
      const pref = ANGLE_CARDS[angles[p[i]]].prefer.indexOf(f);
      score += pref < 0 ? 9 : pref;
    });
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return { video: angles[best[0]], photo: angles[best[1]], carousel: angles[best[2]] };
}

/** The kit attributes of one planned ad. */
export function attributesOf(
  card: AngleCard,
  format: PackFormat,
  look: StillsLook,
  layouts: readonly PhotoLayout[],
  voice: string | null | undefined,
  video: { base: 'cream' | 'white'; frame: 'a' | 'b' } = { base: 'cream', frame: 'a' },
): AdAttributes {
  const hookIdea = card.stills.hook.replace(/\*/g, '');
  if (format === 'video') {
    // The phone recording (report_walk.py) on its base, cream or white, with its first frame upright ('a') or tilted and
    // cropped ('b'): both change every round (ld-gate chooseLook), so the video is never a reskin of the last one.
    return {
      angle: card.id,
      persona: card.persona,
      message: card.message,
      format: 'video',
      hook_type: card.hookType,
      hook_idea: hookIdea,
      look: video.base === 'white' ? 'white' : 'paper',
      colour: video.base === 'white' ? 'white' : COLOUR_WORD.paper,
      layout: 'phone-screen',
      opening_shot: video.frame === 'b' ? 'phone-tilted' : 'phone-upright',
      pacing_band: 'medium',
      cuts_per_10s: UNKNOWN,
      voice: voice ? String(voice) : UNKNOWN,
    };
  }
  const first = layouts[0];
  return {
    angle: card.id,
    persona: card.persona,
    message: card.message,
    format,
    hook_type: card.hookType,
    hook_idea: hookIdea,
    look,
    colour: COLOUR_WORD[look],
    layout: format === 'carousel' ? 'step-cards' : LAYOUT_WORD[first].layout,
    opening_shot: format === 'carousel' ? (card.stills.card1[0].includes('?') ? 'question-text' : 'headline-text') : LAYOUT_WORD[first].opening,
    pacing_band: 'static',
    cuts_per_10s: 0,
    voice: 'none',
  };
}

/** Plain names for the difference messages ("your video", "your last photo ad"). */
const SLOT_NAME: Record<Angle, string> = { '5b': 'video', '3a': 'carousel', '17': 'photo ad' };

/**
 * The whole plan. The stills' looks swap every round: the photo ad takes the look the last photo ad did not have (dark
 * first), the carousel the other one.
 */
export function planPack(input: PlanInput): PackPlan {
  const angles = pickAngles(input);
  const byFormat = assignFormats(angles);
  const lastPhoto = input.previous.find((p) => p.slot === '17')?.story.look;
  const photoLook: StillsLook = lastPhoto === 'dark' ? 'sage' : 'dark';
  const carouselLook: StillsLook = photoLook === 'dark' ? 'sage' : 'dark';
  const make = (format: PackFormat): StoryPlan => {
    const card = ANGLE_CARDS[byFormat[format]];
    const look: StillsLook = format === 'photo' ? photoLook : format === 'carousel' ? carouselLook : 'paper';
    const layouts = format === 'photo' ? [...PHOTO_LAYOUTS_BY_TELLING[card.telling]] : [];
    return {
      angle: card.id,
      format,
      telling: card.telling,
      look,
      layouts,
      attributes: attributesOf(card, format, look, layouts, format === 'video' ? input.videoVoice : null, { base: input.videoBase, frame: input.videoFrame ?? 'a' }),
    };
  };
  const bySlot: Record<Angle, StoryPlan> = { '5b': make('video'), '3a': make('carousel'), '17': make('photo') };
  const own = packDifferences((['5b', '3a', '17'] as const).map((s) => ({ id: `your ${SLOT_NAME[s]}`, attrs: bySlot[s].attributes })));
  const warnings = [...own.warnings];
  const stops = [...own.stops];
  if (input.previous.length > 0) {
    const last = input.previous.map((p) => ({ id: `your last ${SLOT_NAME[p.slot]}`, attrs: p.story.attributes }));
    for (const s of ['5b', '3a', '17'] as const) {
      const r = evaluate(bySlot[s].attributes, last);
      // Against the last round nothing blocks (a customer who chose one voice keeps it): every finding is a warning.
      warnings.push(...[...r.stops, ...r.warnings].map((d) => ({ ...d, ad: `your ${SLOT_NAME[s]}` })));
    }
  }
  return { bySlot, warnings, stops };
}

/** A stored texts.story read back, or null. */
export function parseStory(raw: unknown, parseAttrs: (r: unknown) => AdAttributes | null): StoryPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.angle !== 'string' || !(o.angle in ANGLE_CARDS)) return null;
  if (o.format !== 'video' && o.format !== 'photo' && o.format !== 'carousel') return null;
  if (typeof o.telling !== 'string' || !['compare', 'empty', 'ledger', 'quietest', 'year', 'big'].includes(o.telling)) return null;
  if (!(STILLS_LOOKS as readonly string[]).includes(o.look as string)) return null;
  const layouts = Array.isArray(o.layouts) ? o.layouts.filter((l): l is PhotoLayout => (PHOTO_LAYOUTS as readonly string[]).includes(l as string)) : [];
  const attributes = parseAttrs(o.attributes);
  if (!attributes) return null;
  const photo = isLibraryPhotoId(o.photo) ? { photo: o.photo } : {};
  return { angle: o.angle as StoryAngle, format: o.format, telling: o.telling as Telling, look: o.look as StillsLook, layouts, attributes, ...photo };
}
