import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { pageGuard } from "@/lib/ad-packs/admin-run";
import { loadAcademyBuildsAdmin } from "@/lib/academy-build/admin-server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Academy builds — Admin", robots: { index: false, follow: false } };

/**
 * Academy Batch 5: every academy member's website and ads build, most overdue first. Admin only: the same sign-in /
 * not-found pattern as the other admin pages. Read only. A member's name and email are shown to the admin; never a
 * lead, an address or any of the site's copy.
 */
export default async function AdminAcademyBuilds() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guard = pageGuard(user);
  if (guard === "login") redirect("/login?redirect=/admin/academy-builds");
  if (guard === "not_found") notFound();

  const data = await loadAcademyBuildsAdmin();

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Link href="/admin" className="text-sm text-primary hover:underline">← Admin</Link>
      <h1 className="mt-2 text-2xl font-bold text-foreground">Academy website and ads builds</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        One card for each academy member who started a build, the most overdue first. The aim is {data.targetDays} days from the start.
      </p>
      {!data.available ? <p className="mt-3 rounded-md bg-muted p-3 text-sm text-muted-foreground">The database is not connected here, so nothing can be shown.</p> : null}
      {data.readError ? <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{data.readError}</p> : null}
      {data.truncated ? <p className="mt-3 rounded-md bg-muted p-3 text-sm text-muted-foreground">Only the newest builds are shown.</p> : null}
      {data.available && !data.readError && data.rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No builds yet.</p> : null}
      <ul className="mt-4 space-y-3">
        {data.rows.map((r) => (
          <li key={r.ownerId} className="rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="font-semibold text-foreground">{r.member}</p>
              <p className={`text-sm ${r.overdueDays > 0 ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                {r.overdueDays > 0 ? `${r.overdueDays} day${r.overdueDays === 1 ? "" : "s"} overdue · ` : ""}
                {r.daysSince} day{r.daysSince === 1 ? "" : "s"} since the start
              </p>
            </div>
            {r.email ? <p className="text-sm text-muted-foreground break-all">{r.email}</p> : null}
            <dl className="mt-2 space-y-1 text-sm">
              <div><dt className="inline text-muted-foreground">Where it is: </dt><dd className="inline text-foreground">{r.stageLabel}</dd></div>
              <div><dt className="inline text-muted-foreground">Ads: </dt><dd className="inline text-foreground">{r.packLabel}</dd></div>
              {r.siteUrl ? <div><dt className="inline text-muted-foreground">Site: </dt><dd className="inline"><a href={r.siteUrl} className="text-primary hover:underline break-all">{r.siteUrl}</a></dd></div> : null}
            </dl>
            {r.problem ? <p className="mt-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive">{r.problem}</p> : null}
            {r.unlockSwitchedOff ? <p className="mt-2 rounded-md bg-muted p-2 text-sm text-foreground">The academy switched the unlock off after this site went live.</p> : null}
            {r.switchOffWarning ? <p className="mt-2 rounded-md bg-muted p-2 text-sm text-foreground">This site has been warned, or switched off, for not being used.</p> : null}
          </li>
        ))}
      </ul>
    </main>
  );
}
