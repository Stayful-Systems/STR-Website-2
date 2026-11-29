"use client";

import { useState } from "react";
import { CTA_BUTTON, feedText, SEE_MORE, SPONSORED, STORY_CTA_HINT, type MockupProps } from "./review-copy";
import { INK, SOFT } from "./ui";

/**
 * Batch 68 (Phase 2b): how an ad looks where people will see it. Two frames, drawn with plain markup (no picture of
 * Facebook, no copied logo): a feed post and a Stories or Reels screen. The picture or video goes in as children.
 * The words come from review-copy.ts, the same ones the README uses.
 */

function Avatar({ logoUrl, initial, size = "size-10" }: { logoUrl: string | null; initial: string; size?: string }) {
  return logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- the customer's own logo, shown small
    <img src={logoUrl} alt="" className={`${size} shrink-0 rounded-full border border-black/10 bg-white object-contain`} draggable={false} />
  ) : (
    <span aria-hidden className={`${size} flex shrink-0 items-center justify-center rounded-full bg-[#3b5735] text-base font-bold text-white`}>{initial}</span>
  );
}

/** A feed post: the page, "Sponsored", the main text with "See more", the picture or video, then the headline bar and button. */
export function FeedMockup({ mock, children }: { mock: MockupProps; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const text = feedText(mock.primary);
  return (
    <figure className="mx-auto w-full max-w-[22rem] overflow-hidden rounded-xl border border-border bg-white text-[#050505] shadow-sm" aria-label="How the ad looks in the feed">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Avatar logoUrl={mock.logoUrl} initial={mock.initial} />
        <div className="min-w-0">
          <p className="truncate text-base font-semibold leading-tight">{mock.pageName}</p>
          <p className="text-sm leading-tight text-[#65676b]">{SPONSORED}</p>
        </div>
      </div>
      <p className="whitespace-pre-line px-3 py-2 text-base leading-snug">
        {open || !text.cut ? mock.primary : text.shown}
        {text.cut && !open ? (
          <>
            {" "}
            <button type="button" onClick={() => setOpen(true)} className="font-semibold text-[#65676b] underline-offset-2 hover:underline">
              {SEE_MORE}
            </button>
          </>
        ) : null}
      </p>
      <div className="bg-[#f0f2f5]">{children}</div>
      <div className="flex items-center gap-3 bg-[#f0f2f5] px-3 py-2">
        <div className="min-w-0 flex-1">
          {mock.description ? <p className="truncate text-sm leading-tight text-[#65676b]">{mock.description}</p> : null}
          <p className="line-clamp-2 text-base font-semibold leading-tight">{mock.headline}</p>
        </div>
        <span className="shrink-0 rounded-md bg-[#e4e6eb] px-3 py-2 text-base font-semibold">{mock.cta}</span>
      </div>
    </figure>
  );
}

/** A Stories or Reels screen: a phone-shaped frame, the page at the top, the button at the bottom. */
export function StoryMockup({ mock, children }: { mock: MockupProps; children: React.ReactNode }) {
  return (
    <figure className="mx-auto w-full max-w-[15rem]" aria-label="How the ad looks in Stories and Reels">
      <div className="relative aspect-[9/16] overflow-hidden rounded-[1.75rem] border-[6px] border-[#1c1e21] bg-black shadow-md">
        <div className="absolute inset-0">{children}</div>
        <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent px-3 pb-6 pt-3">
          <div className="mb-2 h-0.5 w-full rounded-full bg-white/40"><div className="h-full w-1/3 rounded-full bg-white" /></div>
          <div className="flex items-center gap-2">
            <Avatar logoUrl={mock.logoUrl} initial={mock.initial} size="size-8" />
            <div className="min-w-0 text-white">
              <p className="truncate text-sm font-semibold leading-tight">{mock.pageName}</p>
              <p className="text-xs leading-tight text-white/80">{SPONSORED}</p>
            </div>
          </div>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 bg-gradient-to-t from-black/70 to-transparent px-3 pb-4 pt-8 text-white">
          <span aria-hidden className="text-sm leading-none">⌃</span>
          <span className="w-full rounded-full bg-white px-4 py-2 text-center text-base font-semibold text-[#050505]">{CTA_BUTTON}</span>
          <span className="sr-only">{STORY_CTA_HINT}</span>
        </div>
      </div>
    </figure>
  );
}

/** Which of the two a person is looking at, with the words that name them. */
export function MockupLabel({ children }: { children: React.ReactNode }) {
  return <p className={`mb-2 text-center text-base font-semibold ${INK}`}>{children}</p>;
}

export function MockupNote({ children }: { children: React.ReactNode }) {
  return <p className={`text-center text-base ${SOFT}`}>{children}</p>;
}
