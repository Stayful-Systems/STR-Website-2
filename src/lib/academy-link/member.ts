import { z } from "zod";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signatureHeader } from "../crm/signature.ts";

/**
 * Intelligence asks the academy "is this academy account a full member?"
 * (contract: batch-3-CONTRACT.md section 2). Signed with the same HMAC scheme
 * as the lead database calls: x-stayful-timestamp plus
 * x-stayful-signature "t=<unix>,v1=<hex hmac-sha256(secret, '<t>.<rawBody>')>".
 * A 3 second timeout; the answer is zod-checked. The email and the first name
 * in the answer are never logged.
 *
 * Owner rule (3 Dec): the academy only returns an email when the member PROVED
 * it (signed in to the academy with an emailed code at least once). An active
 * member with an unproven email comes back as email: null, email_proved: false.
 * Intelligence must never link or create an account from an unproven email.
 */

export const MEMBER_PATH = "/api/internal/intelligence/member";
export const MEMBER_TIMEOUT_MS = 3000;
export const MIN_SECRET_LENGTH = 32;

export type MemberStatus = "active" | "paused" | "none";

/** Batch 10: what the academy says the person is. A missing or unknown tier reads as "none". */
export type MemberTier = "full" | "free" | "lead_buyer" | "none";

/** Batch 5: whether the academy has unlocked this member's done-for-you website build. Absent or unknown reads as null. */
export type WebsiteBuild = "unlocked" | "held" | "locked";

export type AcademyAnswer =
  | { ok: true; status: MemberStatus; tier?: MemberTier; websiteBuild?: WebsiteBuild | null; email: string | null; firstName: string | null; emailProved: boolean }
  | { ok: false; reason: "not_configured" | "timeout" | "server_error" | "bad_signature" | "bad_answer" };

const answerSchema = z
  .object({
    status: z.enum(["active", "paused", "none"]),
    // Optional; an unknown string must not fail the whole answer, so it becomes "none".
    tier: z.preprocess(
      (v) => (v === undefined || v === null ? "none" : v === "full" || v === "free" || v === "lead_buyer" ? v : "none"),
      z.enum(["full", "free", "lead_buyer", "none"]),
    ),
    // Optional; anything but the three known values (or absent) is null.
    website_build: z.preprocess(
      (v) => (v === "unlocked" || v === "held" || v === "locked" ? v : null),
      z.enum(["unlocked", "held", "locked"]).nullable(),
    ),
    email: z.string().nullable(),
    first_name: z.string().nullable(),
    email_proved: z.boolean(),
  })
  .strict();

export interface AskOptions {
  secret?: string | null;
  baseUrl?: string | null;
  fetchImpl?: typeof fetch;
  nowSeconds?: number;
  timeoutMs?: number;
}

export async function askAcademy(academyUserId: string, opts: AskOptions = {}): Promise<AcademyAnswer> {
  const secret = opts.secret === undefined ? process.env.ACADEMY_INTELLIGENCE_SECRET : opts.secret;
  const base = (opts.baseUrl === undefined ? process.env.ACADEMY_URL : opts.baseUrl)?.trim().replace(/\/+$/, "");
  if (!secret || secret.length < MIN_SECRET_LENGTH || !base) return { ok: false, reason: "not_configured" };

  const body = JSON.stringify({ academy_user_id: academyUserId });
  const t = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? MEMBER_TIMEOUT_MS);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${base}${MEMBER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [TIMESTAMP_HEADER]: String(t),
        [SIGNATURE_HEADER]: signatureHeader(secret, body, t),
      },
      body,
      cache: "no-store",
      signal: controller.signal,
    });
    if (res.status === 401) return { ok: false, reason: "bad_signature" };
    if (res.status === 404) return { ok: false, reason: "not_configured" };
    if (res.status >= 500 || !res.ok) return { ok: false, reason: "server_error" };
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return { ok: false, reason: "bad_answer" };
    }
    const parsed = answerSchema.safeParse(json);
    if (!parsed.success) return { ok: false, reason: "bad_answer" };
    const a = parsed.data;
    return { ok: true, status: a.status, tier: a.tier, websiteBuild: a.website_build, email: a.email, firstName: a.first_name, emailProved: a.email_proved };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") return { ok: false, reason: "timeout" };
    return { ok: false, reason: "server_error" };
  } finally {
    clearTimeout(timer);
  }
}
