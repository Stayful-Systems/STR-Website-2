import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { harness, type Harness } from './test-store.ts';
import { runRenderQueue, type RenderDeps } from './render-core.ts';
import { DEFAULT_RENDER_SETTINGS, kindOf } from './render-store.ts';
import { FakeSandboxes, FakeStorage } from './render-test-store.ts';
import { EXAMPLE_OUT, exampleResultPath, type ExampleDeps } from './example-step.ts';
import { exampleResultFor } from './example-report.ts';
import { sampleAnalysis } from '../pdf/__fixtures__/sample.ts';
import { figuresFromExample, type StillsFigures } from './stills-figures.ts';
import { STILLS_BRIEF_PATH, STILLS_MANIFEST_PATH, STILLS_OUT_DIR, STILLS_SIZE_PX, stillsPlan, type StillsFile } from './stills-brief.ts';
import { parseCode } from './codes.ts';
import { ANGLE_CARDS, isStoryAngle } from './angle-cards.ts';
import { adLabelOf } from './links.ts';
import { isLibraryPhotoId } from './photo-library.ts';
import type { AdPackStore, PackAdRow } from './store-types.ts';
import type { GenerateInput, GenerateOk } from './generate-core.ts';

/**
 * Customer ad packs, three different angles (Zac, 30 Nov 2026), through the engine: each of a lead database pack's three
 * places tells its own catalogue angle, the next round tells three new ones, and the stills draw each ad its own way.
 */

const OWNER = '3f9a2c11-1111-4111-8111-111111111111';
const APP_HOST = 'stay' + 'ful.co.uk';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const COMPANY = 'Harbour & Pine';

const input = (): GenerateInput => ({
  areaKey: 'NG7',
  photos: [],
  brand: { company: COMPANY, logoUrl: 'https://cdn.example.test/logo.png', brandColour: '#1F4E79', feePct: 12, areas: ['Nottingham'], photoUrl: null },
  domain: APP_HOST,
  route: 'leaddb',
  sitePath: 'harbour-calc',
  websiteId: '00000000-0000-4000-8000-0000000000aa',
});

async function make(h: Harness): Promise<GenerateOk> {
  const r = await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: input() });
  assert.ok(r.ok && !r.dry, JSON.stringify(r));
  return r as GenerateOk;
}

const current = async (h: Harness): Promise<PackAdRow[]> => {
  const pack = (await h.store.getPack(OWNER))!;
  return (await h.store.listAds(OWNER, pack.id)).filter((a) => a.version === pack.version);
};

test('a new lead database pack: three places, three different catalogue angles, each carried by its code and its texts', async () => {
  const h = harness({ storyAngles: true });
  const r = await make(h);
  assert.equal(r.checks.ok, true, JSON.stringify(r.checks.failures));
  assert.ok(r.checks.results.some((x) => x.check === 'ld_angles' && x.ok));
  const ads = await current(h);
  assert.deepEqual(ads.map((a) => a.angle).sort(), ['17', '3a', '5b']);
  const stories = ads.map((a) => a.texts.story!);
  assert.ok(stories.every(Boolean), 'every ad stores its plan');
  assert.equal(new Set(stories.map((s) => s.angle)).size, 3);
  for (const a of ads) {
    const s = a.texts.story!;
    assert.equal(parseCode(a.code)?.angle, s.angle, 'the code carries the angle the ad tells');
    assert.ok(isStoryAngle(s.angle));
    assert.equal(a.adName, `${a.code} · ${ANGLE_CARDS[s.angle].label}`);
    assert.equal(adLabelOf(a), ANGLE_CARDS[s.angle].label);
    assert.equal(a.conceptId?.startsWith(`${s.angle}-`), true);
  }
  const byPlace = Object.fromEntries(ads.map((a) => [a.angle, a]));
  assert.deepEqual([byPlace['5b'].format, byPlace['3a'].format, byPlace['17'].format], ['phone_recording', 'carousel', 'photo']);
  assert.ok(byPlace['5b'].voiceKey, 'the video has a voice');
  assert.equal(byPlace['17'].voiceKey ?? null, null, 'the photo ad does not');
  assert.equal(byPlace['17'].files.video, null);
  // Its own words: frame one and the copy are the card's, filled for this customer.
  assert.ok(byPlace['5b'].texts.ld?.scriptLines?.length);
  assert.equal(byPlace['3a'].texts.ld?.scriptLines, undefined);
});

test('the next round tells three new angles, the photo ad changes look, and nothing warns against the last set', async () => {
  const h = harness({ storyAngles: true });
  await make(h);
  const first = (await current(h)).map((a) => a.texts.story!);
  const r2 = await make(h);
  assert.equal(r2.checks.ok, true, JSON.stringify(r2.checks.failures));
  const second = (await current(h)).map((a) => a.texts.story!);
  for (const s of second) assert.ok(!first.some((f) => f.angle === s.angle), `${s.angle} came back straight away`);
  assert.notEqual(second.find((s) => s.format === 'photo')!.look, first.find((s) => s.format === 'photo')!.look);
  assert.deepEqual(r2.checks.warnings.filter((w) => w.check === 'ld_angles'), []);
});

test('the off switch: ldStoryAngles false gives the fixed 5b / 3a / 17 set as before', async () => {
  const h = harness();
  await make(h);
  const ads = await current(h);
  assert.ok(ads.every((a) => !a.texts.story));
  assert.deepEqual(ads.map((a) => parseCode(a.code)?.angle).sort(), ['17', '3a', '5b']);
});

test('the Academy route never gets the new angles', async () => {
  const h = harness({ storyAngles: true });
  const r = await h.engine.generatePack({ ownerId: OWNER, by: 'operator', input: { ...input(), route: undefined, sitePath: undefined, domain: 'harbourandpine.co.uk' } });
  assert.ok(r.ok);
  assert.ok((await current(h)).every((a) => !a.texts.story));
});

// ── The worker: no magnifier video for a photo ad, and the stills draw each ad its own way ──

function manifestFor(f: StillsFigures): StillsFile[] {
  return stillsPlan().map((p) => {
    const { width, height } = STILLS_SIZE_PX[p.size];
    const y = p.size === '9x16' ? 400 : 100;
    const texts: StillsFile['texts'] = [
      { text: COMPANY, role: 'label', px: 34, box: [400, y, 680, y + 40] },
      { text: `£${f.right.amount.toLocaleString('en-GB')}`, role: 'headline', px: 100, box: [600, y + 300, 900, y + 400] },
      { text: f.label, role: 'label', px: 34, box: [200, y + 500, 880, y + 540] },
    ];
    return { file: p.file, layout: p.layout, size: p.size, width, height, texts, minPx: 34, insideSafe: true };
  });
}

test('after the example report: the phone video and the stills are queued, never the loupe; the stills brief gives each ad its look and telling', async () => {
  const h = harness({ storyAngles: true, exampleReports: true, stills: true });
  await make(h);
  const pack = (await h.store.getPack(OWNER))!;
  const advance = (ms: number) => (h.now = new Date(h.now.getTime() + ms));
  const sandboxes = new FakeSandboxes(advance);
  const storage = new FakeStorage();
  sandboxes.opts.onRun = () => {
    advance(4_000);
    return { exitCode: 0, stderr: '', timedOut: false };
  };
  const result = exampleResultFor(sampleAnalysis(), 'Nottingham');
  const f = figuresFromExample(result, { feePct: 12 })!;
  sandboxes.opts.outputs = {
    [`${EXAMPLE_OUT}/pages.json`]: new TextEncoder().encode(JSON.stringify({ pages: [{ file: 'page-1.png', width: 10, height: 10, masked: 1, stamped: true }], targets: [] })),
    [`${EXAMPLE_OUT}/page-1.png`]: PNG,
    [STILLS_MANIFEST_PATH]: new TextEncoder().encode(JSON.stringify({ version: 3, files: manifestFor(f).map((m) => ({ file: m.file, layout: m.layout, size: m.size, width: m.width, height: m.height, texts: m.texts, min_px: m.minPx, inside_safe: m.insideSafe })) })),
    ...Object.fromEntries(stillsPlan().map((p) => [`${STILLS_OUT_DIR}/${p.file}`, PNG])),
  };
  const ex: ExampleDeps = { runExample: async () => ({ result: sampleAnalysis(), costPence: 10 }), snapshotRow: async () => null, renderPdf: async () => new TextEncoder().encode('%PDF-1.4') };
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
  const rep = await runRenderQueue(deps);
  assert.equal(rep.results[0].outcome, 'done', JSON.stringify(rep.results));
  const kinds = [...h.renders.rows.values()].map(kindOf);
  assert.ok(kinds.includes('phone') && kinds.includes('stills'), kinds.join(','));
  assert.ok(!kinds.includes('loupe'), 'a photo ad has no magnifier video');

  // The stills: the example kept with the version, then only the stills row runs.
  await storage.put(exampleResultPath(OWNER, pack.id, pack.version), new TextEncoder().encode(JSON.stringify({ source: 'run', result })), 'application/json');
  for (const row of h.renders.rows.values()) if (kindOf(row) !== 'stills' && row.state === 'queued') row.state = 'failed';
  const rs = await runRenderQueue(deps);
  assert.equal(rs.results[0].outcome, 'done', JSON.stringify(rs.results));
  const brief = JSON.parse(new TextDecoder().decode(sandboxes.created.at(-1)!.sandbox.files.get(STILLS_BRIEF_PATH)!));
  const ads = await current(h);
  const s17 = ads.find((a) => a.angle === '17')!.texts.story!;
  const s3a = ads.find((a) => a.angle === '3a')!.texts.story!;
  const photoOuts = brief.outputs.filter((o: { file: string }) => o.file.startsWith('17-'));
  const carOuts = brief.outputs.filter((o: { file: string }) => o.file.startsWith('3a-'));
  assert.ok(photoOuts.every((o: { look: string }) => o.look === s17.look));
  assert.ok(carOuts.every((o: { look: string }) => o.look === s3a.look));
  assert.notEqual(s17.look, s3a.look);
  assert.equal(brief.copy.photo_compare.hook, ANGLE_CARDS[s17.angle].stills.hook);
  assert.deepEqual(brief.copy.carousel[0].lines, [ANGLE_CARDS[s3a.angle].stills.card1[0]], 'card one is the hook alone, on the bars');
  assert.equal(brief.copy.carousel[0].object, 'hookbars');
  // 1 Dec 2026: no photo of their own, so the photo ad opens on the library photo chosen at generation; only that file goes in.
  assert.ok(isLibraryPhotoId(s17.photo), 'a library photo was chosen');
  assert.equal(brief.brand.photo, 'assets/photo.jpg');
  const sent = [...sandboxes.created.at(-1)!.sandbox.files.keys()];
  assert.ok(sent.includes('assets/photo.jpg'));
  assert.ok(!sent.some((p) => p.startsWith('ad-render/library/')), 'the library folder itself never goes into the render');
  const py = spawnSync('python3', ['-c', "import sys,json; sys.path.insert(0, sys.argv[1]); import brief; brief.validate(json.load(sys.stdin)); print('ok')", path.resolve(import.meta.dirname, '..', '..', '..', 'ad-render', 'v2')], {
    input: JSON.stringify(brief),
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (!py.error) assert.equal(py.stdout.trim(), 'ok', py.stderr);
  assert.equal(ads.find((a) => a.angle === '3a')!.files.images.length, 5);
  assert.equal(ads.find((a) => a.angle === '17')!.files.images.length, 6);
});

test('the photo library: a new photo each round, and none at all when the customer has their own photos', async () => {
  const h = harness({ storyAngles: true });
  await make(h);
  const p1 = (await current(h)).find((a) => a.angle === '17')!.texts.story!.photo;
  await make(h);
  const p2 = (await current(h)).find((a) => a.angle === '17')!.texts.story!.photo;
  assert.ok(isLibraryPhotoId(p1) && isLibraryPhotoId(p2));
  assert.notEqual(p1, p2, 'the next set opens on a different photo');
  for (const a of await current(h)) if (a.angle !== '17') assert.equal(a.texts.story!.photo, undefined, 'only the photo ad carries it');

  const own = harness({ storyAngles: true });
  const r = await own.engine.generatePack({ ownerId: OWNER, by: 'operator', input: { ...input(), photos: [`${OWNER}/uploads/one.jpg`] } });
  assert.ok(r.ok, JSON.stringify(r));
  const pack = (await own.store.getPack(OWNER))!;
  const s17 = (await own.store.listAds(OWNER, pack.id)).find((a) => a.angle === '17')!.texts.story!;
  assert.equal(s17.photo, undefined, 'their own photo always comes first');
});
