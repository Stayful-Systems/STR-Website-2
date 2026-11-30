"use client";

import { useMemo, useState } from "react";
import { ZIP_CAP, buildZipHref, ukMonthKey } from "@/lib/reports-store/params";

type Row = {
  id: string;
  createdAt: string;
  title: string;
  available: boolean;
  ad: string;
  cost: string;
};
type Group = { month: string; label: string; rows: Row[] };

const DATE_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function ReportsList({ groups, q }: { groups: Group[]; q: string }) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [months, setMonths] = useState<Set<string>>(new Set());

  const isTicked = (r: Row) => r.available && (ids.has(r.id) || months.has(ukMonthKey(r.createdAt)));

  const { count, href } = useMemo(() => {
    const own = [...ids].filter((id) => {
      for (const g of groups) if (months.has(g.month) && g.rows.some((r) => r.id === id)) return false;
      return true;
    });
    let n = 0;
    for (const g of groups) for (const r of g.rows) if (r.available && (ids.has(r.id) || months.has(g.month))) n += 1;
    return { count: n, href: buildZipHref({ ids: own, months: [...months], q }) };
  }, [ids, months, groups, q]);

  function toggleRow(id: string) {
    setIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleMonth(g: Group) {
    const on = months.has(g.month);
    setMonths((prev) => {
      const next = new Set(prev);
      if (on) next.delete(g.month);
      else next.add(g.month);
      return next;
    });
    setIds((prev) => {
      const next = new Set(prev);
      for (const r of g.rows) next.delete(r.id);
      return next;
    });
  }

  const nothing = months.size === 0 && ids.size === 0;
  const tooMany = count > ZIP_CAP;
  const disabled = nothing || tooMany;

  return (
    <div>
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.month}>
            <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
              <input
                type="checkbox"
                checked={months.has(g.month)}
                onChange={() => toggleMonth(g)}
                aria-label={`Tick all in ${g.label}`}
                className="h-4 w-4"
              />
              {g.label}
            </label>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {g.rows.map((r) => (
                <li key={r.id} className="flex items-start gap-3 p-3">
                  {r.available ? (
                    <input
                      type="checkbox"
                      checked={isTicked(r)}
                      onChange={() => {
                        if (months.has(g.month)) return;
                        toggleRow(r.id);
                      }}
                      disabled={months.has(g.month)}
                      aria-label={`Tick ${r.title}`}
                      className="mt-1 h-4 w-4"
                    />
                  ) : (
                    <span className="mt-1 inline-block h-4 w-4" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{r.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {DATE_FMT.format(new Date(r.createdAt))} · {r.ad} · {r.cost}
                    </p>
                  </div>
                  {r.available ? (
                    <a
                      href={`/leads/reports/pdf/${r.id}`}
                      className="shrink-0 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      PDF
                    </a>
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">Report unavailable</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="sticky bottom-0 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background py-3">
        <p className="text-xs text-muted-foreground">
          {tooMany
            ? `That's more than ${ZIP_CAP} reports. Download one month at a time.`
            : months.size > 0
              ? "Ticked months include every report in them, on every page."
              : "Tick the reports you want."}
        </p>
        {disabled ? (
          <span aria-disabled="true" className="rounded-md bg-muted px-4 py-2 text-sm font-semibold text-muted-foreground">
            Download ({count})
          </span>
        ) : (
          <a
            href={href}
            download
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
          >
            Download ({count}{months.size > 0 ? " + whole months" : ""})
          </a>
        )}
      </div>
    </div>
  );
}
