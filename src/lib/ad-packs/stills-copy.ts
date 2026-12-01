/**
 * Ad engine v2 (step 1): the words on the still ads, behind ONE function boundary (`stillsCopy`). Step 3 replaces the
 * body of this function with Claude-written copy; nothing else in the pipeline needs to change.
 *
 * Fixed templates written from the ad kit's ANGLES.md for any operator (the pack's angles 5b tenant leaving, 3a moving
 * abroad, 17 renting rules changed) and its copy rules:
 *   - one headline of at most ~8 words with ONE serif-italic accent phrase (*like this*)
 *   - "a short-term let, like an Airbnb" for landlords who let to tenants; "rent from a tenant", never "relet"
 *   - every carousel card is one complete sentence that makes sense alone and leads into the next
 *     (hook -> comparison with the example figure -> every cost shown -> what the report shows -> offer + you stay the owner)
 *   - the figures are the example's own (stills-figures.ts), with the label beside them on the picture
 *   - never "you will earn", never a range, never a guarantee, no percentage, no web address, no end card
 *   - the Academy names no town (PLAYBOOK checklist item 7); the lead database names the coverage areas Zac asked for
 *     (28 Nov), through coverage.ts, on the offer card only
 *   - the call to action is the lead database's own CTA_LINE ("Get your free income report")
 *
 * Only claims on the facts list (facts.ts): what the report shows, free, about a minute, the company, its areas,
 * you stay the owner, the labelled example.
 *
 * Pure: no network, no database, no server-only.
 */
import type { Angle } from './codes.ts';
import { shortInPhrase, type Coverage } from './coverage.ts';
import { CTA_LINE } from './ld-angles.ts';
import { formatPounds } from './figures.ts';
import type { StillsFigures } from './stills-figures.ts';
import type { AngleCard, Telling } from './angle-cards.ts';
import type { PhotoLayout } from './pack-plan.ts';

/**
 * The picture under a carousel card's words (ad-render/v2/layouts.py _object). 30 Nov 2026 added the tellings' own:
 * `empty` (nothing coming in against the take-home), `quiet` (the quietest month's take-home), `big` (one big take-home
 * number), `year` (the 12-month shape of the bookings).
 */
export type StillsObject =
  | 'tenancy'
  | 'rules'
  | 'away'
  | 'compare'
  | 'breakdown'
  | 'report'
  | 'offer'
  | 'empty'
  | 'quiet'
  | 'big'
  | 'year'
  // 1 Dec 2026: whole kit frames as carousel cards (ad-render/v2/kitdesigns.py)
  | 'hookbars'
  | 'ctabars'
  | 'race'
  | 'ledger'
  | 'bignum'
  | 'big0'
  | 'bigq';

export type StillsCopy = {
  photo_compare: { hook: string; sub: string[]; benefits: string[]; cta: string; cta_sub: string };
  photo_breakdown: { hook: string; sub: string[]; cta: string; cta_sub: string };
  carousel: { lines: string[]; object: StillsObject }[];
  report_items: string[];
};

export type StillsCopyInput = {
  route: 'academy' | 'leaddb';
  company: string;
  /** The lead database pack's coverage (null on the Academy: no town is named). */
  coverage: Coverage | null;
  figures: StillsFigures;
  /** The angle of the photo ads (the pack puts them on 17) and of the carousel (on 3a). */
  photoAngle: Angle;
  carouselAngle: Angle;
};

type Hook = { hook: string; sub: string; card1: [string, string]; object: StillsObject };

const HOOKS: Record<Angle, Hook> = {
  '5b': {
    hook: 'Tenant just *moved out*?',
    sub: 'Before you sign the next one up for a year, see what it could take home as a short-term let, like an Airbnb.',
    card1: ['Tenant just *moved out*?', 'Before you sign the next one up for a year, there is another way to let it.'],
    object: 'tenancy',
  },
  '17': {
    hook: 'Renting rules *changed*?',
    sub: 'Before you sign another tenancy, see what it could take home as a short-term let, like an Airbnb.',
    card1: ['Renting rules *changed*?', 'Before you sign another tenancy, there is another way to let it.'],
    object: 'rules',
  },
  '3a': {
    hook: 'Moving abroad, *coming back*?',
    sub: 'Keep your home, and see what it could take home as a short-term let, like an Airbnb, while you are away.',
    card1: ['Moving abroad, *coming back*?', 'Keep your home, and let it to guests, a few nights at a time, while you are away.'],
    object: 'away',
  },
};

export const STILLS_REPORT_ITEMS = ['Short-term let vs a tenant', 'Nightly rate and booked nights', 'Similar listings nearby', 'Every cost, before you decide'];

function clean(s: string): string {
  return String(s ?? '').replace(/\s+/g, ' ').replace(/\*/g, '').trim();
}

/** The copy of one pack's stills. Step 3 swaps this function's body for Claude-written copy. */
export function stillsCopy(i: StillsCopyInput): StillsCopy {
  const company = clean(i.company);
  const f = i.figures;
  const photo = HOOKS[i.photoAngle];
  const car = HOOKS[i.carouselAngle];
  const whose = f.source === 'area' ? `On a typical ${f.bedrooms}-bed` : `On one ${f.bedrooms}-bed`;
  const about = f.source === 'area' ? 'about ' : '';
  const what = f.basis === 'take-home' ? '*take-home*' : '*income after costs*';
  const who = f.source === 'area' ? 'local reports put' : 'the report put';
  const compare = f.left
    ? `${whose}, ${who} the ${what} at ${formatPounds(f.right.amount)} a month, against ${formatPounds(f.left.amount)} in rent from a tenant.`
    : `${whose}, ${who} the ${what} at ${about}${formatPounds(f.right.amount)} a month.`;
  const costs = f.breakdown.rows.filter((r) => r.kind === 'cost').map((r) => (r.label === 'Cleaning and laundry' ? 'cleaning' : r.label.toLowerCase()));
  const costList = costs.length > 1 ? `${costs.slice(0, -1).join(', ')} and ${costs[costs.length - 1]}` : costs[0] ?? 'every cost';
  const where = i.route === 'leaddb' && i.coverage ? ` ${shortInPhrase(i.coverage)}` : '';
  const offer = i.route === 'leaddb' ? `${company} manages short lets${where}, and you *stay the owner*.` : `${company} runs it all for you, and you *stay the owner*.`;
  return {
    photo_compare: { hook: photo.hook, sub: [photo.sub], benefits: ['No tenancy to get stuck in', 'You stay the owner'], cta: CTA_LINE, cta_sub: 'Free, in about a minute.' },
    photo_breakdown: { hook: 'Every cost, *shown*', sub: [], cta: CTA_LINE, cta_sub: 'Free, in about a minute.' },
    carousel: [
      { lines: [...car.card1], object: car.object },
      { lines: [compare], object: 'compare' },
      { lines: [`Every cost is *taken off* first: ${costList}.`], object: 'breakdown' },
      { lines: ['Your free report shows the *whole picture* before you decide.'], object: 'report' },
      { lines: [offer], object: 'offer' },
    ],
    report_items: [...STILLS_REPORT_ITEMS],
  };
}

/** Every line the stills draw from the copy (for the gate's text checks and the knowledge of what an ad says). */
export function copyLines(c: StillsCopy): string[] {
  return [
    c.photo_compare.hook,
    ...c.photo_compare.sub,
    ...c.photo_compare.benefits,
    c.photo_compare.cta,
    c.photo_compare.cta_sub,
    c.photo_breakdown.hook,
    ...c.photo_breakdown.sub,
    ...c.carousel.flatMap((x) => x.lines),
    ...c.report_items,
  ].map(clean);
}

// ── 30 Nov 2026: the stills of a pack whose ads each tell their own angle ──

/**
 * The words of ONE ad's stills (the photo ad's two pictures, or the five-card carousel) from its own angle card
 * (angle-cards.ts) and its own telling of the example. The other ad's keys are filled too (the brief's shape is fixed),
 * from the same card, and never drawn.
 *
 * The carousel tells the angle in five cards, the middle two from the telling:
 *   1 the angle's own hook and picture   2-3 the example, told the angle's way   4 what the report shows, in the angle's
 *   words   5 the offer and "you stay the owner"
 */
export type StoryStillsInput = {
  route: 'academy' | 'leaddb';
  company: string;
  coverage: Coverage | null;
  figures: StillsFigures;
  card: AngleCard;
  /** The telling the figures can really show (stills-figures.ts usableTelling). */
  telling: Telling;
  /** The photo ad's second picture (pack-plan.ts PHOTO_LAYOUTS_BY_TELLING). */
  secondLayout: PhotoLayout;
};

const SECOND_HOOK: Record<PhotoLayout, string> = {
  photo_compare: 'Side by side, *after costs*',
  photo_breakdown: 'Every cost, *shown*',
  photo_big: 'What it could *take home*',
  photo_ledger: 'Every cost, *taken off*',
  photo_year: 'Across the *whole year*',
  kit_big0: 'Right now it is earning *nothing*',
  kit_big: 'What it could *take home*',
  kit_bigq: 'Even in the *quietest month*',
  kit_ledger: 'Every cost, *taken off*',
  kit_race: 'Side by side, *after costs*',
  kit_bars: 'See what yours could *take home*',
};

export function storyStillsCopy(i: StoryStillsInput): StillsCopy {
  const company = clean(i.company);
  const f = i.figures;
  const c = i.card;
  const what = f.basis === 'take-home' ? '*take-home*' : '*income after costs*';
  const whose = `On one ${f.bedrooms}-bed`;
  const compare = f.left
    ? `${whose}, the report put the ${what} at ${formatPounds(f.right.amount)} a month, against ${formatPounds(f.left.amount)} in rent from a tenant.`
    : `${whose}, the report put the ${what} at ${formatPounds(f.right.amount)} a month.`;
  const costs = f.breakdown.rows.filter((r) => r.kind === 'cost').map((r) => (r.label === 'Cleaning and laundry' ? 'cleaning' : r.label.toLowerCase()));
  const costList = costs.length > 1 ? `${costs.slice(0, -1).join(', ')} and ${costs[costs.length - 1]}` : costs[0] ?? 'every cost';
  const costLine = `Every cost is *taken off* first: ${costList}.`;
  const emptyLine = "Left empty, it brings in *nothing*.";
  const quietLine = f.quiet ? `${whose}, even the *quietest month* came to ${formatPounds(f.quiet.amount)} after costs.` : compare;
  const yearLine = 'Bookings rise and fall *through the year*, and the report shows every month.';
  const bigLine = `${whose}, the report put the ${what} at ${formatPounds(f.big.amount)} a month.`;
  // 1 Dec 2026: the middle two cards are the kit's own frames (the bar race, B008's receipt, B002's one big number), each
  // carrying its own figures; the line kept with each is what a screen reader and the gate read beside it.
  const middle: Record<Telling, [{ lines: string[]; object: StillsObject }, { lines: string[]; object: StillsObject }]> = {
    compare: [f.left ? { lines: [compare], object: 'race' } : { lines: [bigLine], object: 'bignum' }, { lines: [costLine], object: 'ledger' }],
    empty: [{ lines: [emptyLine], object: 'big0' }, { lines: [bigLine], object: 'bignum' }],
    ledger: [{ lines: [costLine], object: 'ledger' }, f.left ? { lines: [compare], object: 'race' } : { lines: [bigLine], object: 'bignum' }],
    quietest: [{ lines: [quietLine], object: f.quiet ? 'bigq' : 'bignum' }, f.bars ? { lines: [yearLine], object: 'year' } : { lines: [costLine], object: 'ledger' }],
    year: [f.bars ? { lines: [yearLine], object: 'year' } : { lines: [bigLine], object: 'bignum' }, f.left ? { lines: [compare], object: 'race' } : { lines: [costLine], object: 'ledger' }],
    big: [{ lines: [bigLine], object: 'bignum' }, { lines: [costLine], object: 'ledger' }],
  };
  // The first card's picture: the angle's own, unless it needs a figure the example does not have.
  const firstObject: StillsObject = (c.stills.object === 'quiet' && !f.quiet) || (c.stills.object === 'year' && !f.bars) ? 'big' : c.stills.object;
  const where = i.route === 'leaddb' && i.coverage ? ` ${shortInPhrase(i.coverage)}` : '';
  const offer = i.route === 'leaddb' ? `${company} manages short lets${where}, and you *stay the owner*.` : `${company} runs it all for you, and you *stay the owner*.`;
  const [m2, m3] = middle[i.telling];
  return {
    photo_compare: { hook: c.stills.hook, sub: [c.stills.sub], benefits: [...c.stills.benefits], cta: CTA_LINE, cta_sub: 'Free, in about a minute.' },
    photo_breakdown: { hook: SECOND_HOOK[i.secondLayout], sub: [], cta: CTA_LINE, cta_sub: 'Free, in about a minute.' },
    // 1 Dec 2026: the kit's carousel shape: the hook on Anton bars (the bold notice look), the example told twice in the
    // kit's frames, what the report shows, and the CTA on bars.
    carousel: [
      { lines: [c.stills.card1[0]], object: 'hookbars' },
      m2,
      m3,
      { lines: [c.stills.card4], object: firstObject === 'away' || firstObject === 'tenancy' || firstObject === 'rules' ? firstObject : 'report' },
      { lines: [offer], object: 'ctabars' },
    ],
    report_items: [...STILLS_REPORT_ITEMS],
  };
}
