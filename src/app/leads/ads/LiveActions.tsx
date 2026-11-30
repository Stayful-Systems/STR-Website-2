"use client";

import Link from "next/link";
import { AdsActionsProvider, type AdsActions } from "./ActionsContext";
import { approvePackAction, areaPreviewAction, changeVoiceAction, downloadFileAction, generatePackAction, pollPackAction, recordCopyAction, retryVideoAction, uploadBrandLogoAction, uploadPhotoAction, videoUrlAction } from "./actions";

/** The real server actions (each a few lines over ops.ts), handed to the screens below. The preview page hands them fake ones instead. */
const LIVE: AdsActions = {
  generate: generatePackAction,
  approve: approvePackAction,
  changeVoice: changeVoiceAction,
  retryVideo: retryVideoAction,
  poll: pollPackAction,
  videoUrl: videoUrlAction,
  download: downloadFileAction,
  recordCopy: recordCopyAction,
  uploadPhoto: uploadPhotoAction,
  areaPreview: areaPreviewAction,
  uploadBrandLogo: uploadBrandLogoAction,
};

export function LiveActions({ children }: { children: React.ReactNode }) {
  return (
    <AdsActionsProvider actions={LIVE}>
      <p className="mx-auto max-w-2xl px-4 pt-3 text-right text-sm"><Link href="/leads/ads/reports" className="text-primary hover:underline">Ad reports</Link></p>
      {children}
    </AdsActionsProvider>
  );
}
