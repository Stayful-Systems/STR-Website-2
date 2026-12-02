import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ownerIdOrNull } from "@/lib/leads/scope";
import { readSheetGuard } from "@/lib/ad-sheets/sheet-guard-server";
import { adsOpen } from "@/lib/ad-sheets/sheet-guard";
import { listPackForOwner } from "@/lib/ad-packs/generate-server";
import { createLiveStore } from "@/lib/ad-packs/store-server";
import { planZipFiles, zipStream, type ZipSource } from "@/lib/ad-packs/download";
import { adVmsOfView, buildReadme, folderOf, packVoiceLabel, README_NAME, ZIP_NAME } from "../review-copy";

/**
 * Batch 68 (Phase 2b): "Download everything" for a lead database customer: one zip of every picture and video of the ads
 * on screen, with a README.txt naming each file and its wording. Owner only, and the same rule as one download: an ad
 * that is not the owner's, or a video that is not ready, is never put in. Nothing is logged but an ad count on a failure.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BUCKET = "ad-packs";
const plain = (status: number) => new Response(status === 401 ? "Please sign in." : "Not found.", { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request): Promise<Response> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return plain(401);
  const ownerId = await ownerIdOrNull(user);
  if (!ownerId) return plain(404);
  // 2 Dec 2026: no files while a lead database customer's lead form sheet is not connected (sheet-guard.ts).
  if (!adsOpen(await readSheetGuard(ownerId))) return plain(403);

  const view = await listPackForOwner(ownerId);
  const wanted = new URL(request.url).searchParams.get("set");
  if (!view || !view.showAds || view.ads.length === 0 || wanted !== view.pack.id) return plain(404);

  const ads = adVmsOfView(view);
  const folders = ads.map((ad) => folderOf(ad));
  const plan = await planZipFiles(
    createLiveStore(),
    ownerId,
    ads.map((ad, i) => ({ id: ad.id, folder: folders[i], files: ad.downloads.flatMap((g) => g.files) })),
  );
  if (plan.length === 0) return plain(404);

  // Only what really went in is named in the README.
  const inZip = new Set(plan.map((p) => `${p.adId}/${p.fileName}`));
  const named = ads.map((ad) => ({ ...ad, downloads: ad.downloads.map((g) => ({ ...g, files: g.files.filter((f) => inZip.has(`${ad.id}/${f}`)) })).filter((g) => g.files.length > 0) }));
  const readme = buildReadme({
    company: view.ads[0]?.texts.brand?.company ?? "",
    ads: named.map((ad, i) => ({ ad, folder: folders[i], voiceLabel: packVoiceLabel(view) })),
  });

  const storage = createAdminClient().storage.from(BUCKET);
  const bytes = new TextEncoder().encode(readme);
  const sources: ZipSource[] = [
    { name: README_NAME, read: async () => bytes },
    ...plan.map((p): ZipSource => ({
      name: p.zipName,
      read: async () => {
        const { data, error } = await storage.download(p.path);
        if (error || !data) {
          console.error("[ad-packs] zip file unreadable");
          return null;
        }
        return new Uint8Array(await data.arrayBuffer());
      },
    })),
  ];
  return new Response(zipStream(sources), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${ZIP_NAME}"`,
      "Cache-Control": "no-store",
    },
  });
}
