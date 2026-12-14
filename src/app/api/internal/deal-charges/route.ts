import { authoriseInternal, internalSecretsConfigured } from "@/lib/internal-auth";
import { reconcileDealCharges } from "@/lib/deal-charges/charge-server";

// ─── Deal charges: settle pending rows ────────────────────────────────
// Vercel cron (vercel.json: every 10 minutes). Finds the Stripe PaymentIntent of a row left pending and settles it.
//
//   ?dry=1   lists what would change; writes nothing
//
//   curl -H "x-internal-secret: $INTERNAL_API_SECRET" "https://<host>/api/internal/deal-charges?dry=1"

export const runtime = "nodejs";
export const maxDuration = 60;

async function run(request: Request) {
  if (!internalSecretsConfigured()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!authoriseInternal(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  try {
    return Response.json(await reconcileDealCharges(dry));
  } catch (err) {
    console.error("[deal-charges] reconcile failed:", (err as { code?: string })?.code ?? "error");
    return Response.json({ error: "failed" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
