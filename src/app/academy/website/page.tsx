import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runEnsure } from "@/lib/academy-build/ensure-server";
import { PROBLEM_TEXT, landingFor, type ProblemCode } from "@/lib/academy-build/ensure";
import { missingForCopy } from "../../leads/setup/website/steps";

export const metadata: Metadata = { title: "Your website — Stayful Intelligence", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const EXTRA: Record<"not_linked" | "unavailable", { title: string; body: string }> = {
  not_linked: { title: "Open this from the academy", body: "We could not match you to an academy account. Open your website from the academy, and you will land here signed in." },
  unavailable: { title: "We could not do that just now", body: "Please try again in a minute." },
};

/**
 * Academy Batch 5: where an academy member lands from "Your Website & Ads". Signed in only. Sets the build up
 * (signup path, website row, build row: ensure-server.ts), then sends the member on: details missing to step 1,
 * a preview to step 5, a live site to the ads, a problem to a plain notice.
 */
export default async function AcademyWebsitePage() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/academy/website");

  const r = await runEnsure(user);
  if (r.ok) {
    const landing = landingFor({ problemCode: null, siteStatus: r.site.status, detailsMissing: missingForCopy(r.site.settings).length > 0 });
    if (landing.kind === "redirect") redirect(landing.to);
  }
  const text = r.ok ? PROBLEM_TEXT.invite_failed : r.problem === "not_linked" || r.problem === "unavailable" ? EXTRA[r.problem] : PROBLEM_TEXT[r.problem as ProblemCode];
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-foreground">{text.title}</h1>
        <p className="mt-3 text-sm text-muted-foreground">{text.body}</p>
        <Link href="/leads" className="mt-6 inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
          Go to Leads
        </Link>
      </div>
    </main>
  );
}
