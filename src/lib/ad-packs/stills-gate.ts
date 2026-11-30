/**
 * Ad engine v2 (step 1): the gate the still ads pass before they replace a pack's earlier cards. It reads what the
 * renderer REALLY drew (ad-render/v2/stills.py records every line with its role, pixel size and box), not the brief:
 *
 *   files     every planned picture is there, at exactly 1080x1080, 1080x1350 or 1080x1920 as planned
 *   brand     the customer's company name is drawn on every picture
 *   label     every picture that shows a £ figure also shows the example label
 *   figures   every £ amount drawn is one of the example's own numbers (stills-figures.ts figureAmounts)
 *   claims    no banned claim (websites/checks.ts), no "you will earn", no range or "up to", no guarantee
 *   source    no source-brand word, tagline or example figure; no VAT line; a percentage only ever the customer's own fee
 *   type      the ad kit's minimums on a 1080 frame: headlines 70+, read lines 42+, labels 34+, nothing under 32
 *   safe      on 9:16 every line sits inside y 270 to 1250 (Reels covers the rest)
 *
 * Problems come back in plain words (never a figure or a customer text beyond the file name). The step attaches the
 * stills only when there are none; otherwise the earlier cards stay and the problems are recorded as warnings.
 *
 * Pure: no network, no database, no server-only.
 */
import { bannedClaimHits } from '../websites/checks.ts';
import { SOURCE_NAME } from './checks.ts';
import { STILLS_SIZE_PX, type StillsFile, type StillsOutput } from './stills-brief.ts';

export const STILLS_MIN_PX = { headline: 70, read: 42, label: 34, small: 32 } as const;
export const SAFE_9X16 = { top: 270, bottom: 1250 } as const;

export type StillsProblem = { rule: string; where: string; detail: string };

const SOURCE_WORD_RE = new RegExp(SOURCE_NAME, 'i');
const SOURCE_TAGLINE_RE = /short-let management for uk landlords/i;
const SOURCE_FIGURES_RE = /(?<![\d,.])(?:2,?399|1,?349|3,?097|7,?681|939|3,?743|4,?371|2,?322|1,?010)(?![\d]|,\d)/;
const VAT_RE = /\bV\.?A\.?T\.?(?![a-z])/i;
const PERCENT_RE = /(\d+(?:\.\d+)?)\s?%/g;
const RANGE_RE = /£\s?\d[\d,]*\s*(?:-|–|—|to)\s*£?\s?\d|\bup\s+to\b|\bas\s+much\s+as\b|\bbetween\s+£/i;
const EARN_RE = /\byou(?:\s+will|'ll)\s+(?:earn|make|get)\b/i;
const GUARANTEE_RE = /\bguarantee[sd]?\b/i;
const POUND_AMOUNT_RE = /£\s?(\d[\d,]*)/g;

export function stillsGate(i: {
  files: readonly StillsFile[];
  plan: readonly StillsOutput[];
  company: string;
  label: string;
  amounts: ReadonlySet<number>;
  feePct: number | null;
}): StillsProblem[] {
  const out: StillsProblem[] = [];
  const add = (rule: string, where: string, detail: string) => out.push({ rule, where, detail });
  const company = String(i.company ?? '').replace(/\s+/g, ' ').trim();
  const byName = new Map(i.files.map((f) => [f.file, f]));
  for (const p of i.plan) {
    const f = byName.get(p.file);
    if (!f) {
      add('stills_missing', p.file, 'This picture was not made.');
      continue;
    }
    const want = STILLS_SIZE_PX[p.size];
    if (f.width !== want.width || f.height !== want.height) add('stills_size', p.file, `The picture is ${f.width}x${f.height}; it must be exactly ${want.width}x${want.height}.`);
  }
  for (const f of i.files) {
    const where = f.file;
    if (!i.plan.some((p) => p.file === f.file)) add('stills_extra', where, 'This picture is not one the pack should have.');
    const texts = f.texts.map((t) => ({ ...t, text: t.text.replace(/\s+/g, ' ').trim() }));
    if (!company || !texts.some((t) => t.text.includes(company))) add('stills_brand', where, 'Your company name is not on this picture.');
    const anyPound = texts.some((t) => t.text.includes('£'));
    if (anyPound && !texts.some((t) => t.text === i.label)) add('stills_label', where, 'It shows a £ figure without the example label beside it.');
    for (const t of texts) {
      POUND_AMOUNT_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = POUND_AMOUNT_RE.exec(t.text))) {
        const n = Number(m[1].replace(/,/g, ''));
        if (!i.amounts.has(n)) {
          add('stills_figure', where, 'It shows a £ amount that is not one of the example’s own figures.');
          break;
        }
      }
      if (SOURCE_WORD_RE.test(t.text) || SOURCE_TAGLINE_RE.test(t.text)) add('stills_source', where, 'It names a brand that is not yours.');
      if (SOURCE_FIGURES_RE.test(t.text)) add('stills_source', where, 'It carries someone else’s example figure.');
      if (VAT_RE.test(t.text)) add('stills_source', where, 'It mentions VAT. Only your own fee goes in an ad.');
      PERCENT_RE.lastIndex = 0;
      let pm: RegExpExecArray | null;
      while ((pm = PERCENT_RE.exec(t.text))) {
        if (i.feePct === null || Number(pm[1]) !== i.feePct) {
          add('stills_percent', where, `It carries ${pm[0]}, which is not your management fee.`);
          break;
        }
      }
      if (EARN_RE.test(t.text)) add('stills_claim', where, 'It says "you will earn".');
      if (RANGE_RE.test(t.text)) add('stills_claim', where, 'It shows a range or an "up to" amount. One labelled example only.');
      if (GUARANTEE_RE.test(t.text)) add('stills_claim', where, 'It promises a guarantee.');
      for (const h of bannedClaimHits(t.text)) add('stills_claim', where, `It makes ${h.what}.`);
      const min = STILLS_MIN_PX[t.role] ?? STILLS_MIN_PX.small;
      if (!(t.px >= min)) add('stills_type', where, `A ${t.role} line is ${t.px}px; the smallest allowed is ${min}px on a 1080 frame.`);
      const [x0, y0, x1, y1] = t.box;
      if (x0 < 0 || y0 < 0 || x1 > f.width || y1 > f.height) add('stills_safe', where, 'A line runs off the picture.');
      else if (f.size === '9x16' && (y0 < SAFE_9X16.top || y1 > SAFE_9X16.bottom)) add('stills_safe', where, 'A line sits where Reels covers the picture (outside y 270 to 1250).');
    }
    if (f.minPx > 0 && f.minPx < STILLS_MIN_PX.small) add('stills_type', where, `The smallest type is ${f.minPx}px; nothing may be under ${STILLS_MIN_PX.small}px.`);
    if (!f.insideSafe) add('stills_safe', where, 'The renderer found a line outside the safe area.');
  }
  // One problem of a kind per picture is enough to explain it.
  const seen = new Set<string>();
  return out.filter((p) => {
    const k = `${p.rule}|${p.where}|${p.detail}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
