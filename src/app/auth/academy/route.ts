import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runSignInHooks } from "@/lib/auth/sign-in-hooks";
import { verifyHandover } from "@/lib/academy-link/verify";
import { askAcademy } from "@/lib/academy-link/member";
import { claimHandover, linkAcademyUser } from "@/lib/academy-link/link";
import { runHandover } from "@/lib/academy-link/handover-flow";

// Batch 3: a full academy member arrives here by redirect from the academy
// ("My deal feeds") with a 60 second signed token in ?t=. Verify, claim the
// token id once, ask the academy who they are, link or create the profile,
// sign out whoever was signed in, sign the linked profile in on the server
// and land on /deals/feeds (or, with ?next=, one deal or one feed: see safeLanding). Every failure goes back to the academy with
// ?intelligence=expired. The token and the email are never logged or echoed;
// one outcome code per handover is logged ([academy-handover] outcome=...).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function go(url: string): NextResponse {
  const res = NextResponse.redirect(url, 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

export async function GET(request: NextRequest) {
  const admin = hasServiceRole() ? createAdminClient() : null;
  const url = await runHandover(
    {
      verify: (t) => verifyHandover(t),
      claim: (jti) => claimHandover(admin!, jti),
      askAcademy: (sub) => askAcademy(sub),
      link: (input) => linkAcademyUser(admin!, input),
      signOut: async (opts) => {
        const supabase = await createSupabaseServerClient();
        // Local scope: end this browser's session only, not the user's other devices.
        await supabase.auth.signOut(opts);
      },
      signIn: async (email) => {
        const { data: link, error: linkErr } = await admin!.auth.admin.generateLink({ type: "magiclink", email });
        const hashed = link?.properties?.hashed_token;
        if (linkErr || !hashed) return false;
        const supabase = await createSupabaseServerClient();
        const { error: otpErr } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: hashed });
        if (otpErr) return false;
        await runSignInHooks(supabase);
        return true;
      },
      // One code per handover, so a failed click can be traced in the logs. Never the token, email or an id.
      onOutcome: (code) => console.info(`[academy-handover] outcome=${code}`),
    },
    {
      token: request.nextUrl.searchParams.get("t"),
      hasServiceRole: admin !== null,
      academyUrl: process.env.ACADEMY_URL,
      origin: request.nextUrl.origin,
      next: request.nextUrl.searchParams.get("next"),
    },
  );
  return go(url);
}
