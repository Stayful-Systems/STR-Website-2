"use client";

import { useActionState } from "react";
import { connectOwnDomainAction, type OwnDomainState } from "./domain-actions";
import { ErrorLine, labelCls, primaryBtn } from "../ui";

const INITIAL: OwnDomainState = {};

/**
 * Academy Batch 5 Phase 3: "Use a domain I already own". One text box (16px, so a phone does not zoom) and one
 * 44px+ button. What is posted is the typed name and nothing else: the site is the signed-in owner's own
 * (domain-actions.ts). Shown only while the admin's own-domain switch is on.
 */
export function OwnDomainForm({ heading = "Already own a web address?" }: { heading?: string }) {
  const [state, action, pending] = useActionState(connectOwnDomainAction, INITIAL);
  return (
    <form action={action} className="mt-6 space-y-3 rounded-lg border border-border p-4" data-own-domain-form>
      <h2 className="text-lg font-semibold text-foreground">{heading}</h2>
      <p className="text-sm text-muted-foreground">
        Use a domain I already own. It can end .co.uk, .uk or .com. We will show you what to change where you bought it. Stayful does not buy, renew or charge for it.
      </p>
      <label className={labelCls}>
        Your web address
        <input
          type="text"
          name="name"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          placeholder="yourcompany.co.uk"
          maxLength={253}
          required
          disabled={pending}
          className="mt-1 min-h-11 w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground"
        />
      </label>
      <ErrorLine state={state} />
      <button type="submit" disabled={pending} className={primaryBtn}>
        {pending ? "Connecting…" : "Use a domain I already own"}
      </button>
    </form>
  );
}
