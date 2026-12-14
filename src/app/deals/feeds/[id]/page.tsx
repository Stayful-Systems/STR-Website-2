import type { Metadata } from "next";
import { readDealChargeSettings } from "@/lib/deal-charges/settings-server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { payerFor } from "@/lib/team";
import { isAdminEmail } from "@/lib/admin";
import { getBillingSettings } from "@/lib/credit/unit-costs";
import { btlLookerFor } from "@/lib/btl/view";
import { listDeals, recordShown, photoUrlFor, openedDealIds, countDeals } from "@/lib/marketplace/queries";
import { earlyAccessFor } from "@/lib/marketplace/early-access";
import { reactionsFor } from "@/lib/marketplace/reactions-server";
import { dealVisibilityFor } from "@/lib/marketplace/tier";
import { cardViewsFor } from "@/lib/marketplace/card-state";
import { cashBuyerOf } from "@/lib/marketplace/most-you-can-pay";
import { parseMarketGoals } from "@/lib/market/goals";
import { getAreaCardsWithin } from "@/lib/market/cached";
import { profilesFor } from "@/lib/profiles/server";
import { tailoringForMember } from "@/lib/tailoring/server";
import { withTailoring } from "@/lib/tailoring/numbers";
import { emailedDealDates } from "@/lib/home/server";
import { feedAccess } from "@/lib/member-feeds/access";
import { getFeed } from "@/lib/member-feeds/store";
import { summariseFilters } from "@/lib/member-feeds/filters";
import { feedToDealFilters, isNewSince, markOpened } from "@/lib/member-feeds/view";
import { openFromFeedAction } from "./actions";
import { NOT_ACTIVE } from "../not-active";
import { DealCard } from "../../_components/DealCard";
import { ShareDealButton } from "../../_components/ShareDealButton";
import { Pagination } from "../../_components/Pagination";

export const metadata: Metadata = { title: "My deal feed — Stayful Intelligence", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** How long the page waits for the market snapshot for the cards' area figures; the same wait /deals uses. */
const AREA_WAIT_MS = 2_000;

/**
 * One saved feed: the live Deal Feed with the member's filters applied. It runs
 * the same listDeals / countDeals / cardViewsFor path and the same DealCard as
 * /deals (every deal, not the profile-narrowed list), so it shows nothing the
 * main feed would not, and an already-unlocked deal says "Opened" and is never
 * charged twice. Owner only.
 */
export default async function FeedPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const raw = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?redirect=/deals/feeds/${encodeURIComponent(id)}`);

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

  const feed = await getFeed(user.id, id);
  if (!feed) notFound();
  const previousOpenedAt = await markOpened(user.id, feed.id);

  const filters = feedToDealFilters(feed.filters, raw);
  const now = new Date();
  const adminUser = isAdminEmail(user.email);
  const [visibility, { data: profile }] = await Promise.all([dealVisibilityFor(user.id, adminUser), supabase.from("profiles").select("market_goals, about_you").eq("id", user.id).maybeSingle()]);
  const goals = parseMarketGoals(profile?.market_goals);
  const snapshotReady = getAreaCardsWithin(AREA_WAIT_MS);
  const answersReady = Promise.all([supabase.from("saved_areas").select("postcode_area").eq("user_id", user.id), profilesFor(user.id)]).then(async ([savedRes, savedProfiles]) => {
    const savedAreas = ((savedRes.data ?? []) as { postcode_area: string }[]).map((r) => r.postcode_area);
    const active = savedProfiles.readable ? savedProfiles.active : null;
    return { savedAreas, tailoring: await tailoringForMember(user.id, active, goals, savedAreas, now) };
  });
  const [page, total, settings, { savedAreas, tailoring }, snapshot] = await Promise.all([
    listDeals(filters, visibility, { userId: user.id }),
    countDeals(filters, visibility, { userId: user.id }),
    getBillingSettings(),
    answersReady,
    snapshotReady,
  ]);
  // Academy Batch 17: deal charges on: cards send the member to the deal page's confirm sheet.
  const chargeOn = (await readDealChargeSettings()).enabled;
  const ids = page.cards.map((c) => c.id);
  const [opened, reactions, baseViews, emailed] = await Promise.all([
    openedDealIds((await payerFor(user.id)).payerId, ids),
    reactionsFor(user.id, ids),
    cardViewsFor({ supabase, userId: user.id, adminUser, cards: page.cards, finance: goals?.finance ?? null, cashBuyer: cashBuyerOf(goals), btl: btlLookerFor(goals, savedAreas, tailoring?.about ?? null), tailoring }),
    emailedDealDates(user.id, ids),
  ]);
  const views = withTailoring(baseViews, page.cards, tailoring, snapshot, now);
  after(() => recordShown(ids));
  const matching = total ?? page.total;

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="mb-5">
          <h1 className="break-words text-2xl font-bold text-foreground">{feed.name}</h1>
          <p className="mt-1 break-words text-base text-muted-foreground">{summariseFilters(feed.filters)}</p>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-base">
            <span className="font-medium text-foreground">{matching.toLocaleString("en-GB")} {matching === 1 ? "deal matches" : "deals match"}</span>
            <Link href="/deals/feeds" className="inline-flex min-h-11 items-center font-medium text-foreground underline-offset-4 hover:underline">Edit feed</Link>
          </p>
        </div>

        {page.cards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-8 text-center">
            <p className="text-base font-medium text-foreground">No deals match yet. Try widening the area or lowering the minimum profit.</p>
            <Link href="/deals/feeds" className="mt-3 inline-flex min-h-11 items-center rounded-md border border-border px-4 text-base font-medium hover:bg-muted">Edit feed</Link>
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {page.cards.map((card) => (
              <DealCard chargeOn={chargeOn} key={card.id} card={card} photoUrl={photoUrlFor(card, now)} ladder={settings.dealOpenLadder} now={now} opened={opened.has(card.id)} reaction={reactions.get(card.id) ?? null} earlyAccess={visibility.tier === "paid" ? earlyAccessFor(card.live_since, settings.freeDealDelayHours, now) : null} share={<ShareDealButton dealId={card.id} />} view={views.get(card.id)} emailedOn={emailed.get(card.id) ?? null} isNew={isNewSince(card.first_seen_at, previousOpenedAt)} openAction={openFromFeedAction.bind(null, feed.id)} />
            ))}
          </ul>
        )}
        <Pagination filters={{ ...filters, page: page.page }} total={page.total} pages={page.pages} basePath={`/deals/feeds/${feed.id}`} />
      </div>
    </main>
  );
}
