"use client";

/**
 * Batch 68 (Phase 1b): shrinking a picture in the browser before it is sent.
 *
 * A server action body is capped (next.config.ts, 4 MB), and a phone photo or a designer's logo is often far bigger.
 * `shrinkIfNeeded` is the photo path (as it was in StartForm: scale a big photo to a JPEG under SEND_LIMIT).
 * `prepareLogo` is the logo path: PNG, JPEG, WebP or SVG up to 20 MB in, a PNG (or JPEG when solid) under 900 KB out,
 * borders trimmed, longest side at most 1200 px, see-through parts kept. Every decision is in shrink-plan.ts.
 */
import {
  checkLogoFile,
  hasTransparency,
  LOGO_STILL_TOO_BIG_MESSAGE,
  LOGO_TARGET_BYTES,
  LOGO_UNREADABLE_MESSAGE,
  logoFileName,
  planLogoSize,
  runEncodePlan,
  trimBox,
  type Attempt,
  type LogoKind,
} from "./shrink-plan";

// A phone photo is often 3 to 8 MB; a server action carries a few MB at most. A big photo is scaled down in the browser first.
const SEND_LIMIT = 800 * 1024;

/** Scale a big photo down to something a server action can carry; a small one, or one the browser cannot read, goes as it is. */
export async function shrinkIfNeeded(file: File): Promise<File> {
  if (file.size <= SEND_LIMIT) return file;
  try {
    const bitmap = await createImageBitmap(file);
    let longest = 1800;
    let quality = 0.85;
    for (let i = 0; i < 6; i++) {
      const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= SEND_LIMIT) return new File([blob], "photo.jpg", { type: "image/jpeg" });
      quality = Math.max(0.4, quality - 0.1);
      longest = Math.round(longest * 0.8);
    }
  } catch {
    /* fall through: send it as it is and let the server say if it is too big */
  }
  return file;
}

export type LogoResult = { ok: true; file: File } | { ok: false; message: string };

type Drawable = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decode(file: File, kind: LogoKind): Promise<Drawable> {
  if (kind === "svg") {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("svg"));
        img.src = url;
      });
      // A drawing without its own size reads as 0 in some browsers: give it a plain shape.
      return { source: img, width: img.naturalWidth || 300, height: img.naturalHeight || 150, close: () => undefined };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const bitmap = await createImageBitmap(file);
  return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
}

const toBlob = (canvas: HTMLCanvasElement, mime: Attempt["mime"], quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

/**
 * A logo, made ready to send. Refuses a file that is not a picture of the four kinds, or over 20 MB, in plain words.
 * A PNG or JPEG that cannot be redrawn here (an old browser) goes as it is when it is already small enough.
 */
export async function prepareLogo(file: File): Promise<LogoResult> {
  const checked = checkLogoFile(file);
  if (!checked.ok) return checked;
  const asIs = (checked.kind === "png" || checked.kind === "jpeg") && file.size < LOGO_TARGET_BYTES;
  try {
    const drawn = await decode(file, checked.kind);
    try {
      const size = planLogoSize(drawn.width, drawn.height, { vector: checked.kind === "svg" });
      const first = document.createElement("canvas");
      first.width = size.width;
      first.height = size.height;
      const ctx = first.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(drawn.source, 0, 0, size.width, size.height);
      const pixels = ctx.getImageData(0, 0, size.width, size.height);
      const transparent = hasTransparency(pixels.data, size.width, size.height);
      const box = trimBox(pixels.data, size.width, size.height);
      const trimmed = document.createElement("canvas");
      trimmed.width = box.width;
      trimmed.height = box.height;
      const tctx = trimmed.getContext("2d");
      if (!tctx) throw new Error("canvas");
      tctx.drawImage(first, box.left, box.top, box.width, box.height, 0, 0, box.width, box.height);

      const won = await runEncodePlan(
        transparent,
        { width: box.width, height: box.height },
        async (attempt, width, height) => {
          const c = document.createElement("canvas");
          c.width = width;
          c.height = height;
          const cx = c.getContext("2d");
          if (!cx) return null;
          if (attempt.mime === "image/jpeg") {
            cx.fillStyle = "#ffffff";
            cx.fillRect(0, 0, width, height);
          }
          cx.drawImage(trimmed, 0, 0, width, height);
          const blob = await toBlob(c, attempt.mime, attempt.quality);
          return blob ? { size: blob.size, blob } : null;
        },
      );
      if (!won) return { ok: false, message: LOGO_STILL_TOO_BIG_MESSAGE };
      return { ok: true, file: new File([won.result.blob], logoFileName(won.attempt.mime), { type: won.attempt.mime }) };
    } finally {
      drawn.close();
    }
  } catch {
    if (asIs) return { ok: true, file };
    return { ok: false, message: LOGO_UNREADABLE_MESSAGE };
  }
}

/** Put a prepared file into a file input, so the form that holds it posts the prepared file instead of the chosen one. */
export function replaceInputFile(input: HTMLInputElement, file: File): void {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
}

