/**
 * Batch 68 (Phase 2b, F3): the words and small rules of the finished-ads screen for lead database customers, in one
 * place so the card on screen and the README in "Download everything" say exactly the same thing.
 *
 * Pure: no React, no network. Imports only the view model (types and labels).
 */
import type { PackView } from '../../../lib/ad-packs/generate-core.ts';
import { voiceByKey } from '../../../lib/ad-packs/voices.ts';
import { adViewModel, adVoiceVm, SIZE_INFO, voiceVm, type AdVm, type DownloadGroup, type SizeKey } from './view.ts';

// ── The words ──

export const SPONSORED = 'Sponsored';
export const SEE_MORE = 'See more';
/** The button Facebook puts under a feed ad. */
export const CTA_BUTTON = 'Learn more';
/** The line at the bottom of a Stories or Reels ad. */
export const STORY_CTA_HINT = 'Swipe up';
/** Facebook cuts a feed ad's main text at about this many characters, then shows "See more". */
export const FEED_TEXT_LIMIT = 125;

export const FEED_LABEL = 'In the Facebook and Instagram feed';
export const STORY_LABEL = 'In Stories and Reels';
export const MORE_WORDINGS = 'More wordings';
export const DOWNLOAD_ALL_BUTTON = 'Download everything';
export const DOWNLOAD_ALL_HINT = 'One zip with every picture and video, and a text file with your wording.';
/** Where "Download everything" is fetched from (a route that checks the owner). */
export const zipHref = (packId: string): string => `/leads/ads/download-all?set=${encodeURIComponent(packId)}`;
export const README_NAME = 'README.txt';
export const ZIP_NAME = 'your-facebook-ads.zip';
export const EXAMPLE_NOTE = 'This is a preview of how your ad will look. The real one is made in Facebook.';

// ── What the feed mockup shows ──

export type FeedText = { shown: string; cut: boolean };

/** The main text as Facebook shows it before "See more": whole words up to the limit, then an ellipsis. */
export function feedText(text: string, limit: number = FEED_TEXT_LIMIT): FeedText {
  const flat = text.replace(/\s+\n/g, '\n').trim();
  if (flat.length <= limit) return { shown: flat, cut: false };
  const head = flat.slice(0, limit);
  const space = head.lastIndexOf(' ');
  const cutAt = space > limit * 0.6 ? space : limit;
  return { shown: `${head.slice(0, cutAt).trimEnd()}…`, cut: true };
}

export type PageIdentity = { name: string; logoUrl: string | null };

export type MockupProps = {
  pageName: string;
  logoUrl: string | null;
  /** The first letter of the page name, for an avatar when there is no logo. */
  initial: string;
  primary: string;
  headline: string;
  description: string;
  cta: string;
};

/** What the mockups show for one ad: the customer's page, the first wording of each text and the button. */
export function mockupProps(ad: Pick<AdVm, 'copy'>, page: PageIdentity): MockupProps {
  const name = page.name.trim() === '' ? 'Your company' : page.name.trim();
  return {
    pageName: name,
    logoUrl: page.logoUrl,
    initial: name.slice(0, 1).toUpperCase(),
    primary: ad.copy.primary[0]?.text ?? '',
    headline: ad.copy.headlines[0]?.text ?? '',
    description: ad.copy.descriptions[0]?.text ?? '',
    cta: CTA_BUTTON,
  };
}

// ── Labels shared by the card and the README ──

/** "Video, 27 seconds" or "5 pictures to swipe through" (or one picture). */
export function formatLine(ad: Pick<AdVm, 'video' | 'cards'>): string {
  if (ad.video) {
    const s = ad.video.seconds;
    return s ? `Video, ${s} seconds` : 'Video';
  }
  const n = ad.cards.length;
  return n > 1 ? `${n} pictures to swipe through` : 'One picture';
}

/** "Voice: Jane", or null for a picture ad or a voice we do not know. */
export function voiceLine(ad: Pick<AdVm, 'video' | 'voice'>, fallbackLabel: string | null): string | null {
  if (!ad.video) return null;
  const label = ad.voice?.currentLabel ?? fallbackLabel;
  return label ? `Voice: ${label}` : null;
}

/** "Feed (4:5)": the name of a size as the buttons and the README both say it. */
export function sizeName(key: SizeKey): string {
  return `${SIZE_INFO[key].label} (${key.replace('x', ':')})`;
}

/** The button for one size: "Download all 5 pictures: Feed" is spoken by Downloads.tsx; this is the short name. */
export function groupName(g: Pick<DownloadGroup, 'key'>): string {
  return sizeName(g.key);
}

// ── The README ──

export type ReadmeAd = {
  ad: AdVm;
  /** The folder in the zip, "ad-1". */
  folder: string;
  voiceLabel: string | null;
};

/** The path of a file inside the zip. */
export function zipPath(folder: string, fileName: string): string {
  return `${folder}/${fileName}`;
}

/** The folder name of the ad with this number. */
export function folderOf(ad: Pick<AdVm, 'number' | 'angle'>): string {
  return `ad-${ad.number > 0 ? ad.number : ad.angle}`;
}

/**
 * The README.txt in the zip: for each ad its name, who it is for, what it is, its voice, each file with the size
 * name the buttons use, and every wording with the label the screen uses. Plain text, one blank line between parts.
 */
export function buildReadme(input: { company: string; ads: ReadmeAd[] }): string {
  const out: string[] = [];
  out.push(`Your Facebook ads${input.company.trim() ? `: ${input.company.trim()}` : ''}`);
  out.push('');
  out.push('Each ad has its own folder. Put the pictures or the video of an ad into Facebook, and copy its wording from below.');
  out.push('Use the ad name exactly as written. It is how we tell which ad brought you each enquiry.');
  for (const { ad, folder, voiceLabel } of input.ads) {
    out.push('');
    out.push('----------------------------------------');
    out.push(ad.heading);
    out.push('----------------------------------------');
    if (ad.concept) out.push(ad.concept);
    out.push(formatLine(ad));
    const voice = voiceLine(ad, voiceLabel);
    if (voice) out.push(voice);
    out.push('');
    out.push(`${ad.copy.name.label}: ${ad.copy.name.text}`);
    out.push('');
    out.push('Files');
    for (const g of ad.downloads) {
      for (const f of g.files) out.push(`  ${zipPath(folder, f)}  (${groupName(g)})`);
    }
    for (const items of [ad.copy.primary, ad.copy.headlines, ad.copy.descriptions]) {
      if (items.length === 0) continue;
      out.push('');
      out.push(`${items[0].label}${items.length > 1 ? ' (pick one)' : ''}`);
      items.forEach((it, i) => out.push(`  ${items.length > 1 ? `${i + 1}. ` : ''}${it.text}`));
    }
    out.push('');
    out.push(`${ad.copy.link.label}: ${ad.copy.link.text}`);
  }
  out.push('');
  return out.join('\n');
}

// ── The ads of a pack read, as the screen builds them ──

/** The same view models the page builds (lead database route), for the README. `urlOf` is the page's link maker. */
export function adVmsOfView(view: Pick<PackView, 'ads' | 'pack' | 'video' | 'adVoices'>, urlOf: (path: string) => string | null = () => null): AdVm[] {
  const leadDb = view.pack.route === 'leaddb';
  return view.ads.map((a) => {
    const av = view.adVoices;
    const mine = a.angle === '5b' || a.angle === '17' ? av?.[a.angle] : undefined;
    const theirs = a.angle === '5b' ? av?.['17'] : a.angle === '17' ? av?.['5b'] : undefined;
    const voice = mine && (a.angle === '5b' || a.angle === '17') ? { voice: adVoiceVm(a.angle, mine, theirs?.key ?? null) } : {};
    return adViewModel(a, urlOf, a.angle === '5b' ? view.video : null, leadDb ? { route: 'leaddb', ...voice } : undefined);
  });
}

/** The pack's own voice, for a video that carries none of its own. */
export function packVoiceLabel(view: Pick<PackView, 'voice'>): string | null {
  return voiceVm(view.voice).currentLabel ?? voiceByKey(view.voice.key)?.label ?? null;
}
