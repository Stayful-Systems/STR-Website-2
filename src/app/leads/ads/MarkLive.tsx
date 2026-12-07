"use client";

import { useState, useTransition } from "react";
import { markAdsLiveAction } from "./mark-live-actions";
import { btnPrimary, Calm, card, INK, SOFT } from "./ui";

/**
 * Academy Batch 5: shown under the approved ads for a website we built. One button: "My ads are live". Once tapped it
 * is replaced by a calm line. Its own file so the shared ads actions are not touched.
 */
export function MarkLive({ markedAt }: { markedAt: string | null }) {
  const [done, setDone] = useState<string | null>(markedAt);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (done) return <Calm live={false}>Thanks. We have noted that your ads are live.</Calm>;
  return (
    <section className={`${card} space-y-3`} aria-labelledby="ads-live-h">
      <h2 id="ads-live-h" className={`text-lg font-bold ${INK}`}>Are your ads running on Facebook?</h2>
      <p className={`text-base leading-relaxed ${SOFT}`}>Once you have put your ads on Facebook, tell us and we will stop reminding you.</p>
      {error ? <p role="alert" className="text-base text-red-700">{error}</p> : null}
      <button
        type="button"
        className={btnPrimary}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await markAdsLiveAction();
            if (r.ok) setDone(r.markedAt);
            else setError(r.error);
          })
        }
      >
        {pending ? "Saving…" : "My ads are live"}
      </button>
    </section>
  );
}
