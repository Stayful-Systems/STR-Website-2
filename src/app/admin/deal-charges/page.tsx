import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { pageGuard } from "@/lib/ad-packs/admin-run";
import { loadCaps, loadDealChargesAdmin, LIST_LIMIT } from "@/lib/deal-charges/admin-server";
import { ALL_STATUSES, amountLine, canRefund, failureLabel, gbp, statusLabel, stripePaymentUrl, type MonthTotals } from "@/lib/deal-charges/admin";
import { CapForm, RefundButton } from "./DealChargeForms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Deal charges — Admin", robots: { index: false, follow: false } };

const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Europe/London" });
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

function Totals({ t, title }: { t: MonthTotals; title: string }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Charged</dt><dd className="text-right text-foreground">{t.count}</dd>
        <dt className="text-muted-foreground">Gross</dt><dd className="text-right text-foreground">{gbp(t.grossPence)}</dd>
        <dt className="text-muted-foreground">Refunded</dt><dd className="text-right text-foreground">{gbp(t.refundedPence)}</dd>
        <dt className="text-muted-foreground">Net (after refunds)</dt><dd className="text-right text-foreground">{gbp(t.netPence)}</dd>
        <dt className="text-muted-foreground">VAT collected</dt><dd className="text-right text-foreground">{gbp(t.vatPence)}</dd>
      </dl>
    </section>
  );
}

/**
 * Academy Batch 17: every card charge for a deal use or an analyser run. Admins only (the same sign-in / not-found
 * guard as the other admin pages). Member names and emails are shown to the admin; never a landlord or a lead.
 */
export default async function AdminDealCharges({ searchParams }: { searchParams: Promise<{ month?: string; status?: string }> }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const guard = pageGuard(user);
  if (guard === "login") redirect("/login?redirect=/admin/deal-charges");
  if (guard === "not_found") notFound();

  const sp = await searchParams;
  const [data, caps] = await Promise.all([loadDealChargesAdmin({ month: sp.month, status: sp.status }), loadCaps()]);
  const [thisKey, lastKey] = data.months;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Link href="/admin" className="inline-flex min-h-11 items-center text-sm text-primary hover:underline">← Admin</Link>
      <h1 className="mt-1 text-2xl font-bold text-foreground">Deal charges</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Card charges for opening a deal with its full report, and for analyser runs. {data.settings.enabled ? "Card billing is ON." : "Card billing is OFF: deals and the analyser are still paid from credit."}{" "}
        <Link href="/admin/billing" className="text-primary hover:underline">Change the price and switch</Link>
      </p>
      {!data.available ? <p className="mt-3 rounded-md bg-muted p-3 text-sm text-muted-foreground">The database is not connected here, so nothing can be shown.</p> : null}
      {data.readError ? <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{data.readError}</p> : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Totals t={data.thisMonth} title={`This month (${monthName(thisKey)})`} />
        <Totals t={data.lastMonth} title={`Last month (${monthName(lastKey)})`} />
      </div>

      <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
        <label className="text-sm text-foreground">Month
          <select name="month" defaultValue={data.month} className="mt-1 block min-h-11 rounded-md border border-border bg-background px-3 text-base">
            {data.months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            <option value="all">All time</option>
          </select>
        </label>
        <label className="text-sm text-foreground">Status
          <select name="status" defaultValue={data.status} className="mt-1 block min-h-11 rounded-md border border-border bg-background px-3 text-base">
            <option value="all">Any</option>
            {ALL_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </label>
        <button type="submit" className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Show</button>
      </form>
      {data.truncated ? <p className="mt-3 rounded-md bg-muted p-3 text-sm text-muted-foreground">Only the newest {LIST_LIMIT} are shown. Choose a month or a status to narrow it.</p> : null}
      {data.available && !data.readError && data.rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No charges match.</p> : null}

      <ul className="mt-4 space-y-3">
        {data.rows.map((r) => {
          const fail = failureLabel(r.failureCode);
          return (
            <li key={r.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="font-semibold text-foreground break-words">{r.member}</p>
                <p className="text-sm text-muted-foreground">{when(r.createdAt)}</p>
              </div>
              {r.email && r.email !== r.member ? <p className="text-sm text-muted-foreground break-all">{r.email}</p> : null}
              <dl className="mt-2 space-y-1 text-sm">
                <div><dt className="inline text-muted-foreground">Item: </dt><dd className="inline text-foreground">
                  {r.kind === "deal" && r.dealId ? <>Deal report <Link href={`/deals/${r.dealId}`} className="text-primary hover:underline">view the deal</Link></> : "Analyser run"}
                </dd></div>
                <div><dt className="inline text-muted-foreground">Amount: </dt><dd className="inline text-foreground">{amountLine(r)} <span className="text-muted-foreground">({gbp(r.totalPence)} charged)</span></dd></div>
                <div><dt className="inline text-muted-foreground">Status: </dt><dd className="inline text-foreground">{statusLabel(r.status)}{r.refundReason ? ` (${r.refundReason === "admin" ? "refunded by an admin" : r.refundReason})` : ""}</dd></div>
                {fail ? <div><dt className="inline text-muted-foreground">Why it failed: </dt><dd className="inline text-foreground">{fail}</dd></div> : null}
                {r.paymentIntentId ? <div><dt className="inline text-muted-foreground">Stripe: </dt><dd className="inline"><a href={stripePaymentUrl(r.paymentIntentId)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-primary hover:underline">Open the payment</a></dd></div> : null}
              </dl>
              {canRefund(r) ? <div className="mt-2"><RefundButton id={r.id} amount={gbp(r.totalPence)} member={r.member} /></div> : null}
            </li>
          );
        })}
      </ul>

      <h2 className="mt-8 text-lg font-semibold text-foreground">Daily limit for one member</h2>
      <div className="mt-2"><CapForm defaultCap={data.settings.dailyCap} /></div>
      {caps.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm text-foreground">
          {caps.map((c) => <li key={c.id}>{c.member}: {c.cap} a day</li>)}
        </ul>
      ) : null}
    </main>
  );
}
