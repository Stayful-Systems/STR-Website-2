"use client";

import { useState } from "react";
import { card, INK, SOFT } from "./ui";
import {
  LD_ADS_WHERE,
  LD_NEW_EACH_TIME,
  LD_START_ADS,
  SAMPLE_LABEL,
  SAMPLES_HELP,
  SAMPLES_TITLE,
} from "./view";

/**
 * Batch 68 Phase 2b: one finished example of each of the lead database's three ads, for a made-up company, shown before
 * the customer presses Make my ads. Static files in public/ad-samples/ (made by scripts/make-ad-samples.ts with the real
 * renderer). Phone first: a single column, the videos in a phone frame, muted and looping, with a sound button; the
 * carousel swipes (CSS scroll-snap, no library). Every one is labelled "Example".
 */
const BASE = "/ad-samples";
export const SAMPLE_VIDEOS = [{ n: 1, src: `${BASE}/5b.mp4`, poster: `${BASE}/5b.jpg` }] as const;
/**
 * 30 Nov 2026 (three different angles): ad 2 is the written five-card carousel and ad 3 the photo ad, both drawn by the
 * v2 stills engine (ad-render/v2) for the made-up company, each on its own angle and look.
 */
export const SAMPLE_CARDS = [1, 2, 3, 4, 5].map((i) => `${BASE}/carousel-${i}.png`);
export const SAMPLE_PHOTO = `${BASE}/photo.png`;
/** Every file the gallery points at (a test checks each exists). */
export const SAMPLE_FILES: readonly string[] = [
  ...SAMPLE_VIDEOS.flatMap((v) => [v.src, v.poster]),
  ...SAMPLE_CARDS,
  SAMPLE_PHOTO,
];

function Phone({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative mx-auto aspect-[9/16] w-full max-w-[240px] overflow-hidden rounded-[2rem] border-[6px] border-[#233221] bg-[#233221] shadow-md">
      {children}
    </div>
  );
}

function ExampleBadge() {
  return (
    <span className="absolute left-3 top-3 z-10 rounded-full bg-[#233221]/90 px-3 py-1 text-sm font-semibold text-white">
      {SAMPLE_LABEL}
    </span>
  );
}

/**
 * Batch 68: the example videos in public/ad-samples were made without an ElevenLabs key, so they carry no voice and the
 * sound button is hidden. Re-run `npx tsx scripts/make-ad-samples.ts` with ELEVENLABS_API_KEY set, then set this to true.
 */
export const SAMPLES_HAVE_VOICE = false;

function SampleVideo({
  src,
  poster,
  title,
}: {
  src: string;
  poster: string;
  title: string;
}) {
  const [sound, setSound] = useState(false);
  return (
    <Phone>
      <ExampleBadge />
      <video
        className="h-full w-full object-cover"
        src={src}
        poster={poster}
        autoPlay
        loop
        muted={!sound}
        playsInline
        preload="metadata"
        aria-label={`${SAMPLE_LABEL}: ${title}`}
      />
      {SAMPLES_HAVE_VOICE ? (
        <button
          type="button"
          onClick={() => setSound((s) => !s)}
          aria-pressed={sound}
          className="absolute bottom-3 right-3 z-10 inline-flex min-h-11 items-center rounded-full bg-white/95 px-4 text-base font-semibold text-[#233221] shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#233221]"
        >
          {sound ? "Sound on" : "Sound off"}
        </button>
      ) : null}
    </Phone>
  );
}

function SampleCarousel({ title }: { title: string }) {
  return (
    <div className="relative mx-auto w-full max-w-[300px]">
      <ExampleBadge />
      <ul
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto rounded-2xl pb-2 [scrollbar-width:thin]"
        aria-label={`${SAMPLE_LABEL}: ${title}. Swipe to see every picture.`}
      >
        {SAMPLE_CARDS.map((src, i) => (
          <li key={src} className="w-full shrink-0 snap-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`${SAMPLE_LABEL}: picture ${i + 1} of ${SAMPLE_CARDS.length}`}
              className="block w-full rounded-2xl border border-border"
              loading="lazy"
            />
          </li>
        ))}
      </ul>
      <p className={`mt-1 text-center text-sm ${SOFT}`}>
        Swipe to see all {SAMPLE_CARDS.length} pictures
      </p>
    </div>
  );
}

function SamplePhoto({ title }: { title: string }) {
  return (
    <div className="relative mx-auto w-full max-w-[300px]">
      <ExampleBadge />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={SAMPLE_PHOTO}
        alt={`${SAMPLE_LABEL}: ${title}`}
        className="block w-full rounded-2xl border border-border"
        loading="lazy"
      />
    </div>
  );
}

export function SampleGallery() {
  return (
    <section className={`${card} space-y-6`} aria-labelledby="samples-title">
      <div>
        <h2 id="samples-title" className={`text-xl font-bold ${INK}`}>
          {SAMPLES_TITLE}
        </h2>
        <p className={`mt-1 text-base leading-relaxed ${SOFT}`}>
          {SAMPLES_HELP}
        </p>
      </div>
      {LD_START_ADS.map((ad) => {
        const video = SAMPLE_VIDEOS.find((v) => v.n === ad.number);
        return (
          <article key={ad.number} className="space-y-3">
            <h3
              className={`text-lg font-bold ${INK}`}
            >{`Ad ${ad.number}: ${ad.title}`}</h3>
            <p className={`text-base leading-relaxed ${INK}`}>{ad.line}</p>
            {video ? (
              <SampleVideo
                src={video.src}
                poster={video.poster}
                title={ad.title}
              />
            ) : ad.number === 2 ? (
              <SampleCarousel title={ad.title} />
            ) : (
              <SamplePhoto title={ad.title} />
            )}
          </article>
        );
      })}
      <p className={`text-base ${SOFT}`}>{LD_ADS_WHERE}</p>
      <p className={`text-base ${SOFT}`}>{LD_NEW_EACH_TIME}</p>
    </section>
  );
}
