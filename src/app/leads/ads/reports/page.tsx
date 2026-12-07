import type { Metadata } from "next";
import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ownerIdOrNull } from "@/lib/leads/scope";
import { ownsAnyFunnel } from "@/lib/funnels/ownership";
import { isPaid } from "@/lib/access";
import { cardSummary } from "@/lib/stripe/customer";
import { getAdReportStatus } from "@/lib/ad-reports/consume-server";
import { readAdReportSettings } from "@/lib/ad-reports/settings-server";
import { cardLine, NOT_OWNER_LINE, statusLines, UPGRADE_LINE, WHAT_IT_IS } from "@/lib/ad-reports/screen";
import { AdReportsPanel } from "./AdReportsPanel";

export const metadata: Metadata = { title: "Ad reports — Stayful Intelligence", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const PROFILE_COLS =
  "plan, plan_code, plan_source, reports_run, stripe_subscription_id, stripe_subscription_status, subscription_paused_from, subscription_paused_until, subscription_cancel_at, stripe_default_payment_method_id";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6">
      <p className="mb-4 text-sm"><Link href="/leads/ads" className="text-primary hover:underline">Back to your ads</Link></p>
      <h1 className="text-xl font-bold text-foreground">Ad reports</h1>
      {children}
    </main>
  );
}

export default async function AdReportsPage({ searchParams }: { searchParams: Promise<{ card?: string }> }) {
  const params = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const ownerId = await ownerIdOrNull(user);
  if (!ownerId) return <Shell><p className="mt-3 text-sm text-muted-foreground">{NOT_OWNER_LINE}</p></Shell>;
  if (!(await ownsAnyFunnel(ownerId))) return <Shell><p className="mt-3 text-sm text-muted-foreground">Ad reports are for accounts with a funnel.</p></Shell>;

  const { data: profile } = await supabase.from("profiles").select(PROFILE_COLS).eq("id", ownerId).maybeSingle();
  const paid = profile ? isPaid(profile as unknown as Parameters<typeof isPaid>[0]) : false;

  if (!paid) {
    return (
      <Shell>
        <p className="mt-3 text-sm text-muted-foreground">{WHAT_IT_IS}</p>
        <div className="mt-6 rounded-lg border border-border bg-muted/40 p-4">
          <p className="text-sm text-foreground">{UPGRADE_LINE}</p>
          <Link href="/upgrade" className="mt-3 inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">See plans</Link>
        </div>
      </Shell>
    );
  }

  const [status, settings, card] = await Promise.all([
    getAdReportStatus(ownerId),
    readAdReportSettings(),
    cardSummary((profile as { stripe_default_payment_method_id?: string | null } | null)?.stripe_default_payment_method_id ?? null),
  ]);
  const lines = statusLines(status, settings);
  return (
    <Shell>
      <AdReportsPanel
        what={WHAT_IT_IS}
        cardText={cardLine(card)}
        hasCard={card !== null}
        switchedOn={status.switchedOn}
        priceLine={status.priceLine}
        size={status.size}
        lines={lines}
        banner={params.card === "done" ? "Card saved" : params.card === "cancel" ? "Card not saved" : null}
      />
    </Shell>
  );
}
