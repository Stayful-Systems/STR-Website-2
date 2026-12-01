"use client";

import { useEffect, useRef, useState } from "react";
import { useAdsActions } from "./ActionsContext";
import { FeedMockup, MockupLabel, MockupNote, StoryMockup } from "./AdMockup";
import { DownloadAll, DownloadMenu } from "./Downloads";
import { EXAMPLE_NOTE, FEED_LABEL, formatLine, MORE_WORDINGS, mockupProps, STORY_LABEL, voiceLine, type PageIdentity } from "./review-copy";
import { VideoBlock, VideoPlayer, VideoVoice } from "./VideoBlock";
import { btnSecondary, INK, SOFT, Spinner } from "./ui";
import { LIBRARY_PHOTO_LINE, PICTURES_PENDING, type AdCardVm, type AdVm, type CopyItem, type VideoVm, type VoiceVm } from "./view";

/**
 * Batch 38c: the three ads, one card each: its name, the picture or the video,
 * and a Download button. A picture ad is a set of pictures people swipe through:
 * the strip scrolls sideways one picture at a time (on a phone it is a swipe) and
 * the dots under it jump to a picture. The video card says when the video is
 * still being made and updates itself. On a phone the cards stack; on a wide
 * screen they sit side by side.
 */

function PictureStrip({ ad, cards }: { ad: AdVm; cards: AdCardVm[] }) {
  const strip = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);

  function onScroll() {
    const el = strip.current;
    if (!el || el.clientWidth === 0) return;
    setAt(Math.max(0, Math.min(cards.length - 1, Math.round(el.scrollLeft / el.clientWidth))));
  }

  function jump(i: number) {
    const el = strip.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    setAt(i);
  }

  return (
    <div>
      <ul
        ref={strip}
        onScroll={onScroll}
        tabIndex={0}
        aria-label={`The ${cards.length} pictures of ${ad.heading}. Swipe sideways to see them all.`}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-xl bg-white/50 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {cards.map((c) => (
          <li key={c.card} className="w-full shrink-0 snap-center">
            {c.previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- a private picture behind a signed link: never through the image optimiser, which would cache it publicly
              <img src={c.previewUrl} alt={`Picture ${c.card} of ${cards.length}`} className="aspect-[4/5] w-full rounded-xl border border-border object-cover" loading="lazy" draggable={false} />
            ) : (
              <div className={`flex aspect-[4/5] w-full items-center justify-center rounded-xl border-2 border-dashed border-border p-3 text-center text-base ${SOFT}`}>Picture {c.card}</div>
            )}
          </li>
        ))}
      </ul>
      {cards.length > 1 ? (
        <div className="mt-2 flex items-center justify-center" role="group" aria-label="Pictures">
          {cards.map((c, i) => (
            <button key={c.card} type="button" onClick={() => jump(i)} aria-label={`Show picture ${c.card}`} aria-current={i === at} className="flex size-11 items-center justify-center">
              <span className={`block rounded-full transition-all ${i === at ? "size-3.5 bg-[#3b5735]" : "size-2.5 bg-[#3b5735]/35"}`} />
            </button>
          ))}
        </div>
      ) : null}
      {cards.length > 1 ? <p className={`text-center text-base ${SOFT}`}>Picture {at + 1} of {cards.length}. Swipe to see the rest.</p> : null}
    </div>
  );
}

/** 1 Dec 2026: a picture ad whose pictures are still being drawn (never the stand-in cards). */
function PicturesPending() {
  return (
    <div role="status" className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/40 p-6 text-center">
      <Spinner />
      <p className={`text-base leading-relaxed ${INK}`}>{PICTURES_PENDING}</p>
    </div>
  );
}

export function AdCard({ ad, pack, voice }: { ad: AdVm; pack: { id: string; version: number }; voice: VoiceVm }) {
  const isVideo = ad.video !== null;
  return (
    <section aria-label={ad.heading} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-4">
      <header>
        <h2 className={`text-xl font-bold leading-snug ${INK}`}>{ad.heading}</h2>
        {ad.concept ? <p className={`mt-1 text-base font-semibold leading-snug ${INK}`}>{ad.concept}</p> : null}
        <p className={`mt-1 text-base leading-snug ${SOFT}`}>{ad.blurb}</p>
      </header>

      {ad.video ? (
        // The key holds the state, the version and the voice: when the reloaded page brings a different one (the video is ready, the voice was changed) this starts afresh.
        <VideoBlock key={`${ad.video.card.state}:${pack.version}:${voice.current ?? ""}`} adId={ad.id} packId={pack.id} version={pack.version} video={ad.video} voice={voice} />
      ) : ad.picturesPending ? (
        <PicturesPending />
      ) : ad.cards.length > 0 ? (
        <PictureStrip ad={ad} cards={ad.cards} />
      ) : null}

      {ad.libraryPhoto ? <p className={`text-sm leading-snug ${SOFT}`}>{LIBRARY_PHOTO_LINE}</p> : null}

      {ad.video && ad.voice ? <VideoVoice key={`${pack.version}:${ad.voice.current ?? ""}`} packId={pack.id} version={pack.version} voice={ad.voice} ready={ad.video.card.state === "ready"} /> : null}

      <div className="mt-auto">
        <DownloadMenu adId={ad.id} groups={ad.downloads} noun={isVideo ? "video" : "picture"} />
      </div>
    </section>
  );
}

export function AdsGallery({ ads, pack, voice }: { ads: AdVm[]; pack: { id: string; version: number }; voice: VoiceVm }) {
  return (
    <div className="grid gap-5 md:grid-cols-3">
      {ads.map((ad) => (
        <AdCard key={ad.id} ad={ad} pack={pack} voice={voice} />
      ))}
    </div>
  );
}

// ── Batch 68 (Phase 2b): lead database ads, each shown as it will look on Facebook and Instagram ──

type CopyState = "idle" | "copied" | "failed";

function legacyCopy(text: string): boolean {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** One text with its own Copy button. The clipboard first, inside the tap; the log after it, which nobody waits for. */
function CopyRow({ adId, item, label }: { adId: string; item: CopyItem; label: string }) {
  const { recordCopy } = useAdsActions();
  const [state, setState] = useState<CopyState>("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(item.text);
      ok = true;
    } catch {
      ok = legacyCopy(item.text);
    }
    setState(ok ? "copied" : "failed");
    if (ok) void recordCopy(adId, item.kind, item.index).catch(() => undefined);
  }

  return (
    <div className="rounded-xl border border-border bg-white/70 p-3">
      <p className={`text-base font-semibold ${INK}`}>{label}</p>
      <p className={`mt-1 whitespace-pre-line break-words text-base leading-snug ${INK}`}>{item.text}</p>
      <button type="button" onClick={() => void copy()} aria-live="polite" className={`${btnSecondary} mt-2 w-full`}>
        {state === "copied" ? "Copied" : state === "failed" ? "Press and hold the text, then choose Copy" : `Copy ${label.toLowerCase()}`}
      </button>
    </div>
  );
}

/** The first wording of each text, then the rest behind "More wordings". */
function CopyList({ ad }: { ad: AdVm }) {
  const first = [ad.copy.primary[0], ad.copy.headlines[0], ad.copy.descriptions[0]].filter((i): i is CopyItem => Boolean(i));
  const rest = [...ad.copy.primary.slice(1), ...ad.copy.headlines.slice(1), ...ad.copy.descriptions.slice(1)];
  return (
    <div className="space-y-3">
      {first.map((item) => <CopyRow key={item.key} adId={ad.id} item={item} label={item.label} />)}
      <CopyRow adId={ad.id} item={ad.copy.name} label={ad.copy.name.label} />
      <CopyRow adId={ad.id} item={ad.copy.link} label={ad.copy.link.label} />
      {rest.length > 0 ? (
        <details className="rounded-xl border border-border bg-white/60 p-3">
          <summary className={`flex min-h-11 cursor-pointer items-center text-base font-semibold text-[#2c4727] underline`}>{MORE_WORDINGS}</summary>
          <div className="mt-3 space-y-3">
            {rest.map((item) => <CopyRow key={item.key} adId={ad.id} item={item} label={`${item.label} ${item.index + 1}`} />)}
          </div>
        </details>
      ) : null}
    </div>
  );
}

/** The picture or the video as it sits in the feed (4:5). */
function FeedMedia({ ad, pack, voice }: { ad: AdVm; pack: { id: string; version: number }; voice: VoiceVm }) {
  if (ad.video) {
    const v = ad.video;
    const feed = v.files.find((f) => f.ratio === "4:5") ?? v.files[0];
    if (v.card.state === "ready" && feed) {
      return (
        <div className="aspect-[4/5] w-full">
          <VideoPlayer adId={ad.id} file={feed} poster={v.poster} urls={v.urls} fill />
        </div>
      );
    }
    return <div className="p-3"><VideoBlock adId={ad.id} packId={pack.id} version={pack.version} video={v} voice={voice} /></div>;
  }
  if (ad.picturesPending) return <div className="p-3"><PicturesPending /></div>;
  return <PictureStrip ad={ad} cards={ad.cards} />;
}

/** The 9:16 picture of one card, asked for when Stories is opened (a short link, checked on the server). */
function StoryPicture({ ad }: { ad: AdVm }) {
  const { download } = useAdsActions();
  const [at, setAt] = useState(0);
  const [links, setLinks] = useState<Record<string, string>>({});
  const card = ad.cards[Math.min(at, ad.cards.length - 1)];
  const name = card?.files.find((f) => f.ratio === "9x16")?.name ?? null;

  useEffect(() => {
    if (!name || links[name]) return;
    let live = true;
    void download(ad.id, name)
      .then((out) => {
        if (live && out.ok) setLinks((prev) => ({ ...prev, [name]: out.url }));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [ad.id, name, links, download]);

  const src = (name ? links[name] : undefined) ?? card?.previewUrl ?? null;
  return (
    <div className="relative h-full w-full bg-[#13271a]">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private picture behind a signed link
        <img src={src} alt={`Picture ${card?.card ?? 1} of ${ad.cards.length} in Stories`} className="h-full w-full object-cover" draggable={false} />
      ) : null}
      {ad.cards.length > 1 ? (
        <div className="absolute inset-x-0 top-14 flex justify-between px-1">
          <button type="button" aria-label="Previous picture" disabled={at === 0} onClick={() => setAt(at - 1)} className="flex size-11 items-center justify-center rounded-full bg-black/40 text-xl text-white disabled:opacity-30">‹</button>
          <button type="button" aria-label="Next picture" disabled={at >= ad.cards.length - 1} onClick={() => setAt(at + 1)} className="flex size-11 items-center justify-center rounded-full bg-black/40 text-xl text-white disabled:opacity-30">›</button>
        </div>
      ) : null}
    </div>
  );
}

function StoryMedia({ ad, video }: { ad: AdVm; video: VideoVm | null }) {
  if (video) {
    const full = video.files.find((f) => f.ratio === "9:16") ?? video.files[0];
    return full ? <VideoPlayer adId={ad.id} file={full} poster={video.poster} urls={video.urls} fill /> : null;
  }
  return <StoryPicture ad={ad} />;
}

type Where = "feed" | "story";

export function LdAdCard({ ad, pack, voice, page }: { ad: AdVm; pack: { id: string; version: number }; voice: VoiceVm; page: PageIdentity }) {
  const [where, setWhere] = useState<Where>("feed");
  const mock = mockupProps(ad, page);
  const isVideo = ad.video !== null;
  const ready = !isVideo || ad.video?.card.state === "ready";
  const voiceText = voiceLine(ad, voice.currentLabel);
  const tab = (key: Where, text: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={where === key}
      onClick={() => setWhere(key)}
      className={`min-h-12 flex-1 rounded-lg px-3 text-base font-semibold ${where === key ? "bg-[#3b5735] text-white" : `bg-white/70 ${INK}`}`}
    >
      {text}
    </button>
  );
  return (
    <section aria-label={ad.heading} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-4">
      <header>
        <h2 className={`text-xl font-bold leading-snug ${INK}`}>{ad.heading}</h2>
        {ad.concept ? <p className={`mt-1 text-base font-semibold leading-snug ${INK}`}>{ad.concept}</p> : null}
        <p className={`mt-1 text-base leading-snug ${SOFT}`}>{formatLine(ad)}</p>
        {voiceText ? <p className={`text-base leading-snug ${SOFT}`}>{voiceText}</p> : null}
      </header>

      {ready ? (
        <div>
          <div role="tablist" aria-label="Where it shows" className="mb-3 flex gap-2">
            {tab("feed", "Feed")}
            {tab("story", "Stories")}
          </div>
          <MockupLabel>{where === "feed" ? FEED_LABEL : STORY_LABEL}</MockupLabel>
          {where === "feed" ? (
            <FeedMockup mock={mock}><FeedMedia ad={ad} pack={pack} voice={voice} /></FeedMockup>
          ) : (
            <StoryMockup mock={mock}><StoryMedia ad={ad} video={ad.video} /></StoryMockup>
          )}
          <div className="mt-2"><MockupNote>{EXAMPLE_NOTE}</MockupNote></div>
        </div>
      ) : ad.video ? (
        // The key holds the state, the version and the voice, as in the card above: a reloaded page starts it afresh.
        <VideoBlock key={`${ad.video.card.state}:${pack.version}:${voice.current ?? ""}`} adId={ad.id} packId={pack.id} version={pack.version} video={ad.video} voice={voice} />
      ) : null}

      {ad.video && ad.voice ? <VideoVoice key={`${pack.version}:${ad.voice.current ?? ""}`} packId={pack.id} version={pack.version} voice={ad.voice} ready={ready} /> : null}

      <CopyList ad={ad} />

      <div className="mt-auto">
        <DownloadMenu adId={ad.id} groups={ad.downloads} noun={isVideo ? "video" : "picture"} />
      </div>
    </section>
  );
}

export function LdAdsGallery({ ads, pack, voice, page }: { ads: AdVm[]; pack: { id: string; version: number }; voice: VoiceVm; page: PageIdentity }) {
  const allReady = ads.length > 0 && ads.every((a) => a.downloads.length > 0);
  return (
    <div className="space-y-5">
      {allReady ? <DownloadAll packId={pack.id} /> : null}
      <div className="grid gap-5 md:grid-cols-3">
        {ads.map((ad) => (
          <LdAdCard key={ad.id} ad={ad} pack={pack} voice={voice} page={page} />
        ))}
      </div>
    </div>
  );
}
