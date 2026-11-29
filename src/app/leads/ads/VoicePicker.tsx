"use client";

import { useEffect, useRef, useState } from "react";
import type { VoiceKey } from "@/lib/ad-packs/voices";
import { VOICE_CHOOSE_HINT, VOICE_CHOOSE_LABEL, VOICE_MIX_HINT, VOICE_MIX_LABEL, VOICE_TICK_MORE, ACCENT_LABELS, allVoiceCards, voiceCards, type VoiceCardVm } from "./view";
import { INK, SOFT } from "./ui";

/**
 * Batch 38c: the three voices as compact cards. Tap the card to pick the voice;
 * tap the round play button to hear a free sample first. One sample plays at a
 * time, on one hidden audio element that only loads when asked. The choice is a
 * radio group posted as `voiceKey`.
 */

export interface VoicePickerProps {
  /** The form field name the choice is posted under. */
  name: string;
  value: VoiceKey | "";
  onChange: (key: VoiceKey) => void;
  /** The voice the video has now (when changing it): marked, and not offered again. */
  current?: VoiceKey | null;
  disabled?: boolean;
  /** Batch 68: the voices to offer. Absent, the Academy's three. */
  cards?: VoiceCardVm[];
  /** Batch 68: a voice the other video has: shown, but not offered for this one. */
  taken?: VoiceKey | null;
}

const CARDS = voiceCards();

function PlayIcon({ playing }: { playing: boolean }) {
  return playing ? (
    <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="currentColor">
      <rect x="6" y="5" width="4.5" height="14" rx="1" />
      <rect x="13.5" y="5" width="4.5" height="14" rx="1" />
    </svg>
  ) : (
    <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="currentColor">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}

export function VoicePicker({ name, value, onChange, current = null, disabled = false, cards = CARDS, taken = null }: VoicePickerProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState<VoiceKey | null>(null);
  const [trouble, setTrouble] = useState(false);

  function toggle(key: VoiceKey, url: string) {
    const el = audio.current;
    if (!el) return;
    setTrouble(false);
    if (playing === key) {
      el.pause();
      setPlaying(null);
      return;
    }
    el.pause();
    el.src = url;
    setPlaying(key);
    el.play().catch(() => {
      setPlaying(null);
      setTrouble(true);
    });
  }

  return (
    <div>
      <div role="radiogroup" aria-label="Voice for your video" className="space-y-3">
        {cards.map((v) => {
          const isCurrent = current === v.key;
          const isTaken = taken === v.key;
          const selected = value === v.key;
          return (
            <div key={v.key} className="flex items-stretch gap-2">
              <label className="relative min-w-0 flex-1">
                <input type="radio" name={name} value={v.key} checked={selected} disabled={disabled || isCurrent || isTaken} onChange={() => onChange(v.key)} className="peer sr-only" />
                <span
                  className={`flex min-h-16 items-center gap-3 rounded-xl border-2 p-3 transition peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#233221] ${
                    selected ? "border-[#3b5735] bg-white" : "border-border bg-card"
                  } ${isCurrent || isTaken ? "opacity-70" : "cursor-pointer"}`}
                >
                  <span aria-hidden className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${selected ? "border-[#3b5735] bg-[#3b5735]" : "border-[#46603f]/60 bg-white"}`}>
                    {selected ? <span className="size-2 rounded-full bg-white" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-base font-semibold ${INK}`}>{v.label}</span>
                    <span className={`block text-base leading-snug ${SOFT}`}>{isCurrent ? "Your video has this voice now" : isTaken ? "Your other video has this voice" : v.description}</span>
                  </span>
                </span>
              </label>
              <button
                type="button"
                onClick={() => toggle(v.key, v.previewUrl)}
                aria-label={playing === v.key ? `Stop ${v.label}` : `Hear ${v.label}`}
                aria-pressed={playing === v.key}
                className="flex w-14 shrink-0 items-center justify-center rounded-xl border-2 border-[#3b5735]/50 bg-card text-[#2c4727] transition active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#233221]"
              >
                <PlayIcon playing={playing === v.key} />
              </button>
            </div>
          );
        })}
      </div>
      <audio ref={audio} preload="none" className="hidden" onEnded={() => setPlaying(null)} onPause={(e) => { if (e.currentTarget.paused) setPlaying(null); }} />
      {trouble ? (
        <p role="status" className={`mt-2 text-base ${INK}`}>
          We could not play that sample. Please try again.
        </p>
      ) : null}
    </div>
  );
}

// ── Batch 68 (Phase 2a): the lead database route's voice step ──

export interface VoiceModePickerProps {
  /** Tell the form whether it may be sent (Choose my voices needs at least one tick). */
  onReady?: (ready: boolean) => void;
  disabled?: boolean;
}

/**
 * "Mix voices for me" (the default) or "Choose my voices": any number of ticks, a play button on each, and filters for
 * woman or man and for the accent. Only voices in the house account are offered (view.ts allVoiceCards). Posts
 * `voiceMode` and one `voiceChoice` per tick. One sample plays at a time.
 */
export function VoiceModePicker({ onReady, disabled = false }: VoiceModePickerProps) {
  const all = allVoiceCards();
  const audio = useRef<HTMLAudioElement>(null);
  const [mode, setMode] = useState<"mix" | "choose">("mix");
  const [ticked, setTicked] = useState<VoiceKey[]>([]);
  const [gender, setGender] = useState<"" | "woman" | "man">("");
  const [accent, setAccent] = useState<string>("");
  const [playing, setPlaying] = useState<VoiceKey | null>(null);
  const [trouble, setTrouble] = useState(false);
  const accents = [...new Set(all.map((v) => v.accent))];
  const shown = all.filter((v) => (gender === "" || v.gender === gender) && (accent === "" || v.accent === accent));
  const ready = mode === "mix" || ticked.length > 0;
  useEffect(() => { onReady?.(ready); }, [ready, onReady]);

  function toggle(key: VoiceKey, url: string) {
    const el = audio.current;
    if (!el) return;
    setTrouble(false);
    if (playing === key) {
      el.pause();
      setPlaying(null);
      return;
    }
    el.pause();
    el.src = url;
    setPlaying(key);
    el.play().catch(() => {
      setPlaying(null);
      setTrouble(true);
    });
  }

  const pill = (on: boolean) => `min-h-11 rounded-full border-2 px-4 text-base font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#233221] ${on ? "border-[#3b5735] bg-[#3b5735] text-white" : "border-[#3b5735]/50 bg-card text-[#2c4727]"}`;

  return (
    <div>
      <div role="radiogroup" aria-label="How to pick your voices" className="space-y-3">
        {([["mix", VOICE_MIX_LABEL, VOICE_MIX_HINT], ["choose", VOICE_CHOOSE_LABEL, VOICE_CHOOSE_HINT]] as const).map(([value, label, hint]) => (
          <label key={value} className="relative block">
            <input type="radio" name="voiceMode" value={value} checked={mode === value} disabled={disabled} onChange={() => setMode(value)} className="peer sr-only" />
            <span className={`flex min-h-16 items-center gap-3 rounded-xl border-2 p-3 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#233221] ${mode === value ? "border-[#3b5735] bg-white" : "border-border bg-card"} cursor-pointer`}>
              <span aria-hidden className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${mode === value ? "border-[#3b5735] bg-[#3b5735]" : "border-[#46603f]/60 bg-white"}`}>
                {mode === value ? <span className="size-2 rounded-full bg-white" /> : null}
              </span>
              <span className="min-w-0">
                <span className={`block text-base font-semibold ${INK}`}>{label}</span>
                <span className={`block text-base leading-snug ${SOFT}`}>{hint}</span>
              </span>
            </span>
          </label>
        ))}
      </div>

      {mode === "choose" ? (
        <div className="mt-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show these voices">
            {([["", "All voices"], ["woman", "Women"], ["man", "Men"]] as const).map(([v, l]) => (
              <button key={v || "all"} type="button" aria-pressed={gender === v} onClick={() => setGender(v)} className={pill(gender === v)}>{l}</button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Show these accents">
            <button type="button" aria-pressed={accent === ""} onClick={() => setAccent("")} className={pill(accent === "")}>Any accent</button>
            {accents.map((a) => (
              <button key={a} type="button" aria-pressed={accent === a} onClick={() => setAccent(a)} className={pill(accent === a)}>{ACCENT_LABELS[a]}</button>
            ))}
          </div>
          <ul className="mt-3 space-y-3">
            {shown.map((v) => {
              const on = ticked.includes(v.key);
              return (
                <li key={v.key} className="flex items-stretch gap-2">
                  <label className="relative min-w-0 flex-1">
                    <input type="checkbox" name="voiceChoice" value={v.key} checked={on} disabled={disabled} onChange={() => setTicked((t) => (on ? t.filter((k) => k !== v.key) : [...t, v.key]))} className="peer sr-only" />
                    <span className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border-2 p-3 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#233221] ${on ? "border-[#3b5735] bg-white" : "border-border bg-card"}`}>
                      <span aria-hidden className={`flex size-6 shrink-0 items-center justify-center rounded border-2 ${on ? "border-[#3b5735] bg-[#3b5735] text-white" : "border-[#46603f]/60 bg-white"}`}>{on ? "✓" : null}</span>
                      <span className="min-w-0">
                        <span className={`block text-base font-semibold ${INK}`}>{v.label}</span>
                        <span className={`block text-base leading-snug ${SOFT}`}>{v.description}</span>
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => toggle(v.key, v.previewUrl)}
                    aria-label={playing === v.key ? `Stop ${v.label}` : `Hear ${v.label}`}
                    aria-pressed={playing === v.key}
                    className="flex w-14 shrink-0 items-center justify-center rounded-xl border-2 border-[#3b5735]/50 bg-card text-[#2c4727] transition active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#233221]"
                  >
                    <PlayIcon playing={playing === v.key} />
                  </button>
                </li>
              );
            })}
          </ul>
          {ticked.length === 0 ? <p role="status" className={`mt-2 text-base ${INK}`}>{VOICE_TICK_MORE}</p> : null}
          {/* Ticked voices that the filters are hiding still go with the form. */}
          {ticked.filter((k) => !shown.some((v) => v.key === k)).map((k) => <input key={k} type="hidden" name="voiceChoice" value={k} />)}
        </div>
      ) : null}
      <audio ref={audio} preload="none" className="hidden" onEnded={() => setPlaying(null)} onPause={(e) => { if (e.currentTarget.paused) setPlaying(null); }} />
      {trouble ? (
        <p role="status" className={`mt-2 text-base ${INK}`}>We could not play that sample. Please try again.</p>
      ) : null}
    </div>
  );
}
