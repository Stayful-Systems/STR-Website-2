"use client";

import { useState, useTransition } from "react";
import { codeMessage, KEPT_LINE, switchOnLabel, type ScreenResult, type StatusLines } from "@/lib/ad-reports/screen";
import { addCardAction, switchOffAction, switchOnAction } from "./actions";

interface Props {
  what: string;
  cardText: string;
  hasCard: boolean;
  switchedOn: boolean;
  priceLine: string;
  size: number;
  lines: StatusLines;
  banner: string | null;
}

const BTN = "inline-flex min-h-12 w-full items-center justify-center rounded-lg px-4 text-sm font-medium disabled:opacity-60 sm:w-auto";

export function AdReportsPanel(p: Props) {
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function run(fn: () => Promise<ScreenResult>) {
    setMessage(null);
    start(async () => {
      const r = await fn();
      if (r.url && (r.code === "ok" || r.code === "needs_card")) {
        window.location.assign(r.url);
        return;
      }
      if (r.code === "ok") {
        window.location.reload();
        return;
      }
      setMessage(codeMessage(r.code));
    });
  }

  return (
    <div className="mt-3 space-y-4">
      <p className="text-sm text-muted-foreground">{p.what}</p>
      {p.banner && <p role="status" className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">{p.banner}</p>}
      {message && <p role="alert" className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">{message}</p>}

      <section className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-foreground">Card</h2>
        <p className="mt-1 text-sm text-foreground">{p.cardText}</p>
        <button type="button" disabled={busy} onClick={() => run(addCardAction)} className={`${BTN} mt-3 border border-border bg-background text-foreground`}>
          {p.hasCard ? "Update card" : "Add card"}
        </button>
      </section>

      <section className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-foreground">Ad reports</h2>
        {p.switchedOn ? (
          <>
            <p className="mt-1 text-sm text-foreground">On</p>
            <button type="button" disabled={busy} onClick={() => run(switchOffAction)} className={`${BTN} mt-3 border border-border bg-background text-foreground`}>Switch off</button>
            <p className="mt-2 text-xs text-muted-foreground">{KEPT_LINE}</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-foreground">Off</p>
            <button type="button" disabled={busy} onClick={() => run(switchOnAction)} className={`${BTN} mt-3 bg-primary text-primary-foreground`}>
              {switchOnLabel({ priceLine: p.priceLine, size: p.size })}
            </button>
            <p className="mt-2 text-xs text-muted-foreground">{KEPT_LINE}</p>
          </>
        )}
      </section>

      <section className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-foreground">Where you are</h2>
        <p className="mt-1 text-sm font-medium text-foreground">{p.lines.state}</p>
        {p.lines.countdown && <p className="text-sm text-foreground">{p.lines.countdown}</p>}
        <p className="mt-1 text-sm text-foreground">{p.lines.left}</p>
        <p className="text-sm text-muted-foreground">{p.lines.next}</p>
        {p.lines.held && <p className="mt-1 text-sm text-foreground">{p.lines.held}</p>}
      </section>
    </div>
  );
}
