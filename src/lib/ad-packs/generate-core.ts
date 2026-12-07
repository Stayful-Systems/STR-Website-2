/**
 * Batch 38: the pack generator, as a pure engine. Everything outside it is
 * injected (the store, the clock, the image renderer, the file uploader, the
 * area's market data and the price list), so it is tested with the in-memory
 * store and no database, network or server-only. generate-server.ts wires the
 * real ones.
 *
 *   generatePack({ownerId, by, dry, input})   make (or remake) the owner's pack
 *   approvePack({ownerId, expectedVersion?})                  preview -> approved (only with the 5b video ready)
 *   changeVoice({ownerId, voiceKey, expectedVersion?})        another voice, same version, before approving (38b)
 *   retryVideo({ownerId, expectedVersion?})                   try a failed video render again, same version (38b)
 *   listPackForOwner(ownerId)                 the screen's read model
 *
 * ORDER of generatePack (the first refusal stops a real run; a dry run
 * reports it as `wouldBlock` and carries on, writing nothing):
 *   1  in_progress       another generation holds the pack (stale after 10 minutes)
 *   2  regen_used / no_brand_change   operator regenerate only (admin: skipped, and never counted)
 *   3  cost_cap          estimateRawPence (images + the voiceover + the render sandbox, 38b) over
 *                        ad_pack_max_raw_pence   (BEFORE any paid call)
 *   4  spend_unknown / monthly_cap    this UK month's non-dry spend plus the estimate over ad_pack_monthly_cap_pence
 *   5  not_enough_data   areaFigureSource found too few reports (nothing is written)
 *   6  the pack is taken ('generating'; the operator code is allocated on the first pack),
 *      images are rendered and uploaded, runChecks runs, ads and the pack are stored,
 *      one ad_pack_runs row is written (cost, by, result summary)
 * 7  (38b) when the pack reached 'preview': the 5b ad's video slot is {status:'queued'} (written with the ad) and the
 *      version's render is enqueued with the pack's voice. A failed enqueue never loses the pack: the slot becomes
 *      {status:'failed', code} and the screen offers retryVideo. A dry run enqueues and writes nothing.
 * A thrown error in step 6 sets the pack 'failed' with a short error_code
 * (render_failed, upload_failed, store_failed, generate_failed): never the
 * error's own message, which could carry user data.
 *
 * VERSIONS. The first pack is version 1 (codes ...-1). A regenerate is
 * version n+1 with its own codes (SI-<op>-5B-2 ...). The pack row's version,
 * brand_hash and regen_count move only when the new version is stored, so a
 * failed regenerate leaves the previous version as it was, and a repeat is
 * judged against the last version that was really made. When the new version
 * passes its checks the older versions' ads get superseded_at; their codes
 * stay valid (a lead from an old ad still matches).
 *
 * VOICE. The voice (a B3 VoiceKey) is chosen on the first generation (input.voiceKey, default DEFAULT_VOICE_KEY) and
 * stored in ad_packs.voice_key. A regenerate (operator's or admin's) KEEPS the stored voice and ignores input.voiceKey:
 * the voice changes only through changeVoice. ad_packs.voice_changes (the allowance used) is NOT reset by a regenerate:
 * the allowance is per pack, not per version.
 *
 * Never logs an address or a body: log lines carry a pack id and a code.
 *
 * Pure: no network, no database, no server-only.
 */
import { pickLibraryPhoto } from './photo-library.ts';
import { createHash } from 'node:crypto';
import { UNIT_COST_SEED } from '../credit/costs.ts';
import { monthStartIso } from './month.ts';
import { countsAsRound, decideLeadDbRound, overBackstop, roundLimitMessage, roundWindowStart, type RoundDecision } from './round-limit.ts';
import { angleDef, feeSentence, renderCards, renderScript, renderTexts, type Card } from './angles.ts';
import { NET_INCLUDES_MANAGEMENT_FEE } from './area.ts';
import { runChecks, type CheckInput, type ChecksOutput } from './checks.ts';
import { ANGLES, operatorCode as allocateOperatorCode, packCode, parseCode, type Angle } from './codes.ts';
import { cleanLines } from './captions.ts';
import { conceptFor } from './concepts.ts';
import { buildFigure, type Figure, type FigureAgg } from './figures.ts';
import { factsFor } from './facts.ts';
import { DEFAULT_LOOK, ldFallbackCards, nextFrame, renderLdTexts, STORY_FORMAT, storyLdDef, type Look } from './ld-angles.ts';
import { ANGLE_CARDS, storyConceptId } from './angle-cards.ts';
import { planPack, type PackPlan, type StoryPlan } from './pack-plan.ts';
import type { AdAttributes } from './difference.ts';
import { changesBoth, chooseLook } from './ld-gate.ts';
import type { FailureAlertInfo } from './failure-alert.ts';
import { coverageColumns, coverageOfPack, lookKey, makeCoverage, type Coverage } from './coverage.ts';
import { AD_ROUTES, type AdRoute } from './eligibility.ts';
import { adLink, adName } from './links.ts';
import { isRetryableRenderCode, type AdVideo, type RenderKind, type RenderRequeue, type RenderRow, type RenderState } from './render-store.ts';
import type { EnqueueResult } from './render-core.ts';
import { fitsCap, SANDBOX_SECONDS_CAP, type AdPackSettings } from './settings.ts';
import { estimateVoicePence, MAX_VOICE_CHARACTERS } from './voice-core.ts';
import { DEFAULT_VOICE_KEY, isUsableVoiceKey, isVoiceKey, type VoiceKey } from './voices.ts';
import { isVoiceMode, pickVoices, type VoiceMode } from './voice-pick.ts';
import {
  PackConflict,
  StoreError,
  type AdFileRef,
  type AdFiles,
  type AdPackStore,
  type AdTexts,
  type NewAd,
  type PackAdRow,
  type PackRow,
  type PackStatus,
  type RunBy,
  type VideoBrand,
  type RunResult,
} from './store-types.ts';

export { monthStartIso };

// ── Constants ──

/** The operator's own photos in a pack. */
export const MAX_PHOTOS = 4;
/** A 'generating' pack older than this is taken as abandoned and may be generated again. */
export const STALE_GENERATING_MS = 10 * 60_000;

/** The three sizes every image card is made at (mirrors CARD_SIZES / SIZE_PX in images.tsx; a test pins it). */
export const IMAGE_SIZES = [
  { key: '1x1', width: 1080, height: 1080 },
  { key: '4x5', width: 1080, height: 1350 },
  { key: '9x16', width: 1080, height: 1920 },
] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A calculator site's slug: 3 to 40 lowercase letters, digits and hyphens, none at either end (links.ts holds the same rule). */
const SITE_PATH_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

// ── Codes and messages ──

export const GENERATE_CODES = [
  'invalid_input',
  'in_progress',
  'no_brand_change',
  'regen_used',
  'cost_cap',
  'monthly_cap',
  'round_limit',
  'backstop',
  'spend_unknown',
  'not_enough_data',
  'store_failed',
  'render_failed',
  'upload_failed',
  'generate_failed',
] as const;
export type GenerateCode = (typeof GENERATE_CODES)[number];

/** 1 Dec 2026: what the screen says when it could not read whether a new set of ads can be made (never an open button). */
export const ROUND_UNKNOWN = 'We could not check when you can make new ads just now. Please refresh the page in a minute.';
const TRY_AGAIN = 'Something went wrong making your pack. Nothing was lost. Try again, and tell us if it keeps happening.';
export const GENERATE_MESSAGES: Record<GenerateCode, string> = {
  invalid_input: 'Something in the request was not valid, so no pack was made.',
  in_progress: 'Your pack is being made. Give it a few minutes.',
  no_brand_change: 'Your brand has not changed since the last pack. Change your logo, colour, company name, fee, photos or area first.',
  regen_used: 'You have used your free regeneration.',
  cost_cap: 'This pack would cost more than the limit for one pack, so it was not made.',
  monthly_cap: 'The limit for making packs this month has been reached. Try again next month.',
  round_limit: 'You have made all the sets of ads this period allows. You can make new ones when the next period starts, or ask us for an extra set.',
  backstop: 'The limit for making ads this month has been reached. Try again next month.',
  spend_unknown: 'We could not check this month’s limit just now. Try again shortly.',
  not_enough_data: 'There is not enough data in your area yet.',
  store_failed: TRY_AGAIN,
  render_failed: TRY_AGAIN,
  upload_failed: TRY_AGAIN,
  generate_failed: TRY_AGAIN,
};

export function generateMessage(code: string): string {
  return (GENERATE_MESSAGES as Record<string, string>)[code] ?? TRY_AGAIN;
}

// ── The video: codes and plain messages (38b) ──

/** Why approve refuses because of the video (besides the 38a codes). */
export const VIDEO_APPROVE_CODES = ['video_pending', 'video_failed'] as const;
/** Why changeVoice or retryVideo refuses (besides the cost codes cost_cap, monthly_cap, spend_unknown). */
export const VIDEO_ACTION_CODES = ['invalid_input', 'no_pack', 'not_preview', 'after_approval', 'same_voice', 'voice_limit_used', 'video_running', 'not_retryable', 'store_failed'] as const;
export type VideoActionCode = (typeof VIDEO_ACTION_CODES)[number] | 'cost_cap' | 'monthly_cap' | 'backstop' | 'spend_unknown';

export const VIDEO_MESSAGES = {
  video_pending: 'Your video is still being made. It usually takes a few minutes.',
  video_failed: 'We couldn’t make your video yet. Press “Try again” to have another go, and tell us if it keeps happening.',
  voice_unavailable: 'That voice isn’t available right now. Choose another voice and we’ll make your video again. This change doesn’t count.',
  after_approval: 'You can change the voice before you approve your ads.',
  same_voice: 'That is the voice your video already has. Choose a different one.',
  voice_limit_used: 'You have already used your voice change.',
  video_running: 'Your video is being made right now. Wait until it is finished, then change the voice.',
  not_retryable: 'There is nothing to try again right now.',
  retries_used: 'We couldn’t make your video after several tries. Please contact support.',
  still_checking: 'We’re still checking your video.',
  stale: 'Your ads changed while you were looking. Please look at them again first.',
} as const;

/** The plain message for a video that could not be made (a render code in, a sentence out; never the code itself). */
export function videoFailedMessage(code: string | null | undefined): string {
  return code === 'voice_unavailable' ? VIDEO_MESSAGES.voice_unavailable : VIDEO_MESSAGES.video_failed;
}

export type Refusal = { code: GenerateCode; message: string };
const refusal = (code: GenerateCode): Refusal => ({ code, message: GENERATE_MESSAGES[code] });

class GenError extends Error {
  readonly code: GenerateCode;
  constructor(code: GenerateCode) {
    super(code);
    this.name = 'GenError';
    this.code = code;
  }
}

// ── Inputs and dependencies ──

export type GenerateBrand = {
  company: string;
  logoUrl: string | null;
  brandColour: string | null;
  feePct: number | null;
  /** The website's free-text areas. Carried for the caller; the pack's area is `areaKey`. */
  areas?: string[];
  /** The website's own photo (a fall-back for cards when the pack has no photo). */
  photoUrl: string | null;
};

export type GenerateInput = {
  /** A market area key: a district ("NG7") or a postcode area ("NG"). */
  areaKey: string;
  /**
   * Batch 55 step 5 (55c A1): the lead database route only, the bedroom count the figure should rest on (the lowest in
   * the customer's pushed range). Used when the area has enough reports at that count, else the area's most common
   * count as before. Ignored on the Academy route, which always uses the most common count.
   */
  bedrooms?: number | null;
  /** The operator's own photos, 4 at most. */
  photos: string[];
  brand: GenerateBrand;
  /** The operator's live bare domain, e.g. acme.co.uk. */
  domain: string;
  websiteId?: string | null;
  /**
   * Batch 55: which way in the pack was made. Absent is 'academy' (the operator's own domain, links to its root).
   * 'leaddb' links every ad to the calculator site on this app's own host (`domain` is that host) at /s/<sitePath>.
   */
  route?: AdRoute;
  /** The lead database route only: the calculator site's slug. Required there, and refused on the Academy route. */
  sitePath?: string;
  /**
   * Academy Batch 5: a done-for-you website build with no domain. The pack stays on the Academy route, but its links go to
   * this app's own /s/<sitePath> address (`domain` is this app's host). Needs `sitePath`; refused on the lead database route.
   */
  academyBuild?: boolean;
  /** The operator chose to run the ads with their name in type only (no logo). */
  typeOnly?: boolean;
  /**
   * Batch 55 step 5 (Phase 3), the lead database route only: where the customer finds landlords (coverage.ts). 'uk' or
   * 1 to 10 area names; refused on the Academy route. Absent: the pack's stored coverage, else the one figure area
   * (the Phase 2 wording). `areaKey` stays the area the example figure comes from.
   */
  coverage?: Coverage;
  /**
   * The voiceover (38b). Default DEFAULT_VOICE_KEY. Used on the first generation only: a regenerate keeps the pack's
   * stored voice (an unknown key is invalid_input either way). changeVoice is how the voice changes afterwards.
   */
  voiceKey?: VoiceKey;
  /**
   * Batch 68 (Phase 2a), the lead database route only (refused on the Academy): 'mix' (default) gives each video its own
   * voice, rotated away from the customer's last pack and other customers' packs in the area; 'choose' draws only from
   * `voiceChoices` (the ticked voices). Absent on a regenerate: the pack's stored mode and ticks.
   */
  voiceMode?: VoiceMode;
  voiceChoices?: readonly VoiceKey[];
};

export type GenerateRequest = { ownerId: string; by: RunBy; dry?: boolean; input: GenerateInput };

export type RenderedImage = { name: string; width: number; height: number; png: Uint8Array };
export type ImageRenderer = (args: {
  angle: Angle;
  cards: Card[];
  brand: { company: string; brandColour: string | null; logoUrl: string | null };
  photos: { pack: string[]; site: string | null };
}) => Promise<RenderedImage[]>;

export type FileUploader = (path: string, bytes: Uint8Array, contentType: string) => Promise<{ ok: boolean }>;

export type AreaSource = {
  areaKey: string;
  areaLabel: string;
  level: 'district' | 'area';
  fellBack: boolean;
  bedrooms: number;
  agg: FigureAgg;
  samples: number;
};
export type AreaSourceResult = AreaSource | { error: 'not_enough_data'; message?: string };

export type Pricing = {
  /** Worst-case raw pence of a generation, before any paid call. */
  estimate: (angles: readonly Angle[]) => number;
  /** What the generation really cost. */
  actual: (angles: readonly Angle[]) => number;
};

/** The render queue as the generator needs it (render-core's RenderStore and enqueueRender satisfy it; tests use a fake). */
export interface RenderQueue {
  /** Queue the version's render (insert if missing; never throws). */
  enqueue(i: { packId: string; version: number; voiceKey: VoiceKey }): Promise<EnqueueResult>;
  /** The version's render row, or null. */
  get(packId: string, version: number): Promise<RenderRow | null>;
  /** Batch 55 step 5: the version's row of another kind (phone, loupe, example_report). Optional. */
  getKind?(packId: string, version: number, kind: RenderKind): Promise<RenderRow | null>;
  /** Reset the version's render to start again; null while a worker is running it. */
  requeue(i: RenderRequeue): Promise<RenderRow | null>;
}

export type GenerateDeps = {
  store: AdPackStore;
  /** The notice video's render queue (38b). */
  renders: RenderQueue;
  /** Remove stored files by path (a voice change drops the version's cached voice.mp3 and script.json). */
  deleteFiles: (paths: string[]) => Promise<{ ok: boolean }>;
  /** Raw pence per sandbox CPU-second for the cost guard (the unit_costs row); the seed when omitted or unreadable. */
  sandboxCpuSecondPence?: () => Promise<number>;
  now: () => Date;
  renderImages: ImageRenderer;
  upload: FileUploader;
  /** `bedrooms` is passed only on the lead database route with a pushed bedroom range (55c A1); absent, the most common count. */
  areaFigureSource: (a: { areaKey: string; minSamples: number; bedrooms?: number }) => Promise<AreaSourceResult>;
  pricing?: Pricing;
  /** Log a line: an event name, a pack id and a code. Never anything else. */
  log?: (event: string, fields: { packId?: string; code?: string }) => void;
  /**
   * Batch 55 step 2 (contract section 9, call 4): a pack on the lead database route reached a successful generation
   * (status 'preview'). The live wiring marks the owner's "first ad pack made" call pending only while it has never
   * gone, so it reaches the lead database once. Optional; a failure here never fails the generation.
   */
  onLeadDbPackGenerated?: (ownerId: string) => Promise<void>;
  /**
   * Batch 55 step 5 (55c A2): the queue of example reports a lead database pack is built from. Left out (the tests that
   * are not about it, and the Academy wiring), no example report is queued and none is priced.
   */
  exampleReports?: ExampleReportQueue;
  /**
   * Ad engine v2 (step 1): the queue of still-ad renders (render-store kind 'stills'). The Academy route queues its stills
   * at generation (the lead database's are queued by the example report step). Left out, no stills are queued and the
   * pack keeps the cards made here.
   */
  stills?: ExampleReportQueue;
  /**
   * Batch 68: a lead database pack ended `checks_failed` after its automatic retries. The live wiring claims
   * ad_packs.failure_alerted_at and emails the admins once (failure-alert.ts). Optional; never fails the generation.
   */
  onChecksFailed?: (info: FailureAlertInfo) => Promise<unknown>;
};

/** Batch 55 step 5: queue the version's example report (render-store kind 'example_report'); never throws. */
export interface ExampleReportQueue {
  enqueue(i: { packId: string; version: number; voiceKey: VoiceKey }): Promise<EnqueueResult>;
}

// ── Pure helpers ──

/** Pence per sandbox CPU-second when the live unit cost cannot be read (the seed row, mirrors schema.sql). */
export const SEED_SANDBOX_CPU_SECOND_PENCE: number = UNIT_COST_SEED.find((r) => r.provider === 'vercel' && r.unit === 'sandbox_cpu_second')?.unitCostPence ?? 0.00280889;

export type VideoEstimateInput = {
  /** The voiceover's script lines (what is sent to the voice). */
  lines: readonly string[];
  voiceKey: VoiceKey;
  /** ad_pack_render_max_seconds (the estimate prices min(this, SANDBOX_SECONDS_CAP), what the worker really allows). */
  maxSeconds: number;
  /** ad_pack_sandbox_vcpus. */
  vcpus: number;
  /** Raw pence per sandbox CPU-second; default the seed. */
  cpuSecondPence?: number;
};

/**
 * Worst-case raw cost of ONE video render attempt, in whole pence rounded up: the voiceover (B3
 * estimateVoicePence, billed per character) plus the sandbox at its time limit (vcpus x seconds x the CPU-second
 * price). Pessimistic on purpose: it prices the full time limit, not the ~30 s a render takes.
 */
export function estimateVideoPence(i: VideoEstimateInput): number {
  const voice = estimateVoicePence(i.lines, i.voiceKey);
  const unit = i.cpuSecondPence ?? SEED_SANDBOX_CPU_SECOND_PENCE;
  const seconds = Math.max(0, Math.min(i.maxSeconds, SANDBOX_SECONDS_CAP));
  const raw = Math.max(0, i.vcpus) * seconds * Math.max(0, unit);
  return voice + (raw > 0 ? Math.ceil(raw - 1e-9) : 0);
}

/**
 * Worst-case raw cost of generating the angles, in pence. The images are made in-process and cost nothing per
 * call, so without `video` it is 0 (38a). With `video` (38b) the voiceover and the render sandbox are added.
 */
export function estimateRawPence(angles: readonly Angle[], video?: VideoEstimateInput): number {
  void angles;
  return video ? estimateVideoPence(video) : 0;
}

/**
 * Batch 55 step 5 (55c A2): the worst-case raw cost of the example report a lead database pack is built from (the
 * report engine's paid lookups; 55c puts a report at roughly 45 to 90p). PROPOSED: the top of that range, priced into the
 * generation's estimate so the whole pack stays inside ad_pack_max_raw_pence. The worker records what it really cost.
 */
export const EXAMPLE_REPORT_ESTIMATE_PENCE = 90;

/** The lines the 5b voiceover will say for a brand and figure (what renderScript gives, one string per line). */
function voiceLinesFor(input: GenerateInput, source: AreaSource | null, figure: Figure | null): string[] {
  const brand = { company: input.brand.company.trim(), area: source?.areaLabel ?? input.areaKey, bedrooms: source?.bedrooms ?? 3, feePct: input.brand.feePct ?? null };
  const lines = renderScript({ brand, figure }).lines;
  return lines.length > 0 ? [...lines] : ['x'.repeat(Math.min(MAX_VOICE_CHARACTERS, 600))];
}

/** Batch 68 (Phase 2a): the lead database route's two voiced videos, in order: the 5b phone video and the 17 loupe video. */
export const LD_VIDEO_KINDS = ['phone', 'loupe'] as const;

/** The storage paths of a lead database video's cached voiceover (mirrors video-v2-step v2VoicePaths; a test pins it). */
export function voiceFilePathsFor(ownerId: string, packId: string, version: number, kind: 'phone' | 'loupe'): string[] {
  const folder = `${ownerId}/${packId}/v${version}`;
  return [`${folder}/voice-${kind}.mp3`, `${folder}/script-${kind}.json`];
}

/** The storage paths of a version's cached voiceover (mirrors render-core voicePaths; a test pins it). */
export function voiceFilePaths(ownerId: string, packId: string, version: number): string[] {
  const folder = `${ownerId}/${packId}/v${version}`;
  return [`${folder}/voice.mp3`, `${folder}/script.json`];
}

export type BrandHashInput = {
  company: string;
  logoUrl: string | null;
  brandColour: string | null;
  feePct: number | null;
  photos: readonly string[];
  areaKey: string;
};

/**
 * A stable hash of what makes a pack look the way it does: company, logo,
 * colour, fee, photos (in order) and area. Whitespace, case of the colour and
 * of the area key do not matter; anything else that changes does.
 */
export function brandHash(i: BrandHashInput): string {
  const norm = [
    String(i.company ?? '').replace(/\s+/g, ' ').trim(),
    String(i.logoUrl ?? '').trim() || null,
    String(i.brandColour ?? '').trim().toLowerCase() || null,
    typeof i.feePct === 'number' && Number.isFinite(i.feePct) ? i.feePct : null,
    (i.photos ?? []).map((p) => String(p ?? '').trim()).filter((p) => p !== ''),
    String(i.areaKey ?? '').trim().toUpperCase(),
  ];
  return createHash('sha256').update(JSON.stringify(norm)).digest('hex');
}

/** Why an operator may not regenerate right now, or null when they may. Admin regenerates are never blocked by this. */
/** 1 Dec 2026: a house account (ad_packs_house_owner_ids, the operator's own test customers). */
export function isHouseOwner(settings: Pick<AdPackSettings, 'houseOwnerIds'>, ownerId: string): boolean {
  return settings.houseOwnerIds.includes(String(ownerId ?? '').toLowerCase());
}

export function regenerateBlock(pack: PackRow | null, currentHash: string, settings: Pick<AdPackSettings, 'freeRegens'>): 'regen_used' | 'no_brand_change' | null {
  if (!pack || pack.generatedAt === null) return null;
  if (pack.regenCount >= settings.freeRegens) return 'regen_used';
  if (pack.brandHash === currentHash) return 'no_brand_change';
  return null;
}

// ── The video: pure rules (38b) ──

const NOT_PREVIEW_MESSAGE = 'Only a pack that is ready to look at can be approved.';

/** The worker's own default (render-store DEFAULT_RENDER_SETTINGS.maxAttempts; a test pins them together). */
const DEFAULT_RENDER_MAX_ATTEMPTS = 3;

/**
 * Whether a failed render has used up its tries for good: its cumulative attempts (an operator's retry does not reset
 * them) reached twice ad_pack_render_max_attempts. After that only an admin can help (support), or a voice change.
 */
export function retriesUsed(render: RenderRow | null, maxAttempts: number): boolean {
  return render !== null && render.state === 'failed' && render.attempts >= 2 * Math.max(1, maxAttempts);
}

/** The 5b video's live state from the ad's slot and the version's render row (see VideoView). */
export function videoViewOf(slot: AdVideo | null | undefined, render: RenderRow | null, packStatus: PackStatus, maxAttempts: number = DEFAULT_RENDER_MAX_ATTEMPTS): VideoView {
  let status: VideoView['status'];
  let code: string | null = null;
  if (render) {
    if (render.state === 'done') status = slot?.status === 'ready' ? 'ready' : 'making';
    else if (render.state === 'running') status = 'making';
    else if (render.state === 'queued') status = 'queued';
    else {
      status = 'failed';
      code = render.errorCode ?? 'render_failed';
    }
  } else if (!slot) {
    status = 'coming';
  } else {
    status = slot.status;
    if (slot.status === 'failed') code = slot.code;
  }
  const pending = status === 'queued' || status === 'making';
  const retryable = packStatus === 'preview' || packStatus === 'checks_failed';
  const spent = retriesUsed(render, maxAttempts);
  const canRetry = retryable && status === 'failed' && isRetryableRenderCode(code) && (render === null || render.state === 'failed') && !spent;
  return {
    status,
    code,
    message: status === 'failed' ? (spent && isRetryableRenderCode(code) ? VIDEO_MESSAGES.retries_used : videoFailedMessage(code)) : pending ? VIDEO_MESSAGES.video_pending : null,
    poll: pending,
    canRetry,
  };
}

/** The stored checks hold a video result that ran and passed (checks.ts mergeVideoChecks records `ran`). */
function videoCheckPassed(checks: ChecksOutput | null | undefined): boolean {
  return Array.isArray(checks?.results) && checks.results.some((r) => r.check === 'video' && r.ran === true && r.ok === true);
}

/**
 * Why approvePack would refuse, or null when it would accept: the pack is in 'preview', every check passes (the
 * video check included) and the 5b video is ready. No image-only fallback: the pack is approved with all 3 ads.
 */
export function approvalBlock(
  pack: PackRow,
  slot: AdVideo | null | undefined,
  render: RenderRow | null,
  /** Batch 55 step 5: the lead database pack's other video slot (17's loupe); it must be ready too when there is one. */
  otherSlot?: AdVideo | null,
): { code: ApproveCode; message: string } | null {
  if (pack.status !== 'preview') return { code: 'not_preview', message: NOT_PREVIEW_MESSAGE };
  if (!pack.checks || pack.checks.ok !== true) return { code: 'not_preview', message: NOT_PREVIEW_MESSAGE };
  const v = videoViewOf(slot, render, pack.status);
  if (v.status === 'failed') return { code: 'video_failed', message: videoFailedMessage(v.code) };
  if (v.status !== 'ready') return { code: 'video_pending', message: VIDEO_MESSAGES.video_pending };
  // Fail closed: "ok" alone is not enough. The video check must have actually RUN on this video (the worker records
  // it with the render) and passed; a pack that was never video-checked is not approvable.
  if (!videoCheckPassed(pack.checks)) return { code: 'video_pending', message: VIDEO_MESSAGES.still_checking };
  if (otherSlot && otherSlot.status !== 'ready') return otherSlot.status === 'failed' ? { code: 'video_failed', message: videoFailedMessage(otherSlot.code) } : { code: 'video_pending', message: VIDEO_MESSAGES.video_pending };
  return null;
}

/**
 * Whether the voice can change now. `free` is true when the render ended `voice_unavailable`: the voice was never
 * heard, so the change does not use the allowance (and is allowed even when the allowance is used up).
 * `target` is the voice asked for, when there is one (the same voice is refused).
 */
export function voiceChangeState(
  pack: PackRow,
  render: RenderRow | null,
  settings: Pick<AdPackSettings, 'voiceChanges'>,
  target?: VoiceKey,
): { blocked: { code: VideoActionCode; message: string } | null; free: boolean; changesLeft: number } {
  const free = render !== null && render.state === 'failed' && render.errorCode === 'voice_unavailable';
  const changesLeft = Math.max(0, settings.voiceChanges - pack.voiceChanges);
  const block = (code: VideoActionCode, message: string) => ({ blocked: { code, message }, free, changesLeft });
  if (pack.status === 'approved') return block('after_approval', VIDEO_MESSAGES.after_approval);
  if (pack.status !== 'preview') return block('not_preview', 'Only a pack that is ready to look at can have its voice changed.');
  if (target !== undefined && target === pack.voiceKey) return block('same_voice', VIDEO_MESSAGES.same_voice);
  if (render !== null && render.state === 'running') return block('video_running', VIDEO_MESSAGES.video_running);
  if (!free && changesLeft <= 0) return block('voice_limit_used', VIDEO_MESSAGES.voice_limit_used);
  return { blocked: null, free, changesLeft };
}

function renderViewOf(render: RenderRow | null): RenderView | null {
  return render ? { state: render.state, errorCode: render.errorCode, attempts: render.attempts, voiceKey: render.voiceKey, retryable: render.state === 'failed' && isRetryableRenderCode(render.errorCode) } : null;
}

function validate(req: GenerateRequest): boolean {
  const i = req?.input;
  if (!req || typeof req.ownerId !== 'string' || !UUID_RE.test(req.ownerId)) return false;
  if (req.by !== 'operator' && req.by !== 'admin') return false;
  if (!i || typeof i.areaKey !== 'string' || i.areaKey.trim() === '') return false;
  if (!Array.isArray(i.photos) || i.photos.length > MAX_PHOTOS || i.photos.some((p) => typeof p !== 'string')) return false;
  if (!i.brand || typeof i.brand.company !== 'string') return false;
  if (i.brand.feePct !== null && i.brand.feePct !== undefined && (typeof i.brand.feePct !== 'number' || !Number.isFinite(i.brand.feePct))) return false;
  if (typeof i.domain !== 'string' || !HOST_RE.test(i.domain.trim().toLowerCase())) return false;
  // Batch 68: a voice that is not in the house account is never generated with.
  if (i.voiceKey !== undefined && !isUsableVoiceKey(i.voiceKey)) return false;
  if (i.voiceMode !== undefined && !isVoiceMode(i.voiceMode)) return false;
  if (i.voiceChoices !== undefined && (!Array.isArray(i.voiceChoices) || i.voiceChoices.length > 20 || i.voiceChoices.some((k) => !isVoiceKey(k)))) return false;
  if (i.route !== 'leaddb' && (i.voiceMode !== undefined || i.voiceChoices !== undefined)) return false;
  if (i.route !== undefined && !(AD_ROUTES as readonly string[]).includes(i.route)) return false;
  if (i.bedrooms !== undefined && i.bedrooms !== null && !(Number.isInteger(i.bedrooms) && i.bedrooms >= 0 && i.bedrooms <= 10)) return false;
  if (i.route === 'leaddb') {
    if (i.academyBuild !== undefined) return false;
    if (typeof i.sitePath !== 'string' || !SITE_PATH_RE.test(i.sitePath)) return false;
    if (i.coverage !== undefined && makeCoverage(i.coverage?.mode, i.coverage?.areas) === null) return false;
  } else if (i.academyBuild === true) {
    if (typeof i.sitePath !== 'string' || !SITE_PATH_RE.test(i.sitePath) || i.coverage !== undefined) return false;
  } else if (i.sitePath !== undefined || i.coverage !== undefined || i.academyBuild !== undefined) {
    return false;
  }
  return true;
}

/** Phase 3: the coverage a lead database pack's copy says: the input's, else the one figure area (Phase 2 wording). */
function coverageFor(input: GenerateInput, areaLabel: string | null | undefined): Coverage {
  return input.coverage ?? coverageOfPack({ coverage: null, areaLabel: areaLabel ?? null });
}

/** Batch 55 step 5: the bedroom preference handed to areaFigureSource, on the lead database route only (empty otherwise). */
function preferredBedroomsOf(input: GenerateInput, route: AdRoute): { bedrooms?: number } {
  return route === 'leaddb' && typeof input.bedrooms === 'number' ? { bedrooms: input.bedrooms } : {};
}

/** The file names an image ad will have: 3a-card1-4x5.png (mirrors imageName in images.tsx; a test pins it). */
export function plannedImageNames(angle: Angle, cardCount: number): { name: string; width: number; height: number }[] {
  const out: { name: string; width: number; height: number }[] = [];
  for (let c = 1; c <= cardCount; c++) for (const s of IMAGE_SIZES) out.push({ name: `${angle}-card${c}-${s.key}.png`, width: s.width, height: s.height });
  return out;
}

type PlannedAd = {
  angle: Angle;
  n: number;
  code: string;
  adName: string;
  link: string;
  texts: AdTexts;
  leadForm: NewAd['leadForm'];
  cards: Card[];
  video: 'coming' | null;
};

function cardText(c: Card): string {
  return [c.headline, ...c.body, c.cta, c.big ?? ''].filter(Boolean).join('\n');
}

function planAds(a: { input: GenerateInput; source: AreaSource; figure: Figure | null; operator: string; version: number; look?: Look; story?: Record<Angle, StoryPlan> | null }): PlannedAd[] {
  const brand = { company: a.input.brand.company.trim(), area: a.source.areaLabel, bedrooms: a.source.bedrooms, feePct: a.input.brand.feePct ?? null };
  const domain = a.input.domain.trim().toLowerCase();
  const ld = a.input.route === 'leaddb';
  return ANGLES.map((angle): PlannedAd => {
    // 30 Nov 2026: on the lead database route each place tells its own catalogue angle (pack-plan.ts), and the code carries it.
    const story = ld && a.story ? a.story[angle] : null;
    const codeAngle = story ? story.angle : angle;
    const code = packCode(a.operator, codeAngle, a.version);
    let texts: AdTexts;
    let cards: Card[] = [];
    if (ld) {
      // Batch 55 step 5 (Phase 2): the lead database copy (ld-angles.ts). The cards are the type-only fallback (3a, 17)
      // until the example report's pages (or the stills) replace them; 5b is the video with a voiceover.
      const def = story ? storyLdDef(ANGLE_CARDS[story.angle], angle) : undefined;
      const r = renderLdTexts({ angle, brand: { company: brand.company, area: brand.area, feePct: brand.feePct, coverage: coverageFor(a.input, a.source.areaLabel) }, figure: a.figure, look: a.look ?? DEFAULT_LOOK, ...(def ? { def } : {}) });
      texts = { primary: r.primary, headlines: r.headlines, descriptions: r.descriptions, ld: { screenLines: r.screenLines, look: a.look ?? DEFAULT_LOOK, ...(r.script ? { scriptLines: r.script } : {}) } };
      if (r.script) texts.script = r.script.join('\n\n');
      if (story) texts.story = story;
      if (angle !== '5b') {
        cards = ldFallbackCards(r);
        texts.cardsText = cards.map(cardText);
      }
      return {
        angle,
        n: a.version,
        code,
        adName: adName(code, codeAngle),
        link: adLink(a.input.sitePath !== undefined ? { domain, sitePath: a.input.sitePath, code, operatorCode: a.operator } : { domain, code, operatorCode: a.operator }),
        texts,
        leadForm: [...angleDef(angle).leadFormQuestions],
        cards,
        video: angle === '5b' ? 'coming' : null,
      };
    }
    texts = { ...renderTexts({ angle, brand, figure: a.figure }) };
    if (angle === '5b') {
      texts.script = renderScript({ brand, figure: a.figure }).text;
    } else {
      cards = renderCards({ angle, brand, figure: a.figure });
      texts.cardsText = cards.map(cardText);
    }
    return {
      angle,
      n: a.version,
      code,
      adName: adName(code, angle),
      link: adLink((a.input.route === 'leaddb' || a.input.academyBuild === true) && a.input.sitePath !== undefined ? { domain, sitePath: a.input.sitePath, code, operatorCode: a.operator } : { domain, code, operatorCode: a.operator }),
      texts,
      leadForm: [...angleDef(angle).leadFormQuestions],
      cards,
      video: angle === '5b' ? 'coming' : null,
    };
  });
}

/** Batch 68: how many times a lead database pack that fails its checks is rebuilt with another look before it stops. */
export const LD_CHECK_RETRIES = 2;

/** The other looks to try after `first` (the 55c variations: base and hook), in a fixed order. */
export function retryLooks(first: Look | undefined, previous?: Look | null): Look[] {
  const all: Look[] = [
    { base: 'cream', hook: 'a' },
    { base: 'white', hook: 'b' },
    { base: 'white', hook: 'a' },
    { base: 'cream', hook: 'b' },
  ];
  const f = first ?? DEFAULT_LOOK;
  // Batch 68 (Phase 3): a retry never goes back to a look that keeps the base or the hook of the customer's last set.
  return all.filter((l) => !(l.base === f.base && l.hook === f.hook) && (!previous || changesBoth(previous, l))).map((l) => ({ ...l, frame: nextFrame(previous) }));
}

function checkInputOf(a: {
  input: GenerateInput;
  source: AreaSource;
  figure: Figure | null;
  operator: string;
  planned: PlannedAd[];
  files: Map<Angle, { name: string; width: number; height: number }[]>;
  previous?: { slot: Angle; attributes: AdAttributes }[];
}): CheckInput {
  return {
    brand: {
      company: a.input.brand.company.trim(),
      logoUrl: a.input.brand.logoUrl ?? null,
      brandColour: a.input.brand.brandColour ?? null,
      feePct: a.input.brand.feePct ?? null,
      areaLabel: a.source.areaLabel,
      areaKey: a.source.areaKey,
      typeOnly: a.input.typeOnly === true,
    },
    ads: a.planned.map((p) => ({
      angle: p.angle,
      ...(p.texts.story ? { codeAngle: p.texts.story.angle } : {}),
      code: p.code,
      adName: p.adName,
      link: p.link,
      texts: p.texts,
      script: p.texts.script,
      cardsText: p.texts.cardsText,
      files: a.files.get(p.angle) ?? [],
    })),
    figures: a.figure ? [{ areaKey: a.source.areaKey, label: a.figure.label, sentence: a.figure.sentence }] : [],
    operatorCode: a.operator,
    domain: a.input.domain.trim().toLowerCase(),
    ...((a.input.route === 'leaddb' || a.input.academyBuild === true) && a.input.sitePath !== undefined ? { sitePath: a.input.sitePath } : {}),
    // Batch 55 step 5 (55c A5): the lead database gate (formats, no shared line, offer first, the facts list).
    ...(a.input.route === 'leaddb' ? { ld: ldGateInputOf(a) } : {}),
  };
}

function ldGateInputOf(a: { input: GenerateInput; source: AreaSource; figure: Figure | null; planned: PlannedAd[]; previous?: { slot: Angle; attributes: AdAttributes }[] }): NonNullable<CheckInput['ld']> {
  const company = a.input.brand.company.trim();
  const areas = [a.source.areaLabel, ...(a.input.brand.areas ?? [])];
  const bedrooms = typeof a.input.bedrooms === 'number' ? a.input.bedrooms : a.source.bedrooms;
  const coverage = coverageFor(a.input, a.source.areaLabel);
  return {
    ads: a.planned.map((p) => ({
      angle: p.angle,
      format: p.texts.story ? STORY_FORMAT[p.angle] : conceptFor(p.angle).format,
      ...(p.texts.story ? { attributes: p.texts.story.attributes } : {}),
      texts: { primary: p.texts.primary, headlines: p.texts.headlines, descriptions: p.texts.descriptions },
      screenLines: p.texts.ld?.screenLines ?? [],
      script: p.texts.ld?.scriptLines ?? null,
    })),
    facts: factsFor({ company, areas, feePct: a.input.brand.feePct ?? null, figure: a.figure, bedrooms, coverage }),
    areaLabel: a.source.areaLabel,
    coverage,
    ...(a.previous && a.previous.length > 0 ? { previous: a.previous } : {}),
  };
}

/** The notice video's pinned look for one stored version (see store-types VideoBrand). */
function videoBrandOf(input: GenerateInput, source: AreaSource, figure: Figure | null): VideoBrand {
  const feePct = input.brand.feePct ?? null;
  return {
    company: input.brand.company.replace(/\s+/g, ' ').trim(),
    colour: input.brand.brandColour ?? null,
    logoRef: input.typeOnly === true ? null : input.brand.logoUrl ?? null,
    sitePhotoRef: input.brand.photoUrl ?? null,
    photos: [...input.photos].slice(0, 4),
    areaLabel: source.areaLabel,
    bedrooms: source.bedrooms,
    feeSentence: feeSentence(feePct) || null,
    figure: figure ? figureEntry(figure, source) : null,
    // Ad engine v2: what the still ads draw from the area figure (the Academy; the lead database's fallback).
    ...(figure ? { stillsFigure: { bedrooms: figure.bedrooms, sampleCount: figure.sampleCount, gross: figure.gross, net: figure.net, takeHome: figure.takeHome } } : {}),
  };
}

function figureEntry(figure: Figure, source: AreaSource): Record<string, unknown> {
  return {
    areaKey: source.areaKey,
    level: source.level,
    fellBack: source.fellBack,
    samples: source.samples,
    bedrooms: figure.bedrooms,
    basis: figure.basis,
    amount: figure.amount,
    label: figure.label,
    sentence: figure.sentence,
  };
}

// ── Results ──

export type PlanAd = {
  angle: Angle;
  code: string;
  adName: string;
  link: string;
  texts: AdTexts;
  /** Planned image files (names, sizes and the storage path they would have). */
  files: { name: string; width: number; height: number; path: string }[];
  video: 'coming' | null;
};

export type DryPlan = {
  version: number;
  regenerate: boolean;
  operatorCode: string;
  brandHash: string;
  areaKey: string;
  areaLabel: string;
  /** Phase 3: the lead database route only, the coverage the ads say. */
  coverage?: Coverage;
  bedrooms: number;
  fellBack: boolean;
  figure: Figure | null;
  /** The voice the video would be made with (the pack's own on a regenerate). */
  voiceKey: VoiceKey;
  /** Worst-case raw pence: images, the voiceover and the render sandbox. */
  estimatedCostPence: number;
  /** This UK month's spend so far, or null when it could not be read. */
  monthSpendPence: number | null;
  ads: PlanAd[];
  checks: ChecksOutput;
};

export type GenerateOk = {
  ok: true;
  dry: false;
  status: 'preview' | 'checks_failed';
  packId: string;
  version: number;
  operatorCode: string;
  regenerate: boolean;
  ads: { id: string; angle: Angle; code: string; adName: string; link: string }[];
  checks: ChecksOutput;
  costPence: number;
  regenCount: number;
  voiceKey: VoiceKey;
  /**
   * The 5b video: 'queued' (its render is waiting for the worker; poll listPackForOwner), 'failed' (it could not
   * even be queued: `code` is a short code, the pack is kept and retryVideo can try again), or 'coming' (the pack
   * failed its checks, so no video is made).
   */
  video: { status: 'queued' | 'failed' | 'coming'; code?: string };
};
export type GenerateDry = { ok: true; dry: true; wouldBlock: Refusal | null; plan: DryPlan | null };
export type GenerateFail = { ok: false; code: GenerateCode; message: string; packId?: string };
export type GenerateResult = GenerateOk | GenerateDry | GenerateFail;

export type ApproveCode = 'invalid_input' | 'no_pack' | 'not_preview' | 'store_failed' | (typeof VIDEO_APPROVE_CODES)[number];
export type ApproveResult =
  | { ok: true; activityKind: 'ad_pack_approved'; packId: string; version: number; operatorCode: string }
  | { ok: false; code: ApproveCode; message: string };

export type ChangeVoiceResult =
  | { ok: true; packId: string; version: number; voiceKey: VoiceKey; /** set when one video of a lead database pack was re-voiced */ angle?: '5b' | '17'; /** true when it did not use the allowance (the old voice was unavailable) */ free: boolean; changesLeft: number }
  | { ok: false; code: VideoActionCode; message: string };

export type RetryVideoResult =
  | { ok: true; packId: string; version: number; voiceKey: VoiceKey }
  | { ok: false; code: VideoActionCode; message: string };

/** The version's render row as the screen needs it (nothing but states and short codes). */
export type RenderView = { state: RenderState; errorCode: string | null; attempts: number; voiceKey: string; retryable: boolean };

/**
 * What to show for the 5b video. `status` is the live truth: it follows the render row when there is one (a worker
 * that has the row is 'making' even if the ad's slot still says 'queued'), else the ad's slot. `poll` is true
 * while the video is on its way (queued or making): ask listPackForOwner again every few seconds.
 */
export type VideoView = {
  status: 'coming' | 'queued' | 'making' | 'ready' | 'failed';
  /** A short code when failed (e.g. voice_unavailable, sandbox_failed, monthly_cap). Never shown as is. */
  code: string | null;
  /** The plain sentence for a failed video or one still being made; null otherwise. */
  message: string | null;
  poll: boolean;
  /** retryVideo would be accepted now. */
  canRetry: boolean;
};

/** Whether (and why not) the voice can be changed now, for the voice step of the screen. */
export type VoiceView = {
  /** The voice the video has (or is being made with). Null before the first pack. */
  key: VoiceKey | null;
  changesLeft: number;
  /** changeVoice (to a different voice) would be accepted now. */
  canChange: boolean;
  /** The change would not use the allowance (the current voice was unavailable). */
  free: boolean;
  /** Why not, as a code and a plain sentence; null when canChange. */
  blocked: { code: VideoActionCode; message: string } | null;
};

/** Whether approvePack would accept the pack now, and if not, why. */
export type ApprovalView = { ok: true } | { ok: false; code: ApproveCode; message: string };

export type PackView = {
  pack: PackRow;
  /** The ads of the pack's current version, 5b then 3a then 17. */
  ads: PackAdRow[];
  /** True when the operator may be shown the ads (preview, approved, or a failed regenerate that kept a good version). */
  showAds: boolean;
  /** Codes of older versions: still valid, never shown as current. */
  olderCodes: string[];
  freeRegensLeft: number;
  /** The current version's render row (38b), or null when there is none. */
  render: RenderView | null;
  /** The 5b video's live state (38b). */
  video: VideoView;
  /** The voice step (38b). */
  voice: VoiceView;
  /**
   * Batch 68 (Phase 2a), the lead database route: the voice of each of the two videos and whether it can be changed now
   * ("Try a different voice", one per video per round), by angle ('5b' and '17'). Empty on the Academy route.
   */
  adVoices?: Partial<Record<'5b' | '17', VoiceView>>;
  /** What approvePack would say right now. */
  approval: ApprovalView;
  /**
   * 1 Dec 2026, the lead database route only: may the owner make a new set of ads now (the same round rule generatePack
   * applies: ad_pack_ld_rounds_per_window sets per ad_pack_ld_round_days, plus admin grants). A house account
   * (ad_packs_house_owner_ids) is always open. Closed carries the sentence with the date the next set opens. Absent on
   * the Academy route (it keeps its free regenerate).
   */
  round?: RoundView;
  /**
   * 1 Dec 2026, the lead database route: the state of this version's still pictures (render kind 'stills'), or null when
   * none is queued yet. The screen shows "being drawn" for an ad that tells its own angle until they are done or failed,
   * instead of the stand-in cards.
   */
  stills?: RenderState | null;
};

export type RoundView =
  | { allowed: true; house: boolean; rounds: number; days: number }
  | { allowed: false; message: string; nextRoundAt: string | null; rounds: number; days: number };

/** Batch 68 (Phase 2a): the voice an ad's video has: its own, else (an older row, the Academy) the pack's. */
export function adVoiceOf(ad: Pick<PackAdRow, 'voiceKey'>, pack: Pick<PackRow, 'voiceKey'>): VoiceKey | null {
  if (isVoiceKey(ad.voiceKey)) return ad.voiceKey;
  return isVoiceKey(pack.voiceKey) ? pack.voiceKey : null;
}

/** The pack as voiceChangeState reads it for ONE video: that video's voice and the changes used on it. */
function adPackFor(pack: PackRow, ad: PackAdRow): PackRow {
  return { ...pack, voiceKey: adVoiceOf(ad, pack), voiceChanges: ad.voiceChanges ?? 0 };
}

const fail = (code: GenerateCode, packId?: string, message?: string): GenerateFail => ({ ok: false, code, message: message ?? GENERATE_MESSAGES[code], ...(packId ? { packId } : {}) });

// ── The engine ──

export function createAdPackEngine(deps: GenerateDeps) {
  const { store } = deps;
  const pricing: Pricing = deps.pricing ?? { estimate: estimateRawPence, actual: estimateRawPence };
  const log = deps.log ?? (() => {});

  async function createPack(ownerId: string, websiteId: string | null, route: AdRoute): Promise<PackRow> {
    const extra = new Set<string>();
    for (let attempt = 0; attempt < 8; attempt++) {
      const taken = await store.takenOperatorCodes();
      for (const c of extra) taken.add(c);
      const code = allocateOperatorCode(ownerId, taken);
      try {
        return await store.insertPack({ ownerId, websiteId, operatorCode: code, status: 'generating', route });
      } catch (e) {
        if (e instanceof PackConflict && e.which === 'operator_code') {
          extra.add(code);
          continue;
        }
        if (e instanceof PackConflict && e.which === 'owner') throw new GenError('in_progress');
        throw e;
      }
    }
    throw new GenError('store_failed');
  }

  // ── The video's helpers (38b) ──

  async function cpuSecondPence(): Promise<number> {
    try {
      const v = await deps.sandboxCpuSecondPence?.();
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    } catch {
      // the seed stands
    }
    return SEED_SANDBOX_CPU_SECOND_PENCE;
  }

  /** The most one render attempt can cost us for these lines and this voice, from the settings and the live price. */
  async function videoEstimateFor(settings: AdPackSettings, lines: readonly string[], voiceKey: VoiceKey): Promise<number> {
    return estimateVideoPence({ lines, voiceKey, maxSeconds: settings.renderMaxSeconds, vcpus: settings.sandboxVcpus, cpuSecondPence: await cpuSecondPence() });
  }

  /**
   * Batch 55 step 5 (55c A2, A3): the worst case of a lead database pack, before any paid call: the example report, the
   * sandbox that turns its pages into pictures, and the two videos (5b and 17), each with its voiceover. Inside
   * ad_pack_max_raw_pence like every generation.
   */
  async function leadDbEstimate(settings: AdPackSettings, input: GenerateInput, source: AreaSource | null, figure: Figure | null, voiceKey: VoiceKey): Promise<number> {
    const brand = { company: input.brand.company.trim(), area: source?.areaLabel ?? input.areaKey, feePct: input.brand.feePct ?? null, coverage: coverageFor(input, source?.areaLabel ?? input.areaKey) };
    // Without an example report queue (deps.exampleReports) nothing but the 5b video is made (the fallback look), so
    // only that is priced; with it, the report, its picture sandbox and the loupe video (17) as well.
    const angles = deps.exampleReports ? (['5b', '17'] as const) : (['5b'] as const);
    let total = deps.exampleReports ? EXAMPLE_REPORT_ESTIMATE_PENCE + (await videoEstimateFor(settings, [], voiceKey)) : 0;
    for (const angle of angles) {
      const lines = renderLdTexts({ angle, brand, figure }).script ?? [];
      total += await videoEstimateFor(settings, lines.length > 0 ? lines : ['x'.repeat(Math.min(MAX_VOICE_CHARACTERS, 600))], voiceKey);
    }
    return total;
  }

  /**
   * The same two caps generatePack applies, for an operation that pays for one more render (a voice change, a retry).
   * Batch 55: the month is summed over the pack's own route, and the lead database route answers to its own backstop.
   */
  async function capRefusal(settings: AdPackSettings, estimate: number, route: AdRoute): Promise<'cost_cap' | 'monthly_cap' | 'backstop' | 'spend_unknown' | null> {
    if (estimate > settings.maxRawPence) return 'cost_cap';
    const spent = await store.monthSpendPence(monthStartIso(deps.now()), route);
    if (spent === null) return 'spend_unknown';
    if (route === 'leaddb') return overBackstop(spent, estimate, settings.ldMonthlyCapPence) ? 'backstop' : null;
    return fitsCap(spent, estimate, settings.monthlyCapPence) ? null : 'monthly_cap';
  }

  /** The ad's video slot, best effort (the render row is the truth the screen follows). */
  async function setSlot(ownerId: string, adId: string | null, packId: string, video: AdVideo): Promise<boolean> {
    if (!adId) return false;
    try {
      return await store.setAdVideo(ownerId, adId, video);
    } catch (e) {
      log('video_slot_failed', { packId, code: e instanceof StoreError ? e.code : 'error' });
      return false;
    }
  }

  /** Enqueue a stored version's render. A failure is a code and a 'failed' slot, never a lost pack. Never throws. */
  async function queueVideo(ownerId: string, packId: string, version: number, voiceKey: VoiceKey, adId: string | null): Promise<{ ok: true } | { ok: false; code: string }> {
    let res: EnqueueResult;
    try {
      res = await deps.renders.enqueue({ packId, version, voiceKey });
      // A row for this version already exists (not expected: a version is stored once): start it again with this voice.
      if (res.ok && !res.inserted) await deps.renders.requeue({ packId, version, voiceKey });
    } catch {
      res = { ok: false, code: 'store_failed' };
    }
    if (!res.ok) {
      log('enqueue_failed', { packId, code: res.code });
      await setSlot(ownerId, adId, packId, { status: 'failed', code: res.code });
      return { ok: false, code: res.code };
    }
    return { ok: true };
  }

  /**
   * Batch 55 (A8): may this owner make another round on the lead database route? Reads the pack's operator runs inside the
   * window, and the owner's unused grants only when a round was already made inside it (nothing is read for a first round).
   * A failed read throws (StoreError) and so refuses with store_failed: never "no runs" by mistake.
   */
  async function leadDbRound(ownerId: string, pack: PackRow | null, settings: AdPackSettings, now: Date): Promise<RoundDecision> {
    const since = roundWindowStart(now, settings.ldRoundDays).toISOString();
    const runs = pack ? await store.listOperatorRunsSince(ownerId, pack.id, since) : [];
    // Grants are only needed once the window is full (fewer counted runs than it allows never reads them).
    const grants = runs.filter(countsAsRound).length >= settings.ldRoundsPerWindow ? await store.listUnusedRoundGrants(ownerId) : [];
    return decideLeadDbRound({ runs, grants, roundDays: settings.ldRoundDays, now, rounds: settings.ldRoundsPerWindow });
  }

  async function generatePack(req: GenerateRequest): Promise<GenerateResult> {
    if (!validate(req)) return fail('invalid_input');
    const { ownerId, by } = req;
    let input = req.input;
    const dry = req.dry === true;
    const now = deps.now();
    let held: PackRow | null = null;
    let version = 1;
    let regenerate = false;
    /** Batch 55 (A8): the unused round grant this run would use up (lead database route, operator run), once it succeeds. */
    let grantId: string | null = null;
    const route: AdRoute = input.route ?? 'academy';

    try {
      const pack = await store.getPack(ownerId);
      // A pack keeps the route it was made on: the ads already running carry its links.
      if (pack && pack.route !== route) return fail('invalid_input', pack.id);
      // Phase 3: a lead database regenerate that sends no coverage keeps the pack's own (an admin run, for one).
      if (route === 'leaddb' && input.coverage === undefined && pack && pack.coverage !== null) input = { ...input, coverage: coverageOfPack(pack) };
      const settings = await store.readSettings();
      // The market snapshot is cached and costs nothing to read (no paid lookup runs here), so it is resolved first: the brand hash uses the area the pack will STORE (after
      // a fall-back from a district to its postcode area), so asking for the same district again is not a "brand change".
      const source = await deps.areaFigureSource({ areaKey: input.areaKey, minSamples: settings.minAreaSamples, ...preferredBedroomsOf(input, route) });
      const hash = brandHash({ ...input.brand, photos: input.photos, areaKey: 'error' in source ? input.areaKey : source.areaKey });
      regenerate = pack !== null && pack.generatedAt !== null;
      version = regenerate && pack ? pack.version + 1 : 1;
      // The voice: chosen on the first pack; a regenerate keeps the stored one (changeVoice is the only way to change it).
      const voiceKeyAcademy: VoiceKey = pack && pack.generatedAt !== null && isUsableVoiceKey(pack.voiceKey) ? pack.voiceKey : (input.voiceKey ?? DEFAULT_VOICE_KEY);
      // Batch 68 (Phase 2a), lead database: each of the two videos (5b phone, 17 loupe) gets its own voice (voice-pick.ts), from
      // the customer's mode and ticks (this round's, else the pack's), rotated away from their last pack and from the area.
      let ldVoices: Record<string, VoiceKey> | null = null;
      /** Batch 68 (Phase 3): the customer's own previous look (base and hook line), so a new set changes both. */
      let previousLook: Look | null = null;
      /** 30 Nov 2026: the customer's last set as planned (texts.story), and the angles of their last two sets. */
      let previousStories: { slot: Angle; story: StoryPlan }[] = [];
      let recentAngles: string[] = [];
      /** 1 Dec 2026: the library photos of the customer's last two sets. */
      let recentPhotos: string[] = [];
      const voiceMode: VoiceMode = input.voiceMode ?? pack?.voiceMode ?? 'mix';
      const voiceChoices: VoiceKey[] = (input.voiceChoices ?? pack?.voiceChoices ?? []).filter(isVoiceKey);
      if (route === 'leaddb') {
        let lastPack: VoiceKey[] = [];
        if (pack && pack.generatedAt !== null) {
          const lastAds = (await store.listAds(ownerId, pack.id)).filter((a) => a.version === pack.version);
          const prev = lastAds.filter((a) => a.angle === '5b' || a.angle === '17');
          lastPack = prev.map((a) => a.voiceKey ?? pack.voiceKey).filter(isVoiceKey);
          previousLook = lastAds.find((a) => a.angle === '5b')?.texts.ld?.look ?? null;
          previousStories = lastAds.flatMap((a) => (a.texts.story ? [{ slot: a.angle, story: a.texts.story }] : []));
          // The angles of the last two sets, from their codes (an older pack's '5b' is the tenant angle, 5).
          const twoSets = (await store.listAds(ownerId, pack.id)).filter((a) => a.version >= pack.version - 1);
          recentAngles = twoSets.map((a) => parseCode(a.code)?.angle ?? a.angle).map((x) => (x === '5b' ? '5' : x));
          recentPhotos = twoSets.flatMap((a) => (a.texts.story?.photo ? [a.texts.story.photo] : []));
        }
        let areaRecent: VoiceKey[] = [];
        if (!('error' in source) && store.otherVoicesInArea) {
          try {
            areaRecent = (await store.otherVoicesInArea(ownerId, lookKey(coverageFor(input, source.areaLabel), source.areaKey))).filter(isVoiceKey);
          } catch {
            areaRecent = [];
          }
        }
        ldVoices = pickVoices({ videoKinds: LD_VIDEO_KINDS, mode: voiceMode, chosen: voiceChoices, avoid: { lastPack, areaRecent }, seed: `${ownerId}:${version}` });
      }
      const voiceKey: VoiceKey = ldVoices ? ldVoices.phone : voiceKeyAcademy;
      const figure: Figure | null =
        'error' in source ? null : buildFigure({ area_label: source.areaLabel, agg: source.agg, feePct: input.brand.feePct ?? null, netIncludesFee: NET_INCLUDES_MANAGEMENT_FEE, minSamples: settings.minAreaSamples });
      // Worst case, before any paid call: the images (free), the voiceover and the render sandbox at its time limit.
      const estimate =
        pricing.estimate(ANGLES) +
        (route === 'leaddb'
          ? await leadDbEstimate(settings, input, 'error' in source ? null : source, figure, voiceKey)
          : await videoEstimateFor(settings, voiceLinesFor(input, 'error' in source ? null : source, figure), voiceKey));

      // 1-4: the rules and the cost guard, before any paid call.
      let block: Refusal | null = null;
      if (pack && pack.status === 'generating' && Date.parse(pack.updatedAt) > now.getTime() - STALE_GENERATING_MS) block = refusal('in_progress');
      if (!block && by === 'operator' && route === 'leaddb') {
        // The lead database route never uses the Academy's free regenerate. A house account (1 Dec 2026) is never limited.
        if (!isHouseOwner(settings, ownerId)) {
          // Batch 55 (A8): the lead database route has its rounds per ad_pack_ld_round_days, not the Academy's free regeneration.
          const round = await leadDbRound(ownerId, pack, settings, now);
          // Batch 68 (Phase 3): the refusal says how many sets were made and the day the next opens (figures from the settings).
          if (!round.allowed) block = { code: round.code, message: roundLimitMessage(round) };
          else grantId = round.grantId;
        }
      } else if (!block && by === 'operator' && regenerate) {
        const rule = regenerateBlock(pack, hash, settings);
        if (rule) block = refusal(rule);
      }
      if (!block && estimate > settings.maxRawPence) block = refusal('cost_cap');
      // Each route sums only its own runs: the Academy's cap is never used up by the lead database's spend, and the other way round.
      const spent = await store.monthSpendPence(monthStartIso(now), route);
      if (!block) {
        if (spent === null) block = refusal('spend_unknown');
        else if (route === 'leaddb') {
          if (overBackstop(spent, estimate, settings.ldMonthlyCapPence)) block = refusal('backstop');
        } else if (!fitsCap(spent, estimate, settings.monthlyCapPence)) block = refusal('monthly_cap');
      }
      if (block && !dry) {
        log('generate_refused', { packId: pack?.id, code: block.code });
        return fail(block.code, pack?.id, block.message);
      }

      // 5: too little market data stops cleanly with nothing written.
      if ('error' in source) {
        if (dry) return { ok: true, dry: true, wouldBlock: block ?? refusal('not_enough_data'), plan: null };
        log('generate_refused', { packId: pack?.id, code: 'not_enough_data' });
        return fail('not_enough_data', pack?.id);
      }

      // Batch 55 step 5 (55c A5, same area): the base and frame one, chosen so the pack never starts like another
      // customer's latest pack in the same main area. Free: no new voice, no new report, never a round.
      // Phase 3: keyed by coverage.ts lookKey (every nationwide pack shares one pool; an areas pack its first area's key).
      const look: Look | undefined =
        route === 'leaddb' ? chooseLook(store.otherLooksInArea ? await store.otherLooksInArea(ownerId, lookKey(coverageFor(input, source.areaLabel), source.areaKey)) : [], previousLook).look : undefined;

      // 30 Nov 2026: three different angles. Each of the lead database pack's three places tells its own catalogue angle, rotated
      // away from the customer's last two sets and from the area, in its own format, look and layout (pack-plan.ts). Free.
      let packPlan: PackPlan | null = null;
      if (route === 'leaddb' && settings.ldStoryAngles) {
        let areaAngles: string[] = [];
        if (store.otherAnglesInArea) {
          try {
            areaAngles = await store.otherAnglesInArea(ownerId, lookKey(coverageFor(input, source.areaLabel), source.areaKey));
          } catch {
            areaAngles = [];
          }
        }
        packPlan = planPack({ seed: `${ownerId}:${version}`, route, recent: recentAngles, area: areaAngles, previous: previousStories, videoBase: look?.base ?? 'cream', videoFrame: look?.frame ?? 'a', videoVoice: ldVoices?.phone ?? null });
        // 1 Dec 2026: the photo library. With no photo of their own, the picture ads open on a library photo the customer's
        // last two sets and the area's other customers are not using (photo-library.ts). Their own photo always wins.
        if ((input.photos ?? []).length === 0) {
          let areaPhotos: string[] = [];
          if (store.otherPhotosInArea) {
            try {
              areaPhotos = await store.otherPhotosInArea(ownerId, lookKey(coverageFor(input, source.areaLabel), source.areaKey));
            } catch {
              areaPhotos = [];
            }
          }
          const photo = pickLibraryPhoto({ seed: `${ownerId}:${version}`, recent: recentPhotos, area: areaPhotos });
          if (photo) packPlan = { ...packPlan, bySlot: { ...packPlan.bySlot, '17': { ...packPlan.bySlot['17'], photo } } };
        }
      }
      const story = packPlan?.bySlot ?? null;
      const previousAttrs = previousStories.map((p) => ({ slot: p.slot, attributes: p.story.attributes }));

      // A dry run: the whole plan, nothing written, nothing rendered, nothing uploaded.
      if (dry) {
        const operator = pack?.operatorCode ?? allocateOperatorCode(ownerId, await store.takenOperatorCodes());
        const planned = planAds({ input, source, figure, operator, version, look, story });
        const files = new Map<Angle, { name: string; width: number; height: number }[]>();
        for (const p of planned) files.set(p.angle, plannedImageNames(p.angle, p.cards.length));
        const checks = runChecks({ ...checkInputOf({ input, source, figure, operator, planned, files, previous: previousAttrs }), ...(settings.houseOwnerIds.includes(ownerId.toLowerCase()) ? { houseAccount: true } : {}) });
        const prefix = `${ownerId}/${pack?.id ?? '<pack>'}/v${version}`;
        return {
          ok: true,
          dry: true,
          wouldBlock: block,
          plan: {
            version,
            regenerate,
            operatorCode: operator,
            brandHash: hash,
            areaKey: source.areaKey,
            areaLabel: source.areaLabel,
            ...(route === 'leaddb' ? { coverage: coverageFor(input, source.areaLabel) } : {}),
            bedrooms: source.bedrooms,
            fellBack: source.fellBack,
            figure,
            voiceKey,
            estimatedCostPence: estimate,
            monthSpendPence: spent,
            ads: planned.map((p) => ({
              angle: p.angle,
              code: p.code,
              adName: p.adName,
              link: p.link,
              texts: p.texts,
              files: (files.get(p.angle) ?? []).map((f) => ({ ...f, path: `${prefix}/${f.name}` })),
              video: p.video,
            })),
            checks,
          },
        };
      }

      // 6: take the pack, then make everything.
      if (!pack) {
        held = await createPack(ownerId, input.websiteId ?? null, route);
      } else {
        held = await store.beginGenerating(ownerId, pack.id, new Date(now.getTime() - STALE_GENERATING_MS).toISOString());
        if (!held) return fail('in_progress', pack.id);
      }
      const taken = held;
      const operator = taken.operatorCode;
      const houseAccount = settings.houseOwnerIds.includes(ownerId.toLowerCase());
      const attempt = async (lk: Look | undefined) => {
        const planned = planAds({ input, source, figure, operator, version, look: lk, story });
        const imagesByAngle = new Map<Angle, AdFileRef[]>();
        const checkFiles = new Map<Angle, { name: string; width: number; height: number }[]>();
        let imageCount = 0;
        for (const p of planned) {
          const refs: AdFileRef[] = [];
          if (p.cards.length > 0) {
            let rendered: RenderedImage[];
            try {
              rendered = await deps.renderImages({
                angle: p.angle,
                cards: p.cards,
                brand: { company: input.brand.company.trim(), brandColour: input.brand.brandColour ?? null, logoUrl: input.brand.logoUrl ?? null },
                photos: { pack: [...input.photos], site: input.brand.photoUrl ?? null },
              });
            } catch {
              throw new GenError('render_failed');
            }
            for (const img of rendered) {
              const path = `${ownerId}/${taken.id}/v${version}/${img.name}`;
              let up: { ok: boolean };
              try {
                up = await deps.upload(path, img.png, 'image/png');
              } catch {
                throw new GenError('upload_failed');
              }
              if (!up.ok) throw new GenError('upload_failed');
              refs.push({ name: img.name, path, width: img.width, height: img.height, contentType: 'image/png', bytes: img.png.byteLength });
            }
          }
          imagesByAngle.set(p.angle, refs);
          checkFiles.set(p.angle, refs.map((r) => ({ name: r.name, width: r.width, height: r.height })));
          imageCount += refs.length;
        }
        const checks = runChecks({ ...checkInputOf({ input, source, figure, operator, planned, files: checkFiles, previous: previousAttrs }), ...(houseAccount ? { houseAccount: true } : {}) });
        return { planned, imagesByAngle, imageCount, checks };
      };
      // Batch 68: a lead database pack that fails its checks is retried up to twice with another look (free: images only, no
      // voice, no report, and never a round: only a run that ends 'preview' counts, see round-limit.ts countsAsRound).
      let made = await attempt(look);
      if (route === 'leaddb') {
        for (const alt of retryLooks(look, previousLook).slice(0, LD_CHECK_RETRIES)) {
          if (made.checks.ok) break;
          made = await attempt(alt);
        }
      }
      const { planned, imagesByAngle, imageCount, checks } = made;
      const status: Extract<PackStatus, 'preview' | 'checks_failed'> = checks.ok ? 'preview' : 'checks_failed';
      const cost = pricing.actual(ANGLES);

      const newAds: NewAd[] = planned.map((p) => ({
        packId: taken.id,
        ownerId,
        version,
        angle: p.angle,
        n: p.n,
        code: p.code,
        adName: p.adName,
        link: p.link,
        // 5b only: the video's pinned look, stored with the ad so the worker never reads the live website settings.
        texts: p.angle === '5b' || (route === 'leaddb' && p.angle === '17') ? { ...p.texts, brand: videoBrandOf(input, source, figure) } : p.texts,
        leadForm: p.leadForm,
        // The 5b slot is 'queued' once the pack is good enough to render ('preview'), else 'coming' (no video is made for a failed pack).
        files: { images: imagesByAngle.get(p.angle) ?? [], video: p.video === 'coming' ? (status === 'preview' ? { status: 'queued' } : { status: 'coming' }) : null } satisfies AdFiles,
        // Batch 55 step 5 (55c A6): the lead database route records each ad's concept and format; Academy rows carry neither.
        // 30 Nov 2026: an ad on its own catalogue angle records that angle's concept and its place's format.
        ...(route === 'leaddb' ? (p.texts.story ? { conceptId: storyConceptId(p.texts.story.angle), format: STORY_FORMAT[p.angle] } : conceptFor(p.angle)) : {}),
        // Batch 68 (Phase 2a): the voice of each video, on the lead database route only (since 30 Nov 2026, only the 5b place is a video).
        ...(ldVoices && (p.angle === '5b' || (p.angle === '17' && !p.texts.story)) ? { voiceKey: ldVoices[p.angle === '5b' ? 'phone' : 'loupe'] } : {}),
      }));
      await store.clearAdsOfVersion(ownerId, taken.id, version);
      const stored = await store.insertAds(ownerId, newAds);

      const nowIso = now.toISOString();
      const regenCount = taken.regenCount + (by === 'operator' && regenerate && status === 'preview' ? 1 : 0);
      const updated = await store.updatePack(
        ownerId,
        taken.id,
        {
          status,
          version,
          brandHash: hash,
          areaKey: source.areaKey,
          areaLabel: source.areaLabel,
          // Phase 3: only on the lead database route, so an Academy pack is written exactly as before.
          ...(route === 'leaddb' ? coverageColumns(coverageFor(input, source.areaLabel)) : {}),
          bedrooms: source.bedrooms,
          figures: figure ? [figureEntry(figure, source)] : [],
          photos: [...input.photos],
          checks,
          errorCode: null,
          costPence: taken.costPence + cost,
          generatedAt: nowIso,
          // Keep the FIRST approval time: the ads already running on Meta keep their old codes, and those codes must
          // keep linking leads while a new version waits to be approved.
          approvedAt: taken.approvedAt,
          regenCount,
          // voiceChanges is deliberately NOT touched: the allowance is per pack, a regenerate does not give it back.
          voiceKey,
          ...(route === 'leaddb' ? { voiceMode, voiceChoices } : {}),
          websiteId: input.websiteId ?? taken.websiteId,
        },
        { from: ['generating'] },
      );
      if (!updated) throw new GenError('store_failed');

      // Batch 55 (A8): the grant is used up only now that the round it allowed has succeeded (never by a run that failed or failed its checks).
      if (grantId !== null && status === 'preview') {
        try {
          if (!(await store.useRoundGrant(ownerId, grantId, nowIso))) log('round_grant_not_used', { packId: taken.id, code: 'already_used' });
        } catch (e) {
          log('round_grant_not_used', { packId: taken.id, code: e instanceof StoreError ? e.code : 'error' });
        }
      }

      // Batch 68: still failing after the retries: one alert to the admins (claimed once). Never throws, never blocks.
      if (status === 'checks_failed' && route === 'leaddb' && deps.onChecksFailed) {
        try {
          await deps.onChecksFailed({ packId: taken.id, ownerId, company: input.brand.company.trim(), failures: checks.failures.map((f) => `${f.where}: ${f.detail}`), runStartedAt: now.toISOString() });
        } catch {
          log('failure_alert_error', { packId: taken.id, code: 'error' });
        }
      }

      // Batch 55 step 2: tell the lead database (through the cron) that this customer has made ads. Never throws.
      if (status === 'preview' && route === 'leaddb' && deps.onLeadDbPackGenerated) {
        try {
          await deps.onLeadDbPackGenerated(ownerId);
        } catch {
          log('pack_notice_not_marked', { packId: taken.id, code: 'error' });
        }
      }

      if (status === 'preview' && regenerate) {
        try {
          await store.supersedeAds(ownerId, taken.id, version, nowIso);
        } catch (e) {
          log('supersede_failed', { packId: taken.id, code: e instanceof StoreError ? e.code : 'error' });
        }
      }

      const result: RunResult = {
        outcome: status,
        version,
        regenerate,
        areaKey: source.areaKey,
        adCodes: planned.map((p) => p.code),
        imageCount,
        checkFailures: checks.failures.length,
        checkWarnings: checks.warnings.length,
      };
      try {
        await store.insertRun(ownerId, { packId: taken.id, version, by, costPence: cost, result });
      } catch (e) {
        log('run_row_failed', { packId: taken.id, code: e instanceof StoreError ? e.code : 'error' });
      }
      log('generated', { packId: taken.id, code: status });

      // 7: the video. Only a pack that passed its checks is rendered (no paid call for a pack nobody will see).
      let video: GenerateOk['video'] = { status: 'coming' };
      if (status === 'preview') {
        // Batch 55 step 5 (55c A2): a lead database pack is built from its example report first (its own queued row);
        // the worker then queues the phone and loupe videos, or the notice video as the fallback. Without that queue, or
        // when it cannot be queued, the notice video is queued straight away (the fallback look), as before.
        let queuedExample = false;
        if (route === 'leaddb' && deps.exampleReports) {
          try {
            const e = await deps.exampleReports.enqueue({ packId: taken.id, version, voiceKey });
            queuedExample = e.ok;
            if (!e.ok) log('example_enqueue_failed', { packId: taken.id, code: e.code });
          } catch {
            log('example_enqueue_failed', { packId: taken.id, code: 'store_failed' });
          }
        }
        const q = queuedExample ? ({ ok: true } as const) : await queueVideo(ownerId, taken.id, version, voiceKey, stored.find((a) => a.angle === '5b')?.id ?? null);
        video = q.ok ? { status: 'queued' } : { status: 'failed', code: q.code };
        // Ad engine v2 (step 1): the Academy's still ads are drawn by the worker from the area figure (queued after the
        // video, so the video goes first). A failed enqueue only keeps the cards made here.
        if (route === 'academy' && deps.stills) {
          try {
            const r = await deps.stills.enqueue({ packId: taken.id, version, voiceKey });
            if (!r.ok) log('stills_enqueue_failed', { packId: taken.id, code: r.code });
          } catch {
            log('stills_enqueue_failed', { packId: taken.id, code: 'store_failed' });
          }
        }
      }

      return {
        ok: true,
        dry: false,
        status,
        packId: taken.id,
        version,
        operatorCode: operator,
        regenerate,
        ads: stored.map((s) => ({ id: s.id, angle: s.angle, code: s.code, adName: s.adName, link: s.link })),
        checks,
        costPence: cost,
        regenCount,
        voiceKey,
        video,
      };
    } catch (e) {
      const code: GenerateCode = e instanceof GenError ? e.code : e instanceof StoreError || e instanceof PackConflict ? 'store_failed' : 'generate_failed';
      const h = held as PackRow | null;
      if (h) {
        try {
          await store.updatePack(ownerId, h.id, { status: 'failed', errorCode: code }, { from: ['generating'] });
        } catch {
          /* the pack stays 'generating' and goes stale; nothing more to do */
        }
        try {
          await store.insertRun(ownerId, {
            packId: h.id,
            version,
            by,
            costPence: 0,
            result: { outcome: 'failed', errorCode: code, version, regenerate, areaKey: null, adCodes: [], imageCount: 0, checkFailures: 0, checkWarnings: 0 },
          });
        } catch {
          /* the failure is already on the pack */
        }
      }
      log('generate_failed', { packId: h?.id, code });
      return fail(code, h?.id);
    }
  }

  /** The render row behind the 5b video: the notice row, or on the lead database route the phone row when there is one. */
  async function renderFor5b(pack: PackRow): Promise<RenderRow | null> {
    if (pack.route === 'leaddb' && deps.renders.getKind) {
      const phone = await deps.renders.getKind(pack.id, pack.version, 'phone');
      if (phone) return phone;
    }
    return deps.renders.get(pack.id, pack.version);
  }

  /** Batch 68 (Phase 2a): each of a lead database pack's two videos, its voice and whether it can be re-voiced now. */
  async function adVoicesOf(pack: PackRow, ads: PackAdRow[], settings: AdPackSettings): Promise<NonNullable<PackView['adVoices']>> {
    const out: NonNullable<PackView['adVoices']> = {};
    if (pack.route !== 'leaddb') return out;
    for (const angle of ['5b', '17'] as const) {
      const ad = ads.find((a) => a.angle === angle && a.version === pack.version);
      if (!ad) continue;
      // 30 Nov 2026: on a pack whose ads tell their own angles, 17 is the photo ad (no video, so no voice to change).
      if (angle === '17' && ad.texts.story) continue;
      const render = deps.renders.getKind ? await deps.renders.getKind(pack.id, pack.version, angle === '5b' ? 'phone' : 'loupe') : null;
      const key = adVoiceOf(ad, pack);
      // A video whose render row is not there yet (the example report is still being made) cannot be re-voiced.
      const state = render
        ? voiceChangeState(adPackFor(pack, ad), render, settings)
        : { blocked: { code: 'video_running' as VideoActionCode, message: VIDEO_MESSAGES.video_running }, free: false, changesLeft: Math.max(0, settings.voiceChanges - (ad.voiceChanges ?? 0)) };
      out[angle] = { key, changesLeft: state.changesLeft, canChange: state.blocked === null, free: state.free, blocked: state.blocked };
    }
    return out;
  }

  async function approvePack(req: { ownerId: string; expectedVersion?: number }): Promise<ApproveResult> {
    const no = (code: ApproveCode, message: string): ApproveResult => ({ ok: false, code, message });
    if (!req || typeof req.ownerId !== 'string' || !UUID_RE.test(req.ownerId)) return no('invalid_input', GENERATE_MESSAGES.invalid_input);
    try {
      const pack = await store.getPack(req.ownerId);
      if (!pack) return no('no_pack', 'There is no pack to approve yet.');
      if (pack.status !== 'preview') return no('not_preview', 'Only a pack that is ready to look at can be approved.');
      // The version the operator was looking at: a regenerate in the meantime (an admin's, say) must not be approved unseen.
      if (req.expectedVersion !== undefined && req.expectedVersion !== pack.version) return no('not_preview', 'Your ads changed while you were looking. Please look at them again, then approve.');
      // 38b: all three ads or none. The 5b video must be ready and every check (the video's included) must pass.
      const ads = await store.listAds(req.ownerId, pack.id);
      const slot = ads.find((a) => a.angle === '5b' && a.version === pack.version)?.files.video ?? null;
      // Batch 55 step 5: a lead database pack's 5b video is the phone render (or the notice fallback), and 17's loupe must be ready too.
      const other = pack.route === 'leaddb' ? (ads.find((a) => a.angle === '17' && a.version === pack.version)?.files.video ?? null) : undefined;
      const block = approvalBlock(pack, slot, await renderFor5b(pack), other);
      if (block) return no(block.code, block.message);
      const updated = await store.updatePack(req.ownerId, pack.id, { status: 'approved', approvedAt: pack.approvedAt ?? deps.now().toISOString() }, { from: ['preview'] });
      if (!updated) return no('not_preview', 'Only a pack that is ready to look at can be approved.');
      log('approved', { packId: pack.id, code: 'approved' });
      return { ok: true, activityKind: 'ad_pack_approved', packId: pack.id, version: updated.version, operatorCode: updated.operatorCode };
    } catch (e) {
      log('approve_failed', { code: e instanceof StoreError ? e.code : 'error' });
      return no('store_failed', TRY_AGAIN);
    }
  }

  /** 1 Dec 2026: this version's stills row state (see PackView.stills). Never throws: an unreadable row reads as null. */
  async function stillsStateOf(pack: PackRow): Promise<RenderState | null> {
    try {
      return deps.renders.getKind ? ((await deps.renders.getKind(pack.id, pack.version, 'stills'))?.state ?? null) : null;
    } catch {
      return null;
    }
  }

  /** 1 Dec 2026: the round the screen shows for a lead database pack (see PackView.round). Never throws. */
  async function roundViewOf(ownerId: string, pack: PackRow, settings: AdPackSettings): Promise<RoundView> {
    const rounds = settings.ldRoundsPerWindow;
    const days = settings.ldRoundDays;
    if (isHouseOwner(settings, ownerId)) return { allowed: true, house: true, rounds, days };
    try {
      const d = await leadDbRound(ownerId, pack, settings, deps.now());
      return d.allowed ? { allowed: true, house: false, rounds, days } : { allowed: false, message: roundLimitMessage(d), nextRoundAt: d.nextRoundAt, rounds, days };
    } catch {
      // A failed read never opens the button: the screen says to try again.
      return { allowed: false, message: ROUND_UNKNOWN, nextRoundAt: null, rounds, days };
    }
  }

  async function listPackForOwner(ownerId: string): Promise<PackView | null> {
    if (typeof ownerId !== 'string' || ownerId === '') return null;
    const pack = await store.getPack(ownerId);
    if (!pack) return null;
    const [all, settings, renderRow] = await Promise.all([store.listAds(ownerId, pack.id), store.readSettings(), renderFor5b(pack)]);
    const ads = all.filter((a) => a.version === pack.version);
    const showAds = pack.status === 'preview' || pack.status === 'approved' || (pack.status === 'failed' && pack.generatedAt !== null && pack.checks?.ok === true);
    const slot = ads.find((a) => a.angle === '5b')?.files.video ?? null;
    const state = voiceChangeState(pack, renderRow, settings);
    return {
      pack,
      ads,
      showAds,
      olderCodes: all.filter((a) => a.version !== pack.version).map((a) => a.code),
      freeRegensLeft: Math.max(0, settings.freeRegens - pack.regenCount),
      render: renderViewOf(renderRow),
      video: videoViewOf(slot, renderRow, pack.status, settings.renderMaxAttempts),
      adVoices: await adVoicesOf(pack, ads, settings),
      ...(pack.route === 'leaddb' ? { round: await roundViewOf(ownerId, pack, settings), stills: await stillsStateOf(pack) } : {}),
      voice: {
        key: isVoiceKey(pack.voiceKey) ? pack.voiceKey : null,
        changesLeft: state.changesLeft,
        canChange: state.blocked === null,
        free: state.free,
        blocked: state.blocked,
      },
      approval: ((b) => (b ? { ok: false as const, ...b } : { ok: true as const }))(
        approvalBlock(pack, slot, renderRow, pack.route === 'leaddb' ? (ads.find((a) => a.angle === '17')?.files.video ?? null) : undefined),
      ),
    };
  }

  /**
   * Another voice for the SAME version, before approving. The codes do not change, no version is made. Rules (the
   * first that fails refuses, nothing is written): owner's pack; 'preview' only (an approved pack says
   * after_approval); a different voice; no render running; the allowance (ad_pack_voice_changes) not used up, UNLESS
   * the render ended voice_unavailable (the voice was never heard: the change is free and does not count); and the
   * same cost caps as generatePack, priced for one more voiceover plus sandbox, BEFORE anything is paid.
   *
   * Effect, in an order that leaves a consistent state on a failure: (1) ad_packs.voice_key = new and
   * voice_changes + 1 (not for a free change), guarded on 'preview'; (2) the version's cached voice.mp3 and
   * script.json are deleted from the bucket; (3) the render row is reset in place (queued, attempts 0, error and
   * files cleared, voice_key = new; refused while running); (4) the 5b slot becomes {status:'queued'}. A failure at
   * (2) or (3) puts (1) back, so the old voice and the allowance are as they were.
   */
  async function changeVoice(req: { ownerId: string; voiceKey: string; expectedVersion?: number; /** Batch 68: re-voice just this video (lead database route) */ angle?: '5b' | '17' }): Promise<ChangeVoiceResult> {
    const no = (code: VideoActionCode, message: string): ChangeVoiceResult => ({ ok: false, code, message });
    // Batch 68: only a voice in the house account is ever generated with.
    if (!req || typeof req.ownerId !== 'string' || !UUID_RE.test(req.ownerId) || !isUsableVoiceKey(req.voiceKey)) return no('invalid_input', GENERATE_MESSAGES.invalid_input);
    if (req.angle !== undefined && req.angle !== '5b' && req.angle !== '17') return no('invalid_input', GENERATE_MESSAGES.invalid_input);
    if (req.angle !== undefined) return changeAdVoice({ ownerId: req.ownerId, voiceKey: req.voiceKey, angle: req.angle, expectedVersion: req.expectedVersion });
    const voiceKey = req.voiceKey;
    let reverted: PackRow | null = null;
    try {
      const pack = await store.getPack(req.ownerId);
      if (!pack) return no('no_pack', 'There is no pack yet.');
      if (req.expectedVersion !== undefined && req.expectedVersion !== pack.version) return no('not_preview', VIDEO_MESSAGES.stale);
      const [ads, settings, render] = await Promise.all([store.listAds(req.ownerId, pack.id), store.readSettings(), deps.renders.get(pack.id, pack.version)]);
      const state = voiceChangeState(pack, render, settings, voiceKey);
      if (state.blocked) return no(state.blocked.code, state.blocked.message);

      const ad = ads.find((a) => a.angle === '5b' && a.version === pack.version) ?? null;
      const lines = cleanLines(String(ad?.texts.script ?? '').split(/\n\s*\n/));
      const cap = await capRefusal(settings, await videoEstimateFor(settings, lines.length > 0 ? lines : ['x'.repeat(Math.min(MAX_VOICE_CHARACTERS, 600))], voiceKey), pack.route);
      if (cap) {
        log('voice_change_refused', { packId: pack.id, code: cap });
        return no(cap, GENERATE_MESSAGES[cap]);
      }

      const patched = await store.updatePack(req.ownerId, pack.id, { voiceKey, voiceChanges: state.free ? pack.voiceChanges : pack.voiceChanges + 1 }, { from: ['preview'] });
      if (!patched) return no('not_preview', NOT_PREVIEW_MESSAGE);
      reverted = pack;

      const gone = await deps.deleteFiles(voiceFilePaths(req.ownerId, pack.id, pack.version));
      if (!gone.ok) throw new StoreError('voice_files');
      const row = await deps.renders.requeue({ packId: pack.id, version: pack.version, voiceKey });
      if (!row) {
        await revertVoice(req.ownerId, reverted);
        return no('video_running', VIDEO_MESSAGES.video_running);
      }
      reverted = null;
      await setSlot(req.ownerId, ad?.id ?? null, pack.id, { status: 'queued' });
      log('voice_changed', { packId: pack.id, code: state.free ? 'free' : 'counted' });
      return { ok: true, packId: pack.id, version: pack.version, voiceKey, free: state.free, changesLeft: Math.max(0, settings.voiceChanges - patched.voiceChanges) };
    } catch (e) {
      if (reverted) await revertVoice(req.ownerId, reverted);
      log('voice_change_failed', { code: e instanceof StoreError ? e.code : 'error' });
      return no('store_failed', TRY_AGAIN);
    }
  }

  /**
   * Batch 68 (Phase 2a): another voice for ONE video of a lead database pack ("Try a different voice"). Costs one voice
   * render and never a round; the other video is untouched. One change per video per round: ad_pack_ads.voice_changes
   * is on the ad's row, and a new round makes new rows. Same rules as changeVoice (preview only, not while running,
   * free when the old voice was unavailable, a different voice, the cost caps before anything is paid), plus: not the
   * voice the other video has.
   */
  async function changeAdVoice(req: { ownerId: string; voiceKey: VoiceKey; angle: '5b' | '17'; expectedVersion?: number }): Promise<ChangeVoiceResult> {
    const no = (code: VideoActionCode, message: string): ChangeVoiceResult => ({ ok: false, code, message });
    const kind = req.angle === '5b' ? 'phone' : 'loupe';
    let undo: (() => Promise<void>) | null = null;
    try {
      const pack = await store.getPack(req.ownerId);
      if (!pack) return no('no_pack', 'There is no pack yet.');
      if (pack.route !== 'leaddb') return no('invalid_input', GENERATE_MESSAGES.invalid_input);
      if (req.expectedVersion !== undefined && req.expectedVersion !== pack.version) return no('not_preview', VIDEO_MESSAGES.stale);
      const [ads, settings] = await Promise.all([store.listAds(req.ownerId, pack.id), store.readSettings()]);
      const ad = ads.find((a) => a.angle === req.angle && a.version === pack.version) ?? null;
      const other = ads.find((a) => a.angle === (req.angle === '5b' ? '17' : '5b') && a.version === pack.version) ?? null;
      const render = deps.renders.getKind ? await deps.renders.getKind(pack.id, pack.version, kind) : null;
      if (!ad || !render || !store.setAdVoice) return no('video_running', VIDEO_MESSAGES.video_running);
      const state = voiceChangeState(adPackFor(pack, ad), render, settings, req.voiceKey);
      if (state.blocked) return no(state.blocked.code, state.blocked.message);
      if (other && adVoiceOf(other, pack) === req.voiceKey) return no('same_voice', 'Your other video already has that voice. Choose a different one.');

      const lines = cleanLines((ad.texts.ld?.scriptLines ?? String(ad.texts.script ?? '').split(/\n\s*\n/)).map(String));
      const cap = await capRefusal(settings, await videoEstimateFor(settings, lines.length > 0 ? lines : ['x'.repeat(Math.min(MAX_VOICE_CHARACTERS, 600))], req.voiceKey), pack.route);
      if (cap) {
        log('voice_change_refused', { packId: pack.id, code: cap });
        return no(cap, GENERATE_MESSAGES[cap]);
      }

      const before = { voiceKey: adVoiceOf(ad, pack), changes: ad.voiceChanges ?? 0, packVoice: pack.voiceKey };
      const changes = state.free ? before.changes : before.changes + 1;
      // Guarded on the count read above: a second quick click finds it moved and is refused, never a second change.
      if (!(await store.setAdVoice(req.ownerId, ad.id, req.voiceKey, changes, before.changes))) return no('voice_limit_used', VIDEO_MESSAGES.voice_limit_used);
      undo = async () => {
        try {
          await store.setAdVoice?.(req.ownerId, ad.id, before.voiceKey ?? pack.voiceKey ?? DEFAULT_VOICE_KEY, before.changes, changes);
          if (req.angle === '5b') await store.updatePack(req.ownerId, pack.id, { voiceKey: before.packVoice }, { from: ['preview'] });
        } catch {
          log('voice_revert_failed', { packId: pack.id, code: 'store_failed' });
        }
      };
      // The pack's own voice follows its 5b video (the example report row and the notice fallback use it).
      if (req.angle === '5b' && !(await store.updatePack(req.ownerId, pack.id, { voiceKey: req.voiceKey }, { from: ['preview'] }))) {
        await undo();
        return no('not_preview', NOT_PREVIEW_MESSAGE);
      }
      const gone = await deps.deleteFiles(voiceFilePathsFor(req.ownerId, pack.id, pack.version, kind));
      if (!gone.ok) throw new StoreError('voice_files');
      const row = await deps.renders.requeue({ packId: pack.id, version: pack.version, voiceKey: req.voiceKey, kind });
      if (!row) {
        await undo();
        return no('video_running', VIDEO_MESSAGES.video_running);
      }
      undo = null;
      await setSlot(req.ownerId, ad.id, pack.id, { status: 'queued' });
      log('voice_changed', { packId: pack.id, code: state.free ? 'free' : 'counted' });
      return { ok: true, packId: pack.id, version: pack.version, voiceKey: req.voiceKey, angle: req.angle, free: state.free, changesLeft: Math.max(0, settings.voiceChanges - changes) };
    } catch (e) {
      if (undo) await undo();
      log('voice_change_failed', { code: e instanceof StoreError ? e.code : 'error' });
      return no('store_failed', TRY_AGAIN);
    }
  }

  async function revertVoice(ownerId: string, before: PackRow): Promise<void> {
    try {
      await store.updatePack(ownerId, before.id, { voiceKey: before.voiceKey, voiceChanges: before.voiceChanges }, { from: ['preview'] });
    } catch {
      log('voice_revert_failed', { packId: before.id, code: 'store_failed' });
    }
  }

  /**
   * Try a failed video render again: the SAME version and voice, no new version, no voice change counted. Only for
   * the owner's pack in 'preview' or 'checks_failed', only when the render failed with a retryable code (not
   * voice_unavailable, which is changeVoice's job, and not bad_brief), or when it could not be queued at all
   * (slot failed, no render row). Same cost caps as generatePack, BEFORE anything is paid. Attempts are NOT reset (the row keeps counting, so each retry is
   * one more try); once they reach twice ad_pack_render_max_attempts the retry is refused (not_retryable, "contact support").
   */
  async function retryVideo(req: { ownerId: string; expectedVersion?: number }): Promise<RetryVideoResult> {
    const no = (code: VideoActionCode, message: string): RetryVideoResult => ({ ok: false, code, message });
    if (!req || typeof req.ownerId !== 'string' || !UUID_RE.test(req.ownerId)) return no('invalid_input', GENERATE_MESSAGES.invalid_input);
    try {
      const pack = await store.getPack(req.ownerId);
      if (!pack) return no('no_pack', 'There is no pack yet.');
      if (req.expectedVersion !== undefined && req.expectedVersion !== pack.version) return no('not_preview', VIDEO_MESSAGES.stale);
      const [ads, settings, render] = await Promise.all([store.listAds(req.ownerId, pack.id), store.readSettings(), deps.renders.get(pack.id, pack.version)]);
      const ad = ads.find((a) => a.angle === '5b' && a.version === pack.version) ?? null;
      if (pack.status === 'approved') return no('after_approval', VIDEO_MESSAGES.not_retryable);
      if (render && render.state === 'running') return no('video_running', VIDEO_MESSAGES.video_running);
      // Bounded: an operator's retry keeps the row's attempts, so after twice the worker's limit in all there is no more "Try again".
      if (retriesUsed(render, settings.renderMaxAttempts)) return no('not_retryable', VIDEO_MESSAGES.retries_used);
      if (!videoViewOf(ad?.files.video ?? null, render, pack.status, settings.renderMaxAttempts).canRetry) return no('not_retryable', VIDEO_MESSAGES.not_retryable);

      const voiceKey: VoiceKey = isVoiceKey(render?.voiceKey) ? render.voiceKey : isVoiceKey(pack.voiceKey) ? pack.voiceKey : DEFAULT_VOICE_KEY;
      const lines = cleanLines(String(ad?.texts.script ?? '').split(/\n\s*\n/));
      const cap = await capRefusal(settings, await videoEstimateFor(settings, lines.length > 0 ? lines : ['x'.repeat(Math.min(MAX_VOICE_CHARACTERS, 600))], voiceKey), pack.route);
      if (cap) {
        log('video_retry_refused', { packId: pack.id, code: cap });
        return no(cap, GENERATE_MESSAGES[cap]);
      }
      const row = await deps.renders.requeue({ packId: pack.id, version: pack.version, voiceKey, keepAttempts: true });
      if (!row) return no('video_running', VIDEO_MESSAGES.video_running);
      await setSlot(req.ownerId, ad?.id ?? null, pack.id, { status: 'queued' });
      log('video_retried', { packId: pack.id, code: 'queued' });
      return { ok: true, packId: pack.id, version: pack.version, voiceKey };
    } catch (e) {
      log('video_retry_failed', { code: e instanceof StoreError ? e.code : 'error' });
      return no('store_failed', TRY_AGAIN);
    }
  }

  return { generatePack, approvePack, changeVoice, retryVideo, listPackForOwner };
}

export type AdPackEngine = ReturnType<typeof createAdPackEngine>;
