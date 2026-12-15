"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ConfirmView } from "@/lib/deal-charges/pay-core";
import { payForDealAction } from "../actions";
import { DealChargeSheet } from "./DealChargeSheet";

/**
 * Academy Batch 17, Phase 6: the deal page's unlock button while deal_charge_enabled is on. `free` (an admin or a
 * standout pick) skips the sheet and shows no price: the server answers free either way.
 */
export function DealUnlockButton({ dealId, view, label, free = false, returnPath, className }: { dealId: string; view: ConfirmView; label: string; free?: boolean; returnPath: string; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [freeBusy, setFreeBusy] = useState(false);
  const price = !free && view.enabled ? ` · ${view.price.formatted}${view.price.vatOn ? " + VAT" : ""}` : "";

  async function onClick() {
    if (!free) return setOpen(true);
    if (freeBusy) return;
    setFreeBusy(true);
    try {
      await payForDealAction(dealId);
    } finally {
      router.refresh();
      setFreeBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={onClick} disabled={freeBusy} className={className ?? "min-h-11 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"}>
        {freeBusy ? "Unlocking…" : `${label}${price}`}
      </button>
      {open && (
        <DealChargeSheet
          view={view}
          returnPath={returnPath}
          pay={() => payForDealAction(dealId)}
          onDone={() => {
            setOpen(false);
            router.refresh();
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
