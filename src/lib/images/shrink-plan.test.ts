import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import {
  checkLogoFile,
  choosePlate,
  encodeAttempts,
  hasTransparency,
  LOGO_HELP,
  LOGO_MAX_INPUT_BYTES,
  LOGO_MAX_SIDE,
  LOGO_TARGET_BYTES,
  logoKindOf,
  planLogoSize,
  plateStats,
  runEncodePlan,
  trimBox,
  type Attempt,
} from './shrink-plan.ts';

/**
 * The browser draws on a canvas; here sharp stands in for the canvas, so the real plan (sizes, attempts, limits) is run end to end.
 */
async function shrinkWithSharp(input: Buffer, vector = false) {
  const meta = await sharp(input, { density: vector ? 300 : 72 }).metadata();
  const size = planLogoSize(meta.width ?? 0, meta.height ?? 0, { vector });
  const base = await sharp(input, { density: vector ? 300 : 72 }).resize(size.width, size.height, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const transparent = hasTransparency(base.data, base.info.width, base.info.height);
  const box = trimBox(base.data, base.info.width, base.info.height);
  const trimmed = await sharp(base.data, { raw: { width: base.info.width, height: base.info.height, channels: 4 } })
    .extract({ left: box.left, top: box.top, width: box.width, height: box.height })
    .png()
    .toBuffer();
  const won = await runEncodePlan(transparent, { width: box.width, height: box.height }, async (a: Attempt, w, h) => {
    const s = sharp(trimmed).resize(w, h, { fit: 'fill' });
    const out = a.mime === 'image/jpeg' ? await s.flatten({ background: '#ffffff' }).jpeg({ quality: Math.round((a.quality ?? 0.8) * 100) }).toBuffer() : await s.png().toBuffer();
    return { size: out.length, out };
  });
  return { won, transparent };
}

/** Noise is the worst case for a PNG: it will not compress. */
const noise = (w: number, h: number, channels: 3 | 4) => randomBytes(w * h * channels);

test('a file is accepted by its type or extension: PNG, JPEG, WebP, SVG only, and 20 MB at most', () => {
  assert.equal(logoKindOf('image/png', 'a.png'), 'png');
  assert.equal(logoKindOf('image/jpeg', 'a.jpg'), 'jpeg');
  assert.equal(logoKindOf('image/webp', 'a.webp'), 'webp');
  assert.equal(logoKindOf('image/svg+xml', 'a.svg'), 'svg');
  assert.equal(logoKindOf('', 'logo.SVG'), 'svg');
  assert.equal(logoKindOf('image/gif', 'a.gif'), null);
  assert.equal(logoKindOf('application/pdf', 'a.png'), null);
  assert.deepEqual(checkLogoFile({ type: 'image/png', name: 'a.png', size: LOGO_MAX_INPUT_BYTES }), { ok: true, kind: 'png' });
  const big = checkLogoFile({ type: 'image/png', name: 'a.png', size: LOGO_MAX_INPUT_BYTES + 1 });
  assert.ok(!big.ok);
  if (!big.ok) assert.doesNotMatch(big.message, /1 MB/);
  assert.ok(!checkLogoFile({ type: 'image/gif', name: 'a.gif', size: 10 }).ok);
});

test('the help line is the agreed words', () => {
  assert.equal(LOGO_HELP, "Upload your logo. Any size is fine; we'll fit it.");
});

test('the planned size is at most 1200 px on the longest side, and a small picture is not made bigger', () => {
  assert.deepEqual(planLogoSize(6000, 3000), { width: 1200, height: 600 });
  assert.deepEqual(planLogoSize(2000, 4000), { width: 600, height: 1200 });
  assert.deepEqual(planLogoSize(300, 100), { width: 300, height: 100 });
  assert.deepEqual(planLogoSize(300, 100, { vector: true }), { width: 1200, height: 400 });
  assert.deepEqual(planLogoSize(0, 0), { width: 1200, height: 1200 });
});

test('trim: a see-through border goes, a white border goes, a white logo on nothing stays', () => {
  const w = 10;
  const h = 8;
  const clear = Buffer.alloc(w * h * 4, 0);
  for (let y = 2; y < 5; y++) for (let x = 3; x < 8; x++) clear.set([255, 255, 255, 255], (y * w + x) * 4);
  assert.deepEqual(trimBox(clear, w, h), { left: 3, top: 2, width: 5, height: 3 });
  const solid = Buffer.alloc(w * h * 4, 255);
  for (let y = 1; y < 4; y++) for (let x = 2; x < 6; x++) solid.set([20, 30, 40, 255], (y * w + x) * 4);
  assert.deepEqual(trimBox(solid, w, h), { left: 2, top: 1, width: 4, height: 3 });
  assert.deepEqual(trimBox(Buffer.alloc(w * h * 4, 255), w, h), { left: 0, top: 0, width: w, height: h });
});

test('attempts: PNG first; a solid picture falls to JPEG, a see-through one only gets smaller', () => {
  const solid = encodeAttempts(false);
  assert.equal(solid[0].mime, 'image/png');
  assert.ok(solid.some((a) => a.mime === 'image/jpeg'));
  const clear = encodeAttempts(true);
  assert.ok(clear.every((a) => a.mime === 'image/png'));
  assert.ok(clear.at(-1)!.scale < clear[1].scale);
});

test('a 6 MB PNG is planned to 1200 px or less and under 900 KB', async () => {
  const input = await sharp(noise(2000, 1000, 3), { raw: { width: 2000, height: 1000, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
  assert.ok(input.length > 5_500_000, `fixture is ${input.length}`);
  const { won, transparent } = await shrinkWithSharp(input);
  assert.equal(transparent, false);
  assert.ok(won, 'a plan fits');
  assert.ok(won.result.size < 900_000 && won.result.size < LOGO_TARGET_BYTES + 1);
  assert.ok(Math.max(won.width, won.height) <= LOGO_MAX_SIDE);
});

test('a 3 MB JPEG is planned to 1200 px or less and under 900 KB', async () => {
  const input = await sharp(noise(1800, 1200, 3), { raw: { width: 1800, height: 1200, channels: 3 } }).jpeg({ quality: 100 }).toBuffer();
  assert.ok(input.length > 2_500_000, `fixture is ${input.length}`);
  const { won } = await shrinkWithSharp(input);
  assert.ok(won);
  assert.ok(won.result.size < 900_000);
  assert.ok(Math.max(won.width, won.height) <= LOGO_MAX_SIDE);
});

test('an SVG is planned at 1200 px and comes out a small PNG', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect x="20" y="10" width="260" height="80" rx="12" fill="#1F3A5F"/><circle cx="60" cy="50" r="20" fill="#ffffff"/></svg>');
  const { won } = await shrinkWithSharp(svg, true);
  assert.ok(won);
  assert.equal(won.attempt.mime, 'image/png');
  assert.ok(won.result.size < 900_000);
  assert.ok(Math.max(won.width, won.height) <= LOGO_MAX_SIDE);
  assert.ok(Math.max(won.width, won.height) >= 1000, 'a drawing is drawn at full size');
});

test('a WebP is planned to 1200 px or less and under 900 KB, keeping see-through parts', async () => {
  const raw = noise(1600, 1600, 4);
  for (let i = 3; i < raw.length; i += 4) raw[i] = i % 8 === 3 ? 0 : 255; // half see-through, so it must stay a PNG
  const input = await sharp(raw, { raw: { width: 1600, height: 1600, channels: 4 } }).webp({ lossless: true }).toBuffer();
  const { won, transparent } = await shrinkWithSharp(input);
  assert.equal(transparent, true);
  assert.ok(won, 'a plan fits by getting smaller');
  assert.equal(won.attempt.mime, 'image/png');
  assert.ok(won.result.size < 900_000);
  assert.ok(Math.max(won.width, won.height) <= LOGO_MAX_SIDE);
});

test('the plate: a see-through white logo gets a dark plate, a see-through dark one a white plate, a solid one white', async () => {
  const draw = async (rgb: [number, number, number], solid: boolean) => {
    const w = 80;
    const h = 40;
    const px = Buffer.alloc(w * h * 4, solid ? 255 : 0);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 70; x++) px.set([...rgb, 255], (y * w + x) * 4);
    const { data, info } = await sharp(px, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer({ resolveWithObject: true }).then(async (png) => sharp(png.data).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
    return plateStats(data, info.width, info.height);
  };
  assert.equal(choosePlate(await draw([255, 255, 255], false)), 'dark');
  assert.equal(choosePlate(await draw([235, 235, 240], false)), 'dark');
  assert.equal(choosePlate(await draw([20, 40, 90], false)), 'white');
  assert.equal(choosePlate(await draw([200, 30, 30], false)), 'white');
  assert.equal(choosePlate(await draw([10, 10, 10], true)), 'white');
  assert.equal(choosePlate(await draw([255, 255, 255], true)), 'white');
});
