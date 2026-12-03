import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { feedAccess } from "@/lib/member-feeds/access";
import { listFeeds } from "@/lib/member-feeds/store";
import { filtersToSearchParams, summariseFilters } from "@/lib/member-feeds/filters";
import { FeedsManager } from "./FeedsManager";

export const metadata: Metadata = { title: "My deal feeds — Stayful Intelligence", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const NOT_ACTIVE = {
  paused: "Your academy membership is paused, so your saved feeds are hidden for now. They will come back when your membership is active again.",
  none: "Custom deal feeds are for Stayful Academy members.",
} as const;

/** My deal feeds. Hidden, never deleted, when the academy membership is not active. */
export default async function FeedsPage() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/deals/feeds");

  const access = await feedAccess(user.id);
  if (access !== "active") {
    return (
      <main className="min-h-screen bg-background">
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          <h1 className="text-2xl font-bold text-foreground">My deal feeds</h1>
          <p className="mt-3 text-base text-muted-foreground">{NOT_ACTIVE[access]}</p>
          <Link href="/deals" className="mt-4 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-base font-semibold text-primary-foreground hover:opacity-90">See all deals</Link>
        </div>
      </main>
    );
  }

  const feeds = await listFeeds(user.id);
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-bold text-foreground">My deal feeds</h1>
        <p className="mb-4 mt-1 text-base text-muted-foreground">Save up to 3 searches and open each one with a tap.</p>
        <FeedsManager
          feeds={feeds.map((f) => ({ id: f.id, name: f.name, summary: summariseFilters(f.filters), filters: f.filters, search: filtersToSearchParams(f.filters) }))}
        />
      </div>
    </main>
  );
}
