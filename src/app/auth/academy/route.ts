import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runSignInHooks } from "@/lib/auth/sign-in-hooks";
import { verifyHandover } from "@/lib/academy-link/verify";
import { askAcademy } from "@/lib/academy-link/member";
import { claimHandover, linkAcademyUser } from "@/lib/academy-link/link";

// Batch 3: a full academy member arrives here by redirect from the academy
// ("My deal feeds") with a 60 second signed token in ?t=. Verify, claim the
// token id once, ask the academy who they are, link or create the profile,
// sign out whoever was signed in, sign the linked profile in on the server
// and land on /deals/feeds. Every failure goes back to the academy with
// ?intelligence=expired. The token and the email are never logged or echoed.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const LANDING = "/deals/feeds";

function go(url: string): NextResponse {
  const res = NextResponse.redirect(url, 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

function back(request: NextRequest): NextResponse {
  const academy = process.env.ACADEMY_URL?.trim().replace(/\/+$/, "");
  // Not configured: fall back to our own login rather than a broken address.
  return go(academy ? `${academy}/home?intelligence=expired` : new URL("/login", request.nextUrl.origin).toString());
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t");
  if (!token || !hasServiceRole()) return back(request);
  try {
    const verified = await verifyHandover(token);
    if (!verified.ok) return back(request);

    const admin = createAdminClient();
    if (!(await claimHandover(admin, verified.jti))) return back(request);

    const answer = await askAcademy(verified.sub);
    if (!answer.ok) return back(request);

    const linked = await linkAcademyUser(admin, { academyUserId: verified.sub, status: answer.status, email: answer.email, firstName: answer.firstName });
    if (!linked.ok) {
      // Not a member: no account change, send them to the normal sign-in page.
      return linked.reason === "not_member" ? go(new URL("/login", request.nextUrl.origin).toString()) : back(request);
    }

    const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email: linked.email });
    const hashed = link?.properties?.hashed_token;
    if (linkErr || !hashed) return back(request);

    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
    const { error: otpErr } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: hashed });
    if (otpErr) return back(request);
    await runSignInHooks(supabase);

    return go(new URL(LANDING, request.nextUrl.origin).toString());
  } catch {
    return back(request);
  }
}
