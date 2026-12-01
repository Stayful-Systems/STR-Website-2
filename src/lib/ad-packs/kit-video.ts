/**
 * Kit videos (Zac, 1 Dec 2026): the lead database pack's video drawn as the ad kit's own frames, moving
 * (ad-render/v2/kit_video.py, brief version 2, format 'kit_video'). It replaces the phone recording for a video that tells
 * its own angle (texts.story) when the example's figures can be read; otherwise the phone recording stays.
 *
 *   L1 the hook on highlighter bars over the photo (the customer's own, else the library's), else a wash of their colour
 *   L2, L3 two proofs from the video's telling: the bar race, the big number landing, the ledger filling line by line
 *   L4 the third screen line on bars over the photo
 *   L5 the call to action on bars, with the button
 *
 * The figures, label and the CTA words are the same ones the pack's stills use (stills-figures.ts, stills-copy.ts), so the
 * video never shows a number or a line the pictures do not.
 *
 * Pure: no network, no database, no server-only.
 */
import { ANGLE_CARDS } from './angle-cards.ts';
import type { Coverage } from './coverage.ts';
import type { StoryPlan } from './pack-plan.ts';
import { buildStillsBrief } from './stills-brief.ts';
import { storyStillsCopy } from './stills-copy.ts';
import { usableTelling, type StillsFigures } from './stills-figures.ts';

export const KIT_VIDEO_SCRIPT = 'ad-render/v2/kit_video.py';

/** The renderer files the kit video needs on top of RENDERER_FILES_V2 (ld_common's captions and encode). */
export const KIT_VIDEO_FILES = [
  'v2/kit_video.py',
  'v2/kitdesigns.py',
  'v2/kit.py',
  'v2/palette.py',
  'v2/layouts.py',
  'v2/stills.py',
  'v2/brief.py',
  'fonts/InterDisplay-Medium.ttf',
  'fonts/InterDisplay-SemiBold.ttf',
  'fonts/InterDisplay-Bold.ttf',
  'fonts/InstrumentSerif-Italic.ttf',
] as const;

export type KitVideoPart = {
  telling: 'compare' | 'empty' | 'ledger' | 'quietest' | 'year' | 'big';
  label: string;
  figures: ReturnType<typeof buildStillsBrief>['figures'];
  cta: string;
  cta_sub: string;
  cta_lines: string[];
};

/** The brief's `kit` part for a video's story, or null when the figures cannot carry one (the phone recording stays). */
export function kitVideoPart(i: { story: StoryPlan; figures: StillsFigures | null; company: string; coverage: Coverage | null }): KitVideoPart | null {
  if (!i.figures) return null;
  const telling = usableTelling(i.story.telling, i.figures);
  const copy = storyStillsCopy({ route: 'leaddb', company: i.company, coverage: i.coverage, figures: i.figures, card: ANGLE_CARDS[i.story.angle], telling, secondLayout: 'kit_big' });
  const empty = telling === 'empty';
  const b = buildStillsBrief({ company: i.company, colour: '#000000', logo: null, figures: i.figures, copy, outputs: [], empty });
  const last = copy.carousel[copy.carousel.length - 1];
  const ctaLines = (last?.lines ?? []).map((l) => l.replace(/\*/g, '').trim()).filter((l) => l !== '');
  if (ctaLines.length === 0 || !copy.photo_compare.cta || !copy.photo_compare.cta_sub) return null;
  return { telling, label: b.label, figures: b.figures, cta: copy.photo_compare.cta, cta_sub: copy.photo_compare.cta_sub, cta_lines: ctaLines };
}
