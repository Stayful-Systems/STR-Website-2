"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ConfirmView } from "@/lib/deal-charges/pay-core";
import { cardButtonLabel, isBusy, openingState, PAYING_TEXT, stateAfterPay, type SheetAnswer, type SheetState } from "@/lib/deal-charges/sheet-view";
import { startDealCardAction } from "../actions";

/**
 * Academy Batch 17, Phase 6: the one confirm before a card charge. A bottom sheet on a phone, a centred dialog from
 * 640px. The words come from src/lib/deal-charges (wording.ts via sheet-view.ts). Continue is disabled while the
 * payment is in flight, so a double tap cannot send twice (the server's claim is idempotent as well).
 *
 * `pay` runs the charge (payForDealAction, or /api/analyse/pay); `onDone` runs on an unlock (refresh the page, or go
 * on to run the analysis). `returnPath` is where Stripe's card setup comes back to.
 */
export interface DealChargeSheetProps {
  view: ConfirmView;
  returnPath: string;
  pay: () => Promise<SheetAnswer>;
  onDone: () => void;
  onClose: () => void;
}

const BTN = "min-h-11 rounded-md px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60";

export function DealChargeSheet({ view, returnPath, pay, onDone, onClose }: DealChargeSheetProps) {
  const [state, setState] = useState<SheetState>(() => openingState(view));
  const router = useRouter();
  const [cardError, setCardError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const busy = isBusy(state);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !inFlight.current) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });
  const kind = state.kind;
  useEffect(() => {
    if (kind === "done") doneRef.current();
    if (kind === "sign_in") router.push(`/login?redirect=${encodeURIComponent(returnPath)}`);
  }, [kind, returnPath, router]);

  async function cont() {
    if (inFlight.current) return;
    inFlight.current = true;
    setState({ kind: "paying" });
    try {
      setState(stateAfterPay(await pay()));
    } catch {
      setState(stateAfterPay({ status: "pending" }));
    } finally {
      inFlight.current = false;
    }
  }

  async function goToCard() {
    if (inFlight.current) return;
    inFlight.current = true;
    setCardError(null);
    try {
      const r = await startDealCardAction(returnPath);
      if (r.ok) {
        window.location.assign(r.url);
        return; // leaving the page: stay disabled
      }
      setCardError("We could not open the card form just now. Nothing was charged. Please try again.");
    } catch {
      setCardError("We could not open the card form just now. Nothing was charged. Please try again.");
    }
    inFlight.current = false;
  }

  const showCardButton = state.kind === "add_card" || state.kind === "declined";
  const heading = state.kind === "add_card" ? state.heading : state.kind === "confirm" || state.kind === "paying" ? "Confirm" : "";
  const body =
    state.kind === "confirm" ? state.line
    : state.kind === "add_card" ? state.line
    : state.kind === "paying" ? PAYING_TEXT
    : state.kind === "done" || state.kind === "sign_in" ? PAYING_TEXT
    : state.message;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 sm:items-center" role="presentation" onClick={() => !inFlight.current && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={heading || "Payment"}
        onClick={(e) => e.stopPropagation()}
        className="w-full rounded-t-2xl border border-border bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-lg sm:max-w-md sm:rounded-2xl sm:pb-5"
      >
        {heading && <h2 className="text-base font-semibold text-foreground">{heading}</h2>}
        <p className="mt-1 text-base text-foreground" role="status" aria-live="polite">
          {state.kind === "paying" && <span className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent align-[-2px]" aria-hidden />}
          {body}
        </p>
        {cardError && <p className="mt-2 text-sm text-foreground" role="alert">{cardError}</p>}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {(state.kind === "confirm" || state.kind === "paying") && (
            <>
              <button type="button" onClick={onClose} disabled={busy} className={`${BTN} border border-border bg-card text-foreground hover:bg-muted`}>Cancel</button>
              <button type="button" onClick={cont} disabled={busy} className={`${BTN} bg-primary text-primary-foreground hover:opacity-90`}>{busy ? "Working…" : "Continue"}</button>
            </>
          )}
          {showCardButton && (
            <>
              <button type="button" onClick={onClose} className={`${BTN} border border-border bg-card text-foreground hover:bg-muted`}>Cancel</button>
              <button type="button" onClick={goToCard} className={`${BTN} bg-primary text-primary-foreground hover:opacity-90`}>{cardButtonLabel(state)}</button>
            </>
          )}
          {(state.kind === "cap" || state.kind === "gone" || state.kind === "error") && (
            <button type="button" onClick={onClose} className={`${BTN} border border-border bg-card text-foreground hover:bg-muted`}>Close</button>
          )}
        </div>
      </div>
    </div>
  );
}
