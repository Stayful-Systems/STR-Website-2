import { createAdminClient } from "@/lib/supabase/admin";
import { authoriseInternal, internalSecretsConfigured } from "@/lib/internal-auth";
import { askAcademy } from "@/lib/academy-link/member";
import { refreshAcademyLinks } from "@/lib/academy-link/refresh";

// Batch 17 one-off backfill (not in vercel.json): re-asks the academy about every academy_links row and stores
// member_status, the academy Stripe ids and checked_at. ?dry=1 counts and writes nothing.
//   curl -X POST -H "Authorization: Bearer $CRON_SECRET" "https://<host>/api/internal/academy-links-refresh?dry=1"
// The answer carries counts and codes only.

export const runtime = "nodejs";
export const maxDuration = 300;

async function run(request: Request) {
  if (!internalSecretsConfigured()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!authoriseInternal(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  const admin = createAdminClient();
  const summary = await refreshAcademyLinks(
    {
      listLinks: async () => {
        const { data } = await admin.from("academy_links").select("academy_user_id");
        return ((data ?? []) as { academy_user_id: string }[]).map((r) => ({ academyUserId: r.academy_user_id }));
      },
      ask: (id) => askAcademy(id),
      write: async (id, columns) => {
        const { error } = await admin.from("academy_links").update(columns).eq("academy_user_id", id);
        return !error;
      },
      now: () => new Date().toISOString(),
    },
    { dry },
  );
  return Response.json(summary);
}

export const GET = run;
export const POST = run;
