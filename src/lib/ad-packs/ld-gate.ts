/**
 * Batch 55 step 5 (Phase 2, 55c A5): the gate a LEAD DATABASE pack passes before the customer sees it.
 *
 * runChecks (checks.ts) calls ldGateChecks only when its input carries `ld` (the lead database route). The Academy
 * route never passes it, so its checks are byte-identical to before.
 *
 *   ld_format    the three ads have three different formats
 *   ld_message   no copy line and no on-screen line appears in two ads of the pack (the CTA line excepted)
 *   ld_picture   between the pack's three ads, colour overlap under PICTURE_MAX_OVERLAP and first-frame correlation
 *                under PICTURE_MAX_CORRELATION (a port of the approximate measure in Zac's buyer builds: a 4-bin
 *                per channel colour histogram and a small grey thumbnail). Run where the pictures exist: the render
 *                step (mergeLdPictureChecks), not at generation (the videos are made afterwards)
 *   ld_facts     every copy, on-screen and spoken line passes the customer's facts list (facts.ts)
 *   ld_offer     every primary text names the audience, the coverage, "free" and "report" in its first 125
 *                characters, with no question mark in its first sentence, and says "you stay the owner". The coverage
 *                (Phase 3) is the word "UK" for a nationwide pack, else the first chosen area (coverage.ts
 *                namesCoverage); without a coverage, the pack's one area as before
 *
 *   ld_fresh_vs_last  (Batch 68, Phase 3) each ad's first frame against the SAME ad (same angle) in the customer's previous
 *                     set, with the same two limits as ld_picture. Run in the render step beside ld_picture. No previous set,
 *                     or a previous ad without a stored measure: it passes. See freshVsLastFailures.
 *
 *   ld_angles   (30 Nov 2026, three different angles) a pack whose ads carry the ad kit's attributes (pack-plan.ts) is run
 *               through the kit's difference rules (difference.ts): a hard stop between two ads of the pack (same angle,
 *               persona and format; same voice; same look, layout and opening shot) fails; against the customer's last set
 *               every finding is a warning (ldAngleWarnings), never a failure. Packs made before carry no attributes and
 *               pass.
 *
 * SAME AREA (55c A5): chooseLook picks the base (cream or white) and the frame-one wording (a or b) so the pack never
 * starts like the latest pack of ANOTHER customer with the same main area. It is free: no new voice, no new report,
 * and it never uses up the customer's round. Phase 3: "the same main area" is keyed by coverage.ts lookKey: every
 * nationwide pack shares one pool (UK_LOOK_KEY), and an areas pack is keyed by its first chosen area's figure key.
 *
 * Pure: no network, no database, no server-only.
 */
import type { Angle } from './codes.ts';
import { isAdFormat, type AdFormat } from './concepts.ts';
import { checkLineAgainstFacts, type AdFacts } from './facts.ts';
import { CTA_LINE, LOOK_BASES, nextFrame, type Look, type HookVariant } from './ld-angles.ts';
import { firstSentence, AD_LIMITS } from './limits.ts';
import { namesCoverage, type Coverage } from './coverage.ts';
import { evaluate, packDifferences, type AdAttributes } from './difference.ts';

export const LD_CHECK_IDS = ['ld_format', 'ld_message', 'ld_picture', 'ld_facts', 'ld_offer', 'ld_fresh_vs_last', 'ld_angles'] as const;
export type LdCheckId = (typeof LD_CHECK_IDS)[number];
export const LD_CHECK_LABELS: Record<LdCheckId, string> = {
  ld_format: 'Three different kinds of ad',
  ld_message: 'Each ad says its own thing',
  ld_picture: 'The three ads look different',
  ld_facts: 'Every line is true for you',
  ld_offer: 'The free report comes first',
  ld_fresh_vs_last: 'Each ad looks new next to your last set',
  ld_angles: 'Three different angles, each new to you',
};

/**
 * Real-render check (Batch 68, Phase 3b; demo brand, the real renderers, `npx tsx scripts/measure-ad-frames.ts`; the pipeline's own
 * measure, colour overlap / first-frame correlation, limits below). Phase 3a measured 5b/17 at 93/90 and the same ad in the other
 * base and hook at 98 to 100 / 99 to 100. Phase 3b gave each video its own frame-one layout and colour mass and each ad two frame
 * variants (Look.frame, flipped by every new set). Every base (cream, white) and variant (a, b) measured:
 *   within a set     5b/17  72.3 to 74.6 / 50.4 to 64.5     5b/3a  32.6 to 73.3 / 34.9 to 45.1     3a/17  33.5 to 76.7 / 38.1 to 44.6
 *   a against b      5b 73.3 / 45.3     3a 36.1 / 31.1     17 78.5 / 63.0
 *   set after set    5b 73.5 / 44.1     3a 36.1 / 30.7     17 78.9 / 61.9   (cream/a to white/b, and white/a to cream/b)
 * Worst of all: colour 78.9, layout 64.5. The limits are NOT loosened. The room is thin on colour because every video frame is half
 * bare base by design (content only between y 270 and 1250), so two video frames always share about 70 points; keep a new
 * frame-one layout in its own colour bin (dark, shaded page, bright page) and re-run the script.
 */
export const PICTURE_MAX_OVERLAP = 80;
export const PICTURE_MAX_CORRELATION = 70;
/** 4 bins per channel: 64 colour bins. */
export const HIST_BINS = 64;
/** The first-frame thumbnail is THUMB x THUMB grey values. */
export const THUMB = 32;

export type PictureStats = { hist: number[]; thumb: number[] };

export type LdGateAd = {
  angle: Angle;
  format: AdFormat | null | undefined;
  texts: { primary: string[]; headlines: string[]; descriptions: string[] };
  /** Frame one, the scene lines and the CTA. */
  screenLines: string[];
  /** The voiceover lines, for a video. */
  script?: string[] | null;
  picture?: PictureStats | null;
  /** 30 Nov 2026: the ad kit's attributes (pack-plan.ts), on a pack whose ads each tell their own angle. */
  attributes?: AdAttributes | null;
};

export type LdGateInput = {
  ads: LdGateAd[];
  facts: AdFacts;
  /** The pack's main area (the offer check looks for it when there is no coverage). */
  areaLabel: string;
  /** Phase 3: the pack's coverage. When set, the offer check looks for "UK" or the first chosen area instead. */
  coverage?: Coverage;
  /** Run the picture check (only when every ad has its picture stats). */
  pictures?: boolean;
  /** 30 Nov 2026: the attributes of the customer's last set (for ld_angles warnings). */
  previous?: readonly { slot: Angle; attributes: AdAttributes }[];
};

export type LdFailure = { check: LdCheckId; rule: string; where: string; detail: string };

// ── The picture measure ──

/** A 64-bin colour histogram from RGB(A) pixels (4 bins per channel), normalised to sum 1. */
export function colourHistogram(pixels: Uint8Array | number[], channels: 3 | 4): number[] {
  const h = new Array<number>(HIST_BINS).fill(0);
  let n = 0;
  for (let i = 0; i + 2 < pixels.length; i += channels) {
    const r = Math.min(3, Math.floor(Number(pixels[i]) / 64));
    const g = Math.min(3, Math.floor(Number(pixels[i + 1]) / 64));
    const b = Math.min(3, Math.floor(Number(pixels[i + 2]) / 64));
    h[r * 16 + g * 4 + b]++;
    n++;
  }
  return n === 0 ? h : h.map((v) => v / n);
}

/** Histogram overlap (intersection) as a percent 0 to 100. */
export function histogramOverlap(a: readonly number[], b: readonly number[]): number {
  if (a.length !== HIST_BINS || b.length !== HIST_BINS) return 0;
  let s = 0;
  for (let i = 0; i < HIST_BINS; i++) s += Math.min(a[i], b[i]);
  return Math.round(Math.max(0, Math.min(1, s)) * 1000) / 10;
}

/** Pearson correlation of two grey thumbnails as a percent (negative read as 0). Flat images correlate 100 with each other. */
export function frameCorrelation(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  if (da === 0 && db === 0) return Math.abs(ma - mb) < 1 ? 100 : 0;
  if (da === 0 || db === 0) return 0;
  return Math.round(Math.max(0, num / Math.sqrt(da * db)) * 1000) / 10;
}

export function picturesTooSimilar(a: PictureStats, b: PictureStats): { overlap: number; correlation: number; tooSimilar: boolean } {
  const overlap = histogramOverlap(a.hist, b.hist);
  const correlation = frameCorrelation(a.thumb, b.thumb);
  return { overlap, correlation, tooSimilar: overlap >= PICTURE_MAX_OVERLAP || correlation >= PICTURE_MAX_CORRELATION };
}

// ── Same area ──

/**
 * The look for a new pack, given the looks of the latest packs of OTHER customers with the same main area. The first
 * look nobody else in the area is using, in the order cream/a, white/b, white/a, cream/b; when all four are taken, the
 * one used least. Deterministic, so a regenerate with the same neighbours keeps its look.
 *
 * Batch 68 (Phase 3): `previous` is the customer's OWN last look. A new set must change the base AND the hook line, so only
 * the look that differs from it in both is a candidate (with four looks, exactly one); the area rule then has no say.
 * Every ad of the set therefore changes two things (base, hook), and each video a third (its voice, voice-pick.ts).
 *
 * Batch 68 (Phase 3b): the look also carries the set's frame variant ('a' or 'b': the layout of every ad's first frame). A new
 * set uses the one the customer's last set did not (nextFrame); the first set uses 'a'. The base and hook choice is untouched.
 */
export function chooseLook(others: readonly Look[], previous?: Look | null): { look: Look; switched: boolean } {
  const order: Look[] = [
    { base: LOOK_BASES[0], hook: 'a' },
    { base: LOOK_BASES[1], hook: 'b' },
    { base: LOOK_BASES[1], hook: 'a' },
    { base: LOOK_BASES[0], hook: 'b' },
  ];
  const key = (l: Look) => `${l.base}/${l.hook}`;
  const counts = new Map<string, number>();
  for (const o of others) counts.set(key(o), (counts.get(key(o)) ?? 0) + 1);
  const candidates = previous ? order.filter((l) => changesBoth(previous, l)) : order;
  const free = candidates.find((l) => !counts.has(key(l)));
  const look = free ?? [...candidates].sort((x, y) => (counts.get(key(x)) ?? 0) - (counts.get(key(y)) ?? 0))[0];
  return { look: { ...look, frame: nextFrame(previous) }, switched: key(look) !== key(order[0]) };
}

/** True when `next` differs from `prev` in both the base and the hook line variant. */
export function changesBoth(prev: Look, next: Look): boolean {
  return prev.base !== next.base && prev.hook !== next.hook;
}

/**
 * How many of the three things a new set changes on one ad: the hook line variant, the base colour and layout, and (a video)
 * its voice. A picture ad has no voice (pass null for either). At least two are needed (Batch 68, Phase 3).
 */
export function dimensionsChanged(prev: { look: Look; voice?: string | null }, next: { look: Look; voice?: string | null }): number {
  let n = 0;
  if (prev.look.hook !== next.look.hook) n++;
  if (prev.look.base !== next.look.base) n++;
  if (prev.voice && next.voice && prev.voice !== next.voice) n++;
  return n;
}

export function isLook(v: unknown): v is Look {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (o.base === 'cream' || o.base === 'white') && (o.hook === ('a' as HookVariant) || o.hook === ('b' as HookVariant)) && (o.frame === undefined || o.frame === 'a' || o.frame === 'b');
}

// ── The gate ──

const norm = (s: string) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[.\s]+$/, '');
const CTA_NORM = norm(CTA_LINE);

function linesOf(ad: LdGateAd): { kind: string; text: string }[] {
  return [
    ...ad.texts.primary.map((text) => ({ kind: 'primary text', text })),
    ...ad.texts.headlines.map((text) => ({ kind: 'headline', text })),
    ...ad.texts.descriptions.map((text) => ({ kind: 'description', text })),
    ...ad.screenLines.map((text) => ({ kind: 'on-screen line', text })),
    ...(ad.script ?? []).map((text) => ({ kind: 'voiceover line', text })),
  ];
}

export function ldGateChecks(input: LdGateInput): LdFailure[] {
  const out: LdFailure[] = [];
  const fail = (check: LdCheckId, rule: string, where: string, detail: string) => out.push({ check, rule, where, detail });
  const ads = Array.isArray(input.ads) ? input.ads : [];

  // Format: three different formats.
  const formats = ads.map((a) => a.format);
  for (const a of ads) if (!isAdFormat(a.format)) fail('ld_format', 'format_missing', `ad ${a.angle}`, 'This ad has no format.');
  if (new Set(formats.filter(isAdFormat)).size !== ads.length || ads.length !== 3) fail('ld_format', 'format_repeated', 'pack', 'Two ads use the same kind of ad. Each of the three must be different.');

  // Message: no line in two ads.
  const owner = new Map<string, Angle>();
  for (const a of ads) {
    const mine = new Set<string>();
    for (const l of linesOf(a)) {
      const k = norm(l.text);
      if (k === '' || k === CTA_NORM || mine.has(k)) continue;
      mine.add(k);
      const first = owner.get(k);
      if (first !== undefined && first !== a.angle) fail('ld_message', 'line_shared', `ad ${a.angle} ${l.kind}`, `The same line is in ad ${first} too. Each ad must say its own thing.`);
      else owner.set(k, a.angle);
    }
  }

  // Facts.
  for (const a of ads) {
    for (const l of linesOf(a)) {
      for (const p of checkLineAgainstFacts(l.text, input.facts)) fail('ld_facts', p.rule, `ad ${a.angle} ${l.kind}`, p.detail);
    }
  }

  // The offer (Zac, 1 Dec 2026: hook first, like the kit). On a pack whose ads tell their own angles (`attributes` set),
  // an ad opens with the landlord's situation, as the kit's approved ads do, and the free income report closes it: every
  // primary text says "free", "report", where (the coverage) and "you stay the owner"; the last frame and the last spoken
  // line end with the CTA. Older packs keep the 55c offer-first rule below, byte for byte.
  const area = String(input.areaLabel ?? '').trim().toLowerCase();
  const coverage = input.coverage;
  const namesWhere = (text: string): boolean => (coverage ? namesCoverage(text, coverage) : !area || text.includes(area));
  for (const a of ads) {
    const hookFirst = Boolean(a.attributes);
    a.texts.primary.forEach((t, i) => {
      const where = `ad ${a.angle} primary text ${i + 1}`;
      const text = String(t ?? '');
      const head = hookFirst ? text.toLowerCase() : text.slice(0, AD_LIMITS.primary.visible).toLowerCase();
      const missing: string[] = [];
      if (!hookFirst && !/\b(?:landlords?|homeowners?)\b/.test(head)) missing.push('who it is for');
      if (!namesWhere(head)) missing.push(coverage?.mode === 'uk' ? 'the UK' : 'the area');
      if (!/\bfree\b/.test(head)) missing.push('"free"');
      if (!/\breport\b/.test(head)) missing.push('"report"');
      if (missing.length > 0) fail('ld_offer', 'offer_late', where, hookFirst ? `It does not say ${missing.join(', ')}.` : `The first lines do not say ${missing.join(', ')}.`);
      if (!hookFirst && firstSentence(text).includes('?')) fail('ld_offer', 'question_first', where, 'It opens with a question. Say the offer first.');
      if (!/\byou stay the owner\b/i.test(text)) fail('ld_offer', 'owner_missing', where, 'It does not say you stay the owner.');
    });
    const frameOne = String(a.screenLines[0] ?? '').toLowerCase();
    if (hookFirst ? frameOne.trim() === '' : !/\bfree\b/.test(frameOne) || !/\breport\b/.test(frameOne) || !namesWhere(frameOne)) fail('ld_offer', 'frame_one', `ad ${a.angle} frame one`, hookFirst ? 'Frame one is empty.' : 'Frame one must name the area and the free report.');
    const last = a.screenLines[a.screenLines.length - 1];
    if (norm(last ?? '') !== CTA_NORM) fail('ld_offer', 'cta_last', `ad ${a.angle} last frame`, `The last frame must say "${CTA_LINE}".`);
    if (a.script && a.script.length > 0) {
      const s0 = a.script[0].toLowerCase();
      const all = a.script.join(' ').toLowerCase();
      if (hookFirst ? !/\bfree\b/.test(all) || !/\breport\b/.test(all) : !/\bfree\b/.test(s0) || !/\breport\b/.test(s0)) fail('ld_offer', 'voice_first', `ad ${a.angle} voiceover`, hookFirst ? 'The voiceover never says the free report.' : 'The first spoken line must say the free report.');
      const lastSpoken = norm(a.script[a.script.length - 1]);
      if (hookFirst ? !lastSpoken.endsWith(CTA_NORM) : lastSpoken !== CTA_NORM) fail('ld_offer', 'voice_last', `ad ${a.angle} voiceover`, `The last spoken line must ${hookFirst ? 'end with' : 'be'} "${CTA_LINE}".`);
    }
  }

  // Angles (30 Nov 2026): the ad kit's hard stops between two ads of the pack.
  const withAttrs = ads.filter((a) => a.attributes);
  if (withAttrs.length === ads.length && ads.length > 0) {
    const r = packDifferences(withAttrs.map((a) => ({ id: `ad ${a.angle}`, attrs: a.attributes as AdAttributes })));
    for (const st of r.stops) fail('ld_angles', st.code, st.ad, `${st.message} Each ad must tell its own angle in its own way.`);
  }

  // Picture.
  if (input.pictures === true) out.push(...ldPictureFailures(ads));
  return out;
}

/** ld_angles against the customer's last set: warnings only (a customer who chose one voice keeps it). */
export function ldAngleWarnings(input: Pick<LdGateInput, 'ads' | 'previous'>): { check: 'ld_angles'; where: string; detail: string }[] {
  const prev = input.previous ?? [];
  if (prev.length === 0) return [];
  const last = prev.map((p) => ({ id: `your last ad ${p.slot}`, attrs: p.attributes }));
  const out: { check: 'ld_angles'; where: string; detail: string }[] = [];
  for (const a of input.ads ?? []) {
    if (!a.attributes) continue;
    const r = evaluate(a.attributes, last);
    for (const d of [...r.stops, ...r.warnings]) out.push({ check: 'ld_angles', where: `ad ${a.angle}`, detail: d.message });
  }
  return out;
}

/** The picture check on its own (the render step runs it once every ad has its first frame). */
export function ldPictureFailures(ads: readonly Pick<LdGateAd, 'angle' | 'picture'>[]): LdFailure[] {
  const out: LdFailure[] = [];
  for (const a of ads) if (!a.picture) out.push({ check: 'ld_picture', rule: 'picture_missing', where: `ad ${a.angle}`, detail: 'The first frame of this ad could not be measured.' });
  for (let i = 0; i < ads.length; i++) {
    for (let j = i + 1; j < ads.length; j++) {
      const a = ads[i];
      const b = ads[j];
      if (!a.picture || !b.picture) continue;
      const m = picturesTooSimilar(a.picture, b.picture);
      if (m.tooSimilar)
        out.push({
          check: 'ld_picture',
          rule: 'picture_similar',
          where: `ads ${a.angle} and ${b.angle}`,
          detail: `These two ads start too much alike (colour ${Math.round(m.overlap)}, layout ${Math.round(m.correlation)}; each must be under ${PICTURE_MAX_OVERLAP} and ${PICTURE_MAX_CORRELATION}).`,
        });
    }
  }
  return out;
}

/**
 * Batch 68 (Phase 3): each ad's first frame against the same ad (same angle) in the customer's previous set, with the same
 * limits as the three-way check (colour overlap under PICTURE_MAX_OVERLAP, thumbnail correlation under PICTURE_MAX_CORRELATION).
 * An ad with no measure now, or no previous measure, passes: nothing to compare. The detail is plain words for the admin.
 */
export function freshVsLastFailures(current: readonly Pick<LdGateAd, 'angle' | 'picture'>[], previous: Partial<Record<Angle, PictureStats | null>> | null | undefined): LdFailure[] {
  const out: LdFailure[] = [];
  if (!previous) return out;
  for (const a of current) {
    const last = previous[a.angle];
    if (!a.picture || !last) continue;
    const m = picturesTooSimilar(a.picture, last);
    if (m.tooSimilar)
      out.push({
        check: 'ld_fresh_vs_last',
        rule: 'fresh_too_close',
        where: `ad ${a.angle}`,
        detail: `This ad starts too much like the same ad in your last set (colour ${Math.round(m.overlap)}, layout ${Math.round(m.correlation)}; each must be under ${PICTURE_MAX_OVERLAP} and ${PICTURE_MAX_CORRELATION}).`,
      });
  }
  return out;
}

/** A stored frame-one measure (ad_pack_ads.frame_one_measure) read back: null unless it is exactly a 64-bin histogram and a 32x32 thumbnail. */
export function parsePictureStats(raw: unknown): PictureStats | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as { hist?: unknown; thumb?: unknown };
  if (!Array.isArray(o.hist) || !Array.isArray(o.thumb) || o.hist.length !== HIST_BINS || o.thumb.length !== THUMB * THUMB) return null;
  const hist = o.hist.map(Number);
  const thumb = o.thumb.map(Number);
  return hist.every(Number.isFinite) && thumb.every(Number.isFinite) ? { hist, thumb } : null;
}
