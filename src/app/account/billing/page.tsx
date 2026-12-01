import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { teamOf } from "@/lib/team";
import { isAdminEmail } from "@/lib/admin";
import { getCreditSummary } from "@/lib/credit/summary";
import { usageHistory } from "@/lib/credit/history";
import { getPlan } from "@/lib/credit/plans";
import { cardSummary } from "@/lib/stripe/customer";
import { stripeConfigured } from "@/lib/stripe/client";
import { WELCOME_WITHHELD_COPY } from "@/lib/credit/welcome";
import { getBillingSettings } from "@/lib/credit/unit-costs";
import { isPackAccount } from "@/lib/lifecycle/settings";
import { recordPackShown, starterPackStateFor } from "@/lib/starter-pack/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BillingClient } from "./BillingClient";
import { packStateForPayer } from "@/lib/credit/pack-server";
import { bonusLineFor } from "@/lib/credit/pack-rules";

export const metadata: Metadata = {
  title: "Billing & usage — Stayful Intelligence",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ topup?: string; subscribed?: string }> }) {
  const params = await searchParams;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/account/billing");
  // A team member's plan and billing are the owner's to manage.
  if ((await teamOf(user.id)).role === "member") redirect("/account/team");

  const { data: profile } = await supabase
    .from("profiles")
    .select("plan_code, stripe_subscription_status, stripe_default_payment_method_id, current_period_end, cancel_at_period_end, auto_topup_amount_pence, auto_topup_threshold_pence, referral_code, welcome_withheld_reason, created_at")
    .eq("id", user.id)
    .single();
  if (!profile) redirect("/upgrade");

  const admin = isAdminEmail(user.email);
  const [summary, history, plan, card, pack, settings, packState] = await Promise.all([
    getCreditSummary(user.id),
    usageHistory(user.id, { limit: 40 }).catch(() => ({ items: [], nextCursor: null })),
    getPlan(profile.plan_code),
    cardSummary(profile.stripe_default_payment_method_id ?? null),
    starterPackStateFor(user.id),
    getBillingSettings(),
    packStateForPayer(user.id),
  ]);
  // Batch 69: a member with ad reports gets one link to update the card they pay for them with.
  const { count: adReportRows } = await createAdminClient().from("ad_report_accounts").select("owner_id", { count: "exact", head: true }).eq("owner_id", user.id);
  // Batch 29: how much of the balance is the starter pack's bonus, and when it expires.
  const bonusLine = bonusLineFor(packState);
  // Batch 21 (B24): a pack-era account was never due the welcome credit, so it
  // is not told that credit was withheld (its one claim is the pack's).
  const packAccount = isPackAccount(profile.created_at as string | null, settings.lifecycle);
  // Batch 20: the starter pack line on "Pay as you go", for a new member who can still buy it.
  const packLine = !plan && pack.offer.eligible;
  if (packLine) recordPackShown(user.id, "account");

  return (
    <BillingClient
      admin={admin}
      email={user.email ?? null}
      summary={summary}
      plan={plan ? { code: plan.code, name: plan.name, pricePence: plan.pricePence, interval: plan.interval, monthlyCreditPence: plan.monthlyCreditPence } : null}
      subscription={{ status: profile.stripe_subscription_status ?? null, periodEnd: profile.current_period_end ?? null, cancelAtPeriodEnd: Boolean(profile.cancel_at_period_end) }}
      card={card}
      stripeReady={stripeConfigured()}
      initialHistory={history}
      welcomeWithheld={!packAccount && profile.welcome_withheld_reason ? (WELCOME_WITHHELD_COPY[profile.welcome_withheld_reason] ?? null) : null}
      justToppedUp={params.topup === "1"}
      justSubscribed={params.subscribed === "1"}
      pack={packLine ? pack.copy : null}
      packBought={!pack.offer.eligible && pack.offer.reason === "bought"}
      bonusLine={bonusLine}
      hasAdReports={(adReportRows ?? 0) > 0}
    />
  );
}
