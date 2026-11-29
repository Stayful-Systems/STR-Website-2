/**
 * Batch 68 (Phase 1b): the pure half of the browser's image shrinking (no DOM, so node tests can run it).
 *
 * `shrink-client.ts` draws on a canvas; every decision it makes comes from here: which files are accepted, how big the
 * picture should be, where its empty border ends, and which encodings to try, in order, until one fits under the limit.
 * A server action body is capped at 4 MB (next.config.ts), and the server still checks size and type as a backstop.
 */

/** The largest file a person may choose. Anything bigger is refused in plain words, before it is read. */
export const LOGO_MAX_INPUT_BYTES = 20 * 1024 * 1024;
/** The longest side of a logo we keep, in pixels. */
export const LOGO_MAX_SIDE = 1200;
/** What a logo must come in under. The server's own limit is 900,000 bytes, so this leaves room. */
export const LOGO_TARGET_BYTES = 880_000;

export const LOGO_HELP = "Upload your logo. Any size is fine; we'll fit it.";
export const LOGO_TOO_BIG_MESSAGE = 'That file is too big for us to read. Please choose a logo file under 20 MB.';
export const LOGO_TYPE_MESSAGE = 'Please choose a PNG, JPEG, WebP or SVG picture of your logo.';
export const LOGO_UNREADABLE_MESSAGE = 'We could not open that picture. Please try a different file.';
export const LOGO_STILL_TOO_BIG_MESSAGE = 'We could not make that logo small enough. Please try a simpler version of it.';

export type LogoKind = 'png' | 'jpeg' | 'webp' | 'svg';

const BY_MIME: Record<string, LogoKind> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};
const BY_EXT: Record<string, LogoKind> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', svg: 'svg' };

/** What kind of picture a chosen file claims to be (its type, else its extension); null when it is none of the four. */
export function logoKindOf(type: string, name: string): LogoKind | null {
  const byMime = BY_MIME[type.trim().toLowerCase()];
  if (byMime) return byMime;
  if (type.trim() !== '' && type !== 'application/octet-stream') return null;
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return BY_EXT[ext] ?? null;
}

/** What the file picker offers. */
export const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg';

export type LogoCheck = { ok: true; kind: LogoKind } | { ok: false; message: string };

/** The first look at a chosen file: its type and its size. */
export function checkLogoFile(file: { type: string; name: string; size: number }): LogoCheck {
  const kind = logoKindOf(file.type, file.name);
  if (!kind) return { ok: false, message: LOGO_TYPE_MESSAGE };
  if (file.size > LOGO_MAX_INPUT_BYTES) return { ok: false, message: LOGO_TOO_BIG_MESSAGE };
  if (file.size === 0) return { ok: false, message: LOGO_UNREADABLE_MESSAGE };
  return { ok: true, kind };
}

/** The size to draw at: the longest side at most LOGO_MAX_SIDE. A drawing (SVG) has no fixed size, so it is drawn at the full side. */
export function planLogoSize(width: number, height: number, opts: { vector?: boolean } = {}): { width: number; height: number } {
  const w = Number.isFinite(width) && width > 0 ? width : LOGO_MAX_SIDE;
  const h = Number.isFinite(height) && height > 0 ? height : LOGO_MAX_SIDE;
  const longest = Math.max(w, h);
  const scale = opts.vector ? LOGO_MAX_SIDE / longest : Math.min(1, LOGO_MAX_SIDE / longest);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export type Box = { left: number; top: number; width: number; height: number };

/** A pixel counts as see-through at or below this alpha. */
const CLEAR = 8;
/** A pixel counts as white when every colour channel is at or above this. */
const WHITE = 245;

/** Does the picture have see-through parts? More than half a percent of its pixels, so one stray pixel does not count. */
export function hasTransparency(rgba: ArrayLike<number>, width: number, height: number): boolean {
  const total = width * height;
  let clear = 0;
  for (let i = 0; i < total; i++) if (rgba[i * 4 + 3] < 250) clear++;
  return clear > total * 0.005;
}

/**
 * The box a logo really occupies. A picture with see-through parts is trimmed to what is not see-through (so a white
 * logo on nothing is kept); a solid picture is trimmed to what is not white. All empty: the whole picture.
 */
export function trimBox(rgba: ArrayLike<number>, width: number, height: number): Box {
  const alpha = hasTransparency(rgba, width, height);
  const full = { left: 0, top: 0, width, height };
  if (width < 1 || height < 1) return full;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const empty = alpha ? rgba[i + 3] <= CLEAR : rgba[i + 3] <= CLEAR || (rgba[i] >= WHITE && rgba[i + 1] >= WHITE && rgba[i + 2] >= WHITE);
      if (empty) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return full;
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export type Attempt = { mime: 'image/png' | 'image/jpeg'; scale: number; quality?: number };

/**
 * The encodings to try, in order. A picture with see-through parts stays a PNG and gets smaller; a solid one goes PNG
 * first, then JPEG at falling quality, then JPEG at a smaller size.
 */
export function encodeAttempts(transparent: boolean): Attempt[] {
  const png: Attempt[] = [{ mime: 'image/png', scale: 1 }];
  if (transparent) {
    for (const scale of [0.85, 0.7, 0.55, 0.42, 0.32, 0.24, 0.18, 0.12]) png.push({ mime: 'image/png', scale });
    return png;
  }
  for (const quality of [0.92, 0.85, 0.75, 0.65, 0.5]) png.push({ mime: 'image/jpeg', scale: 1, quality });
  for (const scale of [0.8, 0.6, 0.45, 0.3]) png.push({ mime: 'image/jpeg', scale, quality: 0.7 });
  return png;
}

export type Encoded = { size: number };

/**
 * Walk the attempts until one is under the limit. `encode` makes the picture at the given size (the browser draws a
 * canvas; a test uses sharp). Returns the winning attempt and what it made, or null when none fits.
 */
export async function runEncodePlan<T extends Encoded>(
  transparent: boolean,
  size: { width: number; height: number },
  encode: (attempt: Attempt, width: number, height: number) => Promise<T | null>,
  limit: number = LOGO_TARGET_BYTES,
): Promise<{ attempt: Attempt; width: number; height: number; result: T } | null> {
  for (const attempt of encodeAttempts(transparent)) {
    const width = Math.max(1, Math.round(size.width * attempt.scale));
    const height = Math.max(1, Math.round(size.height * attempt.scale));
    const result = await encode(attempt, width, height);
    if (result && result.size > 0 && result.size < limit) return { attempt, width, height, result };
  }
  return null;
}

/** The file name a shrunk logo is sent under. */
export const logoFileName = (mime: Attempt['mime']): string => (mime === 'image/jpeg' ? 'logo.jpg' : 'logo.png');

// ── The plate a logo sits on in the ads ──

export type PlateStats = {
  /** Share of pixels that are see-through (alpha under 128), 0 to 1. */
  clearShare: number;
  /** Mean relative luminance (0 black to 1 white) of the pixels that are not see-through. */
  visibleLuminance: number;
};

export type Plate = 'white' | 'dark';

/** The dark plate's colour. */
export const DARK_PLATE = '#1f2937';

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

/** WCAG relative luminance of one sRGB colour. */
export const relativeLuminance = (r: number, g: number, b: number): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** Contrast ratio of a colour of this luminance against white. */
export const contrastAgainstWhite = (luminance: number): number => 1.05 / (luminance + 0.05);

/** Measure a picture's pixels (RGBA) for the plate choice. */
export function plateStats(rgba: ArrayLike<number>, width: number, height: number): PlateStats {
  const total = Math.max(1, width * height);
  let clear = 0;
  let sum = 0;
  let seen = 0;
  for (let i = 0; i < width * height; i++) {
    const a = rgba[i * 4 + 3];
    if (a < 128) {
      clear++;
      continue;
    }
    sum += relativeLuminance(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    seen++;
  }
  return { clearShare: clear / total, visibleLuminance: seen > 0 ? sum / seen : 0 };
}

/**
 * Which plate a logo is drawn on so a viewer can always see it. A solid logo (a white or very light background of its own)
 * sits on white, as its own background is the plate. A see-through logo whose visible parts are light, which would vanish
 * on white (contrast under 2:1), sits on a dark plate. Everything else sits on white.
 */
export function choosePlate(stats: PlateStats): Plate {
  const seeThrough = stats.clearShare > 0.02;
  if (seeThrough && contrastAgainstWhite(stats.visibleLuminance) < 2) return 'dark';
  return 'white';
}
