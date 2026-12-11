import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ownSiteOfUser } from "@/lib/websites/store-server";
import { WEBSITE_SETUP_PATH } from "../../leads/setup/website/steps";

export const metadata: Metadata = { title: "Your web address — Stayful Intelligence", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Academy Batch 5 Phase 3: "Use your own web address" in the academy lands here, signed in. A member whose website is
 * live goes to the setup page that shows the web address section (DomainSection: choose, add the DNS records, setting
 * up, live). Anyone else goes to /academy/website, which sets the build up or sends them where they are. No page of its
 * own: nothing here reads or writes anything but the signed-in owner's own site.
 */
export default async function AcademyDomainPage() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/academy/domain");

  const site = await ownSiteOfUser(user);
  if (site && site.mode === "site" && site.status === "live") redirect(WEBSITE_SETUP_PATH);
  redirect("/academy/website");
}
