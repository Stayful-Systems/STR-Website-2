/**
 * "Show me how" (batch 22, phase 3c): where the guide's outline and text bubble go. Pure (no DOM, no imports) so it is unit
 * tested. The overlay never clicks or types anything; this file only decides where to draw.
 */

export type Box = { top: number; left: number; width: number; height: number };

/** Exactly the shape a marker takes. A selector that does not match is never handed to the page. */
export const GUIDE_SELECTOR = /^\[data-ai-guide="[a-z_]+\.[a-z_]+"\]$/;

export const GUIDE_COPY = {
  step: (n: number, of: number) => `Step ${n} of ${of}`,
  back: "Back",
  next: "Next",
  done: "Done",
  stop: "Stop",
  menu: "Show me how",
  notOnPage: "I can't see this on the page right now, so here it is in words:",
  nothingPressed: "I only point. I never press anything for you.",
} as const;

/** The outline around the target: the target's box, a little bigger. */
export function outlineBox(target: Box, pad = 4): Box {
  return { top: target.top - pad, left: target.left - pad, width: target.width + pad * 2, height: target.height + pad * 2 };
}

export type Placement = { top: number; left: number; width: number; side: "below" | "above" | "bottom" };

/**
 * The bubble: under the target when it fits, else over it, else at the foot of the screen (also where it goes when the target
 * is not on the page). Always inside the screen, so Stop is always reachable. `bubbleHeight` is its measured height.
 */
export function placeBubble(target: Box | null, bubbleHeight: number, view: { width: number; height: number }, gap = 12, margin = 8): Placement {
  const width = Math.max(120, Math.min(320, view.width - margin * 2));
  const clampLeft = (left: number) => Math.max(margin, Math.min(left, view.width - width - margin));
  const bottom = (): Placement => ({ top: Math.max(margin, view.height - bubbleHeight - margin), left: clampLeft((view.width - width) / 2), width, side: "bottom" });
  if (!target) return bottom();
  const below = target.top + target.height + gap;
  if (below + bubbleHeight + margin <= view.height) return { top: below, left: clampLeft(target.left), width, side: "below" };
  const above = target.top - gap - bubbleHeight;
  if (above >= margin) return { top: above, left: clampLeft(target.left), width, side: "above" };
  return bottom();
}

/** Same box, to the pixel? Stops a redraw loop. */
export const sameBox = (a: Box | null, b: Box | null): boolean =>
  a === b || (!!a && !!b && Math.round(a.top) === Math.round(b.top) && Math.round(a.left) === Math.round(b.left) && Math.round(a.width) === Math.round(b.width) && Math.round(a.height) === Math.round(b.height));

/** A target is shown only when it has a size and sits at least partly in the screen. */
export function visibleBox(r: Box, view: { width: number; height: number }): Box | null {
  if (r.width <= 0 || r.height <= 0) return null;
  if (r.top + r.height < 0 || r.left + r.width < 0 || r.top > view.height || r.left > view.width) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}
