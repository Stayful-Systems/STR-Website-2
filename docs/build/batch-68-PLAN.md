# Batch 68 plan (customer ad packs, fix and polish)

**Status 29 Nov:** all phases built. PRs (merge in order): Stayful-Systems/STR-Website-2#193 (Phase 1), #194 (Phase 2),
#195 (Phase 3); notes in Stayful-Systems/lead-database#432. Final review found three bugs (alert only ever once, own-address
strip without a boundary, double-click voice change); all fixed and pushed to the right PRs.

- Branch: claude/kind-mccarthy-09v4n6 (phase PRs branch from it: claude/batch68-p1-blockers, -p2-voices-preview, -p3-fresh-finish)
- Worktree: /home/user/STR-Website-2 (cloud session clone)
- Claim issue: Stayful-Systems/lead-database#388

## Phases
- [x] Phase 0: audit
  - Notes: Body limit key is `experimental.serverActions.bodySizeLimit` (Next 16.4.6 docs). Admin alerts: `ADMIN_EMAILS`
    env (`src/lib/admin.ts`), pattern `sendAdminReportEmail` in `src/lib/feedback/server.ts`. Voices: 20 picked in
    `docs/build/batch-68-voices.md` (12 in house, 8 for Zac to add). Render route `maxDuration = 300`, one row per kind
    per cron pass, so two voice renders fit; voice about 50p each keeps a pack well under the £5 ceiling. Round limit
    lives only in STR; failed and checks_failed runs already never count (`countsAsRound`).
- [x] Phase 1: F1 failure + F4 logos
  - Notes: Auto-retry varies look (base, hook) only, no format fallback yet. Calm screen is lead database route only.
    House flag also softens the ld gate's own source_brand rule. Admin alert = email to ADMIN_EMAILS plus failure list on
    /admin/ad-packs (no alerts table). Logo knowledge says "any size within the upload limit" (no typed 20 MB). WebP and
    SVG become PNG in the browser; the server still stores only PNG/JPEG. Photo uploads on the website screens shrink too.
- [x] Phase 2a: F2 voices
  - Notes: All 20 previews are local in public/ad-voices/ (Olivia's WAV converted to mp3). Academy screen still offers
    only Jane, Olivia, Oliver. Per-video changes use the existing ad_pack_voice_changes setting; the pack-wide change is
    hidden on lead database packs. AD_COLUMNS/PACK_COLUMNS read the new columns, so the Phase 2 schema block MUST be
    applied before this deploys.
- [x] Phase 2b: F3 show what they'll get
  - Notes: Samples made with the real renderer (example report, carousel, phone frames, report_walk.py, loupe.py) but
    no ElevenLabs key here, so the videos are silent and the sound button is hidden (SAMPLES_HAVE_VOICE in
    SampleGallery.tsx). Zac can re-run the script with the key and flip it. Zip route takes ?set=<packId>; the README
    shows the ad name, which carries the SI code. Report PDF for samples is built directly (render.tsx is server-only).
- [x] Phase 3a: F5 different and fresh
  - Notes: Rounds, freshness chooser, fresh-vs-last gate, guide and schema block done. REAL-RENDER FINDING: within a set
    5b vs 17 frame one measure 93 overlap / 90 correlation (5b/3a 65/9, 3a/17 70/12), and the same ad with the other base
    and hook measures 98-100 / 99-100. So today ld_picture fails real packs and ld_fresh_vs_last would fail every second
    set. Limits not tightened (they can't help). Phase 3b must give each video its own frame-one layout and colour mass,
    and give each ad two clearly different frame-one variants that alternate by round, measured until the gate passes.
    Fresh set varies base and hook (voice for videos); guide keeps 13 steps with the one-ad-set text inside them.
- [x] Phase 3b: F6 professional finish
  - Notes: Part i done: each ad has its own frame-one layout and two variants (a/b) that alternate by set (Look.frame,
    brief frame_variant). Worst case measured: within a set 5b/17 74.6/64.5, 5b/3a 73.3/45.1, 3a/17 76.7/44.6; next set vs
    this 5b 73.5/44.1, 3a 36.1/30.7, 17 78.9/61.9 (limits 80/70, not loosened). Margin on colour is thin: re-run
    scripts/measure-ad-frames.ts after any layout change. Frames in docs/build/batch-68-frames/. Part ii done: offer and subject on frame one with motion,
    voice starts within 0.1 s, even caption spacing, near-black stage, real button, voice -14.0 LUFS (no music). New
    Python checks text_cut_off, logo_unseen, first_frame_empty (render failure, not mirrored in the TS gate). Worst
    measures now colour 79.4 (5b a vs b), layout 64.3 (5b vs 17). Weak spot: 17-b opens on small pages on a dark stage.

---


## Context
Zac tested a lead database ad pack on his own account (Derby, voice Oliver) on 29 Nov and it failed. His
calculator link is `/s/stayful-2`, and `checks.ts:364` strips only the host before scanning links for the word
"Stayful", so every test on his account fails. He also found: only one voice from three, no way to know what
he'd get before pressing Make my ads, and logos over 1 MB refused. This batch fixes those four, then makes the
three ads look professional and different enough for Meta to treat them as three real options. Batch 55 step 6
(end-to-end test) waits for this batch.

Route: SHORT ROUTE (spec locked by Zac at 10:58). Zac's answers since: **no music bed** (F6 drops the music, voice
is still normalised to about -14 LUFS); **two rounds per rolling 30 days**.

## Recon (29 Nov)
- STR-Website-2 `main` = fb94fc1. Open STR PRs: #18, #1 (old, don't touch ad packs). No overlap.
- lead-database `main` = c953763. Open: #429, #419, #403 (55 step 3b terms), #376. Claims: #428, #388 (Batch 55
  Part B: we reuse #388 as the spec asks). No overlap. Highest migration 0264, highest section §149. This batch
  adds neither (lead-database only gets a status row).
- Confirmed: 3.1 (`checks.ts:364-368`); 3.2 (`voices.ts` has 3, single `voiceKey`); 3.3 (`view.ts START_INTRO`);
  3.4 (`view.ts:200-204`, `EditWebsite.tsx:27`, `CalculatorBrand.tsx:44`, no `serverActions` in `next.config.ts`).
- Already true: a `failed` or `checks_failed` run never counts as a round (`round-limit.ts countsAsRound`). Kept
  and pinned by a test, not rebuilt.
- Round limit lives only in STR (`round-limit.ts`, setting `ad_pack_ld_round_days`); lead-database has only the
  rule text (`docs/build/55-RULES.md` rule 7).
- Reuse: `shrinkIfNeeded` (`StartForm.tsx:33`), `makeSlug`/`freeSlug` (`src/lib/websites/slug.ts`),
  `chooseLook` + `store.otherLooksInArea`, `mergeLdPictureChecks`, `measurePng`, `VoicePicker.tsx`,
  `ld-admin-run.ts`, `notify-core.ts`, `ld_common.py`.
- Branches: `claude/kind-mccarthy-09v4n6` in both repos (session requirement), worktrees under each repo. Phase PRs
  each get their own branch off it: `claude/batch68-p1-blockers`, `-p2-voices-preview`, `-p3-fresh-finish`.

## Phase 0 — audit (no code; report in the Phase 1 PR, carry on)
1. `npm ci` in STR, then read `node_modules/next/dist/docs/` for the server action body limit key in Next 16.4.6.
   Check: `grep -rn bodySizeLimit node_modules/next/dist/docs node_modules/next/dist/server/config-shared.d.ts`.
2. Find how Zac is alerted today (admin email env / admin alert table): `grep -rn "ADMIN_EMAIL\|admin_alerts" src`.
3. List British voices in the house ElevenLabs account (ElevenLabs MCP `creative_list_voices`, read only).
4. Cost: two voice renders + three renders per pack vs `ad_pack_max_raw_pence` (£5) and the 300 s route limit
   (renders run in the sandbox cron, one row per kind; confirm no single request does more than one).
Success check: findings written to `docs/build/batch-68-PLAN.md` Notes under Phase 0 (`test -s` the file).

## Phase 1 — F1 failure + F4 logos (PR 1, so Zac can retest) — depends on nothing
1. `checks.ts`: on the lead database route strip the full own prefix `https://<host>/s/<sitePath>` before the
   source-word scan; `utm_campaign=SI-<op>` stays scanned; `links` rule unchanged.
2. House accounts: setting `ad_packs_house_owner_ids` (billing_settings, jsonb list, default `[]`), read in
   `settings.ts`; `runChecks` takes `houseAccount`; for a house account `source_brand/source_word` becomes a
   warning; every other rule still fails. Admin field on `/admin/ad-packs` to edit the list (admin only).
3. `slug.ts`: `makeSlug` drops the source word from a calculator slug (only the slug maker for new calculator
   sites; existing slugs untouched).
4. Failure path: auto-retry up to 2 times via the existing 55c variations (base, hook, format) at no round cost;
   then `checks_failed` + one email to Zac and an admin alert (pack id, customer, technical failures), claimed once
   via `ad_packs.failure_alerted_at`; customer sees the calm "finishing your ads by hand" screen (no "get in touch").
   Test pinning that a failed/checks_failed run never counts as a round.
5. Admin "Retry" button + full failure list on `/admin/ad-packs` (re-runs build and checks, never a round).
6. Logos: extend `shrinkIfNeeded` into a shared `src/lib/images/shrink-client.ts` (PNG/JPEG/WebP/SVG ≤ 20 MB;
   SVG/WebP → PNG, keep alpha, trim borders, longest side ≤ 1200 px, re-encode until < 900 KB). Use on
   `BrandCard.tsx`, `CalculatorBrand.tsx`, `WebsiteSetup.tsx`, `EditWebsite.tsx`, `StartForm.tsx`. Server checks stay
   as backstop. `next.config.ts` body limit 4 MB (key from Phase 0).
7. Logo plate on ads: luminance check picks white plate for light-background logos, dark plate for transparent light
   logos (`ld-images.tsx` and `ld_common.py`).
8. Wording: remove every "under 1 MB"; help line "Upload your logo. Any size is fine; we'll fit it."
9. Schema block "Batch 68 (Phase 1)" in `supabase/schema.sql`: `ad_packs.failure_alerted_at timestamptz`, seed
   `ad_packs_house_owner_ids = '[]'`. Additive, inert.
10. Knowledge: update logo and failure entries as drafts in `seed.ts`; `service-facts.ts` line.
Files: `src/lib/ad-packs/{checks,settings,generate-core,generate-server,ld-images,notify-core}.ts(x)`,
`src/lib/websites/slug.ts`, `src/lib/images/shrink-client.ts` (new), the five upload components,
`src/app/leads/ads/view.ts`, `src/app/admin/ad-packs/*`, `next.config.ts`, `supabase/schema.sql`,
`ad-render/ld_common.py`, knowledge files.
Success check: `npm run typecheck && npm run lint && npm test` plus
`PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s ad-render/tests`; new tests: slug `stayful-2` passes as
house, a real slug passes without flag, "Stayful" in ad text fails for non-house, forced failure sends one alert and
counts no round, 6 MB PNG / SVG / WebP shrink under 900 KB (node test with fixtures).

## Phase 2a — F2 voices — depends on Phase 1 merged (shares generate files)
1. `voices.ts`: 20 British voices (id, name, description, gender, accent, previewUrl, `inHouse` flag); keep
   Jane/Olivia/Oliver if they pass; keep `isVoiceKey`, `voiceByKey`. A voice not in the house account is listed for
   Zac and never used to generate. CHANGES RULE batch 38b voice list (note in PR).
2. Start screen: "Mix voices for me" (default) or "Choose my voices" (ticks, play buttons, filter woman/man and
   accent) in `VoicePicker.tsx`/`StartForm.tsx`.
3. Picker `pickVoices()` (pure, new `voice-pick.ts`): different voice per video; rotate away from the customer's last
   pack and other customers' latest packs in the area; with one ticked, same voice on both (only allowed repeat).
4. Per-ad voice `ad_pack_ads.voice_key`; render/voice cache keyed per kind uses it.
5. Finished pack: each video shows its voice and "Try a different voice" (one per video per round; voice render
   only; other video untouched). Extends `changeVoice`.
6. Schema block "Batch 68 (Phase 2)": `ad_pack_ads.voice_key text`, `ad_pack_ads.voice_changes int default 0`,
   `ad_packs.voice_mode text`, `ad_packs.voice_choices text[]`.
7. Knowledge drafts: `adpack_video_voice` updated, placeholder-only.
Success check: full test command; new tests: two videos get different voices, one ticked gives same voice, re-voice
changes one ad only, no generate with an `inHouse=false` voice, every preview URL is https.

## Phase 2b — F3 show what they'll get — depends on Phase 2a (voice line on cards)
1. `view.ts`: new `START_INTRO`, three one-line ad descriptions (format, length, placements), line under button
   "About a minute. You'll see every ad before you download anything." `plain-language.test.ts` must pass.
2. Sample gallery `SampleGallery.tsx` from `public/ad-samples/` (demo brand "Harbour & Pine Lettings"): muted
   autoplay in phone frame, sound toggle, swipeable carousel, each labelled "Example". Samples made by a script
   `scripts/make-ad-samples.ts` running the real renderer locally (ffmpeg, poppler and Python are present here);
   voice needs `ELEVENLABS_API_KEY` — if absent, render with the cached sample voice from `ad-render/sample` and list
   a re-render for Zac.
3. Finished pack: feed mockup + Stories/Reels mockup per ad (`AdMockup.tsx`), concept line, format, voice, copy
   button per text, downloads 9:16/4:5/1:1.
4. "Download everything" zip with `README.txt` (file names, texts, ad codes), extending `download.ts`.
Success check: full test command; tests for README contents matching screen names; `ls public/ad-samples` shows 3
items + posters; Playwright screenshot of `src/app/dev/ads-preview/` start and review states (dev only).

## Phase 3a — F5 different and fresh — depends on Phase 2b
1. Rounds: two successful packs per rolling `ad_pack_ld_round_days` (new setting `ad_pack_ld_rounds_per_window`,
   default 2) in `round-limit.ts`; third refused with the date the next opens; `/leads/ads` and admin wording.
   CHANGES RULE batch 55 rule 7 (update `55-RULES.md` rule 7 in lead-database in the status PR).
2. Freshness: a new pack for the same customer changes at least two of hook variant, base/layout, scene order or first
   report page, voice. Store frame-one measures on `ad_pack_ads.frame_one_measure jsonb`; `ld-gate.ts` compares each
   ad's first frame with the same ad in the previous pack (same thresholds) and fails if too close (auto-retry path).
3. Real-render check of 80/70 limits on demo + Zac pack; tighten if alike ads pass (constants in `ld-gate.ts`).
4. `guide.ts`: one campaign, one ad set, broad + recipe, Advantage+ placements; second round → same ad set, pause
   slowed ads. PROPOSED goal line: Leads with Meta instant form, otherwise Traffic to the calculator.
5. Schema block "Batch 68 (Phase 3)": `ad_pack_ads.frame_one_measure jsonb`, seed `ad_pack_ld_rounds_per_window=2`.
6. Knowledge drafts: `adpack_ld_rounds` with `{ad_pack_ld_rounds_per_window}` placeholder; guide entry.
Success check: full test command; tests: 2 rounds allowed, 3rd refused with date, failed run uncounted, second pack's
frame-one differs, guide text says one ad set.

## Phase 3b — F6 professional finish — depends on Phase 3a
1. `ad-render/`: one sans pair, consistent sizes, no all-caps paragraphs; word-by-word caption highlight in brand
   colour inside y 270–1250, never over logo/button; first 2 s motion + offer on screen and spoken, no fade from
   black; clean end card with real-looking button; voice loudnorm to -14 LUFS, no clipping, **no music**; 4:5/1:1
   cropped around content.
2. Two new render checks: text box inside frame edges; logo contrast on plate.
3. Render demo + Zac-style pack, export frames at 0 s, 1 s, 3 s, end; fix anything amateur; attach to PR.
Success check: Python unittest command + `npm test`; new Python tests for loudness (ffmpeg ebur128 within ±1 LU),
edge check and logo contrast.

## After each phase
Merge `origin/main`, re-run overlap look, conflict-marker search, phase check; open draft PR `[Zac] Batch 68
Phase N: …` (STR) with Phase 0 findings in PR 1; add a "Batch 68" row to `docs/build/55-STATUS.md` in lead-database
(one lead-database PR, `Closes` nothing, refs #388); short message to Zac (built / yes-no checks / what to click).

## Files that must not be touched
`angles.ts`, `SCRIPT_5B`, `images.tsx`, `notice.py`, brief v1, Academy eligibility pin, `facts.ts` facts list,
`ledger.ts`, charge engine (`chargeDecision`), stop rule (`adRouteStopped`), anything in lead-database `src/`
(routing, `assign_lead_to_customer`, pacing, Stripe), `leads.status`, `leads.crm_pushed_at`, `ACCESS_COLUMNS`.

## Migrations
None in lead-database. STR schema blocks (Zac applies by hand, each additive and inert, old code runs on them):
Phase 1 depends on `ad_packs`, `billing_settings`; Phase 2 on `ad_pack_ads`, `ad_packs`; Phase 3 on `ad_pack_ads`,
`billing_settings`, and the `ad_pack_ld_round_days` row. All already on production.

## Remaining risks
- Sample voices can't be rendered without the ElevenLabs key here → rollback: keep cached sample voice, Zac re-runs
  `scripts/make-ad-samples.ts`.
- Tightened gate limits could fail real packs more often → rollback: revert constants in `ld-gate.ts`; auto-retry
  and the calm screen catch it meanwhile.
- 4 MB body limit raises request size for all server actions → rollback: remove the line; browser shrink still works.

## Things only Zac must do
1. Phase 1: apply the Phase 1 schema block on STR live, merge PR 1, put your owner id in
   `ad_packs_house_owner_ids` on `/admin/ad-packs`, run a pack on your account.
2. Phase 2: add the listed missing voices to the house ElevenLabs account; apply Phase 2 block; merge.
3. Phase 3: apply Phase 3 block; give a verdict on the demo pack and your pack against B012; merge.
4. Approve the PROPOSED guide goal line (Leads vs Traffic).
5. Then Batch 55 step 6 can start.

## Handover
Save this as `docs/build/batch-68-PLAN.md` (checkbox phases, Notes lines; branch, worktree, claim #388 at top) and
`docs/build/batch-68-BLOCKERS.md` in STR-Website-2; commit both. Build with the Step 7 coordinator rules (one
Sonnet subagent per phase, 150-word replies, no merges, no live schema changes).
