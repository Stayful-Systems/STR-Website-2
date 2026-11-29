import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, planZipFiles, safeZipName, zipBytes, zipStream, type ZipSource } from './download.ts';
import type { PackAdRow } from './store-types.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const src = (name: string, data: Uint8Array | null): ZipSource => ({ name, read: async () => data });

test('crc32 matches the known check value', () => {
  assert.equal(crc32(bytes('123456789')), 0xcbf43926);
});

test('safeZipName drops dot segments and odd characters', () => {
  assert.equal(safeZipName('../ad-1//a:b.png'), 'ad-1/a_b.png');
  assert.equal(safeZipName('/README.txt'), 'README.txt');
});

test('the zip is a valid archive: unzip lists it, tests it and gives the same bytes back', () => {
  return (async () => {
    const big = new Uint8Array(70_000).map((_, i) => i % 251);
    const zip = await zipBytes([src('README.txt', bytes('hello\nworld')), src('ad-1/a.png', big), src('ad-2/empty.txt', new Uint8Array(0))], new Date(Date.UTC(2026, 10, 29, 12, 0, 0)));
    const dir = mkdtempSync(join(tmpdir(), 'zipt-'));
    try {
      const file = join(dir, 'a.zip');
      writeFileSync(file, zip);
      let listing = '';
      try {
        listing = execFileSync('unzip', ['-l', file], { encoding: 'utf8' });
        execFileSync('unzip', ['-tq', file], { encoding: 'utf8' });
        for (const n of ['README.txt', 'ad-1/a.png', 'ad-2/empty.txt']) assert.ok(listing.includes(n), n);
        assert.deepEqual(new Uint8Array(execFileSync('unzip', ['-p', file, 'ad-1/a.png'], { maxBuffer: 1 << 24 })), big);
        assert.equal(execFileSync('unzip', ['-p', file, 'README.txt'], { encoding: 'utf8' }), 'hello\nworld');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        // No unzip here: read the central directory instead.
        const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
        const end = zip.length - 22;
        assert.equal(dv.getUint32(end, true), 0x06054b50);
        assert.equal(dv.getUint16(end + 10, true), 3);
        assert.equal(readFileSync(file).length, zip.length);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  })();
});

test('the end record points at the central directory, which names every entry with its size and crc', async () => {
  const zip = await zipBytes([src('a.txt', bytes('abc')), src('b/c.txt', bytes('defgh'))]);
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  const size = dv.getUint32(end + 12, true);
  const offset = dv.getUint32(end + 16, true);
  assert.equal(offset + size, end);
  assert.equal(dv.getUint32(offset, true), 0x02014b50);
  assert.equal(dv.getUint32(offset + 16, true), crc32(bytes('abc')));
  assert.equal(dv.getUint32(offset + 24, true), 3);
  assert.equal(dv.getUint32(offset + 42, true), 0, 'first file starts at 0');
});

test('an unreadable file stops the stream with an error, never a short zip', async () => {
  const stream = zipStream([src('a.txt', bytes('abc')), src('b.txt', null)]);
  const reader = stream.getReader();
  await assert.rejects(async () => {
    for (;;) {
      const { done } = await reader.read();
      if (done) return;
    }
  });
});

test('planZipFiles uses the owner rule of one download: only the owner’s own files, video only once ready', async () => {
  const mkAd = (ownerId: string, ready: boolean): PackAdRow =>
    ({
      id: 'ad-1',
      ownerId,
      files: {
        images: [{ name: 'x-card1-4x5.png', path: `${ownerId}/p/v1/x-card1-4x5.png`, width: 1, height: 1, contentType: 'image/png', bytes: 1 }],
        video: ready ? { status: 'ready', videos: [{ name: 'notice-4x5.mp4', path: `${ownerId}/p/v1/notice-4x5.mp4`, width: 1, height: 1, contentType: 'video/mp4', bytes: 1 }], poster: { name: 'notice-poster.png', path: `${ownerId}/p/v1/notice-poster.png`, width: 1, height: 1, contentType: 'image/png', bytes: 1 }, code: null, durationSeconds: 1 } : { status: 'making' },
      },
    }) as unknown as PackAdRow;
  const store = (ad: PackAdRow) => ({ getPackAd: async (owner: string, id: string) => (owner === ad.ownerId && id === ad.id ? ad : null) });
  const ask = [{ id: 'ad-1', folder: 'ad-1', files: ['x-card1-4x5.png', 'notice-4x5.mp4', 'nope.png', 'x-card1-4x5.png'] }];

  const ok = await planZipFiles(store(mkAd('o1', true)), 'o1', ask);
  assert.deepEqual(ok.map((f) => f.zipName), ['ad-1/x-card1-4x5.png', 'ad-1/notice-4x5.mp4']);
  const notReady = await planZipFiles(store(mkAd('o1', false)), 'o1', ask);
  assert.deepEqual(notReady.map((f) => f.zipName), ['ad-1/x-card1-4x5.png']);
  assert.deepEqual(await planZipFiles(store(mkAd('o1', true)), 'someone-else', ask), []);
});
