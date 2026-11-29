/**
 * Batch 38b / Batch 68 (Phase 2a): the voiceover voices.
 *
 * Pure: no network, no server-only. The operator listens to the free preview clip (a local mp3 under
 * `public/ad-voices/`, copied from ElevenLabs' public previews) before generating, so choosing a voice costs nothing.
 *
 * Twenty British voices (docs/build/batch-68-voices.md). `inHouse` is true only for a voice already in the house
 * ElevenLabs account. A voice that is not in house is listed for Zac to add and is NEVER generated with and never
 * shown to a customer: `usableVoices()` is the only list a picker or a render may draw from, and `voice-core.ts`
 * refuses any other (`voice_unavailable`). This CHANGES the batch 38b rule (three voices).
 */

export type VoiceKey =
  | 'jane'
  | 'olivia'
  | 'oliver'
  | 'george'
  | 'alice'
  | 'daniel'
  | 'lily'
  | 'steve'
  | 'serena'
  | 'tom'
  | 'marcus'
  | 'june'
  | 'shelley'
  | 'isla'
  | 'mark'
  | 'hannah'
  | 'richard'
  | 'liam'
  | 'eleanor'
  | 'alex';

export type VoiceGender = 'woman' | 'man';
export type VoiceAccent = 'RP' | 'London' | 'Northern' | 'Midlands' | 'Scottish' | 'Welsh';
export const VOICE_ACCENTS: readonly VoiceAccent[] = ['RP', 'London', 'Northern', 'Midlands', 'Scottish', 'Welsh'];

export type Voice = {
  key: VoiceKey;
  /** The ElevenLabs voice id (text-to-speech path segment). */
  id: string;
  label: string;
  gender: VoiceGender;
  accent: VoiceAccent;
  /** True only for a voice already in the house ElevenLabs account. Anything else is never generated with. */
  inHouse: boolean;
  /** A free sample clip the operator can play before choosing: a local `/ad-voices/<key>.mp3` (or an https link). */
  previewUrl: string;
  /** One plain line for the operator. */
  description: string;
};

export const VOICES: readonly Voice[] = [
  {
    key: 'jane',
    id: 'RILOU7YmBhvwJGDGjNmP',
    label: 'Jane',
    gender: 'woman',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/jane.mp3',
    description: 'A warm, professional woman, British, like a trusted audiobook narrator.',
  },
  {
    key: 'olivia',
    id: 'NbkKnEAZ7Bqw4EAkVEaz',
    label: 'Olivia',
    gender: 'woman',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/olivia.mp3',
    description: 'A confident, engaging woman, British, friendly and direct.',
  },
  {
    key: 'oliver',
    id: 'lo1O1Dz1Tu4FWVEPaxuT',
    label: 'Oliver',
    gender: 'man',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/oliver.mp3',
    description: 'A calm, credible man, British, a warm narrator you can trust.',
  },
  {
    key: 'george',
    id: 'JBFqnCBsd6RMkjVDRZzb',
    label: 'George',
    gender: 'man',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/george.mp3',
    description: 'A warm, steady man with a clear British voice.',
  },
  {
    key: 'alice',
    id: 'Xb7hH8MSUJpSbSDYk0k2',
    label: 'Alice',
    gender: 'woman',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/alice.mp3',
    description: 'A clear, confident woman with a polished British voice.',
  },
  {
    key: 'daniel',
    id: 'onwK4e9ZLuTAKqWW03F9',
    label: 'Daniel',
    gender: 'man',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/daniel.mp3',
    description: 'A calm, authoritative man with a clear British voice.',
  },
  {
    key: 'lily',
    id: 'pFZP5JQG7iQjIQuC4Bku',
    label: 'Lily',
    gender: 'woman',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/lily.mp3',
    description: 'A warm, friendly woman with a gentle British voice.',
  },
  {
    key: 'steve',
    id: '1TE7ou3jyxHsyRehUuMB',
    label: 'Steve',
    gender: 'man',
    accent: 'London',
    inHouse: true,
    previewUrl: '/ad-voices/steve.mp3',
    description: 'A relaxed, friendly man with a London accent.',
  },
  {
    key: 'serena',
    id: '1YfmfuouRyRwVbpAZP7R',
    label: 'Serena',
    gender: 'woman',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/serena.mp3',
    description: 'A bright, young woman with a clear British voice.',
  },
  {
    key: 'tom',
    id: '8DnGo4ExCMEivIGjQGHB',
    label: 'Tom',
    gender: 'man',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/tom.mp3',
    description: 'A clear, easy-going man with a British voice.',
  },
  {
    key: 'marcus',
    id: '85o4S4rAEvTIDGtpFNUq',
    label: 'Marcus',
    gender: 'man',
    accent: 'London',
    inHouse: true,
    previewUrl: '/ad-voices/marcus.mp3',
    description: 'A confident, down-to-earth man with a London accent.',
  },
  {
    key: 'june',
    id: 'Op72Fm6dzjYuyMTp6FBl',
    label: 'June',
    gender: 'woman',
    accent: 'RP',
    inHouse: true,
    previewUrl: '/ad-voices/june.mp3',
    description: 'A fresh, young woman with a clear British voice.',
  },
  {
    key: 'shelley',
    id: '4CrZuIW9am7gYAxgo2Af',
    label: 'Shelley',
    gender: 'woman',
    accent: 'RP',
    inHouse: false,
    previewUrl: '/ad-voices/shelley.mp3',
    description: 'A warm, reassuring woman with a British voice.',
  },
  {
    key: 'isla',
    id: 'TVmbglAk3F1GkiCoOq47',
    label: 'Isla',
    gender: 'woman',
    accent: 'Scottish',
    inHouse: false,
    previewUrl: '/ad-voices/isla.mp3',
    description: 'A friendly, clear woman with a Scottish accent.',
  },
  {
    key: 'mark',
    id: 'pp4ihOlfDr2MgdTALvoR',
    label: 'Mark',
    gender: 'man',
    accent: 'Scottish',
    inHouse: false,
    previewUrl: '/ad-voices/mark.mp3',
    description: 'A steady, trustworthy man with a Scottish accent.',
  },
  {
    key: 'hannah',
    id: '73fZMjboCm1aBVyxTbBp',
    label: 'Hannah',
    gender: 'woman',
    accent: 'Welsh',
    inHouse: false,
    previewUrl: '/ad-voices/hannah.mp3',
    description: 'A warm, friendly woman with a Welsh accent.',
  },
  {
    key: 'richard',
    id: 'sBU90Bu4NCleWDoNkGog',
    label: 'Richard',
    gender: 'man',
    accent: 'Welsh',
    inHouse: false,
    previewUrl: '/ad-voices/richard.mp3',
    description: 'A calm, trustworthy man with a Welsh accent.',
  },
  {
    key: 'liam',
    id: 'wUwsnXivqGrDWuz1Fc89',
    label: 'Liam',
    gender: 'man',
    accent: 'Northern',
    inHouse: false,
    previewUrl: '/ad-voices/liam.mp3',
    description: 'A friendly, straight-talking man with a Northern accent.',
  },
  {
    key: 'eleanor',
    id: 'DcADU5DwsQtYalQf4OwN',
    label: 'Eleanor',
    gender: 'woman',
    accent: 'Midlands',
    inHouse: false,
    previewUrl: '/ad-voices/eleanor.mp3',
    description: 'A warm, friendly woman with a Midlands accent.',
  },
  {
    key: 'alex',
    id: '6Hk5N8GuiCHuiVaN9oEZ',
    label: 'Alex',
    gender: 'man',
    accent: 'Midlands',
    inHouse: false,
    previewUrl: '/ad-voices/alex.mp3',
    description: 'A relaxed, straightforward man with a Midlands accent.',
  },
];

export const DEFAULT_VOICE_KEY: VoiceKey = 'jane';

export function isVoiceKey(value: unknown): value is VoiceKey {
  return typeof value === 'string' && VOICES.some((v) => v.key === value);
}

export function voiceByKey(key: unknown): Voice | null {
  return VOICES.find((v) => v.key === key) ?? null;
}

export function voiceById(id: unknown): Voice | null {
  return typeof id === 'string' ? (VOICES.find((v) => v.id === id) ?? null) : null;
}

/** The voices a render may use and a customer may see: in house only. */
export function usableVoices(): readonly Voice[] {
  return VOICES.filter((v) => v.inHouse);
}

/** True when the key is a known voice that is in the house account (the only kind ever generated with). */
export function isUsableVoiceKey(value: unknown): value is VoiceKey {
  return voiceByKey(value)?.inHouse === true;
}

/** The preview clip for a voice, or null for an unknown key. */
export function previewUrlFor(key: unknown): string | null {
  return voiceByKey(key)?.previewUrl ?? null;
}
