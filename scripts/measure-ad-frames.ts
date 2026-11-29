/**
 * Batch 68 Phase 3b: measures the first frames of the three lead database ads with the gate's own functions.
 *
 *   AD_SAMPLES_KEEP=/some/dir npx tsx scripts/make-ad-samples.ts      (once: keeps the assets and briefs)
 *   python3 <frames.py> ...                                          (not needed: this script renders what it measures)
 *   npx tsx scripts/measure-ad-frames.ts <keep dir> <out dir>
 *
 * Renders frame one of 5b (report_walk.py) and 17 (loupe.py) at 0.4 s and the 3a first card for every base (cream, white) and
 * frame variant (a, b) of the demo brand, then prints, for every combination: the three pairs within a set, each ad's a against b,
 * and each ad against itself in the next set (the other base, hook and variant). Limits are the gate's (picturesTooSimilar).
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measurePng, renderCarousel } from '../src/lib/ad-packs/ld-images.tsx';
import { picturesTooSimilar, type PictureStats } from '../src/lib/ad-packs/ld-gate.ts';
import { renderLdTexts } from '../src/lib/ad-packs/ld-angles.ts';

const [keep, out] = process.argv.slice(2);
if (!keep || !out) throw new Error('usage: measure-ad-frames.ts <keep dir> <out dir>');
mkdirSync(out, { recursive: true });
const RENDER = join(__dirname, '..', 'ad-render');
const bases = ['cream', 'white'] as const;
const frames = ['a', 'b'] as const;
const stats = new Map<string, PictureStats>();

// Python: first frames of the two videos (the same build and caption path as the real encode).
const py = `
import sys, os
sys.dont_write_bytecode = True
sys.path.insert(0, ${JSON.stringify(RENDER)})
import ld_common as L, report_walk, loupe
from video import probe_duration
keep, out = sys.argv[1], sys.argv[2]
for kind, mod in (("phone", report_walk), ("loupe", loupe)):
    bp = os.path.join(keep, kind, "brief.json")
    for base in ("cream", "white"):
        for fr in ("a", "b"):
            brief = L.load_brief_v2(bp, "phone_recording" if kind == "phone" else "loupe")
            brief["base"] = "#F5F4ED" if base == "cream" else "#FFFFFF"
            brief["base_rgb"] = L.theme.parse_hex(brief["base"])
            brief["frame_variant"] = fr
            resolve = L.resolver(bp)
            dur = min(probe_duration(resolve(brief["audio"])), 180.0)
            pal = L.palette_v2(brief["rgb"], brief["base_rgb"])
            draw, _ = mod.build(brief, resolve, dur, pal)
            pages, wins = L.captions(brief, pal, dur)
            fw, _e = L.drawers(draw, pages, wins)
            fw(0.4, L.background(pal)).save(os.path.join(out, "%s-%s-%s.png" % (kind, base, fr)))
`;
execFileSync('python3', ['-c', py, keep, out], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }, stdio: 'inherit' });

async function main() {
  const pages = readdirSync(join(keep, 'assets')).filter((f) => /^page-\d+\.png$/.test(f)).sort();
  const info = JSON.parse(readFileSync(join(keep, 'pages', 'pages.json'), 'utf8')) as { pages: { width: number; height: number }[] };
  const logo = new Uint8Array(readFileSync(join(keep, 'assets', 'logo.png')));
  const t = renderLdTexts({ angle: '3a', brand: { company: 'Harbour & Pine Lettings', area: 'Bristol', feePct: 12 }, figure: null });
  for (const base of bases)
    for (const fr of frames) {
      const cards = await renderCarousel({
        pages: pages.map((p, i) => ({ png: new Uint8Array(readFileSync(join(keep, 'assets', p))), width: info.pages[i].width, height: info.pages[i].height })),
        captions: t.screenLines.slice(1),
        brand: { company: 'Harbour & Pine Lettings', brandColour: '#1F4E5F', logoUrl: 'local://logo' },
        base, frame: fr,
        fetchImage: async () => ({ bytes: logo, contentType: 'image/png' }),
      });
      const first = cards.find((c) => c.height === 1920 && c.name.includes('1'))!;
      writeFileSync(join(out, `3a-${base}-${fr}.png`), first.png);
      for (const c of cards.filter((c) => c.height === 1920)) writeFileSync(join(out, `3a-${base}-${fr}-${c.name}`), c.png);
    }
  for (const base of bases)
    for (const fr of frames) {
      for (const k of ['phone', 'loupe', '3a']) stats.set(`${k}-${base}-${fr}`, await measurePng(new Uint8Array(readFileSync(join(out, `${k}-${base}-${fr}.png`)))));
    }
  const row = (label: string, a: string, b: string) => {
    const m = picturesTooSimilar(stats.get(a)!, stats.get(b)!);
    console.log(`${m.tooSimilar ? 'FAIL' : 'ok  '} ${label.padEnd(34)} colour ${String(m.overlap).padStart(5)}  layout ${String(m.correlation).padStart(5)}`);
    return m.tooSimilar;
  };
  let bad = 0;
  console.log('-- within a set (5b = phone, 3a, 17 = loupe)');
  for (const base of bases) for (const fr of frames) {
    const s = (k: string) => `${k}-${base}-${fr}`;
    bad += +row(`${base}/${fr}  5b v 17`, s('phone'), s('loupe')) + +row(`${base}/${fr}  5b v 3a`, s('phone'), s('3a')) + +row(`${base}/${fr}  3a v 17`, s('3a'), s('loupe'));
  }
  console.log('-- each ad, variant a against b (same base)');
  for (const base of bases) for (const k of ['phone', '3a', 'loupe']) bad += +row(`${base} ${k} a v b`, `${k}-${base}-a`, `${k}-${base}-b`);
  console.log('-- each ad, this set against the next (the other base and variant: cream/a to white/b and back)');
  for (const k of ['phone', '3a', 'loupe']) bad += +row(`${k} cream/a v white/b`, `${k}-cream-a`, `${k}-white-b`) + +row(`${k} white/a v cream/b`, `${k}-white-a`, `${k}-cream-b`);
  console.log(bad === 0 ? 'ALL PAIRS UNDER THE LIMITS' : `${bad} pair(s) over`);
  void copyFileSync;
}
main();
