import type { AcademyAnswer } from "./member.ts";
import type { LinkResult } from "./link.ts";

/**
 * The sequence behind /auth/academy, with every dependency injected so
 * node:test can drive it. Order matters: verify, claim the token id (single
 * use) BEFORE asking the academy or signing anyone in, then link, sign out the
 * previous user on THIS device only, sign the linked profile in, land on the
 * feeds page. A NEW link or account needs an academy email the member PROVED
 * (needs_proof -> ?intelligence=prove_email, nothing signed in); an existing
 * link still signs in; an Intelligence admin, an unconfirmed Intelligence account, or a profile already linked to another academy user is never auto-linked (refused ->
 * ?intelligence=contact_us). Every failure is a redirect URL; the token never appears in one.
 */

export const LANDING = "/deals/feeds";

export interface HandoverDeps {
  verify: (token: string) => Promise<{ ok: true; sub: string; jti: string } | { ok: false }>;
  claim: (jti: string) => Promise<boolean>;
  askAcademy: (sub: string) => Promise<AcademyAnswer>;
  link: (input: { academyUserId: string; status: "active" | "paused" | "none"; email: string | null; firstName: string | null; emailProved: boolean }) => Promise<LinkResult>;
  signOut: (opts: { scope: "local" }) => Promise<void>;
  /** Email is the linked AUTH user's (from link), never profiles.email. Returns true when signed in. */
  signIn: (email: string) => Promise<boolean>;
}

export interface HandoverContext {
  token: string | null;
  hasServiceRole: boolean;
  academyUrl: string | undefined;
  origin: string;
}

export async function runHandover(deps: HandoverDeps, ctx: HandoverContext): Promise<string> {
  const academy = ctx.academyUrl?.trim().replace(/\/+$/, "");
  const login = new URL("/login", ctx.origin).toString();
  // Not configured: fall back to our own login rather than a broken address.
  const back = academy ? `${academy}/home?intelligence=expired` : login;
  if (!ctx.token || !ctx.hasServiceRole) return back;
  try {
    const verified = await deps.verify(ctx.token);
    if (!verified.ok) return back;
    if (!(await deps.claim(verified.jti))) return back;

    const answer = await deps.askAcademy(verified.sub);
    if (!answer.ok) return back;

    const linked = await deps.link({ academyUserId: verified.sub, status: answer.status, email: answer.email, firstName: answer.firstName, emailProved: answer.emailProved });
    if (!linked.ok) {
      if (linked.reason === "not_member") return login;
      // Spent token, no sign-in: send them back to the academy to prove the email / contact us.
      if (linked.reason === "needs_proof") return academy ? `${academy}/home?intelligence=prove_email` : login;
      if (linked.reason === "refused") return academy ? `${academy}/home?intelligence=contact_us` : login;
      return back;
    }

    await deps.signOut({ scope: "local" });
    if (!(await deps.signIn(linked.email))) return back;
    return new URL(LANDING, ctx.origin).toString();
  } catch {
    return back;
  }
}
