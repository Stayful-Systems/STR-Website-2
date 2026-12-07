import Link from "next/link";
import { HELD_MESSAGE, LOCKED_MESSAGE, type BuildHold } from "@/lib/academy-build/hold";

/**
 * Academy Batch 5: what step 5 shows a held or locked build instead of the write / approve controls.
 * Steps 1 to 4 still save. Held (a full member the academy has not unlocked yet): "unlock it now", back to the
 * academy. Locked (lead buyer or free, no paid plan): the upgrade page.
 */
export function HoldNotice({ hold }: { hold: BuildHold }) {
  if (!hold.batch5 || hold.state === "open") return null;
  const academy = process.env.ACADEMY_URL?.trim().replace(/\/+$/, "");
  return (
    <section aria-labelledby="hold-h" className="space-y-3 rounded-lg border border-border bg-muted/40 p-4">
      <h2 id="hold-h" className="text-lg font-semibold text-foreground">
        {hold.state === "locked" ? "One more step" : "Ready to build"}
      </h2>
      <p className="text-sm text-foreground">{hold.state === "locked" ? LOCKED_MESSAGE : HELD_MESSAGE}</p>
      <p className="text-sm text-muted-foreground">Everything you have typed so far is saved.</p>
      {hold.state === "locked" ? (
        <Link href="/upgrade" className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
          See the plans
        </Link>
      ) : academy ? (
        <a href={`${academy}/website-ads`} className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
          Unlock it now
        </a>
      ) : null}
    </section>
  );
}
