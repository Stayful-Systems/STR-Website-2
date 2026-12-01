/**
 * Ad engine v2 (step 1): the render worker's step for the still ads (ad_pack_renders kind 'stills'). ONE engine for both
 * routes; the render itself (ad-render/v2/stills.py, PIL) runs in the sandbox, never in a request, and the generation's
 * 60 s server action only queues the row.
 *
 *   queued   lead database: by the example report step once the report exists (afterExample), or when it fell back
 *            (fallBackFromExample: the area figure then); Academy: at generation, beside the notice video
 *   a  the pack must still be on the row's version, in preview or approved (else superseded, no cost)
 *   b  the figures: lead database from the example report kept with the version (`example/result.json`, already made
 *      safe), else (and always on the Academy) the area figure pinned on the 5b ad (VideoBrand.stillsFigure). None:
 *      `no_figures`, final; the earlier cards stay
 *   c  the copy (stills-copy.ts stillsCopy: the one function step 3 replaces), the brief (stills-brief.ts), the cap
 *   d  the sandbox: venv, Pillow, stills.py; the pictures and stills.json read back; ALWAYS stopped
 *   e  the gate (stills-gate.ts) on what was really drawn. Clean: the pictures go to `v<n>/stills/` and REPLACE the 17
 *      and 3a ads' pictures (their video slots kept). Any problem: nothing is attached, the earlier cards stay, and the
 *      problems are recorded as `stills` warnings. Either way the pack's checks get the stills row (mergeStillsChecks)
 *   f  the cost (sandbox seconds) on the row, the pack and ad_pack_runs (settle), so the month's cap sees it
 *
 * Never logs a figure, a text or an address: a pack id and a code.
 *
 * Pure: no network, no database, no server-only.
 */
import { libraryFileOf } from './photo-library.ts';
import type { AnalysisResult } from '../types.ts';
import { mergeStillsChecks } from './checks.ts';
import { coverageOfPack } from './coverage.ts';
import { exampleResultPath } from './example-step.ts';
import { strippedFromRow } from './example-report.ts';
import { monthStartIso } from './month.ts';
import {
  attemptPence,
  fetchAsset,
  MIN_SANDBOX_SECONDS,
  normaliseColour,
  RenderFail,
  ROUTE_MAX_SECONDS,
  ROUTE_RESERVE_SECONDS,
  settle,
  VENV,
  wholePence,
  type RenderDeps,
  type RenderLine,
  type SandboxLike,
  type SandboxRun,
} from './render-core.ts';
import type { RenderRow, RenderSettings, StillsReady } from './render-store.ts';
import { fitsCap } from './settings.ts';
import { buildStillsBrief, parseStillsManifest, stillsBriefProblems, stillsPath, stillsPlan, storyStillsPlan, STILLS_BRIEF_PATH, STILLS_LOGO_BASE, STILLS_MANIFEST_PATH, STILLS_OUT_DIR, STILLS_RENDERER_FILES, type StillsFile, type StillsOutput } from './stills-brief.ts';
import { stillsCopy, storyStillsCopy, type StillsCopy } from './stills-copy.ts';
import { feePctOfSentence, figureAmounts, figuresFromArea, figuresFromExample, usableTelling, type StillsAreaParts, type StillsFigures } from './stills-figures.ts';
import { ANGLE_CARDS } from './angle-cards.ts';
import { PHOTO_LAYOUTS_BY_TELLING, type PhotoLayout } from './pack-plan.ts';
import { firstFramesOf, pictureChecks } from './video-v2-step.ts';
import { stillsGate } from './stills-gate.ts';
import { StoreError, type AdFileRef, type PackAdRow, type PackRow } from './store-types.ts';

export const MAX_STILL_BYTES = 8 * 1024 * 1024;
const FINAL = new Set(['no_figures', 'bad_brief', 'superseded', 'monthly_cap']);
const isPng = (b: Uint8Array | null): b is Uint8Array => !!b && b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

type Spend = { sandboxSeconds: number; sandboxId: string | null; startedMs: number };

/** The figures of a version's stills (b). */
export async function stillsFiguresFor(deps: Pick<RenderDeps, 'storage'>, pack: PackRow, version: number, brand: { stillsFigure?: StillsAreaParts | null; feeSentence: string | null }): Promise<StillsFigures | null> {
  const feePct = feePctOfSentence(brand.feeSentence);
  if (pack.route === 'leaddb') {
    try {
      const bytes = await deps.storage.get(exampleResultPath(pack.ownerId, pack.id, version));
      if (bytes) {
        const j = JSON.parse(new TextDecoder().decode(bytes)) as { result?: unknown };
        const r = strippedFromRow({ raw_response: j.result }) as AnalysisResult | null;
        const f = r ? figuresFromExample(r, { feePct }) : null;
        if (f) return f;
      }
    } catch {
      // unreadable: the area figure below
    }
  }
  return figuresFromArea(brand.stillsFigure ?? null);
}

async function runIn(sandbox: SandboxLike, cmd: { cmd: string; args: string[] }, timeoutMs: number, fail: string): Promise<SandboxRun> {
  let res: SandboxRun;
  try {
    res = await sandbox.run({ ...cmd, timeoutMs });
  } catch {
    throw new RenderFail('sandbox_failed');
  }
  if (res.timedOut) throw new RenderFail('timeout');
  if (res.exitCode !== 0) {
    const m = /^ERR (bad_brief|missing_asset|render_failed)\s*$/m.exec(res.stderr ?? '');
    throw new RenderFail(m ? m[1] : fail);
  }
  return res;
}

type Made = { ready: StillsReady; problems: { where: string; detail: string }[]; byAngle: Map<string, AdFileRef[]> };

async function makeStills(deps: RenderDeps, row: RenderRow, pack: PackRow, settings: RenderSettings, spend: Spend): Promise<Made> {
  const ads = (await deps.packs.listAds(pack.ownerId, pack.id)).filter((a) => a.version === row.version);
  const brand = ads.find((a) => a.angle === '5b')?.texts.brand;
  if (!brand || !brand.company.trim()) throw new RenderFail('bad_brief');
  const figures = await stillsFiguresFor(deps, pack, row.version, brand);
  if (!figures) throw new RenderFail('no_figures');
  const coverage = pack.route === 'leaddb' ? coverageOfPack(pack) : null;
  // 30 Nov 2026: on a pack whose ads tell their own angles, the photo ad (17) and the carousel (3a) each get their own
  // angle's words, telling, look and layouts (pack-plan.ts); older packs and the Academy keep the one fixed story.
  const s17 = ads.find((a) => a.angle === '17')?.texts.story;
  const s3a = ads.find((a) => a.angle === '3a')?.texts.story;
  let copy: StillsCopy;
  let plan: StillsOutput[];
  let empty = false;
  if (s17 && s3a) {
    const photoTelling = usableTelling(s17.telling, figures);
    const carTelling = usableTelling(s3a.telling, figures);
    let layouts: PhotoLayout[] = photoTelling === s17.telling && s17.layouts.length === 2 ? [...s17.layouts] : [...PHOTO_LAYOUTS_BY_TELLING[photoTelling]];
    if (!figures.bars) layouts = layouts.map((l) => (l === 'photo_year' ? 'kit_big' : l));
    // The bar race needs the tenant's rent; "£0" needs the empty telling.
    if (!figures.left && photoTelling !== 'empty') layouts = layouts.map((l) => (l === 'kit_race' ? 'kit_big' : l));
    if (photoTelling !== 'empty') layouts = layouts.map((l) => (l === 'kit_big0' ? 'kit_big' : l));
    const photo = storyStillsCopy({ route: pack.route, company: brand.company, coverage, figures, card: ANGLE_CARDS[s17.angle], telling: photoTelling, secondLayout: layouts[1] });
    const car = storyStillsCopy({ route: pack.route, company: brand.company, coverage, figures, card: ANGLE_CARDS[s3a.angle], telling: carTelling, secondLayout: layouts[1] });
    copy = { photo_compare: photo.photo_compare, photo_breakdown: photo.photo_breakdown, carousel: car.carousel, report_items: car.report_items };
    plan = storyStillsPlan({ photo: { layouts, look: s17.look, telling: photoTelling }, carousel: { look: s3a.look, telling: carTelling } });
    empty = photoTelling === 'empty' || carTelling === 'empty';
  } else {
    copy = stillsCopy({ route: pack.route, company: brand.company, coverage, figures, photoAngle: '17', carouselAngle: '3a' });
    plan = stillsPlan();
  }

  let logo: string | null = null;
  const assets: { path: string; content: Uint8Array }[] = [];
  if (brand.logoRef) {
    const a = await fetchAsset(deps, brand.logoRef, STILLS_LOGO_BASE);
    if (a) {
      assets.push(a);
      logo = a.path;
    }
  }
  // 1 Dec 2026: the customer's own first photo, for the kit's photo-led frames (the bold hook). None of their own: the
  // library photo chosen at generation (texts.story.photo, photo-library.ts), only that one file copied in. Neither: those
  // frames use a wash of the customer's colour.
  let photo: string | null = null;
  if (s17 && s3a && brand.photos && brand.photos.length > 0) {
    const a = await fetchAsset(deps, brand.photos[0], 'assets/photo');
    if (a) {
      assets.push(a);
      photo = a.path;
    }
  }
  if (s17 && s3a && photo === null && s17.photo) {
    const file = libraryFileOf(s17.photo);
    if (file) {
      try {
        const [got] = await deps.rendererFiles([file]);
        if (got && got.content.byteLength > 0) {
          assets.push({ path: 'assets/photo.jpg', content: got.content });
          photo = 'assets/photo.jpg';
        }
      } catch {
        photo = null; // a missing library file draws the wash, never fails the render
      }
    }
  }
  const brief = buildStillsBrief({ company: brand.company, colour: normaliseColour(brand.colour), logo, photo, figures, copy, outputs: plan, empty });
  if (stillsBriefProblems(brief).length > 0) throw new RenderFail('bad_brief');

  // The cap, before the sandbox (its worst case: the whole time limit).
  const effectiveMax = Math.min(settings.maxSeconds, ROUTE_MAX_SECONDS - ROUTE_RESERVE_SECONDS);
  let cpuSecondPence = 0;
  try {
    cpuSecondPence = await deps.sandboxCpuSecondPence();
  } catch {
    cpuSecondPence = 0;
  }
  const cfg = await deps.packs.readSettings();
  const spent = await deps.packs.monthSpendPence(monthStartIso(deps.now()), pack.route);
  if (spent === null) throw new RenderFail('spend_unknown');
  const worst = wholePence(attemptPence({ vcpus: settings.vcpus, seconds: effectiveMax, cpuSecondPence, voicePence: 0 }));
  if (!fitsCap(spent, worst, pack.route === 'leaddb' ? cfg.ldMonthlyCapPence : cfg.monthlyCapPence)) throw new RenderFail('monthly_cap');

  const files = await deps.rendererFiles(STILLS_RENDERER_FILES);
  const startMs = deps.now().getTime();
  const budget = Math.min(effectiveMax, Math.floor(ROUTE_MAX_SECONDS - ROUTE_RESERVE_SECONDS - (startMs - spend.startedMs) / 1000));
  if (budget < MIN_SANDBOX_SECONDS) throw new RenderFail('timeout');
  const deadline = startMs + budget * 1000;
  const left = () => Math.max(1_000, deadline - deps.now().getTime());
  let manifest: StillsFile[] | null = null;
  const pngs = new Map<string, Uint8Array>();
  let sandbox: SandboxLike | null = null;
  try {
    try {
      sandbox = await deps.sandbox({ vcpus: settings.vcpus, timeoutMs: budget * 1000 });
    } catch {
      throw new RenderFail('sandbox_failed');
    }
    spend.sandboxId = sandbox.id;
    try {
      await sandbox.writeFiles([...files, { path: STILLS_BRIEF_PATH, content: new TextEncoder().encode(JSON.stringify(brief)) }, ...assets]);
    } catch {
      throw new RenderFail('sandbox_failed');
    }
    await runIn(sandbox, { cmd: 'python3', args: ['-m', 'venv', VENV] }, Math.min(60_000, left()), 'sandbox_failed');
    await runIn(sandbox, { cmd: `${VENV}/bin/pip`, args: ['install', '--quiet', '--disable-pip-version-check', '-r', 'ad-render/requirements.txt'] }, Math.min(120_000, left()), 'sandbox_failed');
    await runIn(sandbox, { cmd: `${VENV}/bin/python`, args: ['ad-render/v2/stills.py', '--brief', STILLS_BRIEF_PATH] }, left(), 'render_failed');
    manifest = parseStillsManifest(await sandbox.readFile(STILLS_MANIFEST_PATH).catch(() => null));
    if (!manifest) throw new RenderFail('render_failed');
    for (const p of plan) {
      const bytes = await sandbox.readFile(`${STILLS_OUT_DIR}/${p.file}`).catch(() => null);
      if (isPng(bytes) && bytes.byteLength <= MAX_STILL_BYTES) pngs.set(p.file, bytes);
    }
  } finally {
    if (sandbox) {
      try {
        await sandbox.stop();
      } catch {
        (deps.log ?? (() => {}))('sandbox_stop_failed', { packId: pack.id, code: 'sandbox_failed' });
      }
      spend.sandboxSeconds = Math.max(0, (deps.now().getTime() - startMs) / 1000);
    }
  }

  // e: the gate on what was drawn. A picture that could not be read back counts as missing.
  const drawn = manifest.filter((f) => pngs.has(f.file));
  const problems = stillsGate({ files: drawn, plan, company: brief.brand.company, label: figures.label, amounts: figureAmounts(figures, { empty }), feePct: feePctOfSentence(brand.feeSentence) }).map((p) => ({ where: `pictures ${p.where}`, detail: p.detail }));
  const byAngle = new Map<string, AdFileRef[]>();
  const images: AdFileRef[] = [];
  if (problems.length === 0) {
    for (const p of plan) {
      const bytes = pngs.get(p.file) as Uint8Array;
      const path = stillsPath(pack.ownerId, pack.id, row.version, p.file);
      let up: { ok: boolean };
      try {
        up = await deps.storage.put(path, bytes, 'image/png');
      } catch {
        throw new RenderFail('upload_failed');
      }
      if (!up.ok) throw new RenderFail('upload_failed');
      const size = drawn.find((f) => f.file === p.file);
      const ref: AdFileRef = { name: p.file, path, width: size?.width ?? 0, height: size?.height ?? 0, contentType: 'image/png', bytes: bytes.byteLength };
      images.push(ref);
      byAngle.set(p.angle, [...(byAngle.get(p.angle) ?? []), ref]);
    }
  }
  return { ready: { status: 'stills', images, attached: problems.length === 0, problems: problems.length, source: figures.source }, problems, byAngle };
}

/** e (continued): put the stills on the ads (keeping each ad's video slot) and the stills row on the pack's checks. */
async function attach(deps: RenderDeps, pack: PackRow, version: number, made: Made): Promise<void> {
  const log = deps.log ?? (() => {});
  if (made.ready.attached) {
    let ads: PackAdRow[] = [];
    try {
      ads = (await deps.packs.listAds(pack.ownerId, pack.id)).filter((a) => a.version === version);
    } catch {
      throw new RenderFail('store_failed');
    }
    for (const [angle, refs] of made.byAngle) {
      const ad = ads.find((a) => a.angle === angle);
      if (!ad) continue;
      const ok = await deps.renders.setAdFiles(pack.ownerId, ad.id, { images: refs, video: ad.files.video ?? null });
      if (!ok) log('stills_attach_failed', { packId: pack.id, code: angle });
    }
  }
  try {
    const fresh = await deps.packs.getPack(pack.ownerId);
    if (fresh && fresh.id === pack.id && fresh.version === version) {
      let checks = mergeStillsChecks(fresh.checks, made.problems);
      // 30 Nov 2026: on a pack whose ads tell their own angles, the photo ad and the carousel are the stills, so the three-way
      // picture measure runs again now they are drawn (it ran with the video too, on whatever pictures were there then).
      const ads = (await deps.packs.listAds(pack.ownerId, pack.id)).filter((a) => a.version === version);
      if (made.ready.attached && fresh.status === 'preview' && ads.some((a) => a.texts.story)) {
        const frames = await firstFramesOf(deps, ads);
        if (frames) checks = await pictureChecks(deps, pack, version, ads, checks, frames);
      }
      await deps.packs.updatePack(pack.ownerId, pack.id, checks.ok || fresh.status !== 'preview' ? { checks } : { checks, status: 'checks_failed' }, { from: ['preview', 'approved', 'checks_failed'] });
    }
  } catch {
    log('stills_checks_failed', { packId: pack.id, code: 'store_failed' });
  }
}

/** One claimed stills row, start to finish. Never throws. */
export async function runStillsRow(deps: RenderDeps, row: RenderRow, settings: RenderSettings): Promise<RenderLine> {
  const log = deps.log ?? (() => {});
  const spend: Spend = { sandboxSeconds: 0, sandboxId: null, startedMs: deps.now().getTime() };
  let pack: PackRow | null = null;
  let made: Made | null = null;
  let code = 'render_failed';
  try {
    pack = await deps.renders.getPack(row.packId);
    if (!pack || pack.version !== row.version || (pack.status !== 'preview' && pack.status !== 'approved')) throw new RenderFail('superseded');
    made = await makeStills(deps, row, pack, settings, spend);
    await attach(deps, pack, row.version, made);
  } catch (e) {
    made = null;
    code = e instanceof RenderFail ? e.code : e instanceof StoreError ? 'store_failed' : 'render_failed';
  }

  let cpuSecondPence = 0;
  try {
    cpuSecondPence = await deps.sandboxCpuSecondPence();
  } catch {
    cpuSecondPence = 0;
  }
  const attemptCost = wholePence(attemptPence({ vcpus: settings.vcpus, seconds: spend.sandboxSeconds, cpuSecondPence, voicePence: 0 }));
  const total = row.costPence + attemptCost;
  const finishedAt = deps.now().toISOString();
  const line = (outcome: RenderLine['outcome'], c?: string): RenderLine => ({ renderId: row.id, packId: row.packId, version: row.version, outcome, ...(c ? { code: c } : {}), seconds: Math.round(spend.sandboxSeconds), costPence: attemptCost });
  let result: RenderLine;
  try {
    if (made) {
      const ok = await deps.renders.complete(row.id, row.attempts, { costPence: total, sandboxId: spend.sandboxId, files: made.ready, finishedAt });
      result = ok ? line('done') : line('lost');
      log(ok ? (made.ready.attached ? 'stills_done' : 'stills_refused') : 'stills_lost', { packId: row.packId, code: made.ready.attached ? made.ready.source : 'stills_gate' });
    } else {
      const retry = !FINAL.has(code) && row.attempts < settings.maxAttempts;
      const ok = await deps.renders.release(row.id, row.attempts, { state: retry ? 'queued' : 'failed', errorCode: code, costPence: total, sandboxId: spend.sandboxId, finishedAt: retry ? null : finishedAt });
      result = ok ? line(retry ? 'queued' : 'failed', code) : line('lost', code);
      log(retry ? 'stills_retry' : 'stills_failed', { packId: row.packId, code });
    }
  } catch {
    result = line('lost', 'store_failed');
    log('stills_finish_failed', { packId: row.packId, code: 'store_failed' });
  }
  if (attemptCost > 0 && pack) await settle(deps, pack, attemptCost, made !== null, made ? undefined : code, row.version, spend.sandboxSeconds, 'stills');
  return result;
}
