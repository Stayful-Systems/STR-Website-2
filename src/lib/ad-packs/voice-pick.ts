/**
 * Batch 68 (Phase 2a): which voice each video gets.
 *
 *   pickVoices({ videoKinds, mode, chosen, avoid, seed }) -> { [kind]: VoiceKey }
 *
 * Pure and deterministic for a seed: no network, no clock, no randomness of its own.
 *
 * - Only usable voices (voices.ts `usableVoices`: in house) are ever returned. A voice that is not in house is
 *   never picked, whether it was ticked or not.
 * - Each video gets a different voice whenever there are enough to choose from. The one allowed repeat: 'choose'
 *   with fewer ticked voices than videos (one ticked voice is the same voice on every video).
 * - 'mix' draws from every usable voice. It rotates away from the customer's last pack first, then from the
 *   voices other customers' latest packs in the same area have, and where it can mixes a woman and a man.
 * - 'choose' draws only from the ticked usable voices (if none of them is usable it falls back to 'mix').
 */
import { usableVoices, type Voice, type VoiceKey } from './voices.ts';

export type VoiceMode = 'mix' | 'choose';
export const VOICE_MODES: readonly VoiceMode[] = ['mix', 'choose'];

export function isVoiceMode(value: unknown): value is VoiceMode {
  return value === 'mix' || value === 'choose';
}

export type PickInput = {
  videoKinds: readonly string[];
  mode: VoiceMode;
  /** The ticked voices ('choose' only). Unknown and not-in-house keys are ignored. */
  chosen: readonly VoiceKey[];
  avoid: {
    /** The voices the customer's previous pack used. */
    lastPack: readonly VoiceKey[];
    /** The voices other customers' latest packs in the same area use. */
    areaRecent: readonly VoiceKey[];
  };
  /** Any string or number: the same seed always gives the same answer. */
  seed: string | number;
};

/** Weights: rotating away from the customer's own last pack matters most, then the area, then the woman/man mix. */
const W_LAST = 4;
const W_AREA = 2;
const W_SAME_GENDER = 1;

function hashSeed(seed: string | number): number {
  const s = String(seed);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: a small seeded generator. */
function rng(seed: string | number): () => number {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickVoices(input: PickInput): Record<string, VoiceKey> {
  const usable = usableVoices();
  const usableByKey = new Map<VoiceKey, Voice>(usable.map((v) => [v.key, v]));
  const ticked: Voice[] = [];
  const seen = new Set<VoiceKey>();
  for (const k of input.chosen ?? []) {
    const v = usableByKey.get(k);
    if (v && !seen.has(k)) {
      seen.add(k);
      ticked.push(v);
    }
  }
  const pool: readonly Voice[] = input.mode === 'choose' && ticked.length > 0 ? ticked : usable;
  const last = new Set(input.avoid?.lastPack ?? []);
  const area = new Set(input.avoid?.areaRecent ?? []);
  const rand = rng(input.seed);
  // One seeded shuffle of the pool settles every tie, so the same seed gives the same picks.
  const order = new Map<VoiceKey, number>(pool.map((v) => [v.key, rand()]));

  const out: Record<string, VoiceKey> = {};
  const used = new Map<VoiceKey, number>();
  for (const kind of input.videoKinds) {
    const picked = [...used.keys()].map((k) => usableByKey.get(k)!.gender);
    let best: Voice | null = null;
    let bestScore = Infinity;
    for (const v of pool) {
      // A voice already on another video only competes once every voice in the pool has been used (the allowed repeat).
      const timesUsed = used.get(v.key) ?? 0;
      let score = timesUsed * 1000;
      if (last.has(v.key)) score += W_LAST;
      if (area.has(v.key)) score += W_AREA;
      if (picked.includes(v.gender)) score += W_SAME_GENDER;
      score += (order.get(v.key) ?? 0) * 0.5; // tie-break only: always below one weight step
      if (score < bestScore) {
        best = v;
        bestScore = score;
      }
    }
    // The pool is never empty (usable voices exist), but never throw from a pure picker.
    const key = best ? best.key : usable[0].key;
    out[kind] = key;
    used.set(key, (used.get(key) ?? 0) + 1);
  }
  return out;
}
