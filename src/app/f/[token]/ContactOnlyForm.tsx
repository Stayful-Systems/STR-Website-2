"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TurnstileWidget, resetTurnstile } from "@/components/TurnstileWidget";
import { consentText, type FunnelBrand } from "@/lib/funnels/brand";
import { CONTACT_ONLY_BODY, CONTACT_ONLY_THANKS, CONTACT_ONLY_TITLE, type ContactFormCode } from "@/lib/ad-reports/contact-only";

/**
 * Batch 69 (Phase 5): the short form an ad landlord gets when the member's
 * reports are not running. Plain English, phone first, no talk of payment.
 */

const PROBLEMS: Record<ContactFormCode | "turnstile" | "unavailable" | "daily_cap" | "ip_throttle", string> = {
  bad_body: "We could not read that. Please try again.",
  bad_name: "Please give your name.",
  bad_phone: "Please check your phone number.",
  bad_postcode: "Please check the postcode.",
  no_consent: "Please tick the box so we can contact you.",
  turnstile: "Please complete the check and try again.",
  unavailable: "We could not save that just now. Please try again shortly.",
  daily_cap: "Please try again later.",
  ip_throttle: "Please wait a moment and try again.",
};

export default function ContactOnlyForm({
  token,
  brand,
  name: funnelName,
  sources,
}: {
  token: string;
  brand: FunnelBrand;
  name: string;
  sources: Record<string, string>;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [postcode, setPostcode] = useState("");
  const [consent, setConsent] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/f/${encodeURIComponent(token)}/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, postcode, consent, turnstileToken, sources }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      if (res.ok && data?.ok) {
        setDone(true);
        return;
      }
      setError(PROBLEMS[(data?.code ?? "unavailable") as keyof typeof PROBLEMS] ?? PROBLEMS.unavailable);
    } catch {
      setError(PROBLEMS.unavailable);
    } finally {
      // A Turnstile token is single-use.
      setTurnstileToken(null);
      resetTurnstile();
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6">
        {brand.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- an arbitrary customer host cannot go through next/image.
          <img src={brand.logoUrl} alt={funnelName} className="mb-4 h-10 w-auto object-contain" />
        ) : null}
        {done ? (
          <p className="text-base font-medium text-foreground" role="status">
            {CONTACT_ONLY_THANKS}
          </p>
        ) : (
          <>
            <h1 className="text-lg font-semibold text-foreground">{CONTACT_ONLY_TITLE}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{CONTACT_ONLY_BODY}</p>
            <form onSubmit={submit} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="co-phone">Phone</Label>
                <Input id="co-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="07700 900000" required value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="co-name">Name</Label>
                <Input id="co-name" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="co-postcode">Postcode</Label>
                <Input id="co-postcode" autoComplete="postal-code" required value={postcode} onChange={(e) => setPostcode(e.target.value)} />
              </div>
              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {consentText(brand)}{" "}
                  {brand.privacyUrl ? (
                    <a href={brand.privacyUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                      Read their privacy policy
                    </a>
                  ) : null}
                </span>
              </label>
              <TurnstileWidget siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? null} onToken={setTurnstileToken} />
              {error ? <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
              <Button type="submit" className="w-full" disabled={busy}>
                Send my details
              </Button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
