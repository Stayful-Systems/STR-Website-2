"use client";

import { useActionState, useState } from "react";
import { refundChargeAction, setMemberCapAction, type DealChargeActionState } from "./actions";

const idle: DealChargeActionState = { ok: true, message: "" };
const btn = "inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium";

function Msg({ s }: { s: DealChargeActionState }) {
  if (!s.message) return null;
  return <p role="status" className={`text-sm ${s.ok ? "text-foreground" : "text-destructive"}`}>{s.message}</p>;
}

/** Refund with a confirm step: "Refund £x to member?" then Yes / No. */
export function RefundButton({ id, amount, member }: { id: string; amount: string; member: string }) {
  const [state, action, pending] = useActionState(refundChargeAction, idle);
  const [asking, setAsking] = useState(false);
  if (state.ok && state.message) return <Msg s={state} />;
  return (
    <div className="space-y-2">
      {!asking ? (
        <button type="button" onClick={() => setAsking(true)} className={`${btn} border border-border bg-card text-foreground`}>Refund</button>
      ) : (
        <form action={action} className="space-y-2 rounded-md bg-muted p-3">
          <input type="hidden" name="id" value={id} />
          <p className="text-sm text-foreground">Refund {amount} to {member}? The deal stays unlocked.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className={`${btn} bg-primary text-primary-foreground`}>{pending ? "Refunding…" : "Yes, refund"}</button>
            <button type="button" onClick={() => setAsking(false)} className={`${btn} border border-border bg-card text-foreground`}>No</button>
          </div>
        </form>
      )}
      <Msg s={state} />
    </div>
  );
}

export function CapForm({ defaultCap }: { defaultCap: number }) {
  const [state, action, pending] = useActionState(setMemberCapAction, idle);
  return (
    <form action={action} className="space-y-3 rounded-lg border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">Everyone can use {defaultCap} deals a day. Raise or lower it for one member (0 to 1000).</p>
      <label className="block text-sm text-foreground">Member email or id
        <input name="who" required className="mt-1 block min-h-11 w-full rounded-md border border-border bg-background px-3 text-base" />
      </label>
      <label className="block text-sm text-foreground">Deals a day
        <input name="cap" type="number" min={0} max={1000} step={1} required className="mt-1 block min-h-11 w-32 rounded-md border border-border bg-background px-3 text-base" />
      </label>
      <button type="submit" disabled={pending} className={`${btn} bg-primary text-primary-foreground`}>Save limit</button>
      <Msg s={state} />
    </form>
  );
}
