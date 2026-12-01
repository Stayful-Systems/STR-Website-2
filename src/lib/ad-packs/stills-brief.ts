/**
 * Ad engine v2 (step 1): brief.json version 3 for ad-render/v2/stills.py, and its manifest read back. Pure.
 *
 * WHAT GOES WHERE (one engine for both routes, ad_packs.route 'academy' | 'leaddb'):
 *   17 ad   card 1 = photo ad 1 (the two-card comparison), card 2 = photo ad 2 (the big number over the breakdown),
 *           each at 1:1, 4:5 and 9:16                                       17-card1-1x1.png ... 17-card2-9x16.png
 *   3a ad   the five-card carousel, 1:1                                    3a-card1-1x1.png ... 3a-card5-1x1.png
 *   5b ad   unchanged (its video)
 * The names follow the image ads' pattern (view.ts groupCardFiles), and the files are stored under `v<n>/stills/` so
 * the earlier cards of the same version are never overwritten: when the gate refuses the stills, the earlier cards stay.
 *
 * The brief is a closed field set; ad-render/v2/brief.py refuses anything else. A test pins that a brief built here
 * passes the Python validator.
 */
import type { Angle } from './codes.ts';
import type { StillsCopy } from './stills-copy.ts';
import { EMPTY_CARD, type StillsFigures } from './stills-figures.ts';
import type { Telling } from './angle-cards.ts';
import type { StillsLook } from './pack-plan.ts';
import { EXAMPLE_STAMP } from './ld-angles.ts';

export const STILLS_BRIEF_PATH = 'stills-brief.json';
export const STILLS_OUT_DIR = 'out/stills';
export const STILLS_MANIFEST_PATH = `${STILLS_OUT_DIR}/stills.json`;
export const STILLS_LOGO_BASE = 'assets/logo';

/** The renderer files the stills step uploads into the sandbox. */
export const STILLS_RENDERER_FILES = [
  'v2/stills.py',
  'v2/brief.py',
  'v2/layouts.py',
  'v2/kit.py',
  'v2/palette.py',
  'v2/kitdesigns.py',
  'requirements.txt',
  'fonts/InterDisplay-Medium.ttf',
  'fonts/InterDisplay-SemiBold.ttf',
  'fonts/InterDisplay-Bold.ttf',
  'fonts/InstrumentSerif-Italic.ttf',
  'fonts/Anton-Regular.ttf',
  'fonts/Archivo-SemiBold.ttf',
  'fonts/Archivo-Medium.ttf',
  'fonts/OFL.txt',
] as const;

export type StillsLayout =
  | 'photo_compare'
  | 'photo_breakdown'
  | 'photo_big'
  | 'photo_ledger'
  | 'photo_year'
  // 1 Dec 2026: the kit's own frames (ad-render/v2/kitdesigns.py)
  | 'kit_big0'
  | 'kit_big'
  | 'kit_bigq'
  | 'kit_ledger'
  | 'kit_race'
  | 'kit_bars'
  | 'carousel_1'
  | 'carousel_2'
  | 'carousel_3'
  | 'carousel_4'
  | 'carousel_5';
export type StillsSize = '1x1' | '4x5' | '9x16';
export const STILLS_SIZE_PX: Record<StillsSize, { width: number; height: number }> = {
  '1x1': { width: 1080, height: 1080 },
  '4x5': { width: 1080, height: 1350 },
  '9x16': { width: 1080, height: 1920 },
};

/**
 * One picture to draw. 30 Nov 2026 (three different angles): `look` (palette.py theme), `telling` (which example figures the
 * layout draws: the empty card, the quietest month) and `copy` (which of the two photo copies it uses) are per picture, so
 * the photo ad and the carousel of one brief each have their own. Absent: the paper look, the plain figures, the layout's
 * own copy (a brief made before is drawn exactly as before).
 */
export type StillsOutput = { layout: StillsLayout; size: StillsSize; file: string; angle: Angle; look?: StillsLook; telling?: Telling; copy?: 'photo_compare' | 'photo_breakdown' };

/** The pictures a pack's stills render makes, and the ad each belongs to. */
export function stillsPlan(): StillsOutput[] {
  const out: StillsOutput[] = [];
  for (const size of ['1x1', '4x5', '9x16'] as const) out.push({ layout: 'photo_compare', size, file: `17-card1-${size}.png`, angle: '17' });
  for (const size of ['1x1', '4x5', '9x16'] as const) out.push({ layout: 'photo_breakdown', size, file: `17-card2-${size}.png`, angle: '17' });
  for (let n = 1; n <= 5; n++) out.push({ layout: `carousel_${n}` as StillsLayout, size: '1x1', file: `3a-card${n}-1x1.png`, angle: '3a' });
  return out;
}

/**
 * 30 Nov 2026: the pictures of a pack whose ads each tell their own angle. The photo ad (17's place) gets its two layouts
 * (pack-plan.ts, from its telling) at 1:1, 4:5 and 9:16 in its look; the carousel (3a's place) its five cards in its look.
 * The file names are the same as stillsPlan's, so the screen and the downloads read them the same way.
 */
export function storyStillsPlan(p: { photo: { layouts: readonly StillsLayout[]; look: StillsLook; telling: Telling }; carousel: { look: StillsLook; telling: Telling } }): StillsOutput[] {
  const out: StillsOutput[] = [];
  p.photo.layouts.slice(0, 2).forEach((layout, k) => {
    for (const size of ['1x1', '4x5', '9x16'] as const)
      out.push({ layout, size, file: `17-card${k + 1}-${size}.png`, angle: '17', look: p.photo.look, telling: p.photo.telling, copy: k === 0 ? 'photo_compare' : 'photo_breakdown' });
  });
  for (let n = 1; n <= 5; n++) out.push({ layout: `carousel_${n}` as StillsLayout, size: '1x1', file: `3a-card${n}-1x1.png`, angle: '3a', look: p.carousel.look, telling: p.carousel.telling });
  return out;
}

/** Where a still is stored: `<owner>/<pack>/v<n>/stills/<file>`. */
export function stillsPath(ownerId: string, packId: string, version: number, file: string): string {
  return `${ownerId}/${packId}/v${version}/stills/${file}`;
}

export type StillsBrief = {
  version: 3;
  /** 1 Dec 2026: `photo`, optional, the photo for the kit's photo-led frames (assets/photo): the customer's own, else the library's. */
  brand: { company: string; colour: string; logo: string | null; photo?: string | null };
  label: string;
  stamp: string;
  figures: {
    left: StillsFigures['left'];
    right: StillsFigures['right'];
    big: StillsFigures['big'];
    breakdown: StillsFigures['breakdown'];
    bars: number[] | null;
    /** 30 Nov 2026, optional: the quietest month's take-home, and the `empty` telling's white card. */
    quiet?: NonNullable<StillsFigures['quiet']>;
    empty?: StillsFigures['right'];
  };
  copy: StillsCopy;
  outputs: { layout: StillsLayout; size: StillsSize; file: string; look?: StillsLook; telling?: Telling; copy?: 'photo_compare' | 'photo_breakdown' }[];
  out_dir: string;
};

export function buildStillsBrief(i: { company: string; colour: string; logo: string | null; photo?: string | null; figures: StillsFigures; copy: StillsCopy; outputs?: StillsOutput[]; empty?: boolean }): StillsBrief {
  const f = i.figures;
  const extra = { ...(f.quiet ? { quiet: f.quiet } : {}), ...(i.empty ? { empty: EMPTY_CARD } : {}) };
  return {
    version: 3,
    brand: { company: String(i.company ?? '').replace(/\s+/g, ' ').replace(/\*/g, '').trim(), colour: i.colour, logo: i.logo, ...(i.photo ? { photo: i.photo } : {}) },
    label: f.label,
    // The area figure (Academy) is an average of reports, not one report: its tag says only "Example".
    stamp: f.source === 'area' ? 'Example' : EXAMPLE_STAMP,
    figures: { left: f.left, right: f.right, big: f.big, breakdown: f.breakdown, bars: f.bars, ...extra },
    copy: i.copy,
    outputs: (i.outputs ?? stillsPlan()).map((o) => ({ layout: o.layout, size: o.size, file: o.file, ...(o.look ? { look: o.look } : {}), ...(o.telling ? { telling: o.telling } : {}), ...(o.copy ? { copy: o.copy } : {}) })),
    out_dir: STILLS_OUT_DIR,
  };
}

const HEX = /^#[0-9A-Fa-f]{6}$/;
const okLine = (s: unknown, max = 160) => typeof s === 'string' && s.trim().length >= 1 && s.trim().length <= max && (s.split('*').length === 1 || s.split('*').length === 3);
const whole = (n: unknown, min = 1) => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= 10_000_000;

/** Why a brief would be refused (codes only), or []: the same rules as ad-render/v2/brief.py, checked before any sandbox. */
export function stillsBriefProblems(b: StillsBrief): string[] {
  const p: string[] = [];
  if (!okLine(b.brand.company, 80) || b.brand.company.includes('*')) p.push('company');
  if (!HEX.test(b.brand.colour)) p.push('colour');
  if (b.brand.logo !== null && (b.brand.logo.startsWith('/') || b.brand.logo.includes('..'))) p.push('logo');
  if (!okLine(b.label, 120)) p.push('label');
  const cards = [b.figures.right, ...(b.figures.left ? [b.figures.left] : [])];
  if (cards.some((c) => !whole(c.amount) || !okLine(c.title, 40) || !okLine(c.sub, 60))) p.push('cards');
  if (!whole(b.figures.big.amount)) p.push('big');
  const rows = b.figures.breakdown.rows;
  if (rows.length < 2 || rows.length > 6 || rows.some((r, k) => !whole(r.amount, 0) || !okLine(r.label, 36) || (r.kind === 'total') !== (k === rows.length - 1))) p.push('rows');
  if (b.figures.bars !== null && (b.figures.bars.length !== 12 || b.figures.bars.some((v) => !(v >= 0 && v <= 1)))) p.push('bars');
  if (b.figures.quiet && (!whole(b.figures.quiet.amount) || !okLine(b.figures.quiet.unit, 30) || !okLine(b.figures.quiet.caption, 60))) p.push('quiet');
  if (b.figures.empty && (b.figures.empty.amount !== 0 || !okLine(b.figures.empty.title, 40) || !okLine(b.figures.empty.sub, 60))) p.push('empty');
  if (b.outputs.some((o) => (o.telling === 'quietest' && !b.figures.quiet) || (o.telling === 'empty' && !b.figures.empty) || (o.layout === 'kit_big0' && !b.figures.empty) || (o.layout === 'photo_year' && b.figures.bars === null))) p.push('outputs');
  if (b.brand.photo && (b.brand.photo.startsWith('/') || b.brand.photo.includes('..'))) p.push('photo');
  const c = b.copy;
  if (!okLine(c.photo_compare.hook, 60) || !okLine(c.photo_breakdown.hook, 60) || !okLine(c.photo_compare.cta, 40) || !okLine(c.photo_compare.cta_sub, 80)) p.push('copy');
  if (c.carousel.length !== 5 || c.carousel.some((x) => x.lines.length < 1 || x.lines.length > 3 || x.lines.some((l) => !okLine(l)))) p.push('carousel');
  if (c.report_items.length < 2 || c.report_items.length > 4) p.push('report_items');
  return p;
}

export type StillsText = { text: string; role: 'headline' | 'read' | 'label' | 'small'; px: number; box: [number, number, number, number] };
export type StillsFile = { file: string; layout: string; size: StillsSize; width: number; height: number; texts: StillsText[]; minPx: number; insideSafe: boolean };

/** stills.json as written by ad-render/v2/stills.py, or null when it is not that shape. */
export function parseStillsManifest(bytes: Uint8Array | null): StillsFile[] | null {
  if (!bytes) return null;
  try {
    const j = JSON.parse(new TextDecoder().decode(bytes)) as { version?: unknown; files?: unknown };
    if (j.version !== 3 || !Array.isArray(j.files)) return null;
    const roles = new Set(['headline', 'read', 'label', 'small']);
    return (j.files as Record<string, unknown>[]).map((f) => ({
      file: String(f.file ?? ''),
      layout: String(f.layout ?? ''),
      size: (['1x1', '4x5', '9x16'].includes(f.size as string) ? f.size : '1x1') as StillsSize,
      width: Number(f.width) || 0,
      height: Number(f.height) || 0,
      texts: (Array.isArray(f.texts) ? (f.texts as Record<string, unknown>[]) : []).map((t) => ({
        text: String(t.text ?? ''),
        role: (roles.has(t.role as string) ? t.role : 'small') as StillsText['role'],
        px: Number(t.px) || 0,
        box: (Array.isArray(t.box) && t.box.length === 4 ? t.box.map(Number) : [0, 0, 0, 0]) as StillsText['box'],
      })),
      minPx: Number(f.min_px) || 0,
      insideSafe: f.inside_safe === true,
    }));
  } catch {
    return null;
  }
}
