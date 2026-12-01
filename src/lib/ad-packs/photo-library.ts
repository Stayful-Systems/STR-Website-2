/**
 * The photo library (Zac, 1 Dec 2026): 79 interior photos in ad-render/library/, cleared for lead database customers' ad
 * packs. The kit-design picture ads (kitdesigns.py `bars`) open on one when the customer has uploaded no photo of their
 * own; the customer's own photo always comes first. A photo marked `ok: false` (a TV logo, a face print, a toilet in shot,
 * a duplicate) is never picked. Zac accepted that a landlord could reverse-search a library photo.
 *
 * Pure: no network, no database, no file reads (render-assets.test.ts checks this list against the folder).
 */

export type LibraryRoom = 'living' | 'bedroom' | 'kitchen' | 'dining' | 'bathroom';
export type LibraryPhoto = {
  id: string;
  room: LibraryRoom;
  tone: 'light' | 'dark';
  /** Where the words fit (clear space). */
  textSide: 'top' | 'left' | 'right';
  /** The middle third still reads as a room (a 9:16 crop of a 3:2 photo keeps only the middle third). */
  tallOk: boolean;
  /** False: never picked. */
  ok: boolean;
  shot: string;
  watch?: string;
};

export const LIBRARY_DIR = 'library';

export const LIBRARY_PHOTOS: readonly LibraryPhoto[] = [
  { id: 'lib01', room: 'living', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Teal sofa, pink chimney breast, Berber rug' },
  { id: 'lib02', room: 'living', tone: 'light', textSide: 'left', tallOk: false, ok: true, shot: 'Bay window, teal sofa, pink wall' },
  { id: 'lib03', room: 'living', tone: 'light', textSide: 'left', tallOk: false, ok: true, shot: 'Wide: sofa, rug and dining table by the bay' },
  { id: 'lib04', room: 'kitchen', tone: 'light', textSide: 'top', tallOk: false, ok: false, shot: 'Open-plan kitchen and set dining table', watch: 'Netflix on the TV (back left)' },
  { id: 'lib05', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: false, shot: 'Grey corner sofa, navy and pink stripe wall', watch: 'Netflix on the TV' },
  { id: 'lib06', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Double bed, teal throw, framed print' },
  { id: 'lib07', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Lounge and pink dining chairs, wall clock', watch: 'TV edge far left (crop)' },
  { id: 'lib08', room: 'living', tone: 'dark', textSide: 'right', tallOk: false, ok: false, shot: 'Velvet armchair, palm, navy wall', watch: 'Netflix on the TV' },
  { id: 'lib09', room: 'living', tone: 'dark', textSide: 'right', tallOk: false, ok: false, shot: 'Armchair close-up, palm, navy wall', watch: 'Netflix on the TV' },
  { id: 'lib10', room: 'living', tone: 'light', textSide: 'right', tallOk: false, ok: true, shot: 'Teal sofa, pendant lights, dining nook' },
  { id: 'lib11', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Wooden double bed, burgundy cushions' },
  { id: 'lib12', room: 'living', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Navy chimney breast, white stove, green sofa', watch: 'TV left' },
  { id: 'lib13', room: 'living', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Navy chimney, green sofa, pink chair', watch: 'Parked car through the window' },
  { id: 'lib14', room: 'living', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Navy chimney straight on, green sofa', watch: 'Parked car through the window' },
  { id: 'lib15', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: false, shot: 'Light lounge, bay window, grey sofa', watch: 'Netflix on the TV' },
  { id: 'lib16', room: 'living', tone: 'dark', textSide: 'top', tallOk: false, ok: true, shot: 'Teal wall, blue sofa, orange cushions', watch: 'TV on the wall' },
  { id: 'lib17', room: 'living', tone: 'dark', textSide: 'top', tallOk: false, ok: true, shot: 'Teal wall lounge, view to the kitchen', watch: 'TV on the wall' },
  { id: 'lib18', room: 'bedroom', tone: 'dark', textSide: 'left', tallOk: true, ok: true, shot: 'Iron bed, sage walls, chandelier' },
  { id: 'lib19', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Caramel walls, cream sofas, diamond rug' },
  { id: 'lib20', room: 'living', tone: 'light', textSide: 'left', tallOk: false, ok: true, shot: 'Navy wall with gold mirror, caramel lounge', watch: 'TV centre' },
  { id: 'lib21', room: 'bedroom', tone: 'dark', textSide: 'top', tallOk: true, ok: true, shot: 'Brass and iron bed, sage panelled wall' },
  { id: 'lib22', room: 'living', tone: 'light', textSide: 'right', tallOk: false, ok: true, shot: 'Small open-plan lounge and kitchen' },
  { id: 'lib23', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Terracotta wall, green velvet bed' },
  { id: 'lib24', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Navy ceiling, grey headboard, bay window' },
  { id: 'lib25', room: 'living', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Terracotta block wall, beige sofa, oak doors' },
  { id: 'lib26', room: 'living', tone: 'dark', textSide: 'top', tallOk: true, ok: true, shot: 'Navy wall, mustard sofas, bay window', watch: 'Parked car through the window' },
  { id: 'lib27', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Sage wall, navy velvet bed, garden doors' },
  { id: 'lib28', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Sage wall, charcoal sofas, fireplace' },
  { id: 'lib29', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Attic bed, green band, skylight' },
  { id: 'lib30', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Bed under green and orange stripe' },
  { id: 'lib31', room: 'living', tone: 'light', textSide: 'right', tallOk: false, ok: true, shot: 'Festoon bulbs, grey corner sofa, sunlight' },
  { id: 'lib32', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Wooden canopy bed with fairy lights' },
  { id: 'lib33', room: 'living', tone: 'dark', textSide: 'top', tallOk: true, ok: true, shot: 'Navy room, set table, green sofa', watch: 'TV centre' },
  { id: 'lib34', room: 'living', tone: 'dark', textSide: 'top', tallOk: true, ok: true, shot: 'Navy wall, dining table, mustard throw', watch: 'TV centre' },
  { id: 'lib35', room: 'living', tone: 'light', textSide: 'right', tallOk: false, ok: true, shot: 'Navy sofa, terracotta and ochre wall', watch: 'TV on the wall right' },
  { id: 'lib36', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Two sofas, high ceiling, garden doors' },
  { id: 'lib37', room: 'bedroom', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Slatted headboard wall, rust throw, close' },
  { id: 'lib38', room: 'dining', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Green geometric wall, dining table' },
  { id: 'lib39', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: false, ok: true, shot: 'Twin beds, coral wall' },
  { id: 'lib40', room: 'living', tone: 'light', textSide: 'right', tallOk: false, ok: true, shot: 'Red sofa, burgundy and blush wall' },
  { id: 'lib41', room: 'living', tone: 'light', textSide: 'left', tallOk: false, ok: true, shot: 'Red sofa, slate fireplace, front door', watch: 'TV on the wall' },
  { id: 'lib42', room: 'bedroom', tone: 'light', textSide: 'right', tallOk: false, ok: true, shot: 'Navy and sage twin room, fireplace' },
  { id: 'lib43', room: 'living', tone: 'light', textSide: 'left', tallOk: false, ok: true, shot: 'Navy sofa, teal block wall, framed prints', watch: 'Van through the window; TV edge' },
  { id: 'lib44', room: 'dining', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Navy band wall, set dining table, sofa', watch: 'TV on the wall' },
  { id: 'lib45', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: false, ok: true, shot: 'Navy throw, big windows, city view' },
  { id: 'lib46', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Open-plan flat, white kitchen, city view' },
  { id: 'lib47', room: 'living', tone: 'dark', textSide: 'right', tallOk: true, ok: true, shot: 'Bottle-green wall, mustard sofa, marble fireplace', watch: 'TV left' },
  { id: 'lib48', room: 'living', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Mustard sofa, arched mirror, green wall' },
  { id: 'lib49', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: false, shot: 'Geometric teal wall, oak floor', watch: 'Netflix on the TV' },
  { id: 'lib50', room: 'living', tone: 'light', textSide: 'right', tallOk: false, ok: false, shot: 'Line-art prints, grey corner sofa', watch: 'Netflix on the TV' },
  { id: 'lib51', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Big bright lounge, line-art prints' },
  { id: 'lib52', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: false, shot: 'Geometric wall and clock, corner sofa', watch: 'Netflix on the TV' },
  { id: 'lib53', room: 'living', tone: 'light', textSide: 'top', tallOk: true, ok: true, shot: 'Leaf wallpaper, black and green sofas', watch: 'TV edge left' },
  { id: 'lib54', room: 'bedroom', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Twin beds, mustard and green throws' },
  { id: 'lib55', room: 'bedroom', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Leaf wallpaper and green cushion, close' },
  { id: 'lib56', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Lounge and set dining table, warm light', watch: 'TV on the wall' },
  { id: 'lib57', room: 'living', tone: 'light', textSide: 'top', tallOk: true, ok: true, shot: 'Blue-grey lounge, log burner, front door', watch: 'TV centre' },
  { id: 'lib58', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Sage bedroom, pine door', watch: 'Laundry bag text bottom right' },
  { id: 'lib59', room: 'living', tone: 'dark', textSide: 'top', tallOk: true, ok: true, shot: 'Grand lounge, chandelier, mustard sofa', watch: 'Very distinctive room' },
  { id: 'lib60', room: 'living', tone: 'dark', textSide: 'right', tallOk: false, ok: false, shot: 'Hanging egg chair, record player', watch: 'Face print and brand text' },
  { id: 'lib61', room: 'living', tone: 'dark', textSide: 'top', tallOk: true, ok: true, shot: 'Grand lounge, chandelier, wall hanging', watch: 'Very distinctive room' },
  { id: 'lib62', room: 'living', tone: 'dark', textSide: 'top', tallOk: false, ok: false, shot: 'Lacquer table, egg chair, kitchen', watch: 'Face print on the wall' },
  { id: 'lib63', room: 'bathroom', tone: 'dark', textSide: 'top', tallOk: false, ok: false, shot: 'Black bathroom, bath and basin', watch: 'Toilet in shot' },
  { id: 'lib64', room: 'kitchen', tone: 'light', textSide: 'top', tallOk: true, ok: true, shot: 'White kitchen with island, garden doors', watch: 'Book titles on the shelf' },
  { id: 'lib65', room: 'kitchen', tone: 'light', textSide: 'top', tallOk: true, ok: true, shot: 'Sage island, dining room beyond' },
  { id: 'lib66', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Blue sofa, cocktail posters, bar stools', watch: 'Poster text' },
  { id: 'lib67', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Tropical wallpaper, rust throw' },
  { id: 'lib68', room: 'living', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Orange chair and vase, close detail' },
  { id: 'lib69', room: 'dining', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Skylights, dining table, grey sofa' },
  { id: 'lib70', room: 'dining', tone: 'light', textSide: 'right', tallOk: true, ok: true, shot: 'Teal wall, yellow chairs, set table' },
  { id: 'lib71', room: 'living', tone: 'light', textSide: 'top', tallOk: true, ok: true, shot: 'Pink chimney breast, grey sofas', watch: 'TV left' },
  { id: 'lib72', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Open-plan with bifold doors to the garden' },
  { id: 'lib73', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'High-rise lounge, city view', watch: 'TV shows a beach picture' },
  { id: 'lib74', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'High-rise lounge to the kitchen', watch: 'TV shows a picture' },
  { id: 'lib75', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: false, shot: 'High-rise lounge, city view (same as lib73)', watch: 'Duplicate of lib73' },
  { id: 'lib76', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: false, shot: 'Terracotta wall, balcony view', watch: 'Netflix on the TV' },
  { id: 'lib77', room: 'bedroom', tone: 'light', textSide: 'left', tallOk: true, ok: true, shot: 'Sage bedroom, big window' },
  { id: 'lib78', room: 'living', tone: 'light', textSide: 'top', tallOk: false, ok: true, shot: 'Grey sofa bed, clock, open-plan kitchen' },
  { id: 'lib79', room: 'living', tone: 'light', textSide: 'right', tallOk: false, ok: true, shot: 'Striped lamp, sofa bed, balcony', watch: 'TV edge left' },
];

const BY_ID = new Map(LIBRARY_PHOTOS.map((p) => [p.id, p]));

export function isLibraryPhotoId(id: unknown): id is string {
  return typeof id === 'string' && BY_ID.has(id);
}

/** The photo's file inside ad-render/ (what rendererFiles reads), or null for an unknown or unusable id. */
export function libraryFileOf(id: string): string | null {
  const p = BY_ID.get(id);
  return p && p.ok ? `${LIBRARY_DIR}/${p.id}.jpg` : null;
}

/** FNV-1a, so the same seed always gives the same pick (a dry run and the real run agree). */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The library photo for a pack: one the customer's last two sets did not use and no other customer's latest pack in the
 * area uses, a tall-friendly one (the bold hook is drawn at 9:16 too), never a bathroom. When every photo is taken, the
 * area rule gives way first, then the customer's own; never an unusable one. Null only if the library is empty.
 */
export function pickLibraryPhoto(i: { seed: string; recent: readonly string[]; area: readonly string[] }): string | null {
  const usable = LIBRARY_PHOTOS.filter((p) => p.ok && p.tallOk && p.room !== 'bathroom');
  if (usable.length === 0) return null;
  const recent = new Set(i.recent);
  const area = new Set(i.area);
  const tiers = [usable.filter((p) => !recent.has(p.id) && !area.has(p.id)), usable.filter((p) => !recent.has(p.id)), usable];
  const pool = tiers.find((t) => t.length > 0)!;
  return pool[hash(i.seed) % pool.length].id;
}
