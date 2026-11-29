import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adViewModel, type AdVm } from './view.ts';
import { buildReadme, CTA_BUTTON, FEED_TEXT_LIMIT, feedText, folderOf, formatLine, mockupProps, sizeName, voiceLine, zipPath } from './review-copy.ts';
import type { AdFiles } from '../../../lib/ad-packs/store-types.ts';

/** Batch 68 (Phase 2b): the finished-ads screen and the README say the same things. */

const ref = (name: string, width: number, height: number) => ({ name, path: `o/p/v1/${name}`, width, height, contentType: name.endsWith('.png') ? 'image/png' : 'video/mp4', bytes: 10 });
const pics: AdFiles = {
  images: [1, 2].flatMap((n) => [ref(`3a-card${n}-4x5.png`, 1080, 1350), ref(`3a-card${n}-9x16.png`, 1080, 1920), ref(`3a-card${n}-1x1.png`, 1080, 1080)]),
  video: null,
};
const vid: AdFiles = {
  images: [],
  video: { status: 'ready', code: null, videos: [ref('notice-9x16.mp4', 1080, 1920), ref('notice-4x5.mp4', 1080, 1350), ref('notice-1x1.mp4', 1080, 1080)], poster: ref('notice-poster.png', 270, 480), durationSeconds: 27.4 } as unknown as NonNullable<AdFiles['video']>,
};
const LONG = 'Your tenant has given notice and you are deciding what comes next. Before you sign another year, see what the same home could earn as a short let. It is free and you stay the owner of everything.';
const texts = { primary: [LONG, 'Short main text.'], headlines: ['Free income report', 'Second headline'], descriptions: ['About a minute'] };
const mk = (id: string, angle: '5b' | '3a', files: AdFiles): AdVm =>
  adViewModel({ id, angle, adName: `SI-ABC123-${angle.toUpperCase()}-1`, link: `https://x.example/?ad=SI-ABC123-${angle.toUpperCase()}-1`, texts, files }, () => null, null, { route: 'leaddb', voice: { angle: '5b', current: 'jane', currentLabel: 'Jane', canChange: false, blocked: null, other: null } });

test('feed text is cut at a whole word near the limit with an ellipsis, and short text is left alone', () => {
  const cut = feedText(LONG);
  assert.equal(cut.cut, true);
  assert.ok(cut.shown.endsWith('…'));
  assert.ok(cut.shown.length <= FEED_TEXT_LIMIT + 1);
  assert.ok(LONG.startsWith(cut.shown.slice(0, -1)));
  assert.doesNotMatch(cut.shown.slice(0, -1), /\s$/);
  assert.deepEqual(feedText('Short main text.'), { shown: 'Short main text.', cut: false });
  assert.equal(feedText('x'.repeat(FEED_TEXT_LIMIT)).cut, false);
  assert.equal(feedText('x'.repeat(FEED_TEXT_LIMIT + 1)).cut, true);
});

test('the mockup shows the customer’s page, the first wording of each text and the button', () => {
  const ad = mk('a1', '3a', pics);
  const m = mockupProps(ad, { name: ' Brightstone Stays ', logoUrl: 'https://l.example/logo.png' });
  assert.equal(m.pageName, 'Brightstone Stays');
  assert.equal(m.initial, 'B');
  assert.equal(m.logoUrl, 'https://l.example/logo.png');
  assert.equal(m.primary, LONG);
  assert.equal(m.headline, 'Free income report');
  assert.equal(m.description, 'About a minute');
  assert.equal(m.cta, CTA_BUTTON);
  assert.equal(mockupProps(ad, { name: '', logoUrl: null }).pageName, 'Your company');
});

test('format and voice lines', () => {
  assert.equal(formatLine(mk('a1', '3a', pics)), '2 pictures to swipe through');
  assert.equal(formatLine(mk('a2', '5b', vid)), 'Video, 27 seconds');
  assert.equal(voiceLine(mk('a2', '5b', vid), 'Olivia'), 'Voice: Jane', 'the ad’s own voice first');
  assert.equal(voiceLine(mk('a1', '3a', pics), 'Olivia'), null);
  const noOwn = { ...mk('a2', '5b', vid), voice: undefined };
  assert.equal(voiceLine(noOwn, 'Olivia'), 'Voice: Olivia', 'the voice of the set when the video has none of its own');
  assert.equal(sizeName('4x5'), 'Feed (4:5)');
});

test('the README names every file, text, label and ad name that the screen shows', () => {
  const ads = [mk('a1', '5b', vid), mk('a2', '3a', pics)];
  // Make the numbers differ so the folders differ.
  ads[0] = { ...ads[0], number: 1 };
  ads[1] = { ...ads[1], number: 2 };
  const readme = buildReadme({ company: 'Brightstone Stays', ads: ads.map((ad) => ({ ad, folder: folderOf(ad), voiceLabel: 'Olivia' })) });
  assert.match(readme, /Brightstone Stays/);
  for (const ad of ads) {
    const folder = folderOf(ad);
    assert.ok(readme.includes(ad.heading), ad.heading);
    assert.ok(readme.includes(ad.concept ?? 'x'));
    assert.ok(readme.includes(formatLine(ad)));
    assert.ok(readme.includes(`${ad.copy.name.label}: ${ad.adName}`), 'the ad name carries the ad’s reference');
    assert.ok(readme.includes(`${ad.copy.link.label}: ${ad.copy.link.text}`));
    for (const g of ad.downloads) for (const f of g.files) assert.ok(readme.includes(`${zipPath(folder, f)}  (${sizeName(g.key)})`), f);
    for (const item of [...ad.copy.primary, ...ad.copy.headlines, ...ad.copy.descriptions]) assert.ok(readme.includes(item.text), item.text);
    for (const items of [ad.copy.primary, ad.copy.headlines, ad.copy.descriptions]) assert.ok(readme.includes(items[0].label), items[0].label);
  }
  assert.ok(readme.includes('Voice: Jane'));
  assert.ok(readme.includes('ad-1/notice-4x5.mp4  (Feed (4:5))'));
  assert.ok(readme.includes('ad-2/3a-card2-9x16.png  (Full screen (9:16))'));
  assert.match(readme, /SI-ABC123-5B-1/);
  assert.match(readme, /SI-ABC123-3A-1/);
});
