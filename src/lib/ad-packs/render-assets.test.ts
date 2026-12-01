import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Batch 38b: the video renderer in ad-render/ is brand-neutral. Nothing in it may carry another
// business's name, example figures, fee line or asset names, and it ships no stray binaries.

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..', 'ad-render');

const BINARY = new Set(['.ttf', '.otf', '.woff', '.woff2', '.mp3', '.wav', '.mp4', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.pyc']);
// Ad engine v2 (stills): Inter Display and Instrument Serif italic join them, under the same SIL OFL file.
const ALLOWED_FONTS = new Set([
  'Anton-Regular.ttf',
  'Archivo-Medium.ttf',
  'Archivo-SemiBold.ttf',
  'InterDisplay-Medium.ttf',
  'InterDisplay-SemiBold.ttf',
  'InterDisplay-Bold.ttf',
  'InstrumentSerif-Italic.ttf',
  'OFL.txt',
]);
const MAX_BYTES = 2 * 1024 * 1024;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const rel = (p: string) => path.relative(ROOT, p).split(path.sep).join('/');

// Case-insensitive. The five example figures are matched as whole numbers (with or without the
// thousands comma) so a timing such as 12.939 or a longer number does not trip them.
const FORBIDDEN_TEXT: { name: string; re: RegExp }[] = [
  { name: 'the business name', re: new RegExp(['stay', 'ful'].join(''), 'i') },
  { name: 'its example figures', re: /(?<![\d.,])(2,?399|1,?349|3,?097|7,?681|939|3,?743|4,?371|2,?322|1,?010)(?![\d]|\.\d)/ },
  { name: 'its fee line', re: /15\s*%\s*\+\s*vat/i },
  { name: 'its asset names', re: /(lincoln|york)\d|vosync|ad5_/i },
  // Ad engine v2: the kit's tagline, its asset folders and its own figures and reviews must never reach a customer's renderer.
  { name: 'its tagline', re: /short-let management for uk landlords/i },
  { name: 'its asset folders', re: /assets\/(logo\.png|photos|screens|reports|calculator)|reviews\.md|facts-landlord-management/i },
  { name: 'its company facts', re: /\b70 properties\b|\b15 cities\b/i },
];

test('ad-render exists and has files', () => {
  assert.ok(walk(ROOT).length > 5);
});

test('the v2 stills engine is there, and every check above covers it (it lives under ad-render/)', () => {
  const v2 = walk(path.join(ROOT, 'v2')).map(rel);
  for (const f of ['v2/stills.py', 'v2/kit.py', 'v2/layouts.py', 'v2/palette.py', 'v2/brief.py']) assert.ok(v2.includes(f), `${f} is missing`);
  // no picture, logo or report crop is bundled with it: every picture is drawn from the brief
  assert.ok(v2.every((f) => f.endsWith('.py')), 'ad-render/v2 holds Python only');
});

test('no file name carries another business name, figure or asset name', () => {
  for (const f of walk(ROOT)) {
    const name = rel(f);
    for (const { name: what, re } of FORBIDDEN_TEXT) {
      // a file name never holds a figure on its own (a number in a name is not a price), so skip that one
      if (what === 'its example figures') continue;
      assert.doesNotMatch(name, re, `${name} must not contain ${what}`);
    }
  }
});

test('no text file contains another business name, example figure, fee line or asset name', () => {
  for (const f of walk(ROOT)) {
    if (BINARY.has(path.extname(f).toLowerCase())) continue;
    const text = readFileSync(f, 'utf8');
    for (const { name: what, re } of FORBIDDEN_TEXT) {
      assert.doesNotMatch(text, re, `${rel(f)} must not contain ${what}`);
    }
  }
});

test('fonts are only the allowed open-licence files', () => {
  const fonts = walk(path.join(ROOT, 'fonts')).map((f) => path.basename(f));
  assert.deepEqual([...fonts].sort(), [...ALLOWED_FONTS].sort());
  // no font file anywhere else
  for (const f of walk(ROOT)) {
    if (/\.(ttf|otf|woff2?)$/i.test(f)) assert.ok(rel(f).startsWith('fonts/'), `${rel(f)}: fonts live in fonts/`);
  }
});

test('no file over 2 MB except fonts, and no leftover build output', () => {
  for (const f of walk(ROOT)) {
    const name = rel(f);
    assert.doesNotMatch(name, /__pycache__|\.pyc$|(^|\/)out\//, `${name} is build output`);
    if (name.startsWith('fonts/')) continue;
    assert.ok(statSync(f).size <= MAX_BYTES, `${name} is over 2 MB`);
  }
});

// ── 1 Dec 2026: the photo library (Zac's decision: the house's own interior photos may open a customer's picture ads) ──

test('the photo library: only libNN.jpg files and its README, each one described, no address in a name, no hidden data', async () => {
  const { LIBRARY_PHOTOS } = await import('./photo-library.ts');
  const dir = path.join(ROOT, 'library');
  const names = readdirSync(dir).sort();
  const photos = names.filter((n) => n !== 'README.md');
  for (const n of photos) assert.match(n, /^lib\d{2}\.jpg$/, `${n}: library files are named libNN.jpg (no street, house number or town)`);
  assert.deepEqual(photos.map((n) => n.replace(/\.jpg$/, '')), LIBRARY_PHOTOS.map((p) => p.id).sort(), 'every photo is described in photo-library.ts, and every description has its file');
  for (const n of photos) {
    const b = readFileSync(path.join(dir, n));
    assert.ok(b[0] === 0xff && b[1] === 0xd8, `${n} is a JPEG`);
    // no EXIF block (where a camera keeps GPS): the APP1 marker followed by "Exif"
    for (let i = 2; i < Math.min(b.length - 10, 65536); i++) {
      if (b[i] === 0xff && b[i + 1] === 0xe1) assert.notEqual(b.subarray(i + 4, i + 8).toString('latin1'), 'Exif', `${n} carries hidden data (EXIF)`);
    }
  }
});
