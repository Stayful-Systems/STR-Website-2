"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GUIDE_COPY, GUIDE_SELECTOR, outlineBox, placeBubble, sameBox, visibleBox, type Box } from "@/lib/stayful-ai-link/guide-layout";

export type GuideRun = { job: string; title: string; steps: { selector: string; say: string }[] };

/**
 * "Show me how" (batch 22, phase 3c). Highlights ONE step at a time: an outline round the marked button or field and a short
 * text bubble near it, with Back, Next and Stop (44px, fits 320px). It NEVER clicks, types or focuses anything on the page and
 * lets every click through to the page. If the marked element is not on the page (yet), it says the step in words. It never logs
 * or sends page text. Stop is always on screen; so is Escape.
 */
export function GuideOverlay({ run, onStop }: { run: GuideRun; onStop: () => void }) {
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<Box | null>(null);
  const [view, setView] = useState({ width: 360, height: 640 });
  const [bubbleH, setBubbleH] = useState(150);
  const bubble = useRef<HTMLDivElement | null>(null);
  const scrolled = useRef<string>("");
  const steps = run.steps;
  const step = steps[Math.min(index, steps.length - 1)];

  const find = useCallback((): HTMLElement | null => {
    if (!step || !GUIDE_SELECTOR.test(step.selector)) return null;
    try {
      return document.querySelector<HTMLElement>(step.selector);
    } catch {
      return null;
    }
  }, [step]);

  const measure = useCallback(() => {
    const v = { width: window.innerWidth, height: window.innerHeight };
    setView((prev) => (prev.width === v.width && prev.height === v.height ? prev : v));
    const el = find();
    const r = el ? el.getBoundingClientRect() : null;
    const next = r ? visibleBox({ top: r.top, left: r.left, width: r.width, height: r.height }, v) : null;
    setTarget((prev) => (sameBox(prev, next) ? prev : next));
  }, [find]);

  // Look for the step's element now, and again whenever the page changes, scrolls or resizes (the member may open a section).
  useEffect(() => {
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    later();
    const observer = new MutationObserver(later);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", later);
    window.addEventListener("scroll", later, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", later);
      window.removeEventListener("scroll", later, true);
    };
  }, [measure]);

  // Bring the element into view once per step (scrolling the page is all it ever does to it).
  useEffect(() => {
    const el = find();
    if (!el || !step || scrolled.current === step.selector) return;
    scrolled.current = step.selector;
    const r = el.getBoundingClientRect();
    if (r.top >= 0 && r.bottom <= window.innerHeight) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView?.({ block: "center", behavior: calm ? "auto" : "smooth" });
  }, [find, step, target]);

  useLayoutEffect(() => {
    const h = bubble.current?.offsetHeight;
    if (h && h !== bubbleH) setBubbleH(h);
  }, [index, target, bubbleH, view.width]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onStop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onStop]);

  if (!step) return null;
  const place = placeBubble(target, bubbleH, view);
  const ring = target ? outlineBox(target) : null;
  const last = index >= steps.length - 1;
  const btn = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-sm font-semibold";

  // In the body, so no transform or filter on a parent of the panel can move it.
  return createPortal(
    <div data-stayful-ai-guide="overlay" className="pointer-events-none fixed inset-0 z-[90]">
      {ring ? (
        <div
          aria-hidden="true"
          data-stayful-ai-guide="outline"
          className="pointer-events-none fixed rounded-lg"
          style={{ top: ring.top, left: ring.left, width: ring.width, height: ring.height, boxShadow: "0 0 0 2px #ffffff, 0 0 0 5px #2E3D2B, 0 0 0 9999px rgba(0,0,0,0.08)" }}
        />
      ) : null}
      <div
        ref={bubble}
        role="dialog"
        aria-label={run.title}
        data-stayful-ai-guide="bubble"
        className="pointer-events-auto fixed max-h-[70dvh] overflow-y-auto overflow-x-hidden break-words rounded-xl border border-black/15 bg-white p-3 text-[14px] text-[#1f2a1d] shadow-xl"
        style={{ top: place.top, left: place.left, width: place.width }}
      >
        <p className="text-xs font-semibold text-[#2E3D2B]">
          {run.title} · {GUIDE_COPY.step(Math.min(index + 1, steps.length), steps.length)}
        </p>
        {target ? null : <p className="mt-1 text-[13px] text-[#52514e]">{GUIDE_COPY.notOnPage}</p>}
        <p aria-live="polite" className="mt-1 text-[15px] leading-snug">
          {step.say}
        </p>
        <p className="mt-1 text-[12px] text-[#52514e]">{GUIDE_COPY.nothingPressed}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" data-stayful-ai-guide="back" disabled={index === 0} onClick={() => setIndex((i) => Math.max(0, i - 1))} className={`${btn} border border-black/15 bg-white disabled:opacity-40`}>
            {GUIDE_COPY.back}
          </button>
          <button
            type="button"
            data-stayful-ai-guide="next"
            onClick={() => (last ? onStop() : setIndex((i) => Math.min(steps.length - 1, i + 1)))}
            className={`${btn} bg-[#2E3D2B] text-white`}
          >
            {last ? GUIDE_COPY.done : GUIDE_COPY.next}
          </button>
          <button type="button" data-stayful-ai-guide="stop" onClick={onStop} className={`${btn} ml-auto border border-black/15 bg-white`}>
            {GUIDE_COPY.stop}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The "Show me how" list a panel offers: this site's jobs only. Choosing one starts the guide; it changes nothing on its own. */
export function GuideMenu({ jobs, onPick, disabled = false }: { jobs: { job: string; title: string }[]; onPick: (job: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  if (jobs.length === 0) return null;
  return (
    <div data-stayful-ai-guide="menu" className="pb-2">
      <button
        type="button"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-11 items-center rounded-lg border border-black/15 px-3 text-sm font-semibold disabled:opacity-50"
      >
        {GUIDE_COPY.menu}
      </button>
      {open ? (
        <ul className="mt-2 space-y-1">
          {jobs.map((j) => (
            <li key={j.job}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onPick(j.job);
                }}
                className="inline-flex min-h-11 w-full items-center rounded-lg border border-black/10 px-3 text-left text-sm"
              >
                {j.title}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
