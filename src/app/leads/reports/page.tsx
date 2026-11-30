import type { Metadata } from "next";
import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { leadScopeOrPaused } from "@/lib/leads/scope";
import { logActivity } from "@/lib/activity/log";
import { ukDay } from "@/lib/activity/week";
import { groupByMonth, pageHref, parseReportsQuery } from "@/lib/reports-store/params";
import { listReports } from "@/lib/reports-store/query-server";
import { ReportsList } from "./ReportsList";

export const metadata: Metadata = {
  title: "Reports — Stayful Intelligence",
  robots: { index: false, follow: false },
};

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = parseReportsQuery(await searchParams);

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const scope = await leadScopeOrPaused(user);
  if (scope === "paused") return null;

  try {
    logActivity(user.id, "reports_tab_opened", { dedupeKey: `reports_tab_opened:${ukDay(new Date())}` });
  } catch {
    // Never blocks the page.
  }

  let data: Awaited<ReturnType<typeof listReports>> | null = null;
  try {
    data = await listReports(scope.ownerId, query);
  } catch {
    data = null;
  }

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-4 pb-24 sm:px-6">
        <div className="mb-4">
          <h1 className="text-2xl font-bold text-foreground">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every report your funnel, website and ads have made. Downloading never costs anything.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Leads without an ad tag are charged from your credit at your usual funnel price. Poor-data reports are free.
          </p>
        </div>

        <form method="get" action="/leads/reports" className="mb-6 flex flex-wrap items-center gap-2">
          <input
            type="search"
            name="q"
            defaultValue={query.q}
            placeholder="Search by address"
            aria-label="Search by address"
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm"
          />
          <select
            name="sort"
            defaultValue={query.sort}
            aria-label="Sort by"
            className="rounded-md border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="address">Address A–Z</option>
            <option value="cost">Cost</option>
          </select>
          <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
            Search
          </button>
        </form>

        {!data ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center">
            <p className="text-sm text-foreground">We couldn&apos;t load your reports. Try again in a minute.</p>
          </div>
        ) : data.rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center">
            <p className="text-sm font-medium text-foreground">{query.q ? "No reports match that search." : "No reports yet."}</p>
          </div>
        ) : (
          <>
            <ReportsList groups={groupByMonth(data.rows)} q={query.q} />
            {data.pageCount > 1 && (
              <nav className="mt-6 flex items-center justify-between text-sm" aria-label="Pages">
                {query.page > 1 ? (
                  <Link href={pageHref({ ...query, page: query.page - 1 })} className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-muted">
                    Previous
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-muted-foreground">Page {query.page} of {data.pageCount}</span>
                {query.page < data.pageCount ? (
                  <Link href={pageHref({ ...query, page: query.page + 1 })} className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-muted">
                    Next
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </>
        )}
      </div>
    </main>
  );
}
