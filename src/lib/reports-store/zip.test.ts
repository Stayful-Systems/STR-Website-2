import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, zipBytes, zipEntries } from '../ad-packs/download.ts';
import { reportZipEntries, makePdfRenderer, ZIP_DEADLINE_MS, type ZipLead } from './zip.ts';

const NOW = new Date(Date.UTC(2026, 10, 29, 12, 0, 0));
const dec = new TextDecoder();
const bytes = (s: string) => new TextEncoder().encode(s);
const lead = (n: number, title = `${n} High Street, Leeds`): ZipLead => ({ id: `id-${n}`, createdAt: '2026-11-0' + n + 'T10:00:00Z', title });

async function build(leads: ZipLead[], opts: Parameters<typeof reportZipEntries>[1]) {
  const parts: Uint8Array[] = [];
  for await (const c of zipEntries(reportZipEntries(leads, opts), NOW)) parts.push(c);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function parse(zip: Uint8Array) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  assert.equal(v.getUint16(eocd + 8, true), count);
  let p = v.getUint32(eocd + 16, true);
  const out: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true);
    const off = v.getUint32(p + 42, true);
    const name = dec.decode(zip.subarray(p + 46, p + 46 + nl));
    const lnl = v.getUint16(off + 26, true);
    const start = off + 30 + lnl;
    const data = zip.subarray(start, start + size);
    assert.equal(crc32(data), crc, `crc of ${name}`);
    out.push({ name, data });
    p += 46 + nl;
  }
  return out;
}

test('zipBytes equals zipEntries for the same set and now', async () => {
  const set = [{ name: 'a.txt', bytes: bytes('abc') }, { name: 'b/c.txt', bytes: bytes('defgh') }];
  const a = await zipBytes(set.map((s) => ({ name: s.name, read: async () => s.bytes })), NOW);
  const parts: Uint8Array[] = [];
  for await (const c of zipEntries(set, NOW)) parts.push(c);
  const b = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { b.set(p, at); at += p.length; }
  assert.deepEqual(a, b);
});

test('all succeed: unique safe names, duplicates numbered', async () => {
  const leads = [lead(1, 'Same Road'), lead(1, 'Same Road'), lead(2)];
  const included: string[] = [];
  const zip = await build(leads, { render: async (l) => bytes('pdf ' + l.id), deadlineAt: Infinity, onIncluded: (id) => included.push(id) });
  const entries = parse(zip);
  assert.equal(entries.length, 3);
  const names = entries.map((e) => e.name);
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 3);
  assert.ok(names[1].includes('(2)'));
  for (const n of names) assert.ok(n.endsWith('.pdf') && !/[\/\\:*?"<>|]/.test(n));
  assert.equal(included.length, 3);
  assert.ok(!names.includes('not-included.txt'));
});

test('a render that throws is listed, zip still parses', async () => {
  const leads = [lead(1), lead(2, 'Broken House'), lead(3)];
  const entries = parse(await build(leads, { render: async (l) => { if (l.id === 'id-2') throw new Error('boom'); return bytes('x'); }, deadlineAt: Infinity }));
  assert.equal(entries.length, 3);
  const note = entries.find((e) => e.name === 'not-included.txt')!;
  const text = dec.decode(note.data);
  assert.ok(text.includes('These reports are not in this zip.'));
  assert.ok(text.includes('Could not be made:'));
  assert.ok(text.includes('Broken House'));
  assert.ok(text.includes('\r\n'));
  assert.ok(!entries.some((e) => e.name.startsWith('Broken House')));
});

test('null and empty renders are listed as could not be made', async () => {
  const entries = parse(await build([lead(1), lead(2)], { render: async (l) => (l.id === 'id-1' ? null : new Uint8Array(0)), deadlineAt: Infinity }));
  assert.deepEqual(entries.map((e) => e.name), ['not-included.txt']);
});

test('deadline passed: rest not rendered, listed as took too long', async () => {
  let t = 0;
  let calls = 0;
  const leads = [lead(1), lead(2, 'Late One'), lead(3, 'Late Two')];
  const entries = parse(await build(leads, {
    render: async () => { calls += 1; t = 1000; return bytes('x'); },
    deadlineAt: 500,
    nowMs: () => t,
  }));
  assert.equal(calls, 1);
  const text = dec.decode(entries.find((e) => e.name === 'not-included.txt')!.data);
  assert.ok(text.includes('Took too long'));
  assert.ok(text.includes('Late One') && text.includes('Late Two'));
  assert.ok(!text.includes('Could not be made:'));
  assert.equal(ZIP_DEADLINE_MS, 240_000);
});

test('brand cached once per funnel; load null is listed', async () => {
  let brandCalls = 0;
  let rendered = 0;
  const render = makePdfRenderer({
    load: async (id) => (id === 'id-3' ? null : { result: { property: {}, financials: {} }, email: 'a@b.c', funnelBrand: { name: 'F' } }),
    brandFor: async () => { brandCalls += 1; return {} as never; },
    renderPdf: async () => { rendered += 1; return Buffer.from('pdf'); },
  });
  const entries = parse(await build([lead(1), lead(2), lead(3, 'Gone House')], { render, deadlineAt: Infinity }));
  assert.equal(brandCalls, 1);
  assert.equal(rendered, 2);
  assert.ok(dec.decode(entries.find((e) => e.name === 'not-included.txt')!.data).includes('Gone House'));
});
