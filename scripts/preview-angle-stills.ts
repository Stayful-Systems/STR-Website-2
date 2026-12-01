/**
 * Three different angles (30 Nov 2026): draw the still ads of a few rounds of a made-up lead database customer, the way the
 * render worker's stills step does (pack-plan.ts, stills-copy.ts storyStillsCopy, stills-brief.ts, ad-render/v2), and run
 * the stills gate on what was drawn. Each round is planned against the one before, so the rotation shows.
 *
 *   PYTHONDONTWRITEBYTECODE=1 npx tsx scripts/preview-angle-stills.ts <out folder> r1 r2 r3 r4
 *   COLOUR='#e63946' ... to try another brand colour
 *
 * Writes <out>/<round>/brief.json and <out>/<round>/out/stills/*.png. Needs python3 with Pillow. No network, no database.
 */
import { libraryFileOf, pickLibraryPhoto } from '../src/lib/ad-packs/photo-library.ts';
import { copyFileSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { planPack, PHOTO_LAYOUTS_BY_TELLING, type PhotoLayout, type StoryPlan } from '../src/lib/ad-packs/pack-plan.ts';
import type { Angle } from '../src/lib/ad-packs/codes.ts';
import type { Coverage } from '../src/lib/ad-packs/coverage.ts';
import type { AnalysisResult } from '../src/lib/types.ts';
import { ANGLE_CARDS } from '../src/lib/ad-packs/angle-cards.ts';
import { storyStillsCopy } from '../src/lib/ad-packs/stills-copy.ts';
import { buildStillsBrief, storyStillsPlan, stillsBriefProblems, parseStillsManifest } from '../src/lib/ad-packs/stills-brief.ts';
import { figuresFromExample, usableTelling, figureAmounts } from '../src/lib/ad-packs/stills-figures.ts';
import { stillsGate } from '../src/lib/ad-packs/stills-gate.ts';

const out = process.argv[2];
const seeds = process.argv.slice(3);
const result = {
  property: { bedrooms: 2 },
  financials: { shortLetGrossAnnual: 46680, longLetNetAnnual: 12420 },
  shortLet: { annualRevenue: 46680, monthlyRevenue: [2600, 2800, 3200, 3600, 4100, 4600, 5200, 5100, 4200, 3700, 3000, 3000] },
  longLet: { monthlyRent: 1150 },
} as unknown as AnalysisResult;
const figures = figuresFromExample(result, { feePct: 12 })!;
let previous: { slot: Angle; story: StoryPlan }[] = [];
const usedPhotos: string[] = [];
for (const [i, seed] of seeds.entries()) {
  // As in production, the video's base, first-frame layout and voice change every round (ld-gate chooseLook, voice-pick.ts).
  const plan = planPack({ seed, route: 'leaddb', recent: previous.map((p) => p.story.angle), area: [], previous, videoBase: i % 2 ? 'white' : 'cream', videoFrame: i % 2 ? 'b' : 'a', videoVoice: i % 2 ? 'oliver' : 'jane' });
  const s17 = plan.bySlot['17'];
  const s3a = plan.bySlot['3a'];
  const pt = usableTelling(s17.telling, figures);
  const ct = usableTelling(s3a.telling, figures);
  let layouts: PhotoLayout[] = pt === s17.telling ? [...s17.layouts] : [...PHOTO_LAYOUTS_BY_TELLING[pt]];
  if (!figures.left && pt !== 'empty') layouts = layouts.map((l) => (l === 'kit_race' ? 'kit_big' : l));
  if (pt !== 'empty') layouts = layouts.map((l) => (l === 'kit_big0' ? 'kit_big' : l));
  const coverage: Coverage = { mode: 'areas', areas: ['Leeds', 'York'] };
  const photo = storyStillsCopy({ route: 'leaddb', company: 'Harbour & Pine', coverage, figures, card: ANGLE_CARDS[s17.angle], telling: pt, secondLayout: layouts[1] });
  const car = storyStillsCopy({ route: 'leaddb', company: 'Harbour & Pine', coverage, figures, card: ANGLE_CARDS[s3a.angle], telling: ct, secondLayout: layouts[1] });
  const copy = { photo_compare: photo.photo_compare, photo_breakdown: photo.photo_breakdown, carousel: car.carousel, report_items: car.report_items };
  const outputs = storyStillsPlan({ photo: { layouts, look: s17.look, telling: pt }, carousel: { look: s3a.look, telling: ct } });
  const empty = pt === 'empty' || ct === 'empty';
  const dir = `${out}/${seed}`;
  mkdirSync(dir, { recursive: true });
  // PHOTO=<file>: a made-up customer's own photo, copied beside the brief (as the worker does with assets/photo).
  // No PHOTO: the library photo this pack would get (photo-library.ts), as the worker copies it in.
  const lib = process.env.PHOTO ? null : pickLibraryPhoto({ seed: `preview-${seed}`, recent: usedPhotos, area: [] });
  if (lib) usedPhotos.push(lib);
  if (process.env.PHOTO) copyFileSync(process.env.PHOTO, `${dir}/photo`);
  else if (lib) copyFileSync(`ad-render/${libraryFileOf(lib)}`, `${dir}/photo`);
  if (lib) console.log(seed, 'library photo', lib);
  const brief = buildStillsBrief({ company: 'Harbour & Pine', colour: process.env.COLOUR ?? '#1f4e79', logo: null, photo: process.env.PHOTO || lib ? 'photo' : null, figures, copy, outputs, empty });
  writeFileSync(`${dir}/brief.json`, JSON.stringify(brief, null, 1));
  console.log(seed, 'video', plan.bySlot['5b'].angle, '| photo', s17.angle, pt, s17.look, layouts.join('+'), '| carousel', s3a.angle, ct, s3a.look, '| problems', stillsBriefProblems(brief).join(',') || 'none', '| warnings', plan.warnings.length, 'stops', plan.stops.length);
  execFileSync('python3', ['ad-render/v2/stills.py', '--brief', `${dir}/brief.json`], { stdio: 'inherit' });
  const manifest = parseStillsManifest(readFileSync(`${dir}/out/stills/stills.json`))!;
  const gate = stillsGate({ files: manifest, plan: outputs, company: 'Harbour & Pine', label: figures.label, amounts: figureAmounts(figures, { empty }), feePct: 12 });
  console.log('   gate:', gate.length === 0 ? 'clean' : JSON.stringify(gate));
  previous = (['5b', '3a', '17'] as const).map((slot) => ({ slot, story: plan.bySlot[slot] }));
}
