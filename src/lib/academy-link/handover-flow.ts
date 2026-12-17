import type { AcademyAnswer, AcademyStripe, MemberTier } from "./member.ts";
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

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** The only places the academy may ask to land: one deal, one feed, Market Explorer, the Deal Feed, the academy website page, the academy domain page or the upgrade page, the estimate page (`/estimate`, no query), plus two letting-agent finder landings: R2R deals in one postcode area (`/deals?type=r2r&areas=NG`, 1-2 uppercase letters, no other params) and one Market Explorer area page, optionally one district (`/markets/nottingham`, `/markets/nottingham?district=NG7`; lowercase slug words joined by single hyphens). Anything else lands on LANDING. */
const NEXT_ALLOWED = [
  new RegExp(`^/deals/${UUID}$`, "i"),
  new RegExp(`^/deals/feeds/${UUID}$`, "i"),
  /^\/markets$/,
  /^\/deals$/,
  /^\/academy\/website$/,
  /^\/academy\/domain$/,
  /^\/upgrade$/,
  /^\/estimate$/,
  /^\/deals\?type=r2r&areas=[A-Z]{1,2}$/,
  /^\/markets\/[a-z]+(?:-[a-z]+)*(?:\?district=[A-Z]{1,2}[0-9][A-Z0-9]?)?$/,
];

/** The academy's ?next= if it is exactly an allowed path, else LANDING. Never a full URL, never //host. */
export function safeLanding(next: string | null | undefined): string {
  if (typeof next !== "string") return LANDING;
  return NEXT_ALLOWED.some((re) => re.test(next)) ? next : LANDING;
}

export interface HandoverDeps {
  verify: (token: string) => Promise<{ ok: true; sub: string; jti: string } | { ok: false }>;
  claim: (jti: string) => Promise<boolean>;
  askAcademy: (sub: string) => Promise<AcademyAnswer>;
  link: (input: { academyUserId: string; status: "active" | "paused" | "none"; tier?: MemberTier; stripe?: AcademyStripe | null; email: string | null; firstName: string | null; emailProved: boolean }) => Promise<LinkResult>;
  signOut: (opts: { scope: "local" }) => Promise<void>;
  /** Email is the linked AUTH user's (from link), never profiles.email. Returns true when signed in. */
  signIn: (email: string) => Promise<boolean>;
  /** Told ONE short code per handover (never the token, email or any id), so the route can log why it ended. */
  onOutcome?: (code: HandoverOutcome) => void;
}

export type HandoverOutcome =
  | "ok"
  | "not_configured"
  | "bad_token"
  | "claim_failed"
  | `ask_${"not_configured" | "timeout" | "server_error" | "bad_signature" | "bad_answer"}`
  | `link_${"not_member" | "needs_proof" | "refused" | "failed"}`
  | "signin_failed"
  | "error";

export interface HandoverContext {
  token: string | null;
  hasServiceRole: boolean;
  academyUrl: string | undefined;
  origin: string;
  /** The academy's ?next= (one deal or one feed); checked by safeLanding. */
  next?: string | null;
}

export async function runHandover(deps: HandoverDeps, ctx: HandoverContext): Promise<string> {
  const academy = ctx.academyUrl?.trim().replace(/\/+$/, "");
  const login = new URL("/login", ctx.origin).toString();
  // Not configured: fall back to our own login rather than a broken address.
  const back = academy ? `${academy}/home?intelligence=expired` : login;
  const end = (code: HandoverOutcome, url: string): string => {
    try {
      deps.onOutcome?.(code);
    } catch {
      // Reporting must never change where the member goes.
    }
    return url;
  };
  if (!ctx.token || !ctx.hasServiceRole) return end("not_configured", back);
  try {
    const verified = await deps.verify(ctx.token);
    if (!verified.ok) return end("bad_token", back);
    if (!(await deps.claim(verified.jti))) return end("claim_failed", back);

    const answer = await deps.askAcademy(verified.sub);
    if (!answer.ok) return end(`ask_${answer.reason}`, back);

    const linked = await deps.link({ academyUserId: verified.sub, status: answer.status, tier: answer.tier, stripe: answer.stripe, email: answer.email, firstName: answer.firstName, emailProved: answer.emailProved });
    if (!linked.ok) {
      if (linked.reason === "not_member") return end("link_not_member", login);
      // Spent token, no sign-in: send them back to the academy to prove the email / contact us.
      if (linked.reason === "needs_proof") return end("link_needs_proof", academy ? `${academy}/home?intelligence=prove_email` : login);
      if (linked.reason === "refused") return end("link_refused", academy ? `${academy}/home?intelligence=contact_us` : login);
      return end("link_failed", back);
    }

    await deps.signOut({ scope: "local" });
    if (!(await deps.signIn(linked.email))) return end("signin_failed", back);
    return end("ok", new URL(safeLanding(ctx.next), ctx.origin).toString());
  } catch {
    return end("error", back);
  }
}
