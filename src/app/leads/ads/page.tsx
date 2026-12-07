import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ownerIdOrNull } from "@/lib/leads/scope";
import { isAdminEmail } from "@/lib/admin";
import { MarkLive } from "./MarkLive";
import { adsMarkedLiveAt } from "@/lib/academy-build/stage-server";
import { packEligibility, readAdPacksEnabled } from "@/lib/ad-packs/eligibility-server";
import { areaPreview, listDistricts, matchArea } from "@/lib/ad-packs/area-server";
import { readPushedBedrooms } from "@/lib/leaddb/ad-profile-server";
import { listPackForOwner } from "@/lib/ad-packs/generate-server";
import { signedPreviewUrls } from "@/lib/ad-packs/files-server";
import { ownUploadRef } from "@/lib/ad-packs/photos";
import { coverageOfPack } from "@/lib/ad-packs/coverage";
import { LiveActions } from "./LiveActions";
import { CannotUseScreen, GalleryScreen, MoreOptions, NewSetSection, ProblemScreen, StartScreen, WorkingScreen } from "./Screens";
import { StartForm, type PhotoItem } from "./StartForm";
import { Calm } from "./ui";
import { ConnectSheet } from "./ConnectSheet";
import { LD_FORM_QUESTIONS, questionsForCalculator, SHEET_FIRST_INTRO, SHEET_FIRST_TITLE } from "@/lib/ad-sheets/messages";
import { readSheetGuard } from "@/lib/ad-sheets/sheet-guard-server";
import { adsOpen, SHEET_LOST_MESSAGE } from "@/lib/ad-sheets/sheet-guard";
import { YourAds } from "./YourAds";
import { newSetView, packScreen, regenView } from "./state";
import { adVoiceVm, adViewModel, approvalVm, profileHint, areaPreviewView, brandOfSettings, brandProblemText, eligibilityView, figureCallout, previewPathsOf, problemView, regenIntro, stageOf, voiceVm, type AreaPreviewView } from "./view";

export const metadata: Metadata = { title: "Your Facebook ads — Stayful Intelligence", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
// Making the ads renders their pictures in the request that asks for it (the form's server action runs under this page's limit).
export const maxDuration = 60;

export default async function AdsPage() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  // The account owner's to set up; a team member works the leads.
  const ownerId = await ownerIdOrNull(user);
  if (!ownerId) redirect("/leads");
  const admin = isAdminEmail(user.email);

  // ── Cannot use yet ──
  const elig = await packEligibility(user.id, { admin });
  if (!elig.eligible || !elig.website || !elig.domain) return <CannotUseScreen view={eligibilityView(elig.reasons)} />;

  const { brand, problems } = brandOfSettings(elig.website.settings);
  // 2 Dec 2026: a lead database customer connects their lead form sheet first (sheet-guard.ts); a lost one locks their ads.
  const guard = elig.route === "leaddb" ? await readSheetGuard(ownerId) : "off";
  const calculatorLink = elig.route === "leaddb" && elig.sitePath ? `https://${elig.domain}/s/${elig.sitePath}` : null;
  const firstForm = [{ id: "form", title: "Your lead form", questions: questionsForCalculator(LD_FORM_QUESTIONS), ...(calculatorLink ? { calculatorLink } : {}) }];
  const view = await listPackForOwner(ownerId);
  const screen = packScreen(view, new Date().getTime());
  const adminNotice = admin && !(await readAdPacksEnabled()) ? <Calm live={false}>Admin preview: the Facebook ads switch is off, so operators cannot see this yet.</Calm> : null;
  const previewNotice = adminNotice;
  // Batch 55: a lead database customer sets their brand on this screen (the brand card), never somewhere else.
  const brandCard = elig.route === "leaddb" ? { companyName: brand.company, brandColour: brand.brandColour, logoUrl: brand.logoUrl } : null;

  // ── The pictures are being made right now ──
  if (screen.kind === "working") {
    return (
      <LiveActions>
        <WorkingScreen notice={previewNotice} />
      </LiveActions>
    );
  }

  // The area pick list is needed to make ads and to change the area of the ones already made.
  const options = await listDistricts();
  const areas = options.map((o) => ({ areaKey: o.areaKey, label: o.label }));
  // Batch 55 step 5 (Phase 3): the lead database route asks "Anywhere in the UK" or "Choose areas" instead; the
  // customer's own areas (pushed from the lead database) are offered first.
  const leadDb = elig.route === "leaddb";
  const suggested = leadDb ? [...new Set(brand.areas.map((a) => matchArea([a], options)?.areaKey).filter((k): k is string => typeof k === "string"))] : [];

  // ── The first screen ──
  if (screen.kind === "start") {
    const matched = matchArea(brand.areas, options);
    const initialAreaKey = matched?.areaKey ?? null;
    // Batch 55 step 5: on the lead database route the preview shows the bedroom count the pack will use (the lowest pushed).
    const preferBeds = elig.route === "leaddb" ? await readPushedBedrooms(ownerId) : null;
    const initialAreaPreview: AreaPreviewView | null = initialAreaKey ? areaPreviewView(await areaPreview(preferBeds !== null ? { areaKey: initialAreaKey, bedrooms: preferBeds } : { areaKey: initialAreaKey })) : null;
    const failedBefore = view?.pack.status === "failed" || screen.failedBefore;
    return (
      <LiveActions>
        <StartScreen failed={failedBefore} notice={previewNotice} leadDb={leadDb}>
          {!adsOpen(guard) ? (
            <>
              <Calm live={false}>{guard === "lost" ? SHEET_LOST_MESSAGE : `${SHEET_FIRST_TITLE}. ${SHEET_FIRST_INTRO}`}</Calm>
              <ConnectSheet forms={firstForm} />
            </>
          ) : (
          <StartForm
            mode="start"
            packId={view?.pack.id ?? null}
            areas={areas}
            initialAreaKey={initialAreaKey}
            initialAreaPreview={initialAreaPreview}
            initialPhotos={[]}
            hasLogo={brand.logoUrl !== null}
            problems={brandCard ? [] : problems.map((pr) => brandProblemText(pr))}
            {...(brandCard ? { brand: brandCard } : {})}
            failedBefore={failedBefore}
            {...(leadDb ? { coverage: { options: areas, suggested, initialMode: "uk" as const, initialKeys: [] } } : {})}
          />
          )}
        </StartScreen>
      </LiveActions>
    );
  }

  // From here the ads exist.
  if (!view) return null;
  const { pack } = view;

  // "Make new ads": this ad set's place and photos, the brand as it is now.
  const regen = regenView(view, { company: brand.company, logoUrl: brand.logoUrl, brandColour: brand.brandColour, feePct: brand.feePct });
  const packPhotos = (pack.photos ?? []).filter((ref) => ownUploadRef(ownerId, ref));
  const ads = screen.kind === "checks_failed" ? [] : view.ads;
  const urls = await signedPreviewUrls(ownerId, [...ads.flatMap((a) => previewPathsOf(a.files)), ...packPhotos]);
  const initialPhotos: PhotoItem[] = packPhotos.map((ref) => ({ ref, url: urls.get(ref) ?? null }));
  const currentKey = pack.areaKey ?? null;
  const regenAreas = currentKey && !areas.some((a) => a.areaKey === currentKey) ? [{ areaKey: currentKey, label: pack.areaLabel ?? currentKey }, ...areas] : areas;
  const regenPreview: AreaPreviewView | null = currentKey ? areaPreviewView(await areaPreview({ areaKey: currentKey })) : null;
  // Phase 3: "Make new ads" starts from what the ads say now (a pack made before Phase 3 reads as its one area).
  const packCoverage = coverageOfPack(pack);
  const byAdLabel = new Map(options.map((o) => [o.adLabel, o.areaKey]));
  const regenKeys = pack.coverage === null ? (currentKey ? [currentKey] : []) : packCoverage.areas.map((n) => byAdLabel.get(n)).filter((k): k is string => typeof k === "string");
  const regenCoverage = pack.route === "leaddb" ? { options: regenAreas, suggested, initialMode: packCoverage.mode, initialKeys: regenKeys } : null;
  // 1 Dec 2026: on the lead database route "Make new ads" follows the round rule (newSetView), under the ads, never the
  // Academy's free regenerate under "More options".
  const newSet = newSetView(view);
  const showForm = newSet ? newSet.open : regen.left > 0;
  const regenerate = showForm ? (
    <StartForm
      mode="again"
      packId={pack.id}
      areas={regenAreas}
      initialAreaKey={currentKey}
      initialAreaPreview={regenPreview}
      initialPhotos={initialPhotos}
      hasLogo={brand.logoUrl !== null}
      problems={brandCard ? [] : problems.map((pr) => brandProblemText(pr))}
      {...(brandCard ? { brand: brandCard } : {})}
      blockReason={newSet ? null : regen.reason}
      {...(regenCoverage ? { coverage: regenCoverage } : {})}
    />
  ) : null;
  const intro = newSet ? null : regen.left > 0 || regen.reason ? regenIntro(regen.left, regen.reason) : null;
  const newSetSection = newSet ? <NewSetSection open={newSet.open} line={newSet.line} form={newSet.open ? regenerate : null} /> : null;
  const moreRegen = newSet ? null : regenerate;
  // Batch 55 step 5 (A7): ads made without a logo say where to add one (the brand card under More options), only while
  // new ads can be made. Never a link, never blocks.
  const hint = brandCard && regenerate ? profileHint({ logoUrl: brand.logoUrl }) : null;
  const hintNotice = hint ? <Calm live={false}>{hint.text}</Calm> : null;

  // ── The ads did not come out right ──
  if (screen.kind === "checks_failed") {
    return (
      <LiveActions>
        <ProblemScreen view={problemView(pack.checks, pack.route)} more={<MoreOptions pack={{ id: pack.id, version: pack.version }} voice={voiceVm(view.voice)} canChangeVoice={false} regenerate={moreRegen} regenIntro={intro} />} />
        {newSetSection}
      </LiveActions>
    );
  }

  // ── Making (the video is on its way), ready to look at, ready to use ──
  const adVms = ads.map((a) => {
    const av = view.adVoices;
    const mine = a.angle === "5b" || a.angle === "17" ? av?.[a.angle] : undefined;
    const theirs = a.angle === "5b" ? av?.["17"] : a.angle === "17" ? av?.["5b"] : undefined;
    return adViewModel(a, (path) => urls.get(path) ?? null, a.angle === "5b" ? view.video : null, pack.route === "leaddb" ? { route: "leaddb", stills: view.stills ?? null, ...(mine && (a.angle === "5b" || a.angle === "17") ? { voice: adVoiceVm(a.angle, mine, theirs?.key ?? null) } : {}) } : undefined);
  });
  const videoState = adVms.find((a) => a.video)?.video?.card.state ?? null;
  const stage = stageOf(screen.kind, videoState);
  if (stage !== "making" && stage !== "review" && stage !== "approved") return null;
  const voice = voiceVm(view.voice);
  const packRef = { id: pack.id, version: pack.version };
  return (
    <LiveActions>
      <GalleryScreen
        stage={stage}
        ads={adVms}
        pack={packRef}
        voice={voice}
        approval={approvalVm(view)}
        notice={screen.notice}
        figure={figureCallout(pack.figures)}
        {...(pack.route === "leaddb" ? { page: { name: brand.company, logoUrl: brand.logoUrl } } : {})}
        more={stage === "making" ? null : <MoreOptions pack={packRef} voice={voice} canChangeVoice={stage === "review"} hideVoice={pack.route === "leaddb"} regenerate={moreRegen} regenIntro={intro} />}
      />
      {stage === "making" ? null : newSetSection}
      {previewNotice}
      {hintNotice}
      {guard === "lost" ? <Calm live={false}>{SHEET_LOST_MESSAGE}</Calm> : null}
      {stage === "approved" || guard === "lost" ? (
        <ConnectSheet
          forms={adVms.map((a, i) =>
            // 2 Dec 2026: a lead database customer's form asks bedrooms and ends with a button to that ad's calculator link.
            pack.route === "leaddb" ? { id: a.id, title: a.heading, questions: questionsForCalculator(ads[i].leadForm), calculatorLink: ads[i].link } : { id: a.id, title: a.heading, questions: ads[i].leadForm },
          )}
        />
      ) : null}
      {stage === "approved" && elig.academyBuild ? <MarkLive markedAt={await adsMarkedLiveAt(ownerId)} /> : null}
      {stage === "approved" ? <YourAds ownerId={ownerId} ads={ads.map((a) => ({ id: a.id, ownerId: a.ownerId, code: a.code, angle: a.angle }))} /> : null}
    </LiveActions>
  );
}
