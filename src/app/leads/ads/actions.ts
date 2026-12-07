'use server';

import { readSheetGuard } from '@/lib/ad-sheets/sheet-guard-server';
import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { ownerIdOrNull } from '@/lib/leads/scope';
import { isAdminEmail } from '@/lib/admin';
import { recordActivity } from '@/lib/activity/log';
import { packEligibility } from '@/lib/ad-packs/eligibility-server';
import { areaPreview, listDistricts, matchArea } from '@/lib/ad-packs/area-server';
import { readPushedBedrooms } from '@/lib/leaddb/ad-profile-server';
import { alertBuildLive } from '@/lib/academy-build/alerts-server';
import { approvePack, changeVoice, generatePack, listPackForOwner, retryVideo } from '@/lib/ad-packs/generate-server';
import { createLiveStore, signedDownloadUrl, uploadFile } from '@/lib/ad-packs/store-server';
import { countUploads, signedPreviewUrl } from '@/lib/ad-packs/files-server';
import { PHOTO_MAX_BYTES, PHOTO_MESSAGES } from '@/lib/ad-packs/photos';
import { saveCalculatorPatch, storeCalculatorLogo } from '@/lib/websites/calculator-brand-server';
import { calculatorActor } from '../setup/website/context';
import { approveOp, brandLogoOp, BRAND_LOGO_MAX_BYTES, MESSAGES, areaPreviewOp, changeVoiceOp, copyOp, downloadOp, generateOp, pollPackOp, retryVideoOp, uploadPhotoOp, videoUrlOp, type AdsDeps, type AdsState, type DownloadState, type LogoState, type PollState, type Session, type UploadState } from './ops';
import { ADS_PATH, type AreaPreviewView } from './view';

/**
 * Batch 38 (Phase 8): the ad pack screen's server actions. Each one is a few
 * lines over ops.ts, which holds (and tests) the rules: the owner is always the
 * signed-in account owner's id, the browser only ever sends lookup keys and
 * choices, and a key that is not the owner's is refused before anything happens.
 */

async function session(): Promise<Session> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: 'signed_out' };
  const ownerId = await ownerIdOrNull(user);
  if (!ownerId) return { ok: false, reason: 'member' };
  return { ok: true, ownerId, email: user.email ?? null, admin: isAdminEmail(user.email) };
}

function liveDeps(): AdsDeps {
  return {
    session,
    sheetGuard: (ownerId) => readSheetGuard(ownerId),
    eligibility: (userId, opts) => packEligibility(userId, opts),
    areaPreview: (areaKey, opts) => areaPreview(typeof opts?.bedrooms === 'number' ? { areaKey, bedrooms: opts.bedrooms } : { areaKey }),
    listPack: listPackForOwner,
    generate: generatePack,
    approve: async (req) => {
      const out = await approvePack(req);
      // Academy Batch 5: one email to the admins (claimed once per build; a no-op for any other owner). Never throws, never waits.
      if (out.ok) void alertBuildLive('ready', req.ownerId).catch(() => {});
      return out;
    },
    changeVoice,
    retryVideo,
    getAd: (ownerId, packAdId) => createLiveStore().getPackAd(ownerId, packAdId),
    signDownload: signedDownloadUrl,
    upload: uploadFile,
    countUploads,
    previewUrl: signedPreviewUrl,
    record: (ownerId, kind, opts) => recordActivity(ownerId, kind, { extras: opts.extras, ...(opts.dedupeKey ? { dedupeKey: opts.dedupeKey } : {}) }),
    newId: randomUUID,
    // Batch 55 step 5 (55c A1): the lead database route's default area (the main area, first of the calculator's areas) and bedroom count.
    leadDbPackHints: async (ownerId, areas) => {
      const [bedrooms, options] = await Promise.all([readPushedBedrooms(ownerId), areas.length > 0 ? listDistricts() : Promise.resolve([])]);
      return { bedrooms, mainAreaKey: areas.length > 0 ? (matchArea(areas, options)?.areaKey ?? null) : null };
    },
    // Batch 55 step 5 (Phase 3): the place list the lead database start screen offers (cached market snapshot).
    areaOptions: listDistricts,
    // Batch 55 (brand on the ads screen): the brand card writes through the calculator's own save and upload path, on
    // the signed-in owner's own calculator site only (calculatorActor), so changed fields are marked edited first.
    saveBrand: async (ownerId, brand) => {
      const r = await calculatorActor();
      if (!r.ok || r.actor.userId !== ownerId) return { ok: false };
      const out = await saveCalculatorPatch(r.actor, { companyName: brand.companyName, brandColour: brand.brandColour });
      if (out.ok) revalidatePath('/leads/setup/website', 'layout');
      return { ok: out.ok };
    },
    uploadBrandLogo: async (ownerId, bytes) => {
      const r = await calculatorActor();
      if (!r.ok) return { ok: false, code: r.reason };
      if (r.actor.userId !== ownerId) return { ok: false, code: 'other_owner' };
      const out = await storeCalculatorLogo(r.actor, bytes);
      if (out.ok) revalidatePath('/leads/setup/website', 'layout');
      return out.ok ? { ok: true, url: out.url } : { ok: false, code: out.stage };
    },
  };
}

const text = (v: FormDataEntryValue | null): string | null => (typeof v === 'string' ? v : null);

/** "Generate" and "Regenerate": the area, the photos (references from the upload action) and the type-only tick box. */
export async function generatePackAction(_prev: AdsState, formData: FormData): Promise<AdsState> {
  const out = await generateOp(liveDeps(), {
    packId: text(formData.get('packId')),
    areaKey: text(formData.get('areaKey')),
    photoRefs: formData.getAll('photoRef').filter((v): v is string => typeof v === 'string'),
    typeOnly: text(formData.get('typeOnly')) === 'on',
    // 38b: the voice picked in the form (a regenerate sends none and keeps the pack's voice); ops.ts checks it is one of the three.
    voiceKey: text(formData.get('voiceKey')),
    // Batch 68 (Phase 2a), the lead database route: mix or choose, and the ticked voices (ops.ts checks them).
    ...(formData.has('voiceMode') ? { voiceMode: text(formData.get('voiceMode')) } : {}),
    ...(formData.has('voiceMode') ? { voiceChoices: formData.getAll('voiceChoice').filter((v): v is string => typeof v === 'string') } : {}),
    // Batch 55 step 5 (Phase 3), the lead database route: anywhere in the UK, or the chosen places (ops.ts checks them).
    coverage: text(formData.get('coverage')),
    coverageAreas: formData.getAll('coverageArea').filter((v): v is string => typeof v === 'string'),
    // Batch 55: the brand card's name and colour (lead database route only; ops.ts checks them, the Academy ignores them).
    ...(formData.has('companyName') ? { companyName: text(formData.get('companyName')) } : {}),
    ...(formData.has('brandColour') ? { brandColour: text(formData.get('brandColour')) } : {}),
  });
  // Whether it worked or not the pack may have moved (made, failed, checks failed): the page reads it again.
  revalidatePath(ADS_PATH);
  return out;
}

export async function approvePackAction(_prev: AdsState, formData: FormData): Promise<AdsState> {
  const out = await approveOp(liveDeps(), { packId: text(formData.get('packId')), version: text(formData.get('version')) });
  revalidatePath(ADS_PATH);
  return out;
}

/** 38b: another voice for the video, before approving; the version on screen is pinned. */
export async function changeVoiceAction(_prev: AdsState, formData: FormData): Promise<AdsState> {
  const out = await changeVoiceOp(liveDeps(), { packId: text(formData.get('packId')), voiceKey: text(formData.get('voiceKey')), version: text(formData.get('version')), ...(formData.has('angle') ? { angle: text(formData.get('angle')) } : {}) });
  revalidatePath(ADS_PATH);
  return out;
}

/** 38b: try a failed video again. */
export async function retryVideoAction(_prev: AdsState, formData: FormData): Promise<AdsState> {
  const out = await retryVideoOp(liveDeps(), { packId: text(formData.get('packId')), version: text(formData.get('version')) });
  revalidatePath(ADS_PATH);
  return out;
}

/** 38b: asked every few seconds while the video is made. Read only; answers with the video, approve and voice fields. */
export async function pollPackAction(packId: string): Promise<PollState> {
  return pollPackOp(liveDeps(), { packId });
}

/** 38b: a fresh one-hour view link for a file of the owner's own ready video, for the player. */
export async function videoUrlAction(adId: string, fileName: string): Promise<DownloadState> {
  return videoUrlOp(liveDeps(), { adId, fileName });
}

/** A short signed link to one file of one of the owner's ads. */
export async function downloadFileAction(adId: string, fileName: string): Promise<DownloadState> {
  return downloadOp(liveDeps(), { adId, fileName });
}

/**
 * Copy pressed on a text: logs `ad_text_copied` with the ad code and the kind
 * of text. The browser has already put the text on the clipboard; nothing here
 * ever receives the text itself.
 */
export async function recordCopyAction(adId: string, kind: string, index: number): Promise<void> {
  await copyOp(liveDeps(), { adId, kind, index });
}

/** One photo, JPEG or PNG up to 5 MB, into the owner's private uploads folder. */
export async function uploadPhotoAction(formData: FormData): Promise<UploadState> {
  const file = formData.get('photo');
  if (!(file instanceof File)) return { ok: false, error: PHOTO_MESSAGES.type };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, error: PHOTO_MESSAGES.too_big };
  return uploadPhotoOp(liveDeps(), { bytes: new Uint8Array(await file.arrayBuffer()), declaredType: file.type || null });
}

/** Batch 55: the brand card's logo (lead database route only), PNG or JPEG (the browser makes it fit first), saved as the owner's own logo. */
export async function uploadBrandLogoAction(formData: FormData): Promise<LogoState> {
  const file = formData.get('logo');
  if (!(file instanceof Blob)) {
    console.error('[ads] brand logo refused: no_file');
    // Through the op, so an admin sees the reason on screen too (it refuses an empty logo as "empty").
    return brandLogoOp(liveDeps(), { bytes: null });
  }
  if (file.size > BRAND_LOGO_MAX_BYTES) {
    console.error('[ads] brand logo refused: too_big');
    return { ok: false, error: MESSAGES.logo_too_big };
  }
  const out = await brandLogoOp(liveDeps(), { bytes: new Uint8Array(await file.arrayBuffer()) });
  if (out.ok) revalidatePath(ADS_PATH);
  return out;
}

/** The bedroom size and area an ad will use, for the area pick list. */
export async function areaPreviewAction(areaKey: string): Promise<AreaPreviewView> {
  return areaPreviewOp(liveDeps(), { areaKey });
}
