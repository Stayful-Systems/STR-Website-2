import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { harness, type Harness } from './test-store.ts';
import { runRenderQueue, type RenderDeps } from './render-core.ts';
import { DEFAULT_RENDER_SETTINGS, kindOf, type RenderRow } from './render-store.ts';
import { FakeSandboxes, FakeStorage } from './render-test-store.ts';
import { EXAMPLE_OUT, exampleResultPath, type ExampleDeps } from './example-step.ts';
import { exampleResultFor } from './example-report.ts';
import { sampleAnalysis } from '../pdf/__fixtures__/sample.ts';
import { bannedClaimHits } from '../websites/checks.ts';
import { CTA_LINE } from './ld-angles.ts';
import { figureAmounts, figuresFromArea, figuresFromExample, feePctOfSentence, stillsLabel, type StillsFigures } from './stills-figures.ts';
import { copyLines, stillsCopy } from './stills-copy.ts';
import { buildStillsBrief, stillsBriefProblems, stillsPlan, STILLS_BRIEF_PATH, STILLS_MANIFEST_PATH, STILLS_OUT_DIR, STILLS_RENDERER_FILES, STILLS_SIZE_PX, type StillsFile } from './stills-brief.ts';
import { stillsGate } from './stills-gate.ts';
import { mergeStillsChecks, mergeVideoChecks } from './checks.ts';
import type { AdPackStore, PackAdRow } from './store-types.ts';

/** Ad engine v2 (step 1): the still ads' figures, copy, brief, gate, queueing and worker step, both routes. */

const OWNER = '3f9a2c11-1111-4111-8111-111111111111';
const APP_HOST = 'stay' + 'ful.co.uk';
const SOURCE = new RegExp('stay' + 'ful', 'i');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const COMPANY = 'Harbour & Pine';

const example = (): StillsFigures => {
  const f = figuresFromExample(exampleResultFor(sampleAnalysis(), 'Nottingham'), { feePct: 12 });
  assert.ok(f);
  return f;
};

// ── Figures ──

test('example figures: labelled with the bedrooms and no town, one example, no percentage, the fee only when set', () => {
  const r = sampleAnalysis();
  const f = example();
  assert.equal(f.source, 'example');
  assert.equal(f.label, `Example: a ${r.property.bedrooms}-bed. Every property is different.`);
  assert.doesNotMatch(f.label, /Nottingham|in /);
  assert.equal(f.basis, 'take-home');
  const rows = f.breakdown.rows;
  assert.equal(rows[rows.length - 1].kind, 'total');
  assert.equal(rows[0].amount - rows.filter((x) => x.kind === 'cost').reduce((a, b) => a + b.amount, 0), rows[rows.length - 1].amount);
  assert.equal(f.right.amount, f.big.amount);
  assert.equal(f.right.amount, rows[rows.length - 1].amount);
  if (f.left) assert.ok(f.left.amount < f.right.amount, 'the tenant card is only shown when the short-term let leaves more');
  for (const s of [f.label, f.right.sub, f.big.caption, ...rows.map((x) => x.label)]) assert.doesNotMatch(s, /%/);
  const noFee = figuresFromExample(r, { feePct: null });
  assert.ok(noFee);
  assert.equal(noFee.basis, 'net');
  assert.ok(!noFee.breakdown.rows.some((x) => x.label === 'Management'), 'without the operator’s fee no management line is invented');
  assert.match(noFee.right.sub, /after platform fees and cleaning/);
  assert.ok(noFee.bars && noFee.bars.length === 12 && noFee.bars.every((v) => v >= 0 && v <= 1));
});

test('area figures (Academy): a typical N-bed from N reports, no town, the short-term let card alone, none without a net figure', () => {
  const f = figuresFromArea({ bedrooms: 3, sampleCount: 14, gross: 3900, net: 2050, takeHome: 1600 });
  assert.ok(f);
  assert.equal(f.label, 'Example: a typical 3-bed, from 14 reports. Every property is different.');
  assert.equal(f.left, null);
  assert.equal(f.right.amount, 1600);
  assert.deepEqual(f.breakdown.rows.map((r) => r.amount), [3900, 1850, 450, 1600]);
  assert.equal(figuresFromArea({ bedrooms: 3, sampleCount: 14, gross: 3900, net: null, takeHome: null }), null);
  assert.equal(figuresFromArea(null), null);
  assert.equal(stillsLabel(2), 'Example: a 2-bed. Every property is different.');
  assert.equal(feePctOfSentence('Our management fee is 12.5%.'), 12.5);
  assert.equal(feePctOfSentence(null), null);
});

// ── Copy ──

test('copy: the CTA, one accent per line, no source brand, no claim; lead database names its areas, the Academy no town', () => {
  const f = example();
  const ld = stillsCopy({ route: 'leaddb', company: COMPANY, coverage: { mode: 'areas', areas: ['Leeds', 'York'] }, figures: f, photoAngle: '17', carouselAngle: '3a' });
  const ac = stillsCopy({ route: 'academy', company: COMPANY, coverage: null, figures: figuresFromArea({ bedrooms: 3, sampleCount: 14, gross: 3900, net: 2050, takeHome: null })!, photoAngle: '17', carouselAngle: '3a' });
  for (const c of [ld, ac]) {
    assert.equal(c.photo_compare.cta, CTA_LINE);
    assert.equal(c.carousel.length, 5);
    assert.deepEqual(c.carousel.map((x) => x.object), ['away', 'compare', 'breakdown', 'report', 'offer']);
    assert.ok(c.photo_compare.benefits.includes('You stay the owner'));
    assert.match(c.carousel[4].lines[0], /stay the owner/);
    for (const raw of [c.photo_compare.hook, c.photo_breakdown.hook, ...c.carousel.flatMap((x) => x.lines)]) assert.ok(raw.split('*').length === 1 || raw.split('*').length === 3, raw);
    for (const line of copyLines(c)) {
      assert.doesNotMatch(line, SOURCE);
      assert.doesNotMatch(line, /you will earn|guarantee|up to|%/i);
      assert.deepEqual(bannedClaimHits(line), [], line);
    }
  }
  assert.match(ld.carousel[4].lines[0], /in Leeds and York/);
  assert.ok(copyLines(ac).every((l) => !/Nottingham|Leeds|York/.test(l)), 'the Academy names no town');
});

// ── Brief ──

test('the brief built here is valid for ad-render/v2/brief.py (the same closed field set)', () => {
  const f = example();
  const copy = stillsCopy({ route: 'leaddb', company: COMPANY, coverage: { mode: 'uk', areas: [] }, figures: f, photoAngle: '17', carouselAngle: '3a' });
  const b = buildStillsBrief({ company: COMPANY, colour: '#1F4E79', logo: 'assets/logo.png', figures: f, copy });
  assert.deepEqual(stillsBriefProblems(b), []);
  assert.equal(b.outputs.length, 11);
  assert.ok(b.outputs.filter((o) => o.layout.startsWith('carousel')).every((o) => o.size === '1x1'));
  const py = spawnSync('python3', ['-c', "import sys,json; sys.path.insert(0, sys.argv[1]); import brief; brief.validate(json.load(sys.stdin)); print('ok')", path.resolve(import.meta.dirname, '..', '..', '..', 'ad-render', 'v2')], {
    input: JSON.stringify(b),
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (py.error) return; // no python3 here: the Python tests cover the validator
  assert.equal(py.stdout.trim(), 'ok', py.stderr);
  assert.ok(stillsBriefProblems({ ...b, brand: { ...b.brand, colour: 'blue' } }).includes('colour'));
  assert.ok(STILLS_RENDERER_FILES.every((p) => !p.startsWith('/') && !p.includes('..')));
});

// ── Gate ──

function manifestFor(f: StillsFigures, opts: { company?: string; dropLabel?: boolean; extraPound?: number; smallPx?: number; offSafe?: boolean; source?: boolean } = {}): StillsFile[] {
  return stillsPlan().map((p) => {
    const { width, height } = STILLS_SIZE_PX[p.size];
    const y = p.size === '9x16' ? 400 : 100;
    const texts: StillsFile['texts'] = [
      { text: opts.company ?? COMPANY, role: 'label', px: 34, box: [400, y, 680, y + 40] },
      { text: 'Renting rules changed?', role: 'headline', px: opts.smallPx ?? 88, box: [60, y + 60, 1000, y + 160] },
      { text: `£${f.right.amount.toLocaleString('en-GB')}`, role: 'headline', px: 100, box: [600, y + 300, 900, y + 400] },
    ];
    if (!opts.dropLabel) texts.push({ text: f.label, role: 'label', px: 34, box: [200, y + 500, 880, y + 540] });
    if (opts.extraPound) texts.push({ text: `£${opts.extraPound}`, role: 'read', px: 42, box: [60, y + 560, 300, y + 600] });
    if (opts.offSafe && p.size === '9x16') texts.push({ text: 'Free', role: 'label', px: 34, box: [60, 1500, 300, 1540] });
    if (opts.source) texts.push({ text: 'Short-let management for UK landlords', role: 'small', px: 32, box: [60, y + 620, 900, y + 660] });
    return { file: p.file, layout: p.layout, size: p.size, width, height, texts, minPx: Math.min(...texts.map((t) => t.px)), insideSafe: !(opts.offSafe && p.size === '9x16') };
  });
}

test('the gate passes clean stills and names each broken rule in plain words', () => {
  const f = example();
  const gate = (files: StillsFile[]) => stillsGate({ files, plan: stillsPlan(), company: COMPANY, label: f.label, amounts: figureAmounts(f), feePct: 12 });
  assert.deepEqual(gate(manifestFor(f)), []);
  const rules = (files: StillsFile[]) => new Set(gate(files).map((p) => p.rule));
  assert.ok(rules(manifestFor(f, { company: 'Someone Else' })).has('stills_brand'));
  assert.ok(rules(manifestFor(f, { dropLabel: true })).has('stills_label'));
  assert.ok(rules(manifestFor(f, { extraPound: 5 })).has('stills_figure'));
  assert.ok(rules(manifestFor(f, { smallPx: 60 })).has('stills_type'));
  assert.ok(rules(manifestFor(f, { offSafe: true })).has('stills_safe'));
  assert.ok(rules(manifestFor(f, { source: true })).has('stills_source'));
  assert.ok(rules(manifestFor(f).slice(1)).has('stills_missing'));
  for (const p of gate(manifestFor(f, { dropLabel: true, extraPound: 5 }))) assert.doesNotMatch(p.detail, /£\s?\d/, 'a problem never quotes a figure');
});

test('the stills row joins the checks as warnings (never blocking), and survives a later video merge', () => {
  const merged = mergeStillsChecks({ ok: true, failures: [], warnings: [], results: [] }, [{ where: 'pictures 17-card1-1x1.png', detail: 'Your company name is not on this picture.' }]);
  assert.equal(merged.ok, true);
  const row = merged.results.find((r) => r.check === 'stills');
  assert.ok(row && row.ok === false && row.warnings === 1 && row.ran === true);
  const after = mergeVideoChecks(merged, []);
  assert.ok(after.results.some((r) => r.check === 'stills'), 'the stills row is kept');
  assert.equal(after.warnings.filter((w) => w.check === 'stills').length, 1);
});

// ── Queueing and the worker step ──

type Rig = { h: Harness; deps: RenderDeps; storage: FakeStorage; sandboxes: FakeSandboxes; packId: string };

async function rig(route: 'academy' | 'leaddb', o: { manifest?: (f: StillsFigures) => StillsFile[]; feePct?: number | null } = {}): Promise<Rig> {
  const h = harness({ exampleReports: true, stills: true });
  const brand = { company: COMPANY, logoUrl: 'https://cdn.example.test/logo.png', brandColour: '#1F4E79', feePct: o.feePct === undefined ? 12 : o.feePct, areas: ['Nottingham'], photoUrl: null };
  const input =
    route === 'leaddb'
      ? { areaKey: 'NG7', photos: [], brand, domain: APP_HOST, route: 'leaddb' as const, sitePath: 'harbour-calc', websiteId: '00000000-0000-4000-8000-0000000000aa' }
      : { areaKey: 'NG7', photos: [], brand, domain: 'harbourandpine.co.uk' };
  const made = await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input });
  assert.ok(made.ok && !made.dry, JSON.stringify(made));
  const packId = (made as { packId: string }).packId;
  const advance = (ms: number) => (h.now = new Date(h.now.getTime() + ms));
  const sandboxes = new FakeSandboxes(advance);
  const storage = new FakeStorage();
  sandboxes.opts.onRun = () => {
    advance(4_000);
    return { exitCode: 0, stderr: '', timedOut: false };
  };
  const ex: ExampleDeps = {
    runExample: async () => ({ result: sampleAnalysis(), costPence: 10 }),
    snapshotRow: async () => null,
    renderPdf: async () => new TextEncoder().encode('%PDF-1.4'),
  };
  const deps: RenderDeps = {
    packs: h.store as AdPackStore,
    renders: h.renders,
    sandbox: sandboxes.factory,
    synth: async () => ({ ok: false, code: 'failed' }),
    storage,
    fetchImage: async () => ({ bytes: PNG, contentType: null }),
    rendererFiles: async (list) => (list ?? []).map((p) => ({ path: `ad-render/${p}`, content: new TextEncoder().encode('#') })),
    sandboxCpuSecondPence: async () => 0.00280889,
    renderSettings: async () => ({ ...DEFAULT_RENDER_SETTINGS }),
    now: () => h.now,
    example: ex,
  };
  // The fake sandbox answers with a manifest drawn from the figures the step will use.
  const setOutputs = (f: StillsFigures) => {
    sandboxes.opts.outputs = {
      [`${EXAMPLE_OUT}/pages.json`]: new TextEncoder().encode(JSON.stringify({ pages: [1, 2, 3, 4].map((i) => ({ file: `page-${i}.png`, width: 1190, height: 1684, masked: 3, stamped: true })), targets: [] })),
      ...Object.fromEntries([1, 2, 3, 4].map((i) => [`${EXAMPLE_OUT}/page-${i}.png`, PNG])),
      [STILLS_MANIFEST_PATH]: new TextEncoder().encode(JSON.stringify({ version: 3, files: (o.manifest ?? manifestFor)(f).map((m) => ({ file: m.file, layout: m.layout, size: m.size, width: m.width, height: m.height, texts: m.texts, min_px: m.minPx, inside_safe: m.insideSafe })) })),
      ...Object.fromEntries(stillsPlan().map((p) => [`${STILLS_OUT_DIR}/${p.file}`, PNG])),
    };
  };
  (sandboxes as unknown as { setOutputs: typeof setOutputs }).setOutputs = setOutputs;
  return { h, deps, storage, sandboxes, packId };
}

const rowsOf = (r: Rig): RenderRow[] => [...r.h.renders.rows.values()];
const adsOf = (r: Rig): PackAdRow[] => [...r.h.store.ads.values()];

test('the Academy queues its stills at generation, after the video; the lead database queues them after the example report', async () => {
  const a = await rig('academy');
  assert.deepEqual(rowsOf(a).map(kindOf), ['notice', 'stills']);
  const l = await rig('leaddb');
  assert.deepEqual(rowsOf(l).map(kindOf), ['example_report']);
  l.sandboxes.opts.outputs = { [`${EXAMPLE_OUT}/pages.json`]: new TextEncoder().encode(JSON.stringify({ pages: [{ file: 'page-1.png', width: 10, height: 10, masked: 1, stamped: true }], targets: [] })), [`${EXAMPLE_OUT}/page-1.png`]: PNG };
  const rep = await runRenderQueue(l.deps);
  assert.equal(rep.results[0].outcome, 'done', JSON.stringify(rep.results));
  assert.ok(rowsOf(l).map(kindOf).includes('stills'));
});

async function runStills(r: Rig, f: StillsFigures): Promise<void> {
  (r.sandboxes as unknown as { setOutputs: (f: StillsFigures) => void }).setOutputs(f);
  for (const row of rowsOf(r)) if (kindOf(row) !== 'stills' && row.state === 'queued') row.state = 'failed';
  const rep = await runRenderQueue(r.deps);
  assert.equal(rep.results.length, 1);
  assert.equal(rep.results[0].outcome, 'done', JSON.stringify(rep.results));
}

test('Academy: the stills (from the pinned area figure) replace the 17 and 3a pictures; the 5b video slot is untouched', async () => {
  const r = await rig('academy');
  const brand = adsOf(r).find((a) => a.angle === '5b')!.texts.brand!;
  assert.ok(brand.stillsFigure, 'the area figure parts are pinned at generation');
  const f = figuresFromArea(brand.stillsFigure)!;
  assert.ok(f);
  const before5b = structuredClone(adsOf(r).find((a) => a.angle === '5b')!.files);
  await runStills(r, f);
  const ad17 = adsOf(r).find((a) => a.angle === '17')!;
  const ad3a = adsOf(r).find((a) => a.angle === '3a')!;
  assert.deepEqual(ad17.files.images.map((i) => i.name), ['17-card1-1x1.png', '17-card1-4x5.png', '17-card1-9x16.png', '17-card2-1x1.png', '17-card2-4x5.png', '17-card2-9x16.png']);
  assert.ok(ad17.files.images.every((i) => i.path.includes(`/v1/stills/`)));
  assert.equal(ad3a.files.images.length, 5);
  assert.deepEqual(adsOf(r).find((a) => a.angle === '5b')!.files, before5b);
  const pack = await r.h.store.getPack(OWNER);
  assert.ok(pack?.checks?.results.some((x) => x.check === 'stills' && x.ok));
  // The brief: a typical-bed label, no town, the company, the area figure only.
  const brief = JSON.parse(new TextDecoder().decode(r.sandboxes.created.at(-1)!.sandbox.files.get(STILLS_BRIEF_PATH)!));
  assert.match(brief.label, /^Example: a typical \d+-bed, from \d+ reports?\. Every property is different\.$/);
  assert.doesNotMatch(JSON.stringify(brief.copy), /Nottingham/);
  assert.equal(brief.brand.company, COMPANY);
  assert.equal(brief.brand.logo, 'assets/logo.png');
});

test('lead database: the stills use the example report kept with the version, and name the coverage areas', async () => {
  const r = await rig('leaddb');
  const pack = (await r.h.store.getPack(OWNER))!;
  const result = exampleResultFor(sampleAnalysis(), 'Nottingham');
  await r.storage.put(exampleResultPath(OWNER, pack.id, pack.version), new TextEncoder().encode(JSON.stringify({ source: 'run', result })), 'application/json');
  await r.h.renders.enqueue(pack.id, pack.version, pack.voiceKey ?? 'jane', 'stills');
  const f = figuresFromExample(result, { feePct: 12 })!;
  await runStills(r, f);
  const brief = JSON.parse(new TextDecoder().decode(r.sandboxes.created.at(-1)!.sandbox.files.get(STILLS_BRIEF_PATH)!));
  assert.equal(brief.label, f.label);
  assert.equal(brief.figures.right.amount, f.right.amount);
  assert.equal(adsOf(r).find((a) => a.angle === '3a')!.files.images.length, 5);
});

test('a refused set of stills is not attached: the earlier cards stay and the problems are warnings', async () => {
  const r = await rig('academy', { manifest: (f) => manifestFor(f, { dropLabel: true }) });
  const f = figuresFromArea(adsOf(r).find((a) => a.angle === '5b')!.texts.brand!.stillsFigure)!;
  const before = adsOf(r).find((a) => a.angle === '17')!.files.images.map((i) => i.path);
  await runStills(r, f);
  assert.deepEqual(adsOf(r).find((a) => a.angle === '17')!.files.images.map((i) => i.path), before);
  const row = rowsOf(r).find((x) => kindOf(x) === 'stills')!;
  assert.equal(row.stills?.attached, false);
  const pack = await r.h.store.getPack(OWNER);
  assert.equal(pack?.status, 'preview', 'never blocks the pack');
  assert.ok(pack?.checks?.warnings.some((w) => w.check === 'stills'));
  assert.ok(![...r.storage.files.keys()].some((k) => k.includes('/stills/')), 'nothing uploaded');
});

test('no figures to draw is final: no sandbox, the earlier cards stay', async () => {
  const r = await rig('academy');
  const ad = adsOf(r).find((a) => a.angle === '5b')!;
  delete ad.texts.brand!.stillsFigure;
  for (const row of rowsOf(r)) if (kindOf(row) !== 'stills') row.state = 'failed';
  const rep = await runRenderQueue(r.deps);
  assert.equal(rep.results[0].outcome, 'failed');
  assert.equal(rep.results[0].code, 'no_figures');
  assert.equal(r.sandboxes.created.length, 0);
});
