"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Stayful AI voice input (batch 22, 2e): tap the microphone and speak; recording stops by itself after a short silence, at
 * LISTEN_MAX_SECONDS, or on a second tap. The recording goes to the listen route and comes back as TEXT, which the panel puts in
 * the input for the member to read and send. It is never sent by itself and never confirms anything. The recording is held in
 * memory for the one upload and dropped; nothing is stored. Recorder and silence logic copied from Stayful Intelligence's voice.ts.
 *
 *   idle       nothing happening
 *   listening  the microphone is on
 *   hearing    the recording is being turned into text
 */
export type ListenPhase = "idle" | "listening" | "hearing";

/** RMS of the time-domain signal (0 to 1) that counts as speech. */
const SPEECH_LEVEL = 0.025;
/** Quiet after speech for this long ends the recording. */
const SILENCE_MS = 1300;
/** No speech at all for this long: give up. */
const NO_SPEECH_MS = 8000;
/** Shorter than this is a tap, not a recording. */
const MIN_RECORDING_MS = 400;
/** Matches the server: a recording is at most 60 seconds (and 2 MB). */
export const LISTEN_MAX_SECONDS = 60;

export const MIC_BLOCKED = "I can’t use your microphone. Allow it in your browser’s settings (the lock or microphone icon next to the address), or just type.";
export const NOT_CAUGHT = "I didn’t catch that. Tap the microphone and speak, or type it.";
export const NOT_HEARD = "I couldn’t hear that. Try again, or type it.";
export const NO_VOICE_HERE = "Voice doesn’t work in this browser. Type instead.";

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return undefined;
}

export function listenSupported(): boolean {
  return typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";
}

interface Recording {
  recorder: MediaRecorder;
  stream: MediaStream;
  context: AudioContext | null;
  chunks: Blob[];
  started: number;
  voiced: boolean;
  timers: number[];
  frame: number;
  discard: boolean;
}

function closeRecording(r: Recording): void {
  for (const t of r.timers) window.clearTimeout(t);
  cancelAnimationFrame(r.frame);
  for (const track of r.stream.getTracks()) track.stop();
  r.context?.close().catch(() => {});
}

export function useListen(opts: { enabled: boolean; endpoint?: string; onHeard: (text: string) => void; onMessage: (message: string) => void }) {
  const [phase, setPhaseState] = useState<ListenPhase>("idle");
  // False on the server and first paint, then what the browser can do (no setState in an effect).
  const browserCan = useSyncExternalStore(() => () => {}, listenSupported, () => false);
  const supported = opts.enabled && browserCan;
  const phaseRef = useRef<ListenPhase>("idle");
  const rec = useRef<Recording | null>(null);
  const pending = useRef<AbortController | null>(null);
  const handlers = useRef(opts);
  useEffect(() => {
    handlers.current = opts;
  });

  const setPhase = useCallback((p: ListenPhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  const transcribe = useCallback(
    async (blob: Blob, seconds: number) => {
      setPhase("hearing");
      const ctrl = new AbortController();
      pending.current = ctrl;
      try {
        const form = new FormData();
        form.append("audio", blob, "question");
        form.append("seconds", String(Math.min(LISTEN_MAX_SECONDS, Math.max(1, Math.round(seconds * 10) / 10))));
        const res = await fetch(handlers.current.endpoint ?? "/api/stayful-ai/listen", { method: "POST", body: form, signal: ctrl.signal });
        const body = (await res.json().catch(() => ({}))) as { text?: string; code?: string };
        if (!res.ok) handlers.current.onMessage(NOT_HEARD);
        else if (!body.text) handlers.current.onMessage(NOT_CAUGHT);
        else {
          setPhase("idle");
          handlers.current.onHeard(body.text);
          return;
        }
      } catch {
        if (!ctrl.signal.aborted) handlers.current.onMessage(NOT_HEARD);
      } finally {
        if (pending.current === ctrl) pending.current = null;
      }
      if (phaseRef.current === "hearing") setPhase("idle");
    },
    [setPhase],
  );

  const stop = useCallback(() => {
    const r = rec.current;
    if (!r || r.recorder.state === "inactive") return;
    r.recorder.stop();
  }, []);

  const cancel = useCallback(() => {
    pending.current?.abort();
    const r = rec.current;
    if (!r) return;
    r.discard = true;
    if (r.recorder.state !== "inactive") r.recorder.stop();
    else closeRecording(r);
  }, []);

  const start = useCallback(async () => {
    if (phaseRef.current !== "idle") return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      handlers.current.onMessage(MIC_BLOCKED);
      return;
    }
    const mime = pickMime();
    let recorder: MediaRecorder;
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      for (const t of stream.getTracks()) t.stop();
      handlers.current.onMessage(NO_VOICE_HERE);
      return;
    }
    const r: Recording = { recorder, stream, context: null, chunks: [], started: Date.now(), voiced: false, timers: [], frame: 0, discard: false };
    rec.current = r;
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) r.chunks.push(e.data);
    };
    recorder.onstop = () => {
      closeRecording(r);
      if (rec.current === r) rec.current = null;
      const ms = Date.now() - r.started;
      if (r.discard) {
        if (phaseRef.current === "listening") setPhase("idle");
        return;
      }
      if (!r.voiced || ms < MIN_RECORDING_MS || r.chunks.length === 0) {
        setPhase("idle");
        handlers.current.onMessage(NOT_CAUGHT);
        return;
      }
      void transcribe(new Blob(r.chunks, { type: recorder.mimeType || mime || "audio/webm" }), ms / 1000);
    };

    // Silence detection: stop a short while after the member stops talking.
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const context = new Ctx();
        r.context = context;
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(stream).connect(analyser);
        const data = new Float32Array(analyser.fftSize);
        let quietSince = 0;
        const tick = () => {
          analyser.getFloatTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
          const level = Math.sqrt(sum / data.length);
          const now = Date.now();
          if (level > SPEECH_LEVEL) {
            r.voiced = true;
            quietSince = 0;
          } else if (r.voiced) {
            if (!quietSince) quietSince = now;
            else if (now - quietSince > SILENCE_MS) {
              stop();
              return;
            }
          }
          r.frame = requestAnimationFrame(tick);
        };
        r.frame = requestAnimationFrame(tick);
        r.timers.push(window.setTimeout(() => !r.voiced && stop(), NO_SPEECH_MS));
      } else {
        // No way to hear silence: treat the recording as voiced and let the member tap to stop.
        r.voiced = true;
      }
    } catch {
      r.voiced = true;
    }
    r.timers.push(window.setTimeout(stop, (LISTEN_MAX_SECONDS - 1) * 1000));
    recorder.start(250);
    setPhase("listening");
  }, [setPhase, stop, transcribe]);

  /** One button: start, or stop and send what was said for turning into text. */
  const toggle = useCallback(() => {
    if (phaseRef.current === "listening") stop();
    else void start();
  }, [start, stop]);

  // Leaving the page: microphone off, nothing pending.
  useEffect(
    () => () => {
      pending.current?.abort();
      const r = rec.current;
      if (r) {
        r.discard = true;
        try {
          if (r.recorder.state !== "inactive") r.recorder.stop();
        } catch {
          /* already stopped */
        }
        closeRecording(r);
      }
    },
    [],
  );

  return { supported, phase, toggle, cancel };
}
