/**
 * Batch 70: the words on a Reports row. Pure: no I/O, no server-only.
 */
import { adLabelOf } from '../ad-packs/links.ts';

export type CostFacts = {
  source: 'funnel' | 'website' | 'calculator' | 'other';
  funnelPence: number | null;
  websitePence: number | null;
  websiteStatus: 'charged' | 'unpaid' | null;
  websiteRefunded: boolean;
  websiteBillingMode: 'free' | 'charged' | null;
  calcBillable: boolean | null;
  available: boolean;
  poorData: boolean;
};

function money(pence: number): string {
  return `£${(pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function costLabel(f: CostFacts): string {
  if (f.funnelPence != null && f.funnelPence > 0) return money(f.funnelPence);
  if (f.websitePence != null) {
    if (f.websiteRefunded) return 'Refunded';
    if (f.websiteStatus === 'unpaid') return 'Unpaid';
    return money(f.websitePence);
  }
  if (f.websiteBillingMode === 'free' || f.calcBillable === false) return 'Free';
  if (f.calcBillable === true) return 'Billed by your lead database';
  const poor = f.poorData || !f.available;
  if (f.source === 'funnel') return poor ? 'Free' : 'Older pricing';
  if (f.source === 'website') return poor ? 'Free' : 'Not charged';
  if (f.source === 'other') return poor ? 'Free' : 'Not charged';
  return 'Not charged';
}

/** The pence a row shows (for the cost sort), else 0. */
export function costSortPence(f: CostFacts): number {
  if (f.funnelPence != null && f.funnelPence > 0) return f.funnelPence;
  if (f.websitePence != null && !f.websiteRefunded && f.websiteStatus !== 'unpaid') return f.websitePence;
  return 0;
}

export function adLabel(
  link: { match: string | null; code: string | null; angle: string | null } | null,
): string {
  if (link && (link.match === 'code' || link.match === 'ad_id') && link.code && link.angle) {
    return adLabelOf({ code: link.code, angle: link.angle });
  }
  return 'Not from an ad';
}

/** Same rule as the PDF route: a report needs both property and financials. */
export function reportAvailable(result: unknown): boolean {
  const r = result as { property?: unknown; financials?: unknown } | null | undefined;
  return Boolean(r?.property && r?.financials);
}
