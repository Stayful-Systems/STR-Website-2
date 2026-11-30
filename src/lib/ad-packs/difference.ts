/**
 * Customer ad packs (Zac, 30 Nov 2026): the "genuinely different" test, ported from the ad kit's
 * tools/studio/difference.py and register/ATTRIBUTES.md (stayful-ads). The kit's rule: a new ad must differ from every
 * other ad (angle, persona, format, look, layout, opening shot, voice), not be a reskin of one.
 *
 * Eleven dimensions, held in thirteen fields (hook = hook_type + hook_idea; pacing = pacing_band + cuts_per_10s):
 *   concept  angle, persona, message, format, hook
 *   visual   look, colour, layout, opening_shot, pacing
 *   voice    (in neither group)
 *
 * HARD STOPS (any one, against any compared ad):
 *   same_concept   the same angle, persona and format
 *   same_voice     the same voice (skipped when either ad has none: a still ad)
 *   reskin         the same look, layout and opening shot
 * WARNINGS: fewer than 5 of the 11 differ, fewer than 2 concept ones, fewer than 2 visual ones.
 * `unknown` never counts as different ("possibly same"): a rule whose keys are all same-or-unknown is a warning.
 * Hook: a different known type is different; otherwise the word sets of the two hook ideas, Jaccard >= 0.5 is the same.
 * Pacing: a different band is different; in one band, more than 2 cuts per 10 s apart is different.
 *
 * Pure: no network, no database, no server-only.
 */

export const MIN_DIFFERENT_DIMENSIONS = 5;
export const MIN_CONCEPT = 2;
export const MIN_VISUAL = 2;
export const HOOK_IDEA_SAME_JACCARD = 0.5;
export const PACING_CUTS_TOLERANCE = 2;

export const CONCEPT_DIMENSIONS = ['angle', 'persona', 'message', 'format', 'hook'] as const;
export const VISUAL_DIMENSIONS = ['look', 'colour', 'layout', 'opening_shot', 'pacing'] as const;
export const DIMENSIONS = [...CONCEPT_DIMENSIONS, ...VISUAL_DIMENSIONS, 'voice'] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const UNKNOWN = 'unknown';

/** One ad's attributes (ATTRIBUTES.md). Strings; `unknown` where not known; voice `none` for a still ad. */
export type AdAttributes = {
  angle: string;
  persona: string;
  message: string;
  format: string;
  hook_type: string;
  hook_idea: string;
  look: string;
  colour: string;
  layout: string;
  opening_shot: string;
  pacing_band: string;
  cuts_per_10s: number | typeof UNKNOWN;
  voice: string;
};

export const RULES: Record<'same_concept' | 'same_voice' | 'reskin', readonly Dimension[]> = {
  same_concept: ['angle', 'persona', 'format'],
  same_voice: ['voice'],
  reskin: ['look', 'layout', 'opening_shot'],
};
export type RuleCode = keyof typeof RULES;

export type DimState = 'same' | 'different' | 'possibly_same';

/** The voice as the kit's voices.csv writes it: the text before " - ", lower case. */
export function voiceKey(name: string): string {
  return String(name ?? '')
    .trim()
    .split(/\s+[-–—]\s+/)[0]
    .trim()
    .toLowerCase();
}

function words(text: string): Set<string> {
  return new Set(String(text ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? []);
}

export function compareDimension(dim: Dimension, a: AdAttributes, b: AdAttributes): DimState {
  if (dim === 'hook') {
    if (a.hook_type !== UNKNOWN && b.hook_type !== UNKNOWN && a.hook_type !== b.hook_type) return 'different';
    if (a.hook_type === UNKNOWN || b.hook_type === UNKNOWN || a.hook_idea === UNKNOWN || b.hook_idea === UNKNOWN) return 'possibly_same';
    const wa = words(a.hook_idea);
    const wb = words(b.hook_idea);
    if (wa.size === 0 || wb.size === 0) return 'possibly_same';
    let inter = 0;
    for (const w of wa) if (wb.has(w)) inter++;
    const union = new Set([...wa, ...wb]).size;
    return inter / union >= HOOK_IDEA_SAME_JACCARD ? 'same' : 'different';
  }
  if (dim === 'pacing') {
    if (a.pacing_band === UNKNOWN || b.pacing_band === UNKNOWN) return 'possibly_same';
    if (a.pacing_band !== b.pacing_band) return 'different';
    if (a.cuts_per_10s !== UNKNOWN && b.cuts_per_10s !== UNKNOWN && Math.abs(a.cuts_per_10s - b.cuts_per_10s) > PACING_CUTS_TOLERANCE) return 'different';
    return 'same';
  }
  if (dim === 'voice') {
    const va = voiceKey(a.voice);
    const vb = voiceKey(b.voice);
    if (va === UNKNOWN || vb === UNKNOWN) return 'possibly_same';
    return va === vb ? 'same' : 'different';
  }
  const va = a[dim];
  const vb = b[dim];
  if (va === UNKNOWN || vb === UNKNOWN) return 'possibly_same';
  return va === vb ? 'same' : 'different';
}

export function compareAds(a: AdAttributes, b: AdAttributes): Record<Dimension, DimState> {
  const out = {} as Record<Dimension, DimState>;
  for (const d of DIMENSIONS) out[d] = compareDimension(d, a, b);
  return out;
}

export function counts(dims: Record<Dimension, DimState>): { different: number; concept: number; visual: number } {
  return {
    different: DIMENSIONS.filter((d) => dims[d] === 'different').length,
    concept: CONCEPT_DIMENSIONS.filter((d) => dims[d] === 'different').length,
    visual: VISUAL_DIMENSIONS.filter((d) => dims[d] === 'different').length,
  };
}

function ruleState(rule: RuleCode, dims: Record<Dimension, DimState>, a: AdAttributes, b: AdAttributes): 'stop' | 'possible' | null {
  if (rule === 'same_voice' && (voiceKey(a.voice) === 'none' || voiceKey(b.voice) === 'none')) return null;
  const states = RULES[rule].map((k) => dims[k]);
  if (states.every((s) => s === 'same')) return 'stop';
  if (states.every((s) => s === 'same' || s === 'possibly_same')) return 'possible';
  return null;
}

export type Difference = { code: RuleCode | 'possible_clash' | 'too_few_different' | 'too_few_concept' | 'too_few_visual'; against: string; message: string };

/**
 * One ad's attributes against the compared ads: hard stops and warnings. `against` names each compared ad (an id or a
 * plain label like "your video" or "your last photo ad"); it is put into the messages.
 */
export function evaluate(candidate: AdAttributes, compared: readonly { id: string; attrs: AdAttributes }[]): { stops: Difference[]; warnings: Difference[] } {
  const stops: Difference[] = [];
  const warnings: Difference[] = [];
  for (const ad of compared) {
    const dims = compareAds(candidate, ad.attrs);
    for (const rule of Object.keys(RULES) as RuleCode[]) {
      const hit = ruleState(rule, dims, candidate, ad.attrs);
      if (hit === 'stop') {
        const message =
          rule === 'same_concept'
            ? `Same angle, persona and format as ${ad.id}.`
            : rule === 'same_voice'
              ? `Same voice as ${ad.id}.`
              : `Same look, layout and opening shot as ${ad.id}.`;
        stops.push({ code: rule, against: ad.id, message });
      } else if (hit === 'possible') {
        warnings.push({ code: 'possible_clash', against: ad.id, message: `May match ${ad.id} on ${RULES[rule].join(', ')}: one of them is not known.` });
      }
    }
    const c = counts(dims);
    if (c.different < MIN_DIFFERENT_DIMENSIONS) warnings.push({ code: 'too_few_different', against: ad.id, message: `Only ${c.different} of 11 things differ from ${ad.id}; ${MIN_DIFFERENT_DIMENSIONS} are needed.` });
    if (c.concept < MIN_CONCEPT) warnings.push({ code: 'too_few_concept', against: ad.id, message: `Only ${c.concept} of the idea (angle, persona, message, format, hook) differ from ${ad.id}; ${MIN_CONCEPT} are needed.` });
    if (c.visual < MIN_VISUAL) warnings.push({ code: 'too_few_visual', against: ad.id, message: `Only ${c.visual} of the look (look, colour, layout, opening shot, pacing) differ from ${ad.id}; ${MIN_VISUAL} are needed.` });
  }
  return { stops, warnings };
}

/** Every ad of a pack against the others: the hard stops and warnings, each named by the ad's id. */
export function packDifferences(ads: readonly { id: string; attrs: AdAttributes }[]): { stops: (Difference & { ad: string })[]; warnings: (Difference & { ad: string })[] } {
  const stops: (Difference & { ad: string })[] = [];
  const warnings: (Difference & { ad: string })[] = [];
  for (let i = 0; i < ads.length; i++) {
    const others = ads.slice(i + 1);
    const r = evaluate(ads[i].attrs, others);
    stops.push(...r.stops.map((s) => ({ ...s, ad: ads[i].id })));
    warnings.push(...r.warnings.map((w) => ({ ...w, ad: ads[i].id })));
  }
  return { stops, warnings };
}

/** A stored attributes object read back, or null when it is not that shape. */
export function parseAttributes(raw: unknown): AdAttributes | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const keys = ['angle', 'persona', 'message', 'format', 'hook_type', 'hook_idea', 'look', 'colour', 'layout', 'opening_shot', 'pacing_band', 'voice'] as const;
  for (const k of keys) if (typeof o[k] !== 'string') return null;
  const cuts = o.cuts_per_10s === UNKNOWN ? UNKNOWN : typeof o.cuts_per_10s === 'number' && Number.isFinite(o.cuts_per_10s) ? o.cuts_per_10s : null;
  if (cuts === null) return null;
  const out = {} as AdAttributes;
  for (const k of keys) (out as Record<string, unknown>)[k] = o[k];
  out.cuts_per_10s = cuts;
  return out;
}
