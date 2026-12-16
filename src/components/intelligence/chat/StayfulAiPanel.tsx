"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Mic, Square, X } from "lucide-react";
import type { EyeLevel } from "@/components/StayfulEye";
import { ChatEye } from "./ChatEye";
import { useListen } from "./useListen";
import { AI_COPY, errorText } from "@/lib/stayful-ai-link/copy";
import { destinationFor, hasUnsavedFields, takeEvents, type AiCard, type AiEvent } from "@/lib/stayful-ai-link/ndjson";
import { acceptGuideEvent, guideJobs, guideRunFor, type GuideRunCopy } from "@/lib/stayful-ai-link/guide-steps";
import { GuideMenu, GuideOverlay } from "./GuideOverlay";

/**
 * Batch 22, Phase 2d: Stayful AI in the header, for an eligible member only (the server decides; everyone else keeps
 * HeaderEyeChat). Streams the academy's turn through /api/stayful-ai/turn. Phone: a full-screen sheet (16px input, 44px
 * targets). Desktop: a panel under the button. Words live in copy.ts (DRAFT).
 */
type Item =
  | { kind: "me"; text: string }
  | { kind: "ai"; text: string }
  | { kind: "card"; card: AiCard; state: "open" | "sending" | "used" }
  | { kind: "undo"; label: string; token: string; state: "open" | "sending" | "used" }
  | { kind: "go"; url: string; external: boolean; label: string }
  | { kind: "error"; text: string };

const DEAL_PATH = /^\/deals\/([A-Za-z0-9_-]{1,64})(?:\/|$)/;

function pageRef(path: string) {
  const m = DEAL_PATH.exec(path);
  return { path, ...(m && m[1] !== "feeds" ? { dealId: m[1] } : {}) };
}

/** `voiceInput` (2e) comes from the server (the academy says voice is on). The microphone puts words in the box; it never sends or confirms. */
export function StayfulAiPanel({ level, style, onDark, academyOrigin = null, voiceInput = false }: { level: EyeLevel; style?: CSSProperties; onDark: CSSProperties; academyOrigin?: string | null; voiceInput?: boolean }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const [micNote, setMicNote] = useState<string | null>(null);
  const [guide, setGuide] = useState<GuideRunCopy | null>(null);
  const guidePath = useRef<string | null>(null);
  const listen = useListen({
    enabled: voiceInput,
    onHeard: (heard) => {
      setMicNote(null);
      setText((t) => `${t.trim() ? `${t.trim()} ` : ""}${heard}`.slice(0, 2000));
    },
    onMessage: setMicNote,
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => end.current?.scrollIntoView?.({ block: "end" }), [items]);
  // A walkthrough belongs to the page it started on.
  useEffect(() => {
    if (guidePath.current !== null && guidePath.current !== pathname) {
      guidePath.current = null;
      setGuide(null);
    }
  }, [pathname]);
  useEffect(() => () => abort.current?.abort(), []);

  const add = (i: Item) => setItems((xs) => [...xs, i]);
  const appendText = (delta: string) =>
    setItems((xs) => {
      const last = xs[xs.length - 1];
      return last?.kind === "ai" ? [...xs.slice(0, -1), { kind: "ai", text: last.text + delta }] : [...xs, { kind: "ai", text: delta }];
    });

  function onEvent(e: AiEvent) {
    if (e.type === "text") appendText(e.delta);
    else if (e.type === "card") add({ kind: "card", card: e.card, state: "open" });
    else if (e.type === "undo") add({ kind: "undo", label: e.label, token: e.token, state: "open" });
    else if (e.type === "navigate") {
      const dest = destinationFor(e.url, academyOrigin);
      if (dest) add({ kind: "go", url: dest.href, external: dest.external, label: e.label });
    } else if (e.type === "error") add({ kind: "error", text: errorText(e.code) });
    else if (e.type === "guide") startGuide(acceptGuideEvent(e)); // only a job in this site's own copy; the event's steps and words are never used
  }

  /** Start a walkthrough: it only points; the panel steps aside so the page is visible. */
  function startGuide(run: GuideRunCopy | null) {
    if (!run) return;
    guidePath.current = pathname ?? "/";
    setGuide(run);
    setOpen(false);
  }
  function stopGuide() {
    guidePath.current = null;
    setGuide(null);
  }

  async function turn(body: Record<string, unknown>) {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    try {
      const res = await fetch("/api/stayful-ai/turn", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ page: pageRef(pathname ?? "/"), ...body }), signal: ctl.signal });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !type.includes("ndjson") || !res.body) {
        let code = "unavailable";
        try {
          code = ((await res.json()) as { code?: string }).code ?? code;
        } catch {
          /* keep the default */
        }
        add({ kind: "error", text: errorText(code) });
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const { events, rest } = takeEvents(buf);
        buf = rest;
        events.forEach(onEvent);
      }
      if (buf.trim()) takeEvents(buf + "\n").events.forEach(onEvent);
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) add({ kind: "error", text: errorText("network") });
    } finally {
      setBusy(false);
    }
  }

  function ask() {
    const message = text.trim();
    if (!message || busy || listen.phase !== "idle") return;
    setText("");
    add({ kind: "me", text: message });
    void turn({ message });
  }

  function mark(index: number, state: "sending" | "used") {
    setItems((xs) => xs.map((x, i) => (i === index && (x.kind === "card" || x.kind === "undo") ? { ...x, state } : x)));
  }

  async function tap(index: number, token: string, key: "confirm" | "undo") {
    mark(index, "sending");
    await turn({ [key]: { token } });
    mark(index, "used");
  }

  function go(url: string, external: boolean) {
    const fields = Array.from(document.querySelectorAll<HTMLInputElement>("input, textarea, select")).filter((f) => !wrap.current?.contains(f));
    if (hasUnsavedFields(fields) && !window.confirm(AI_COPY.leaveWarning)) return;
    setOpen(false);
    if (external) window.location.assign(url); // the academy's own sign-in or go page, same tab
    else router.push(url); // same tab, so Back brings the member back here
  }

  const linkStyle: CSSProperties = { ...onDark, ...style, alignItems: "center", gap: 6, whiteSpace: "nowrap", background: "none", border: 0, cursor: "pointer", font: "inherit", minHeight: 44 };
  const btn = "min-h-11 rounded-full px-4 text-sm font-semibold";

  return (
    <span ref={wrap} style={{ position: "relative", display: "inline-flex" }}>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} title={AI_COPY.name} className="inline-flex" style={linkStyle} onClick={() => setOpen((o) => !o)}>
        <span style={{ lineHeight: 0 }}>
          <ChatEye size={24} level={level} />
        </span>
        <span>{AI_COPY.open}</span>
      </button>
      {guide ? <GuideOverlay run={guide} onStop={stopGuide} /> : null}
      {open && (
        <div
          role="dialog"
          aria-label={AI_COPY.title}
          className="fixed inset-0 z-50 flex flex-col bg-[#2E3D2B] p-4 text-left text-white sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-2 sm:h-[min(560px,75vh)] sm:w-[400px] sm:rounded-2xl sm:border sm:border-white/10 sm:shadow-2xl"
          style={{ ...onDark, whiteSpace: "normal" }}
        >
          <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <ChatEye size={32} level={level} />
              {AI_COPY.title}
            </span>
            <button type="button" aria-label={AI_COPY.close} onClick={() => setOpen(false)} className="flex size-11 items-center justify-center rounded-full text-[#B9D5C6] hover:bg-white/10">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden break-words pr-1 text-sm" aria-live="polite">
            {items.length === 0 && <p className="text-[#B9D5C6]">{AI_COPY.intro}</p>}
            {items.map((it, i) => {
              if (it.kind === "me") return <p key={i} className="ml-8 rounded-2xl bg-white/10 px-3 py-2">{it.text}</p>;
              if (it.kind === "ai") return <p key={i} className="whitespace-pre-wrap">{it.text}</p>;
              if (it.kind === "error") return <p key={i} role="alert" className="rounded-2xl bg-red-900/40 px-3 py-2">{it.text}</p>;
              if (it.kind === "go")
                return (
                  <button key={i} type="button" className={`${btn} bg-white text-[#2E3D2B]`} onClick={() => go(it.url, it.external)}>
                    {it.label}
                  </button>
                );
              if (it.kind === "undo")
                return (
                  <button key={i} type="button" disabled={it.state !== "open"} className={`${btn} border border-white/40 disabled:opacity-50`} onClick={() => tap(i, it.token, "undo")}>
                    {it.label || AI_COPY.undo}
                  </button>
                );
              return (
                <div key={i} className="rounded-2xl border border-white/20 p-3">
                  <p className="font-semibold">{it.card.title}</p>
                  {it.card.lines.map((l, j) => (
                    <p key={j} className="text-[#B9D5C6]">{l}</p>
                  ))}
                  {it.card.price && <p className="mt-1 font-semibold">{it.card.price}</p>}
                  <button type="button" disabled={it.state !== "open" || busy} className={`${btn} mt-2 bg-white text-[#2E3D2B] disabled:opacity-50`} onClick={() => tap(i, it.card.token, "confirm")}>
                    {AI_COPY.confirm}
                  </button>
                </div>
              );
            })}
            {busy && <p className="text-[#B9D5C6]">{AI_COPY.thinking}</p>}
            <div ref={end} />
          </div>
          {listen.phase !== "idle" ? (
            <p role="status" aria-live="polite" className="mt-2 shrink-0 text-sm font-semibold text-[#B9D5C6]">
              {listen.phase === "listening" ? AI_COPY.listening : AI_COPY.hearing}
            </p>
          ) : micNote ? (
            <p role="status" className="mt-2 shrink-0 text-sm text-[#B9D5C6]">{micNote}</p>
          ) : null}
          <div className="mt-2 shrink-0 text-[#1f2a1d]">
            <GuideMenu jobs={guideJobs()} disabled={busy} onPick={(job) => startGuide(guideRunFor(job))} />
          </div>
          <form
            className="mt-1 flex shrink-0 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              ask();
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder={AI_COPY.placeholder} aria-label={AI_COPY.placeholder} className="min-h-11 min-w-0 flex-1 rounded-full bg-white px-4 text-base text-[#1f2a1d]" />
            {listen.supported && (
              <button
                type="button"
                data-stayful-ai-mic
                aria-pressed={listen.phase === "listening"}
                aria-label={listen.phase === "listening" ? AI_COPY.micStop : AI_COPY.micStart}
                disabled={busy || listen.phase === "hearing"}
                onClick={listen.toggle}
                className={`flex size-11 shrink-0 items-center justify-center rounded-full border border-white/40 disabled:opacity-50 ${listen.phase === "listening" ? "bg-white text-[#2E3D2B]" : ""}`}
              >
                {listen.phase === "listening" ? <Square className="size-4" aria-hidden /> : <Mic className="size-5" aria-hidden />}
              </button>
            )}
            <button type="submit" disabled={busy || listen.phase !== "idle" || !text.trim()} className={`${btn} bg-[#B9D5C6] text-[#1f2a1d] disabled:opacity-50`}>
              {AI_COPY.send}
            </button>
          </form>
        </div>
      )}
    </span>
  );
}
