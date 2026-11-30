"use client";

import { useState, useTransition } from "react";
import type { AdReportsAdminResult, AdReportsAdminRow, AdReportsAdminView } from "@/lib/ad-reports/admin";
import { runAdReportsCronAction, setAdReportsActiveAction } from "./ad-reports-actions";

const button = "rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-60";
const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const when = (iso: string | null) => (iso ? WHEN.format(new Date(iso)) : "—");
const label = (s: string) => s.replace("_", " ");

function Say({ result }: { result: AdReportsAdminResult | null }) {
  if (!result) return null;
  return (
    <div role="status" className="mt-1">
      <p className={result.ok ? "text-xs text-foreground" : "text-xs text-destructive"}>{result.message}</p>
      {result.summary ? <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-muted p-2 text-xs">{result.summary}</pre> : null}
    </div>
  );
}

/** The job's Dry run, then Run behind a confirm: the same core as /api/internal/ad-reports. */
function CronButtons() {
  const [result, setResult] = useState<AdReportsAdminResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={pending} className={button} onClick={() => start(async () => setResult(await runAdReportsCronAction(true)))}>
          {pending ? "Working…" : "Dry run"}
        </button>
        <button
          type="button"
          disabled={pending}
          className={button}
          onClick={() => {
            if (!window.confirm("Run the ad reports job now? It may send alerts, switch accounts to contact only, take card payments and send held reports.")) return;
            start(async () => setResult(await runAdReportsCronAction(false)));
          }}
        >
          Run
        </button>
      </div>
      <Say result={result} />
    </div>
  );
}

/** The rollback for a wrong contact-only switch: a dry run first, then a confirm. State only. */
function SetActive({ row }: { row: AdReportsAdminRow }) {
  const [result, setResult] = useState<AdReportsAdminResult | null>(null);
  const [previewed, setPreviewed] = useState(false);
  const [pending, start] = useTransition();
  if (!row.canSetActive) return null;
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={pending} className={button} onClick={() => start(async () => { const r = await setAdReportsActiveAction(row.ownerId, true); setResult(r); setPreviewed(r.ok); })}>
          Set active: dry run
        </button>
        <button
          type="button"
          disabled={pending || !previewed}
          className={button}
          onClick={() => {
            if (!window.confirm("Set this member's ad reports back to active? Only the state changes.")) return;
            start(async () => { setResult(await setAdReportsActiveAction(row.ownerId, false)); setPreviewed(false); });
          }}
        >
          Set active
        </button>
      </div>
      <Say result={result} />
    </div>
  );
}

/** Batch 69: ad reports per member (counts and states only, no landlord details). */
export function AdReports({ view, readError }: { view: AdReportsAdminView; readError: boolean }) {
  const t = view.totals;
  return (
    <section className="mt-8 rounded-xl border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">Ad reports</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Members who pay for the reports their own ads bring in, from their card in blocks. Counts and states only: no landlord&apos;s details are shown.
        Untagged is funnel leads in the last 30 days that did not come with an ad code.
      </p>
      {readError ? <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">Could not read the ad reports just now, so nothing is shown.</p> : null}
      <div className="mt-3"><CronButtons /></div>
      {!readError ? (
        <>
          <p className="mt-3 text-xs text-foreground">
            {t.members} member{t.members === 1 ? "" : "s"}, {t.switchedOn} switched on, {t.paymentFailed} payment failed, {t.contactOnlyAccounts} contact only.
            Blocks bought {t.blocksBought}; reports paid {t.slotsPaid}, used {t.slotsUsed}, left {t.slotsLeft}. Held {t.held}, contact only {t.contactOnly}, declines {t.declines}, disputes {t.disputes}, untagged {t.untagged}.
          </p>
          {view.rows.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No member has ad reports yet.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Member</th>
                    <th className="pr-3 font-medium">State</th>
                    <th className="pr-3 font-medium">Blocks</th>
                    <th className="pr-3 font-medium">Paid / used / reserved / left</th>
                    <th className="pr-3 font-medium">Held</th>
                    <th className="pr-3 font-medium">Contact only</th>
                    <th className="pr-3 font-medium">Declines / disputes</th>
                    <th className="pr-3 font-medium">Untagged</th>
                    <th className="pr-3 font-medium">Last failed</th>
                    <th className="font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.ownerId} className="border-t border-border align-top">
                      <td className="py-2 pr-3">
                        <div className="text-foreground">{r.email ?? "—"}</div>
                        <div className="font-mono text-muted-foreground">{r.ownerId}</div>
                      </td>
                      <td className="pr-3">{label(r.state)}{r.switchedOn ? "" : " (switched off)"}</td>
                      <td className="pr-3">{r.blocksBought}</td>
                      <td className="pr-3">{r.slotsPaid} / {r.slotsUsed} / {r.slotsReserved} / {r.slotsLeft}</td>
                      <td className="pr-3">{r.held}</td>
                      <td className="pr-3">{r.contactOnly}</td>
                      <td className="pr-3">{r.declines} / {r.disputes}</td>
                      <td className="pr-3">{r.untagged}</td>
                      <td className="pr-3">{when(r.failedAt)}</td>
                      <td className="min-w-48"><SetActive row={r} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
