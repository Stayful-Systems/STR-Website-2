/**
 * Batch 68 Phase 2b: makes the sample ads shown on the lead database start screen (public/ad-samples/).
 *
 *   npx tsx scripts/make-ad-samples.ts
 *
 * Uses the real renderer path, locally: the branded example report (src/lib/pdf), ad-render/example_pages.py (the
 * masked pages), the 3a carousel (ld-images.tsx renderCarousel) and the two videos (ad-render/report_walk.py and
 * loupe.py, brief v2 from brief-v2.ts). Needs ffmpeg, ffprobe, pdftoppm/pdftotext (poppler) and Python with Pillow.
 *
 * Voice: with ELEVENLABS_API_KEY set, two different in-house voices speak the two videos (synthesiseCore). Without it
 * the cached sample voice in ad-render/sample (a quiet tone, not speech) is stretched over the script with evenly
 * spread word timings, and a note is printed: re-run with the key for real voices.
 *
 * Demo brand only ("Harbour & Pine Lettings", Bristol). No Stayful asset or word goes into a sample.
 * Run with PYTHONDONTWRITEBYTECODE=1 (set below for the children): a __pycache__ under ad-render fails a test.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import sharp from 'sharp';
import React from 'react';
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer';
import { StayfulReport } from '../src/lib/pdf/StayfulReport.tsx';
import { deriveReportData, buildPdfDeal, buildPdfDiligence, buildPdfProject, buildPdfSecondOpinion } from '../src/lib/pdf/derive.ts';
import { pdfBrand } from '../src/lib/pdf/theme.ts';
import { sampleAnalysis } from '../src/lib/pdf/__fixtures__/sample.ts';
import { exampleResultFor, EXAMPLE_MASK, EXAMPLE_PAGES } from '../src/lib/ad-packs/example-report.ts';
import { renderLdTexts } from '../src/lib/ad-packs/ld-angles.ts';
import { renderCarousel, renderPhoneFrames } from '../src/lib/ad-packs/ld-images.tsx';
import { buildBriefV2, briefV2Problems, type LoupeTarget } from '../src/lib/ad-packs/brief-v2.ts';
import { buildBriefScript, cleanLines, joinScriptLines, type Alignment } from '../src/lib/ad-packs/captions.ts';
import { synthesiseCore } from '../src/lib/ad-packs/voice-core.ts';
import type { VoiceKey } from '../src/lib/ad-packs/voices.ts';

const ROOT = join(__dirname, '..');
const OUT = join(ROOT, 'public', 'ad-samples');
const RENDER = join(ROOT, 'ad-render');

/** The demo customer every sample is made for. */
export const DEMO = { company: 'Harbour & Pine Lettings', colour: '#1F4E5F', area: 'Bristol', feePct: 12, bedrooms: 2 } as const;

const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
const run = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] });

function demoLogo(path: string) {
  // A plain monogram drawn with Pillow: white "H&P" on a rounded square in the brand colour.
  const py = `
import sys
from PIL import Image, ImageDraw, ImageFont
im = Image.new("RGBA", (240, 240), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.rounded_rectangle((0, 0, 239, 239), radius=44, fill=(31, 78, 95, 255))
f = ImageFont.truetype(sys.argv[2], 98)
d.text((120, 120), "H&P", font=f, fill=(255, 255, 255, 255), anchor="mm")
im.save(sys.argv[1])
`;
  run('python3', ['-c', py, path, join(RENDER, 'fonts', 'Archivo-SemiBold.ttf')]);
}

/** Evenly spread alignment of the lines over `seconds` (the stand-in when there is no real voice). */
function evenAlignment(lines: string[], seconds: number): Alignment {
  const text = joinScriptLines(lines);
  const chars = Array.from(text);
  const speaking = chars.filter((c) => c.trim() !== '').length;
  const per = (seconds - 0.8) / speaking;
  const start: number[] = [];
  const end: number[] = [];
  let t = 0.3;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const lineBreak = c === '\n' && chars[i - 1] === '\n';
    if (lineBreak) t += 0.35;
    start.push(t);
    if (c.trim() !== '') t += per;
    end.push(t);
  }
  return { characters: chars, character_start_times_seconds: start, character_end_times_seconds: end };
}

async function voiceFor(kind: 'phone' | 'loupe', voiceKey: VoiceKey, lines: string[], dir: string): Promise<{ audio: Uint8Array; script: ReturnType<typeof buildBriefScript> }> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (key) {
    const r = await synthesiseCore({ voiceKey, lines, fetchImpl: fetch, apiKey: key });
    if (r.ok) return { audio: r.audio, script: r.script };
    console.log(`voice ${voiceKey} failed (${r.code}); using the cached sample voice for the ${kind} video`);
  }
  const clean = cleanLines(lines);
  const seconds = Math.max(18, Math.min(34, joinScriptLines(clean).replace(/\s+/g, '').length / 12));
  const tone = join(dir, `voice-${kind}.mp3`);
  // Loop or trim the cached sample voice to the length of the script.
  run('ffmpeg', ['-y', '-v', 'error', '-stream_loop', '-1', '-i', join(RENDER, 'sample', 'voice.mp3'), '-t', String(seconds), '-ac', '1', '-b:a', '64k', tone]);
  return { audio: new Uint8Array(readFileSync(tone)), script: buildBriefScript(clean, evenAlignment(clean, seconds)) };
}

async function main() {
  if (!process.env.ELEVENLABS_API_KEY) console.log('NOTE: no ELEVENLABS_API_KEY: the videos use the cached sample voice (a tone, not speech). Re-run with the key for real voices.');
  const work = mkdtempSync(join(tmpdir(), 'ad-samples-'));
  const assets = join(work, 'assets');
  mkdirSync(assets, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  try {
    const logoPath = join(assets, 'logo.png');
    demoLogo(logoPath);
    const logoBytes = new Uint8Array(readFileSync(logoPath));
    const fetchLocal = async () => ({ bytes: logoBytes, contentType: 'image/png' });

    // 1 The example report, branded, made safe, then its masked pages (example_pages.py, as in the sandbox).
    const result = exampleResultFor(sampleAnalysis(), DEMO.area);
    // The same document as src/lib/pdf/render.tsx renderReportPdf (not imported: it reaches server-only).
    const data = deriveReportData(result);
    data.brand = pdfBrand({ companyName: DEMO.company, contactLine: DEMO.company, primary: DEMO.colour, logoDataUri: `data:image/png;base64,${Buffer.from(logoBytes).toString('base64')}` });
    data.deal = buildPdfDeal(result);
    data.diligence = buildPdfDiligence(result);
    data.project = buildPdfProject(result, null);
    data.secondOpinion = buildPdfSecondOpinion(result);
    const pdf = await renderToBuffer(React.createElement(StayfulReport, { data }) as unknown as React.ReactElement<DocumentProps>);
    writeFileSync(join(work, 'example.pdf'), pdf);
    const job = {
      pdf: 'example.pdf', out_dir: 'pages', first: EXAMPLE_PAGES.first, last: EXAMPLE_PAGES.last, dpi: EXAMPLE_PAGES.dpi,
      stamp: EXAMPLE_MASK.stamp, pound: [...EXAMPLE_MASK.pound], percent: EXAMPLE_MASK.percent,
      targets: EXAMPLE_MASK.targets.map((t) => ({ id: t.id, headings: [...t.headings] })), brand_colour: DEMO.colour,
    };
    writeFileSync(join(work, 'job.json'), JSON.stringify(job));
    run('python3', [join(RENDER, 'example_pages.py'), '--job', join(work, 'job.json')], work);
    const info = JSON.parse(readFileSync(join(work, 'pages', 'pages.json'), 'utf8')) as { pages: { file: string; width: number; height: number }[]; targets: LoupeTarget[] };
    const pageFiles: string[] = [];
    info.pages.forEach((p, i) => {
      copyFileSync(join(work, 'pages', p.file), join(assets, `page-${i + 1}.png`));
      pageFiles.push(`assets/page-${i + 1}.png`);
    });

    // 2 Ad 2 (3a): the carousel, 4:5 cards.
    const texts3a = renderLdTexts({ angle: '3a', brand: { company: DEMO.company, area: DEMO.area, feePct: DEMO.feePct }, figure: null });
    const cards = await renderCarousel({
      pages: info.pages.map((p, i) => ({ png: new Uint8Array(readFileSync(join(assets, `page-${i + 1}.png`))), width: p.width, height: p.height })),
      captions: texts3a.screenLines.slice(1),
      brand: { company: DEMO.company, brandColour: DEMO.colour, logoUrl: 'local://logo' },
      base: 'cream',
      fetchImage: fetchLocal,
    });
    for (const f of readdirSync(OUT)) if (/^3a-\d+\.png$/.test(f)) rmSync(join(OUT, f));
    let n = 0;
    for (const c of cards.filter((c) => c.name.includes('4x5'))) {
      n += 1;
      const small = await sharp(c.png).resize({ width: 800 }).png({ palette: true, quality: 80, compressionLevel: 9 }).toBuffer();
      writeFileSync(join(OUT, `3a-${n}.png`), small);
    }

    // 3 The two videos.
    const frames = await renderPhoneFrames({ company: DEMO.company, brandColour: DEMO.colour, logoUrl: 'local://logo', areaLabel: DEMO.area, bedrooms: DEMO.bedrooms, fetchImage: fetchLocal });
    const phoneFiles = frames.slice(0, 2).map((f, i) => {
      writeFileSync(join(assets, `phone-${i + 1}.png`), f);
      return `assets/phone-${i + 1}.png`;
    });
    const kinds = [
      { kind: 'phone' as const, angle: '5b' as const, voice: 'jane' as VoiceKey, script: 'report_walk.py', concept: '5b-tenant-leaving', format: 'phone_recording' as const },
      { kind: 'loupe' as const, angle: '17' as const, voice: 'oliver' as VoiceKey, script: 'loupe.py', concept: '17-rules-changed', format: 'loupe' as const },
    ];
    for (const k of kinds) {
      const t = renderLdTexts({ angle: k.angle, brand: { company: DEMO.company, area: DEMO.area, feePct: DEMO.feePct }, figure: null });
      const { audio, script } = await voiceFor(k.kind, k.voice, t.script ?? [], work);
      const dir = join(work, k.kind);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'voice.mp3'), audio);
      for (const rel of [...pageFiles, 'assets/logo.png', ...phoneFiles]) {
        mkdirSync(dirname(join(dir, rel)), { recursive: true });
        copyFileSync(join(work, rel), join(dir, rel));
      }
      const brief = buildBriefV2({
        conceptId: k.concept, format: k.format, company: DEMO.company, colour: DEMO.colour, logo: 'assets/logo.png', base: 'cream',
        screenLines: t.screenLines, figureLabel: null, reportPages: pageFiles, phoneFrames: k.kind === 'phone' ? phoneFiles : [],
        targets: info.targets, script,
      });
      const problems = briefV2Problems(brief);
      if (problems.length) throw new Error(`brief problems: ${problems.join(', ')}`);
      writeFileSync(join(dir, 'brief.json'), JSON.stringify(brief));
      run('python3', [join(RENDER, k.script), '--brief', join(dir, 'brief.json')], work);
      const src = join(dir, brief.out_dir, `${k.kind}_9x16.mp4`);
      const name = k.angle;
      // Sample size: half the pixels, a sensible bitrate, audio kept (the toggle turns it on).
      run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vf', 'scale=540:960', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', join(OUT, `${name}.mp4`)]);
      await sharp(join(dir, brief.out_dir, 'poster.png')).resize({ width: 540 }).jpeg({ quality: 78 }).toFile(join(OUT, `${name}.jpg`));
    }

    let total = 0;
    for (const f of readdirSync(OUT)) {
      const s = statSync(join(OUT, f)).size;
      total += s;
      console.log(`${f.padEnd(10)} ${(s / 1024).toFixed(0)} KB`);
    }
    console.log(`total ${(total / 1024 / 1024).toFixed(2)} MB`);
  } finally {
    // AD_SAMPLES_KEEP=<dir>: keep the work folder (assets, briefs, renders) there, for measuring first frames.
    if (process.env.AD_SAMPLES_KEEP) {
      rmSync(process.env.AD_SAMPLES_KEEP, { recursive: true, force: true });
      execFileSync('cp', ['-r', work, process.env.AD_SAMPLES_KEEP]);
    }
    rmSync(work, { recursive: true, force: true });
    for (const d of ['', 'fonts', 'sample', 'tests']) {
      const p = join(RENDER, d, '__pycache__');
      if (existsSync(p)) rmSync(p, { recursive: true, force: true });
    }
  }
}

main().catch((e) => {
  console.error('make-ad-samples failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
