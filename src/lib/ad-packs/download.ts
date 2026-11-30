/**
 * Batch 38: which stored file an owner may download, as pure logic. The bucket
 * is private; an operator gets a short signed link, and only for a pack ad
 * that is theirs and a file name that ad really has.
 *
 * Pure: no network, no database, no server-only. The signer is injected.
 */
import type { AdPackStore } from './store-types.ts';

/** How long a download link works. */
export const DOWNLOAD_SECONDS = 300;

export type Signer = (path: string, expiresInSeconds: number, downloadName: string) => Promise<string | null>;

/**
 * The storage path of `fileName` on one of the owner's pack ads, or null:
 * not the owner's ad, no such file, or a path outside the owner's own folder.
 * `fileName` is an image name, or for the 5b ad (video ready) notice-9x16.mp4,
 * notice-4x5.mp4, notice-1x1.mp4 or notice-poster.png. The voice files in the
 * bucket (voice.mp3, script.json) are never offered.
 */
export async function downloadPath(store: Pick<AdPackStore, 'getPackAd'>, ownerId: string, packAdId: string, fileName: string): Promise<string | null> {
  if (typeof ownerId !== 'string' || ownerId === '' || typeof packAdId !== 'string' || packAdId === '' || typeof fileName !== 'string' || fileName === '') return null;
  const ad = await store.getPackAd(ownerId, packAdId);
  if (!ad || ad.ownerId !== ownerId) return null;
  const video = ad.files.video && ad.files.video.status === 'ready' ? ad.files.video : null;
  // Images, and (5b, once ready) the three MP4s and the poster. Nothing else is ever signed.
  const file = [...ad.files.images, ...(video ? [...video.videos, video.poster] : [])].find((f) => f.name === fileName);
  if (!file) return null;
  if (!file.path.startsWith(`${ownerId}/`) || file.path.includes('..')) return null;
  return file.path;
}

/** A short-lived signed link to one file of the owner's pack ad, or null. */
export async function signedDownloadUrlWith(store: Pick<AdPackStore, 'getPackAd'>, sign: Signer, ownerId: string, packAdId: string, fileName: string): Promise<string | null> {
  const path = await downloadPath(store, ownerId, packAdId, fileName);
  if (!path) return null;
  return sign(path, DOWNLOAD_SECONDS, fileName);
}

// ── Batch 68 (Phase 2b): "Download everything" as one zip ──

/** A file to put in the zip. `read` gives its bytes, or null when it cannot be read (the zip then stops, never half-lies). */
export type ZipSource = { name: string; read: () => Promise<Uint8Array | null> };

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip entry name: forward slashes, no leading slash, no `..`, no control characters. */
export function safeZipName(name: string): string {
  const parts = name.split('/').filter((p) => p !== '' && p !== '.' && p !== '..');
  return parts.map((p) => p.replace(/[\u0000-\u001f\u007f\\:*?"<>|]/g, '_')).join('/');
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getUTCFullYear());
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

const enc = new TextEncoder();
const MAX_ZIP = 0xffffffff;

/**
 * A minimal zip (method 0, stored: no compression, as pictures and videos are already compressed) from entries handed
 * over one at a time, so the whole archive is never in memory. The entry count is what was written (max 65535). No zip64: a file or a total over 4 GB throws.
 */
export async function* zipEntries(
  entries: AsyncIterable<{ name: string; bytes: Uint8Array }> | Iterable<{ name: string; bytes: Uint8Array }>,
  now: Date = new Date(),
): AsyncGenerator<Uint8Array> {
  const { time, date } = dosDateTime(now);
  const central: Uint8Array[] = [];
  let offset = 0;
  let count = 0;
  for await (const src of entries) {
    const name = enc.encode(safeZipName(src.name));
    if (name.length === 0) throw new Error('zip_bad_name');
    const bytes = src.bytes;
    if (count >= 0xffff) throw new Error('zip_too_many');
    count += 1;
    if (bytes.length > MAX_ZIP || offset + bytes.length > MAX_ZIP) throw new Error('zip_too_big');
    const crc = crc32(bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // names are UTF-8
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, bytes.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    const header = new Uint8Array(local.buffer);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, bytes.length, true);
    entry.setUint32(24, bytes.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    yield header;
    yield name;
    yield bytes;
    offset += header.length + name.length + bytes.length;
  }
  let size = 0;
  for (const part of central) {
    yield part;
    size += part.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  yield new Uint8Array(end.buffer);
}

/** The same zip from sources read one at a time. An unreadable source throws (the zip never half-lies). */
export async function* zipChunks(sources: readonly ZipSource[], now: Date = new Date()): AsyncGenerator<Uint8Array> {
  async function* inner(): AsyncGenerator<{ name: string; bytes: Uint8Array }> {
    for (const src of sources) {
      if (enc.encode(safeZipName(src.name)).length === 0) throw new Error('zip_bad_name');
      const bytes = await src.read();
      if (!bytes) throw new Error('zip_unreadable');
      yield { name: src.name, bytes };
    }
  }
  yield* zipEntries(inner(), now);
}

/** The whole zip in memory (tests and small archives). */
export async function zipBytes(sources: readonly ZipSource[], now?: Date): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const c of zipChunks(sources, now)) parts.push(c);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The zip as a stream for a response. A source that cannot be read errors the stream (the download fails, it is never short). */
export function zipStream(sources: readonly ZipSource[], now?: Date): ReadableStream<Uint8Array> {
  const it = zipChunks(sources, now);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await it.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch (e) {
        controller.error(e);
      }
    },
    async cancel() {
      await it.return(undefined);
    },
  });
}

export type ZipPlanAd = { id: string; folder: string; files: readonly string[] };
export type ZipPlanFile = { adId: string; fileName: string; zipName: string; path: string };

/**
 * Which stored files go in the zip, by the SAME owner rule as one download (downloadPath): the ad must be the owner's
 * and really have the file, and a video file only once it is ready. A file that fails the rule is left out. Duplicate
 * file names inside one ad are kept once.
 */
export async function planZipFiles(store: Pick<AdPackStore, 'getPackAd'>, ownerId: string, ads: readonly ZipPlanAd[]): Promise<ZipPlanFile[]> {
  const out: ZipPlanFile[] = [];
  for (const ad of ads) {
    for (const fileName of [...new Set(ad.files)]) {
      const path = await downloadPath(store, ownerId, ad.id, fileName);
      if (path) out.push({ adId: ad.id, fileName, zipName: `${ad.folder}/${fileName}`, path });
    }
  }
  return out;
}
