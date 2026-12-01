/**
 * Batch 38 (Phase 8): which screen an operator's ads are on, and whether they
 * may make new ones, as pure decisions over what the generator reports
 * (PackView). The page only asks; the tests pin the rules.
 *
 * Server side only (it uses generate-core.ts, which needs node:crypto): the
 * client component never imports this, it is handed the answers.
 *
 * Pure: no network, no database, no server-only.
 */
import { brandHash, generateMessage, regenerateBlock, STALE_GENERATING_MS, type PackView } from '../../../lib/ad-packs/generate-core.ts';
import { NEW_SET_HOUSE, newSetLine, plainRefusal } from './view.ts';

export type Screen =
  /** No pack yet (or a first attempt that failed): "Confirm your main area". */
  | { kind: 'start'; failedBefore: boolean }
  /** Another attempt holds the pack right now. */
  | { kind: 'working' }
  /** A pack to look at, not yet approved. `notice` is set when a newer attempt failed and this is the earlier version. */
  | { kind: 'preview'; notice: string | null }
  | { kind: 'approved'; notice: string | null }
  /** The checks did not pass; nothing to show. */
  | { kind: 'checks_failed' };

export const KEPT_NOTICE = 'We could not make your new ads, so these are still your earlier ones. Nothing was lost.';

/** Which screen the pack is on. A 'generating' pack older than ten minutes is taken as abandoned (the generator does the same). */
export function packScreen(view: PackView | null, nowMs: number): Screen {
  if (!view) return { kind: 'start', failedBefore: false };
  const { pack } = view;
  switch (pack.status) {
    case 'generating':
      return Date.parse(pack.updatedAt) > nowMs - STALE_GENERATING_MS ? { kind: 'working' } : { kind: 'start', failedBefore: true };
    case 'preview':
      return { kind: 'preview', notice: null };
    case 'approved':
      return { kind: 'approved', notice: null };
    case 'checks_failed':
      return { kind: 'checks_failed' };
    case 'failed':
      // A failed regenerate keeps the version that was good: show it, with a line saying so.
      if (view.showAds) return pack.approvedAt !== null ? { kind: 'approved', notice: KEPT_NOTICE } : { kind: 'preview', notice: KEPT_NOTICE };
      return { kind: 'start', failedBefore: true };
    default:
      return { kind: 'start', failedBefore: false };
  }
}

export type RegenView = {
  /** The one-tap Regenerate may be shown: a free regeneration is left AND the brand has changed. */
  canRegenerate: boolean;
  left: number;
  /** The plain reason it may not be, or null when it may. */
  reason: string | null;
};

/**
 * Whether the operator may regenerate, decided with the generator's own rules
 * (regenerateBlock) over the brand as it is now on their website (company, logo,
 * colour, fee) and the area and photos the pack was made with. A change of area
 * or photos is made in the form itself, and the generator judges that when it is
 * submitted.
 */
export function regenView(view: PackView, brand: { company: string; logoUrl: string | null; brandColour: string | null; feePct: number | null }): RegenView {
  const { pack } = view;
  const left = view.freeRegensLeft;
  const hash = brandHash({ ...brand, photos: pack.photos ?? [], areaKey: pack.areaKey ?? '' });
  // regenerateBlock wants the allowance, which is what has been used plus what is left.
  const block = regenerateBlock(pack, hash, { freeRegens: pack.regenCount + left });
  return block === null ? { canRegenerate: true, left, reason: null } : { canRegenerate: false, left, reason: plainRefusal(block, generateMessage(block)) };
}

/**
 * 1 Dec 2026, the lead database route: the "Make new ads" section under the ads. It follows the same round rule the
 * generator applies (PackView.round): open, the form; closed, the button greyed out with the date the next set opens.
 * The Academy's free regenerate (regenView) never applies here. Null on the Academy route.
 */
export type NewSetView = { open: true; line: string } | { open: false; line: string };

export function newSetView(view: PackView): NewSetView | null {
  const r = view.round;
  if (!r) return null;
  if (r.allowed) return { open: true, line: r.house ? NEW_SET_HOUSE : newSetLine(r.rounds, r.days) };
  return { open: false, line: r.message };
}
