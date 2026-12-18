"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatGbp } from "@/lib/credit/client";
import type { BillingSettings } from "@/lib/credit/unit-costs";
import type { DealChargeSettings } from "@/lib/deal-charges/settings";
import { createPromoCodeAction, grantAdjustmentAction, reseedUnitCostsAction, toggleCodeAction, updateAgentFinderButtonAction, updateBriefingsAction, updateDealChargesAction, updateDealPricingAction, updateRatesAction, updateUnitCostAction, type ActionState } from "./actions";

interface Row {
  provider: string;
  unit: string;
  label: string;
  unitCostPence: number;
  markup: number;
  notes: string | null;
  stat: { calls: number; rawPence: number; chargedPence: number } | null;
}

interface Code {
  code: string;
  kind: string;
  amountPence: number;
  maxRedemptions: number | null;
  redeemedCount: number;
  expiresAt: string | null;
  active: boolean;
  createdBy: string | null;
  referral: boolean;
}

const idle: ActionState = { ok: true, message: "" };

function Msg({ s }: { s: ActionState }) {
  if (!s.message) return null;
  return <p className={`text-xs ${s.ok ? "text-primary" : "text-destructive"}`}>{s.message}</p>;
}

function CostRow({ r }: { r: Row }) {
  const [state, action, pending] = useActionState(updateUnitCostAction, idle);
  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-2">
        <div className="font-medium text-foreground">{r.label}</div>
        <div className="text-xs text-muted-foreground">{r.provider}:{r.unit}</div>
        <Msg s={state} />
      </td>
      <td className="px-3 py-2" colSpan={3}>
        <form action={action} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="provider" value={r.provider} />
          <input type="hidden" name="unit" value={r.unit} />
          <label className="text-xs text-muted-foreground">cost p</label>
          <Input name="unit_cost_pence" defaultValue={r.unitCostPence} type="number" step="any" min={0} className="h-7 w-28 text-xs" />
          <label className="text-xs text-muted-foreground">×</label>
          <Input name="markup" defaultValue={r.markup} type="number" step="0.1" min={0.1} className="h-7 w-16 text-xs" />
          <span className="text-xs text-muted-foreground">= {formatGbp(r.unitCostPence * r.markup)}</span>
          <Input name="notes" defaultValue={r.notes ?? ""} placeholder="notes" className="h-7 w-48 text-xs" />
          <Button type="submit" size="xs" disabled={pending}>Save</Button>
        </form>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right text-xs text-muted-foreground">
        {r.stat ? (
          <>
            {r.stat.calls} · cost {formatGbp(r.stat.rawPence)} · charged {formatGbp(r.stat.chargedPence)}
          </>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}

export interface PricingGuards {
  /** What a full analysis can cost us at worst, raw pence, at today's unit costs. */
  ceilingRawPence: number;
  ceilingRawPmiPence: number;
  /** The earliest new-pricing date that gives every member 14 days' notice (YYYY-MM-DD). */
  earliestDate: string;
}

function DealPricingForm({ settings, guards }: { settings: BillingSettings; guards: PricingGuards }) {
  const [state, action, pending] = useActionState(updateDealPricingAction, idle);
  const p = settings.dealPricing;
  const field = (name: string, label: string, value: number, step = "1") => (
    <label key={name} className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input name={name} defaultValue={value} type="number" step={step} min={0} className="h-8 w-28" />
    </label>
  );
  return (
    <>
      <h2 className="mt-8 mb-2 text-lg font-semibold text-foreground">Deal prices</h2>
      <form action={action} className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          {field("full_analysis_pence", "Full analysis (p)", p.fullAnalysisPence)}
          {field("pmi_addon_pence", "PMI add-on (p)", p.pmiAddonPence)}
          {field("todays_5_daily_pence", "Daily deals a day (p)", p.todays5DailyPence)}
          {field("analysis_reuse_days", "Reuse analyses (days)", p.analysisReuseDays)}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {field("plan_starter", "Starter credit (p)", p.planCreditPence.starter ?? 1900)}
          {field("plan_pro", "Pro credit (p)", p.planCreditPence.pro ?? 3999)}
          {field("plan_scale", "Scale credit (p)", p.planCreditPence.scale ?? 9900)}
          {field("plan_pro_annual", "Pro annual credit a month (p)", p.planCreditPence.pro_annual ?? 3000)}
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            New plan credit and daily deals from
            <Input name="new_pricing_from" type="date" defaultValue={p.newPricingPlanned ? p.newPricingPlanned.slice(0, 10) : ""} className="h-8 w-40" />
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {field("range_high", "Range ± high conf. %", p.profitRangePct.high, "0.5")}
          {field("range_medium", "Range ± medium %", p.profitRangePct.medium, "0.5")}
          {field("range_low", "Range ± low %", p.profitRangePct.low, "0.5")}
          <Button type="submit" size="sm" disabled={pending}>Save deal prices</Button>
        </div>
        <Msg s={state} />
      </form>
      <p className="mt-2 text-xs text-muted-foreground">
        All in base pence (what a member on a plan pays; top-up credit pays {settings.spendRates.topup}× that). A full analysis can cost us up to {guards.ceilingRawPence.toFixed(1)}p raw ({guards.ceilingRawPmiPence.toFixed(1)}p with the second opinion), so neither price can be set below that. Plan credit and daily deals change on the date above: plans at each subscriber&apos;s first renewal on or after it, annual plans at their next annual renewal. Leave it blank to keep today&apos;s plan credit and pick prices. Earliest allowed: {guards.earliestDate}, 14 days after the members&apos; notice.
      </p>
    </>
  );
}

/** Academy Batch 17: card per deal use. The switch moves deals and the analyser from credit to card, so it carries a warning. */
function DealChargesForm({ s }: { s: DealChargeSettings }) {
  const [state, action, pending] = useActionState(updateDealChargesAction, idle);
  return (
    <>
      <h2 className="mt-8 mb-2 text-lg font-semibold text-foreground">Deal charges (£ per deal use)</h2>
      <form action={action} className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
        <p className="rounded-md bg-muted p-3 text-foreground">
          Warning: switching this on moves opening a deal and the analyser from credit to a card charge, for every member, at once. Switch it on only after the Stripe test run is signed off. The API and MCP analyser stay on credit.{" "}
          <a href="/admin/deal-charges" className="text-primary hover:underline">See the charges</a>
        </p>
        <label className="flex min-h-11 items-center gap-2 text-foreground">
          <input type="checkbox" name="enabled" defaultChecked={s.enabled} className="h-5 w-5" /> Charge a card for each deal use
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Price before VAT (£)
            <Input name="net_pounds" type="number" step="0.01" min={0.5} max={1000} defaultValue={(s.netPence / 100).toFixed(2)} className="h-11 w-32 text-base" />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-foreground">
            <input type="checkbox" name="vat_on" defaultChecked={s.vatOn} className="h-5 w-5" /> Add VAT
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">VAT rate (%)
            <Input name="vat_pct" type="number" step="0.5" min={0} max={100} defaultValue={s.vatPct} className="h-11 w-24 text-base" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Default deals a member a day
            <Input name="daily_cap" type="number" step="1" min={0} max={1000} defaultValue={s.dailyCap} className="h-11 w-32 text-base" />
          </label>
        </div>
        <Button type="submit" className="min-h-11" disabled={pending}>Save deal charges</Button>
        <Msg s={state} />
      </form>
    </>
  );
}

/** Batch 23b: AI morning briefings on or off (billing_settings.briefings_enabled); Review R3: the most one may cost (briefing_ceiling_pence). */
function BriefingsSwitch({ enabled, ceilingPence }: { enabled: boolean; ceilingPence: number }) {
  const [state, action, pending] = useActionState(updateBriefingsAction, idle);
  return (
    <form action={action} className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" name="briefings_enabled" defaultChecked={enabled} />
        AI briefings on
      </label>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        Most a briefing may cost (base p)
        <Input name="briefing_ceiling_pence" type="number" step="0.1" min={0.1} max={100} defaultValue={ceilingPence} className="h-8 w-24" />
      </label>
      <span className="text-xs text-muted-foreground">Off: every member with credit gets the template opener, and nothing is charged. A briefing estimated over the ceiling gets the template; a written one is never charged past it.</span>
      <Button type="submit" size="sm" disabled={pending}>Save</Button>
      <Msg s={state} />
    </form>
  );
}

/** Batch 25: the "Find letting agents here" button (billing_settings.academy_agent_finder_button). */
function AgentFinderSwitch({ enabled }: { enabled: boolean }) {
  const [state, action, pending] = useActionState(updateAgentFinderButtonAction, idle);
  return (
    <form action={action} className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" name="academy_agent_finder_button" defaultChecked={enabled} />
        Find letting agents button on
      </label>
      <span className="text-xs text-muted-foreground">Shows on Market Explorer area and district pages for full Stayful Academy members only, linking to the academy letting-agent finder. Off: Market Explorer looks as before for everyone.</span>
      <Button type="submit" size="sm" disabled={pending}>Save</Button>
      <Msg s={state} />
    </form>
  );
}

export function BillingAdminClient({ rows, settings, guards, codes, adjNonce, dealCharge }: { rows: Row[]; settings: BillingSettings; guards: PricingGuards; dealCharge: DealChargeSettings; codes: Code[]; /** Batch 21 (B37): keys the adjustment grant; the page renders a new one after each save. */ adjNonce: string }) {
  const [rates, ratesAction, ratesPending] = useActionState(updateRatesAction, idle);
  const [adj, adjAction, adjPending] = useActionState(grantAdjustmentAction, idle);
  const [promo, promoAction, promoPending] = useActionState(createPromoCodeAction, idle);
  const [reseed, setReseed] = useState<ActionState>(idle);
  const [toggling, startToggle] = useTransition();

  return (
    <>
      <h2 className="mt-8 mb-2 text-lg font-semibold text-foreground">Rates</h2>
      <form action={ratesAction} className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4 text-sm">
        {[
          ["base_markup", "Base markup ×", settings.baseMarkup, "0.1"],
          ["rate_plan", "Plan spend rate", settings.spendRates.plan, "0.05"],
          ["rate_welcome", "Welcome spend rate", settings.spendRates.welcome, "0.05"],
          ["rate_topup", "Top-up spend rate", settings.spendRates.topup, "0.05"],
          ["rate_adjustment", "Promo/adjust spend rate", settings.spendRates.adjustment, "0.05"],
          ["welcome_grant_pence", "Welcome credit (p)", settings.welcomeGrantPence, "1"],
          ["low_balance_ratio", "Low-balance ratio", settings.lowBalanceRatio, "0.05"],
          ["referral_pence", "Referral reward (p)", settings.referralPence, "1"],
          ["profile_complete_pence", "Profile credit (p)", settings.profileCompletePence, "1"],
          ["profile_credit_min_real_pct", "Profile credit: real answers needed (%)", settings.profileCreditMinRealPct, "1"],
        ].map(([name, label, value, step]) => (
          <label key={String(name)} className="flex flex-col gap-1 text-xs text-muted-foreground">
            {label}
            <Input name={String(name)} defaultValue={Number(value)} type="number" step={String(step)} min={0} className="h-8 w-28" />
          </label>
        ))}
        <Button type="submit" size="sm" disabled={ratesPending}>Save rates</Button>
        <Msg s={rates} />
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Base markup is the default for new unit rows; each row&apos;s own multiplier below is what is charged. Spend rates apply to grants created after the change.</p>

      <DealPricingForm settings={settings} guards={guards} />

      <DealChargesForm s={dealCharge} />

      <BriefingsSwitch enabled={settings.briefingsEnabled} ceilingPence={settings.briefingCeilingPence} />

      <AgentFinderSwitch enabled={settings.agentFinderButton} />

      <div className="mt-8 mb-2 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">Unit costs</h2>
        <form
          action={async () => {
            setReseed(await reseedUnitCostsAction());
          }}
        >
          <Button type="submit" size="sm" variant="outline">Re-seed missing rows</Button>
          <Msg s={reseed} />
        </form>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Unit</th>
              <th className="px-3 py-2 font-medium" colSpan={3}>Our cost × markup = charge (base pence)</th>
              <th className="px-3 py-2 text-right font-medium">Last 7 days</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <CostRow key={`${r.provider}:${r.unit}`} r={r} />
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-base font-semibold text-foreground">Manual adjustment</h2>
          <p className="mt-1 text-xs text-muted-foreground">Add (or remove, with a negative amount) credit on an account. Spent at the adjustment rate.</p>
          <form action={adjAction} className="mt-3 flex flex-wrap items-center gap-2">
            <input type="hidden" name="nonce" value={adjNonce} />
            <Input name="email" placeholder="member@email" className="h-8 w-56" required />
            <Input name="pence" type="number" placeholder="pence, e.g. 500" className="h-8 w-32" required />
            <Input name="note" placeholder="reason" className="h-8 w-48" />
            <Button type="submit" size="sm" disabled={adjPending}>Apply</Button>
          </form>
          <Msg s={adj} />
        </section>
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-base font-semibold text-foreground">New promo code</h2>
          <p className="mt-1 text-xs text-muted-foreground">e.g. WEBINAR10 = £10 for the first 100 redemptions.</p>
          <form action={promoAction} className="mt-3 flex flex-wrap items-center gap-2">
            <Input name="code" placeholder="CODE" className="h-8 w-36 uppercase" required />
            <Input name="pence" type="number" placeholder="pence" className="h-8 w-28" required />
            <Input name="max" type="number" placeholder="max uses" className="h-8 w-28" />
            <Input name="expires" type="date" className="h-8 w-40" />
            <Button type="submit" size="sm" disabled={promoPending}>Create</Button>
          </form>
          <Msg s={promo} />
        </section>
      </div>

      <h2 className="mt-8 mb-2 text-lg font-semibold text-foreground">Codes</h2>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Code</th>
              <th className="px-3 py-2 font-medium">Kind</th>
              <th className="px-3 py-2 font-medium">Amount</th>
              <th className="px-3 py-2 font-medium">Used</th>
              <th className="px-3 py-2 font-medium">Expires</th>
              <th className="px-3 py-2 font-medium">By</th>
              <th className="px-3 py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {codes.length === 0 ? (
              <tr><td className="px-3 py-2 text-muted-foreground" colSpan={7}>No codes yet.</td></tr>
            ) : (
              codes.map((c) => (
                <tr key={c.code} className="border-t border-border">
                  <td className="px-3 py-2 font-mono">{c.code}</td>
                  <td className="px-3 py-2">{c.referral ? "referral" : c.kind}</td>
                  <td className="px-3 py-2">{formatGbp(c.amountPence)}</td>
                  <td className="px-3 py-2">{c.redeemedCount}{c.maxRedemptions ? ` / ${c.maxRedemptions}` : ""}</td>
                  <td className="px-3 py-2 text-muted-foreground">{c.expiresAt ? new Date(c.expiresAt).toLocaleDateString("en-GB") : "—"}</td>
                  <td className="px-3 py-2 text-muted-foreground">{c.createdBy ?? "—"}</td>
                  <td className="px-3 py-2 text-right">
                    <Button type="button" size="xs" variant="ghost" disabled={toggling} onClick={() => startToggle(async () => { await toggleCodeAction(c.code, !c.active); })}>
                      {c.active ? "Disable" : "Enable"}
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
