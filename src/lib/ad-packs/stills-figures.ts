/**
 * Ad engine v2 (step 1): the figures the still ads SHOW, labelled as an example (Zac, 30 Nov: real example figures
 * shown and labelled, not blurred). One example property per ad; the cards, the big number and the breakdown rows
 * are that one example's numbers. Never a range, never "you will earn".
 *
 *   lead database route   the pack's EXAMPLE REPORT (example-step.ts, `example/result.json`, already made safe by
 *                         exampleResultFor): bookings a month from the report, the costs the report models (platform
 *                         fees and cleaning and laundry, at the report's own default shares), the customer's OWN
 *                         management fee only when they set one, and the rent from a tenant after the letting agent's fee.
 *                         Label: "Example: a 2-bed. Every property is different." (no town: PLAYBOOK checklist item 7)
 *   Academy route         the area figure the Academy pack already rests on (figures.ts, pinned at generation as
 *                         VideoBrand.stillsFigure): bookings, the net after costs and, with the operator's fee, the
 *                         take-home, each a month and rounded to £50. There is no long-let rent for the Academy (area-server
 *                         never looks one up), so photo ad 1 shows the short-term let card on its own.
 *                         Label: "Example: a typical 3-bed, from 14 reports. Every property is different." (no town)
 *
 * No percentage is ever drawn (only the customer's own fee may appear in an ad, and the stills show amounts only).
 * Without the operator's fee the bottom line is "After costs" (platform fees and cleaning taken off), never "take-home".
 *
 * Pure: no network, no database, no server-only.
 */
import type { AnalysisResult } from '../types.ts';

/** The report's own default shares of bookings (src/lib/pdf/derive.ts deriveReportData: platform 15, cleaning 18). */
export const REPORT_PLATFORM_SHARE = 0.15;
export const REPORT_CLEANING_SHARE = 0.18;
/** The letting agent's share the report takes off a tenant's rent (derive.ts longLetAnnual.agentFee). */
export const REPORT_AGENT_SHARE = 0.1;

export type StillsCard = { title: string; amount: number; unit: string; sub: string };
export type StillsRow = { label: string; amount: number; kind: 'gross' | 'cost' | 'total' };

export type StillsFigures = {
  source: 'example' | 'area';
  bedrooms: number;
  label: string;
  /** Whether the bottom line has the operator's own fee taken off ("take-home") or not ("after costs"). */
  basis: 'take-home' | 'net';
  left: StillsCard | null;
  right: StillsCard;
  big: { amount: number; unit: string; caption: string };
  breakdown: { title: string; rows: StillsRow[] };
  /** The 12-month shape (0..1, no numbers drawn), or null. */
  bars: number[] | null;
  /**
   * 30 Nov 2026 (the `quietest` telling, angles 8 and 12): the take-home of the example's QUIETEST month, worked out with the
   * same shares as the breakdown. Lead database only (it needs the report's 12 months); null otherwise, or when it would
   * be nothing.
   */
  quiet?: { amount: number; unit: string; caption: string } | null;
};

/** The `empty` telling's white card: nothing coming in while it sits empty (the £0 is drawn, and allowed by the gate). */
export const EMPTY_CARD: StillsCard = { title: 'Left empty', amount: 0, unit: 'a month', sub: 'nothing coming in' };

/** What the Academy pins at generation (generate-core videoBrandOf): one bedroom group of the area, a month, rounded. */
export type StillsAreaParts = { bedrooms: number; sampleCount: number; gross: number | null; net: number | null; takeHome: number | null };

export const EXAMPLE_TITLE = 'Where every pound goes';

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const beds = (n: unknown): number => (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 10 ? (n as number) : 2);

/** The example label (no town, ever). */
export function stillsLabel(bedrooms: number, sampleCount: number | null = null): string {
  return sampleCount && sampleCount > 0
    ? `Example: a typical ${bedrooms}-bed, from ${sampleCount} ${sampleCount === 1 ? 'report' : 'reports'}. Every property is different.`
    : `Example: a ${bedrooms}-bed. Every property is different.`;
}

/** The operator's fee percent from the pinned fee sentence ("Our management fee is 12%."), or null. */
export function feePctOfSentence(sentence: string | null | undefined): number | null {
  const m = /(\d+(?:\.\d+)?)\s*%/.exec(String(sentence ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 && n < 100 ? n : null;
}

function rightCard(amount: number, takeHome: boolean): StillsCard {
  return { title: 'Short-term let', amount, unit: 'a month', sub: takeHome ? 'take-home, after every fee' : 'after platform fees and cleaning' };
}

function bigOf(amount: number, takeHome: boolean) {
  return { amount, unit: 'a month', caption: takeHome ? 'take-home after every fee' : 'after platform fees and cleaning' };
}

/** The lead database route: from the made-safe example report. Null when it has no usable bookings figure. */
export function figuresFromExample(result: AnalysisResult, opts: { feePct: number | null }): StillsFigures | null {
  const fin = (result?.financials ?? {}) as Partial<AnalysisResult['financials']>;
  const grossAnnual = finite(fin.shortLetGrossAnnual) && fin.shortLetGrossAnnual > 0 ? fin.shortLetGrossAnnual : finite(result?.shortLet?.annualRevenue) ? result.shortLet.annualRevenue : 0;
  const gross = Math.round(grossAnnual / 12);
  if (!(gross > 0)) return null;
  const fee = finite(opts.feePct) && opts.feePct > 0 && opts.feePct < 100 ? opts.feePct : null;
  const platform = Math.round(gross * REPORT_PLATFORM_SHARE);
  const cleaning = Math.round(gross * REPORT_CLEANING_SHARE);
  const management = fee !== null ? Math.round((gross * fee) / 100) : 0;
  const total = gross - platform - cleaning - management;
  if (!(total > 0)) return null;
  const takeHome = fee !== null;
  const ltlNetAnnual = finite(fin.longLetNetAnnual) && fin.longLetNetAnnual > 0 ? fin.longLetNetAnnual : 0;
  const rent = ltlNetAnnual > 0 ? Math.round(ltlNetAnnual / 12) : finite(result?.longLet?.monthlyRent) && result.longLet.monthlyRent > 0 ? Math.round(result.longLet.monthlyRent * (1 - REPORT_AGENT_SHARE)) : 0;
  // The comparison is shown only when the short-term let leaves more: otherwise the white card would argue the other way.
  const left: StillsCard | null = rent > 0 && rent < total ? { title: 'Rent from a tenant', amount: rent, unit: 'a month', sub: "after the letting agent's fee" } : null;
  const monthly = Array.isArray(result?.shortLet?.monthlyRevenue) ? result.shortLet.monthlyRevenue.filter(finite) : [];
  const peak = monthly.length === 12 ? Math.max(...monthly) : 0;
  const bedrooms = beds(result?.property?.bedrooms);
  // The quietest month, with the same shares taken off as the breakdown (the customer's own fee only when set).
  const low = monthly.length === 12 ? Math.min(...monthly) : 0;
  const lowNet = low > 0 ? Math.round(low) - Math.round(low * REPORT_PLATFORM_SHARE) - Math.round(low * REPORT_CLEANING_SHARE) - (fee !== null ? Math.round((low * fee) / 100) : 0) : 0;
  return {
    source: 'example',
    bedrooms,
    label: stillsLabel(bedrooms),
    basis: takeHome ? 'take-home' : 'net',
    left,
    right: rightCard(total, takeHome),
    big: bigOf(total, takeHome),
    breakdown: {
      title: EXAMPLE_TITLE,
      rows: [
        { label: 'Bookings', amount: gross, kind: 'gross' },
        { label: 'Platform fees', amount: platform, kind: 'cost' },
        { label: 'Cleaning and laundry', amount: cleaning, kind: 'cost' },
        ...(takeHome ? [{ label: 'Management', amount: management, kind: 'cost' as const }] : []),
        { label: takeHome ? 'Take-home' : 'After costs', amount: total, kind: 'total' },
      ],
    },
    bars: peak > 0 ? monthly.map((m) => Math.round((Math.max(0, m) / peak) * 100) / 100) : null,
    quiet: lowNet > 0 && lowNet < total ? { amount: lowNet, unit: 'in the quietest month', caption: takeHome ? 'take-home after every fee' : 'after platform fees and cleaning' } : null,
  };
}

/** The Academy route: from the pinned area figure. Null without a net figure (bookings alone cannot fill the ads). */
export function figuresFromArea(p: StillsAreaParts | null | undefined): StillsFigures | null {
  if (!p) return null;
  const gross = finite(p.gross) && p.gross > 0 ? Math.round(p.gross) : null;
  const net = finite(p.net) && p.net > 0 ? Math.round(p.net) : null;
  const takeHome = finite(p.takeHome) && p.takeHome > 0 ? Math.round(p.takeHome) : null;
  if (gross === null || net === null || net >= gross) return null;
  const total = takeHome ?? net;
  const bedrooms = beds(p.bedrooms);
  const rows: StillsRow[] = [
    { label: 'Bookings', amount: gross, kind: 'gross' },
    { label: 'Running costs and fees', amount: gross - net, kind: 'cost' },
    ...(takeHome !== null && net > takeHome ? [{ label: 'Management', amount: net - takeHome, kind: 'cost' as const }] : []),
    { label: takeHome !== null ? 'Take-home' : 'After costs', amount: total, kind: 'total' },
  ];
  return {
    source: 'area',
    bedrooms,
    label: stillsLabel(bedrooms, Number.isInteger(p.sampleCount) && p.sampleCount > 0 ? p.sampleCount : null),
    basis: takeHome !== null ? 'take-home' : 'net',
    left: null,
    right: { ...rightCard(total, takeHome !== null), sub: takeHome !== null ? 'take-home, after every fee' : 'after running costs' },
    big: { ...bigOf(total, takeHome !== null), caption: takeHome !== null ? 'take-home after every fee' : 'after running costs' },
    breakdown: { title: EXAMPLE_TITLE, rows },
    bars: null,
  };
}

/** Every £ amount the stills may draw (the gate checks that nothing else is drawn). */
export function figureAmounts(f: StillsFigures, opts: { empty?: boolean } = {}): Set<number> {
  const s = new Set<number>([f.right.amount, f.big.amount, ...f.breakdown.rows.map((r) => r.amount)]);
  if (f.left) s.add(f.left.amount);
  if (f.quiet) s.add(f.quiet.amount);
  if (opts.empty) s.add(EMPTY_CARD.amount);
  return s;
}

/**
 * The telling an ad can really show with these figures (30 Nov 2026): the quietest month needs `quiet`, the year needs the
 * 12-month shape, the comparison needs the tenant's rent; otherwise one big take-home number.
 */
export function usableTelling<T extends 'compare' | 'empty' | 'ledger' | 'quietest' | 'year' | 'big'>(telling: T, f: StillsFigures): T | 'big' {
  if (telling === 'quietest' && !f.quiet) return 'big';
  if (telling === 'year' && !f.bars) return 'big';
  if (telling === 'compare' && !f.left) return 'big';
  return telling;
}
